use fs4::FileExt;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::RwLock;

use crate::orchestra::{now_ms, slugify, Message};

pub const LIVE_BASE_FILE: &str = "live.base";
const LIVE_ROTATE_STATE: &str = "live.rotate.json";
const BUS_LOCK_FILE: &str = ".bus.lock";
const MIGRATION_MARKER: &str = "migration-v1.done";
const MIGRATION_PROGRESS: &str = "migration-v1.progress";
const LOG_FILE: &str = "messages.jsonl";
const APP_CURSOR_FILE: &str = "app.cursor";

#[derive(Clone, Copy, Debug)]
pub struct LogLimits {
    pub live_max_bytes: u64,
    pub run_max_bytes: u64,
    pub rotation_growth_bytes: u64,
    pub replay_window_ms: u64,
    pub finished_archive_age_ms: u64,
    pub run_active_ms: u64,
}

impl Default for LogLimits {
    fn default() -> Self {
        Self {
            live_max_bytes: 4 * 1024 * 1024,
            run_max_bytes: 1024 * 1024,
            rotation_growth_bytes: 64 * 1024,
            replay_window_ms: 10 * 60 * 1000,
            finished_archive_age_ms: 30 * 24 * 60 * 60 * 1000,
            run_active_ms: 60 * 60 * 1000,
        }
    }
}

static LIMITS: RwLock<LogLimits> = RwLock::new(LogLimits {
    live_max_bytes: 4 * 1024 * 1024,
    run_max_bytes: 1024 * 1024,
    rotation_growth_bytes: 64 * 1024,
    replay_window_ms: 10 * 60 * 1000,
    finished_archive_age_ms: 30 * 24 * 60 * 60 * 1000,
    run_active_ms: 60 * 60 * 1000,
});

fn limits() -> LogLimits {
    LIMITS.read().map(|g| *g).unwrap_or_default()
}

#[cfg(test)]
pub fn set_log_limits(limits: LogLimits) {
    if let Ok(mut g) = LIMITS.write() {
        *g = limits;
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct MigrationProgress {
    offset: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RotateState {
    physical_len: u64,
}

fn live_path(bus_dir: &Path) -> PathBuf {
    bus_dir.join(LOG_FILE)
}

fn lock_path(bus_dir: &Path) -> PathBuf {
    bus_dir.join(BUS_LOCK_FILE)
}

fn open_bus_lock(bus_dir: &Path) -> Result<fs::File, String> {
    fs::create_dir_all(bus_dir).map_err(|e| e.to_string())?;
    OpenOptions::new()
        .create(true)
        .read(true)
        .write(true)
        .open(lock_path(bus_dir))
        .map_err(|e| e.to_string())
}

fn with_write_lock<T>(
    bus_dir: &Path,
    work: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    let file = open_bus_lock(bus_dir)?;
    file.lock_exclusive().map_err(|e| e.to_string())?;
    let out = work();
    let _ = file.unlock();
    out
}

fn with_read_lock<T>(
    bus_dir: &Path,
    work: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    let file = open_bus_lock(bus_dir)?;
    file.lock_shared().map_err(|e| e.to_string())?;
    let out = work();
    let _ = file.unlock();
    out
}

fn read_base(bus_dir: &Path) -> u64 {
    fs::read_to_string(bus_dir.join(LIVE_BASE_FILE))
        .ok()
        .and_then(|s| s.trim().parse().ok())
        .unwrap_or(0)
}

fn write_base_atomic(bus_dir: &Path, base: u64) -> Result<(), String> {
    let tmp = bus_dir.join(format!("{LIVE_BASE_FILE}.tmp"));
    fs::write(&tmp, base.to_string()).map_err(|e| e.to_string())?;
    fs::rename(&tmp, bus_dir.join(LIVE_BASE_FILE)).map_err(|e| e.to_string())
}

fn logical_len_snapshot(bus_dir: &Path) -> Result<u64, String> {
    let base = read_base(bus_dir);
    let physical = fs::metadata(live_path(bus_dir))
        .map(|m| m.len())
        .unwrap_or(0);
    Ok(base + physical)
}

pub fn read_from_adjusted_offset(physical_len: u64, logical_offset: u64, base: u64) -> u64 {
    if logical_offset < base {
        return 0;
    }
    let end_logical = base + physical_len;
    if logical_offset >= end_logical {
        return physical_len;
    }
    logical_offset - base
}

pub fn run_log_path(bus_dir: &Path, run: &str) -> PathBuf {
    let slug = slugify(run);
    let base = bus_dir.join("runs").join(&slug);
    if let Ok(existing) = fs::read_to_string(base.join("run-id")) {
        let existing = existing.trim();
        if existing == run {
            return base.join("messages.jsonl");
        }
        let hash = fnv1a(run);
        return bus_dir
            .join("runs")
            .join(format!("{slug}-{hash:08x}"))
            .join("messages.jsonl");
    }
    base.join("messages.jsonl")
}

fn run_log_dir_for_path(path: &Path) -> PathBuf {
    path.parent().unwrap_or(path).to_path_buf()
}

fn fnv1a(text: &str) -> u32 {
    let mut hash: u32 = 0x811c_9dc5;
    for b in text.bytes() {
        hash ^= b as u32;
        hash = hash.wrapping_mul(0x0100_0193);
    }
    hash
}

pub fn ensure_run_log(bus_dir: &Path, run: &str) -> Result<PathBuf, String> {
    let path = run_log_path(bus_dir, run);
    let dir = run_log_dir_for_path(&path);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let id_file = dir.join("run-id");
    if !id_file.exists() {
        fs::write(&id_file, run).map_err(|e| e.to_string())?;
    }
    Ok(path)
}

fn mirror_line(bus_dir: &Path, run: &str, line: &[u8]) -> Result<(), String> {
    let path = ensure_run_log(bus_dir, run)?;
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    file.write_all(line).map_err(|e| e.to_string())
}

pub fn read_run_file(path: &Path) -> Vec<Message> {
    let Ok(data) = fs::read(path) else {
        return Vec::new();
    };
    let mut messages = Vec::new();
    let mut consumed = 0usize;
    while let Some(pos) = data[consumed..].iter().position(|b| *b == b'\n') {
        let line = &data[consumed..consumed + pos];
        consumed += pos + 1;
        if let Ok(message) = serde_json::from_slice::<Message>(line) {
            messages.push(message);
        }
    }
    messages
}

fn preserved_run_kind(kind: &str) -> bool {
    matches!(
        kind,
        "start" | "done" | "blocked" | "waiting" | "plan" | "plan-decision"
    )
}

fn run_finished(messages: &[Message]) -> bool {
    let lim = limits();
    if messages.is_empty() {
        return true;
    }
    let last_ts = messages.iter().map(|m| m.ts).max().unwrap_or(0);
    if now_ms().saturating_sub(last_ts) < lim.run_active_ms {
        return false;
    }
    let mut starters: HashSet<String> = HashSet::new();
    for m in messages {
        if m.kind == "start" {
            starters.insert(m.from.clone());
            if let Some(name) = m.data.get("name").and_then(|v| v.as_str()) {
                starters.insert(name.to_string());
            }
        }
    }
    if starters.is_empty() {
        return true;
    }
    for agent in &starters {
        let status = messages
            .iter()
            .filter(|m| &m.from == agent)
            .filter(|m| matches!(m.kind.as_str(), "done" | "blocked" | "waiting"))
            .max_by_key(|m| m.ts);
        match status {
            None => return false,
            Some(m) if m.kind == "waiting" => return false,
            _ => {}
        }
    }
    true
}

fn trim_finished_run_log(path: &Path) -> Result<(), String> {
    let messages = read_run_file(path);
    if !run_finished(&messages) {
        return Ok(());
    }
    let lim = limits();
    let encoded: Vec<Vec<u8>> = messages
        .iter()
        .filter_map(|m| {
            serde_json::to_string(m).ok().map(|mut s| {
                s.push('\n');
                s.into_bytes()
            })
        })
        .collect();
    let mut total: u64 = encoded.iter().map(|b| b.len() as u64).sum();
    if total <= lim.run_max_bytes {
        return Ok(());
    }
    let mut drop_mask = vec![false; messages.len()];
    for (i, m) in messages.iter().enumerate() {
        if !preserved_run_kind(&m.kind) && total > lim.run_max_bytes {
            drop_mask[i] = true;
            total = total.saturating_sub(encoded[i].len() as u64);
        }
    }
    let mut out = Vec::new();
    for (i, bytes) in encoded.iter().enumerate() {
        if !drop_mask[i] {
            out.extend_from_slice(bytes);
        }
    }
    let tmp = path.with_extension("jsonl.trim");
    fs::write(&tmp, &out).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

pub(crate) fn purge_finished_runs(bus_dir: &Path) -> Result<(), String> {
    let lim = limits();
    let runs_dir = bus_dir.join("runs");
    let Ok(entries) = fs::read_dir(&runs_dir) else {
        return Ok(());
    };
    let now = now_ms();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let run_file = path.join("messages.jsonl");
        if !run_file.exists() {
            continue;
        }
        let messages = read_run_file(&run_file);
        if !run_finished(&messages) {
            continue;
        }
        let last_ts = messages.iter().map(|m| m.ts).max().unwrap_or(0);
        if now.saturating_sub(last_ts) < lim.finished_archive_age_ms {
            let _ = trim_finished_run_log(&run_file);
            continue;
        }
        let run_id = fs::read_to_string(path.join("run-id"))
            .unwrap_or_default()
            .trim()
            .to_string();
        if !run_id.is_empty() {
            remove_run_cursors(bus_dir, &run_id);
        }
        let _ = fs::remove_dir_all(&path);
    }
    Ok(())
}

fn remove_run_cursors(bus_dir: &Path, run: &str) {
    let slug = slugify(run);
    let prefix = format!("cursor-{slug}__");
    let Ok(entries) = fs::read_dir(bus_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with(&prefix) && name.ends_with(".txt") {
            let _ = fs::remove_file(entry.path());
        }
    }
}

fn read_logical_offset(bus_dir: &Path, file: &str) -> Option<u64> {
    let path = bus_dir.join(file);
    if !path.exists() {
        return None;
    }
    fs::read_to_string(path)
        .ok()
        .and_then(|s| s.trim().parse().ok())
}

struct IndexedLine {
    physical_start: u64,
    physical_end: u64,
    logical_start: u64,
    logical_end: u64,
    run: String,
    ts: u64,
}

fn index_physical_lines(data: &[u8], base: u64) -> (Vec<IndexedLine>, u64) {
    let mut lines = Vec::new();
    let mut physical_start = 0u64;
    let mut offset = 0usize;
    while let Some(pos) = data[offset..].iter().position(|b| *b == b'\n') {
        let line = &data[offset..offset + pos];
        offset += pos + 1;
        let physical_end = offset as u64;
        if let Ok(message) = serde_json::from_slice::<Message>(line) {
            lines.push(IndexedLine {
                physical_start,
                physical_end,
                logical_start: base + physical_start,
                logical_end: base + physical_end,
                run: message.run,
                ts: message.ts,
            });
        }
        physical_start = physical_end;
    }
    (lines, physical_start)
}

fn active_runs_from_lines(lines: &[IndexedLine], data: &[u8]) -> HashSet<String> {
    let mut by_run: HashMap<String, Vec<Message>> = HashMap::new();
    for line in lines {
        let slice = &data[line.physical_start as usize..line.physical_end as usize - 1];
        if let Ok(message) = serde_json::from_slice::<Message>(slice) {
            by_run.entry(line.run.clone()).or_default().push(message);
        }
    }
    by_run
        .into_iter()
        .filter_map(
            |(run, msgs)| {
                if run_finished(&msgs) {
                    None
                } else {
                    Some(run)
                }
            },
        )
        .collect()
}

fn replay_keep_from_logical(lines: &[IndexedLine]) -> u64 {
    let lim = limits();
    let cutoff = now_ms().saturating_sub(lim.replay_window_ms);
    lines
        .iter()
        .find(|l| l.ts >= cutoff)
        .map(|l| l.logical_start)
        .unwrap_or(u64::MAX)
}

fn active_cursor_minimum(bus_dir: &Path, active: &HashSet<String>) -> Option<u64> {
    let mut min: Option<u64> = None;
    let Ok(entries) = fs::read_dir(bus_dir) else {
        return None;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if !name.starts_with("cursor-") || !name.ends_with(".txt") {
            continue;
        }
        let slug_part = name
            .strip_prefix("cursor-")
            .and_then(|s| s.split("__").next())
            .unwrap_or("");
        let run_active = active.iter().any(|run| slugify(run) == slug_part);
        if !run_active {
            continue;
        }
        if let Some(off) = read_logical_offset(bus_dir, name.as_ref()) {
            min = Some(min.map_or(off, |m| m.min(off)));
        }
    }
    min
}

fn load_rotate_state(bus_dir: &Path) -> RotateState {
    fs::read_to_string(bus_dir.join(LIVE_ROTATE_STATE))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(RotateState { physical_len: 0 })
}

fn store_rotate_state(bus_dir: &Path, physical_len: u64) -> Result<(), String> {
    let tmp = bus_dir.join(format!("{LIVE_ROTATE_STATE}.tmp"));
    let body = serde_json::to_string(&RotateState { physical_len }).map_err(|e| e.to_string())?;
    fs::write(&tmp, body).map_err(|e| e.to_string())?;
    fs::rename(&tmp, bus_dir.join(LIVE_ROTATE_STATE)).map_err(|e| e.to_string())
}

fn maybe_rotate_live_log_inner(bus_dir: &Path) -> Result<(), String> {
    let lim = limits();
    let path = live_path(bus_dir);
    let physical_len = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let state = load_rotate_state(bus_dir);
    if physical_len <= lim.live_max_bytes
        && physical_len < state.physical_len.saturating_add(lim.rotation_growth_bytes)
    {
        return Ok(());
    }
    let base = read_base(bus_dir);
    let data = fs::read(&path).map_err(|e| e.to_string())?;
    let (lines, partial_start) = index_physical_lines(&data, base);
    if lines.is_empty() && partial_start == 0 {
        let _ = store_rotate_state(bus_dir, physical_len);
        return Ok(());
    }
    let active = active_runs_from_lines(&lines, &data);
    let mut keep_from = replay_keep_from_logical(&lines);
    if let Some(app) = read_logical_offset(bus_dir, APP_CURSOR_FILE) {
        keep_from = keep_from.min(app);
    }
    if let Some(active_min) = active_cursor_minimum(bus_dir, &active) {
        keep_from = keep_from.min(active_min);
    }
    if keep_from == u64::MAX {
        keep_from = base;
    }
    let cut_physical = if keep_from <= base {
        0
    } else {
        lines
            .iter()
            .find(|l| l.logical_start >= keep_from)
            .map(|l| l.physical_start)
            .unwrap_or(data.len() as u64)
    };
    if cut_physical == 0 || cut_physical >= data.len() as u64 {
        let _ = store_rotate_state(bus_dir, physical_len);
        return Ok(());
    }
    let tail = &data[cut_physical as usize..];
    let tmp = path.with_extension("jsonl.rotate");
    fs::write(&tmp, tail).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    write_base_atomic(bus_dir, base + cut_physical)?;
    let new_len = tail.len() as u64;
    let _ = store_rotate_state(bus_dir, new_len);
    Ok(())
}

pub fn maybe_rotate_live_log(bus_dir: &Path) -> Result<(), String> {
    with_write_lock(bus_dir, || maybe_rotate_live_log_inner(bus_dir))
}

pub fn migrate_legacy_log(bus_dir: &Path) -> Result<(), String> {
    with_write_lock(bus_dir, || migrate_legacy_log_inner(bus_dir))
}

fn migrate_legacy_log_inner(bus_dir: &Path) -> Result<(), String> {
    if bus_dir.join(MIGRATION_MARKER).exists() {
        return Ok(());
    }
    let live = live_path(bus_dir);
    if !live.exists() {
        fs::write(bus_dir.join(MIGRATION_MARKER), "ok").map_err(|e| e.to_string())?;
        return Ok(());
    }
    let mut offset = load_migration_offset(bus_dir);
    let mut file = fs::File::open(&live).map_err(|e| e.to_string())?;
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    if offset > len {
        offset = 0;
    }
    file.seek(SeekFrom::Start(offset))
        .map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    file.read_to_end(&mut buf).map_err(|e| e.to_string())?;
    let mut seen_ids: HashMap<String, HashSet<String>> = HashMap::new();
    let mut consumed = 0usize;
    while let Some(pos) = buf[consumed..].iter().position(|b| *b == b'\n') {
        let line = &buf[consumed..consumed + pos + 1];
        consumed += pos + 1;
        if let Ok(message) =
            serde_json::from_slice::<Message>(&line[..line.len().saturating_sub(1)])
        {
            let ids = seen_ids.entry(message.run.clone()).or_default();
            if !ids.insert(message.id.clone()) {
                continue;
            }
            let path = ensure_run_log(bus_dir, &message.run)?;
            if read_run_file(&path)
                .iter()
                .any(|existing| existing.id == message.id)
            {
                continue;
            }
            let mut out = OpenOptions::new()
                .create(true)
                .append(true)
                .open(&path)
                .map_err(|e| e.to_string())?;
            out.write_all(line).map_err(|e| e.to_string())?;
        }
        let progress = offset + consumed as u64;
        let _ = fs::write(
            bus_dir.join(MIGRATION_PROGRESS),
            serde_json::to_string(&MigrationProgress { offset: progress }).unwrap_or_default(),
        );
    }
    fs::write(bus_dir.join(MIGRATION_MARKER), "ok").map_err(|e| e.to_string())?;
    let _ = fs::remove_file(bus_dir.join(MIGRATION_PROGRESS));
    Ok(())
}

fn load_migration_offset(dir: &Path) -> u64 {
    fs::read_to_string(dir.join(MIGRATION_PROGRESS))
        .ok()
        .and_then(|s| serde_json::from_str::<MigrationProgress>(&s).ok())
        .map(|p| p.offset)
        .unwrap_or(0)
}

pub fn append_line(bus_dir: &Path, run: &str, line: &[u8]) -> Result<(), String> {
    with_write_lock(bus_dir, || append_line_inner(bus_dir, run, line))
}

fn append_line_inner(bus_dir: &Path, run: &str, line: &[u8]) -> Result<(), String> {
    migrate_legacy_log_inner(bus_dir)?;
    let path = live_path(bus_dir);
    let before = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    file.write_all(line).map_err(|e| e.to_string())?;
    if let Err(error) = mirror_line(bus_dir, run, line) {
        let _ = file.set_len(before);
        return Err(error);
    }
    let _ = maybe_rotate_live_log_inner(bus_dir);
    let _ = purge_finished_runs(bus_dir);
    Ok(())
}

pub fn read_from(bus_dir: &Path, logical_offset: u64) -> (Vec<Message>, u64) {
    with_read_lock(bus_dir, || read_from_inner(bus_dir, logical_offset))
        .unwrap_or((Vec::new(), logical_offset))
}

fn read_from_inner(bus_dir: &Path, logical_offset: u64) -> Result<(Vec<Message>, u64), String> {
    let path = live_path(bus_dir);
    let Ok(mut file) = fs::File::open(&path) else {
        return Ok((Vec::new(), logical_offset));
    };
    let physical_len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let base = read_base(bus_dir);
    let start = read_from_adjusted_offset(physical_len, logical_offset, base);
    let end_logical = base + physical_len;
    if logical_offset >= end_logical && physical_len > 0 {
        return Ok((Vec::new(), logical_offset));
    }
    if file.seek(SeekFrom::Start(start)).is_err() {
        return Ok((Vec::new(), logical_offset.max(base)));
    }
    let mut buf = Vec::new();
    if file.read_to_end(&mut buf).is_err() {
        return Ok((Vec::new(), logical_offset.max(base)));
    }
    let mut messages = Vec::new();
    let mut consumed = 0usize;
    while let Some(pos) = buf[consumed..].iter().position(|b| *b == b'\n') {
        let line = &buf[consumed..consumed + pos];
        consumed += pos + 1;
        if let Ok(message) = serde_json::from_slice::<Message>(line) {
            messages.push(message);
        }
    }
    let next = if logical_offset < base {
        base + consumed as u64
    } else {
        logical_offset + consumed as u64
    };
    Ok((messages, next))
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Arc;
    use std::thread;
    use std::time::Duration;

    use super::*;
    use crate::orchestra::{Bus, Message};
    use serde_json::{json, Value};

    static TS: AtomicU64 = AtomicU64::new(1_700_000_000_000);

    fn tiny_limits() -> LogLimits {
        LogLimits {
            live_max_bytes: 2400,
            run_max_bytes: 900,
            rotation_growth_bytes: 200,
            replay_window_ms: 600_000,
            finished_archive_age_ms: 5_000,
            run_active_ms: 60_000,
        }
    }

    fn setup_limits() {
        set_log_limits(tiny_limits());
    }

    fn next_ts() -> u64 {
        TS.fetch_add(50, Ordering::SeqCst)
    }

    fn temp_bus(name: &str) -> Bus {
        let dir =
            std::env::temp_dir().join(format!("gitmoire-log-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        setup_limits();
        Bus::new(dir)
    }

    fn line_message(id: &str, run: &str, text: &str, ts: u64) -> Message {
        Message {
            id: id.into(),
            ts,
            run: run.into(),
            from: "a".into(),
            to: "b".into(),
            kind: "info".into(),
            text: text.into(),
            wake: false,
            data: Value::Null,
        }
    }

    fn write_cursor(bus: &Bus, file: &str, offset: u64) {
        fs::write(bus.dir.join(file), offset.to_string()).unwrap();
    }

    #[test]
    fn rotation_delivers_unread_behind_cursor_once() {
        let bus = temp_bus("cursor");
        let old = next_ts().saturating_sub(120_000);
        for i in 0..30 {
            bus.append(&line_message(
                &format!("old{i}"),
                "done-run",
                &"x".repeat(60),
                old,
            ))
            .unwrap();
        }
        bus.send(
            "done-run",
            "gitmoire",
            "boss",
            "start",
            "",
            false,
            json!({"name": "worker"}),
        )
        .unwrap();
        bus.send("done-run", "worker", "boss", "done", "", false, Value::Null)
            .unwrap();
        let cursor_at = logical_len_snapshot(&bus.dir).unwrap();
        write_cursor(&bus, APP_CURSOR_FILE, cursor_at.saturating_sub(400));
        bus.append(&line_message("tail", "done-run", "after", next_ts()))
            .unwrap();
        let before = fs::metadata(live_path(&bus.dir)).unwrap().len();
        maybe_rotate_live_log(&bus.dir).unwrap();
        let after = fs::metadata(live_path(&bus.dir)).unwrap().len();
        assert!(after < before);
        let (messages, _) = bus.read_from(cursor_at.saturating_sub(400));
        let ids: Vec<_> = messages.iter().map(|m| m.id.as_str()).collect();
        assert!(ids.contains("tail"));
        assert_eq!(ids.iter().filter(|id| **id == "tail").count(), 1);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn in_memory_offset_survives_two_rotations() {
        let bus = temp_bus("mem");
        let old = next_ts().saturating_sub(120_000);
        for i in 0..40 {
            bus.append(&line_message(&format!("f{i}"), "fin", &"y".repeat(50), old))
                .unwrap();
        }
        bus.send("fin", "a", "b", "done", "", false, Value::Null)
            .unwrap();
        let mut offset = 0;
        let (first, next) = bus.read_from(offset);
        offset = next;
        assert!(!first.is_empty());
        for _ in 0..2 {
            for i in 0..20 {
                bus.append(&line_message(&format!("n{i}"), "fin", &"z".repeat(50), old))
                    .unwrap();
            }
            maybe_rotate_live_log(&bus.dir).unwrap();
        }
        for i in 0..5 {
            bus.append(&line_message(&format!("live{i}"), "fin", "live", next_ts()))
                .unwrap();
        }
        let (again, next2) = bus.read_from(offset);
        let live: Vec<_> = again.iter().filter(|m| m.id.starts_with("live")).collect();
        assert_eq!(live.len(), 5);
        assert!(next2 > offset);
        let (dup, _) = bus.read_from(offset);
        let live_dup: Vec<_> = dup.iter().filter(|m| m.id.starts_with("live")).collect();
        assert_eq!(live_dup.len(), 5);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn concurrent_writers_tail_reader_exactly_once() {
        let bus = Arc::new(temp_bus("conc"));
        bus.send(
            "live",
            "gitmoire",
            "boss",
            "start",
            "",
            false,
            json!({"name": "w"}),
        )
        .unwrap();
        let reader_dir = bus.dir.clone();
        let reader = thread::spawn(move || {
            let bus = Bus::new(reader_dir);
            let mut offset = 0u64;
            let mut seen = HashSet::new();
            for _ in 0..400 {
                let (batch, next) = bus.read_from(offset);
                offset = next;
                for m in batch {
                    seen.insert(m.id);
                }
                thread::sleep(Duration::from_millis(2));
            }
            seen
        });
        let bus2 = bus.clone();
        thread::spawn(move || {
            for i in 0..60 {
                let _ = bus2.send(
                    "live",
                    "w",
                    "b",
                    "info",
                    &format!("w{i}"),
                    false,
                    Value::Null,
                );
            }
        });
        for i in 0..60 {
            let _ = maybe_rotate_live_log(&bus.dir);
            let _ = bus.send(
                "live",
                "m",
                "b",
                "info",
                &format!("m{i}"),
                false,
                Value::Null,
            );
        }
        let seen = reader.join().unwrap();
        let run_msgs = bus.read_run("live");
        assert_eq!(run_msgs.len(), seen.len());
        for m in &run_msgs {
            assert!(seen.contains(&m.id));
        }
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn bus_lock_blocks_second_handle() {
        let dir = std::env::temp_dir().join(format!("gitmoire-lock-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let dir2 = dir.clone();
        let holder = thread::spawn(move || {
            let file = open_bus_lock(&dir2).unwrap();
            file.lock_exclusive().unwrap();
            thread::sleep(Duration::from_millis(400));
            let _ = file.unlock();
        });
        thread::sleep(Duration::from_millis(50));
        let file = open_bus_lock(&dir).unwrap();
        assert!(file.try_lock_exclusive().is_err());
        holder.join().unwrap();
        assert!(file.try_lock_exclusive().is_ok());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn active_run_file_keeps_all_finished_trims_info() {
        let bus = temp_bus("trim");
        let ts = next_ts().saturating_sub(120_000);
        bus.append(&Message {
            id: "a-start".into(),
            ts,
            run: "active".into(),
            from: "gitmoire".into(),
            to: "boss".into(),
            kind: "start".into(),
            text: String::new(),
            wake: false,
            data: json!({"name": "w"}),
        })
        .unwrap();
        for i in 0..80 {
            bus.append(&line_message(
                &format!("a{i}"),
                "active",
                &format!("a{i}"),
                ts,
            ))
            .unwrap();
        }
        let active_path = run_log_path(&bus.dir, "active");
        let active_len = fs::metadata(&active_path).unwrap().len();
        bus.append(&Message {
            id: "d-start".into(),
            ts,
            run: "done-run".into(),
            from: "gitmoire".into(),
            to: "boss".into(),
            kind: "start".into(),
            text: String::new(),
            wake: false,
            data: json!({"name": "w"}),
        })
        .unwrap();
        for i in 0..80 {
            bus.append(&line_message(
                &format!("d{i}"),
                "done-run",
                &format!("d{i}"),
                ts,
            ))
            .unwrap();
        }
        bus.append(&Message {
            id: "pd".into(),
            ts,
            run: "done-run".into(),
            from: "w".into(),
            to: "boss".into(),
            kind: "plan-decision".into(),
            text: String::new(),
            wake: false,
            data: json!({"approved": true}),
        })
        .unwrap();
        bus.append(&Message {
            id: "dd".into(),
            ts,
            run: "done-run".into(),
            from: "w".into(),
            to: "boss".into(),
            kind: "done".into(),
            text: String::new(),
            wake: false,
            data: Value::Null,
        })
        .unwrap();
        let _ = purge_finished_runs(&bus.dir);
        let done_msgs = read_run_file(&run_log_path(&bus.dir, "done-run"));
        assert!(done_msgs.iter().any(|m| m.kind == "done"));
        assert!(done_msgs.iter().any(|m| m.kind == "plan-decision"));
        assert!(done_msgs.iter().any(|m| m.kind == "start"));
        assert!(fs::metadata(active_path).unwrap().len() >= active_len);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn stale_finished_cursor_does_not_block_rotation() {
        let bus = temp_bus("stale");
        let old = next_ts().saturating_sub(120_000);
        for i in 0..40 {
            bus.append(&line_message(&format!("s{i}"), "old", &"q".repeat(55), old))
                .unwrap();
        }
        write_cursor(&bus, "cursor-old__agent.txt", 10);
        bus.send("old", "a", "b", "done", "", false, Value::Null)
            .unwrap();
        let before = fs::metadata(live_path(&bus.dir)).unwrap().len();
        maybe_rotate_live_log(&bus.dir).unwrap();
        let after = fs::metadata(live_path(&bus.dir)).unwrap().len();
        assert!(after < before);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn migration_once_after_parallel_start() {
        let bus = temp_bus("mig");
        bus.send("r", "a", "b", "info", "one", false, Value::Null)
            .unwrap();
        let _ = fs::remove_dir_all(bus.dir.join("runs"));
        let _ = fs::remove_file(bus.dir.join(MIGRATION_MARKER));
        let dir = bus.dir.clone();
        let a = thread::spawn(move || migrate_legacy_log(&dir));
        let dir2 = bus.dir.clone();
        let b = thread::spawn(move || migrate_legacy_log(&dir2));
        a.join().unwrap().unwrap();
        b.join().unwrap().unwrap();
        let msgs = read_run_file(&run_log_path(&bus.dir, "r"));
        assert_eq!(msgs.len(), 1);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn archive_removes_old_finished_not_active() {
        let bus = temp_bus("arc");
        set_log_limits(LogLimits {
            finished_archive_age_ms: 1,
            run_active_ms: 1,
            ..tiny_limits()
        });
        let ancient = next_ts().saturating_sub(90_000);
        bus.append(&Message {
            id: "gone".into(),
            ts: ancient,
            run: "gone".into(),
            from: "a".into(),
            to: "b".into(),
            kind: "done".into(),
            text: String::new(),
            wake: false,
            data: Value::Null,
        })
        .unwrap();
        bus.send(
            "stay",
            "gitmoire",
            "boss",
            "start",
            "",
            false,
            json!({"name": "w"}),
        )
        .unwrap();
        thread::sleep(Duration::from_millis(10));
        let _ = purge_finished_runs(&bus.dir);
        assert!(!run_log_path(&bus.dir, "gone").exists());
        assert!(run_log_path(&bus.dir, "stay").exists());
        let _ = fs::remove_dir_all(&bus.dir);
    }
}
