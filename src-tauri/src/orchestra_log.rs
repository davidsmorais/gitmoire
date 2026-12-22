use fs4::fs_std::FileExt;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use crate::orchestra::{now_ms, slugify, Message};

pub const LIVE_BASE_FILE: &str = "live.base";
const LIVE_BASE_PENDING: &str = "live.base.pending";
const LIVE_ROTATE_STATE: &str = "live.rotate.json";
const LIVE_ROTATE_TMP: &str = "messages.jsonl.rotate";
const BUS_LOCK_FILE: &str = ".bus.lock";
const MIGRATION_MARKER: &str = "migration-v1.done";
const MIGRATION_PROGRESS: &str = "migration-v1.progress";
const PURGE_LAST_FILE: &str = "purge.last";
const LOG_FILE: &str = "messages.jsonl";
pub const APP_CURSOR_FILE: &str = "app.cursor";
const PURGE_INTERVAL_MS: u64 = 60 * 60 * 1000;
const MIGRATION_PROGRESS_BATCH: u64 = 64;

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
    limits: LogLimits,
    work: impl FnOnce(LogLimits) -> Result<T, String>,
) -> Result<T, String> {
    let file = open_bus_lock(bus_dir)?;
    file.lock_exclusive().map_err(|e| e.to_string())?;
    recover_rotation(bus_dir)?;
    let out = work(limits);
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
    if slug == run {
        bus_dir.join("runs").join(slug).join(LOG_FILE)
    } else {
        let hash = fnv1a(run);
        bus_dir
            .join("runs")
            .join(format!("{slug}-{hash:08x}"))
            .join(LOG_FILE)
    }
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

pub fn run_finished_messages(messages: &[Message], limits: LogLimits) -> bool {
    if messages.is_empty() {
        return true;
    }
    let last_ts = messages.iter().map(|m| m.ts).max().unwrap_or(0);
    let age = now_ms().saturating_sub(last_ts);
    if age >= limits.finished_archive_age_ms {
        return true;
    }
    if age < limits.run_active_ms {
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

fn trim_finished_run_log(path: &Path, limits: LogLimits) -> Result<bool, String> {
    let messages = read_run_file(path);
    if !run_finished_messages(&messages, limits) {
        return Ok(false);
    }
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
    if total <= limits.run_max_bytes {
        return Ok(false);
    }
    let mut drop_mask = vec![false; messages.len()];
    for (i, m) in messages.iter().enumerate() {
        if !preserved_run_kind(&m.kind) && total > limits.run_max_bytes {
            drop_mask[i] = true;
            total = total.saturating_sub(encoded[i].len() as u64);
        }
    }
    if !drop_mask.iter().any(|d| *d) {
        return Ok(false);
    }
    let mut out = Vec::new();
    for (i, bytes) in encoded.iter().enumerate() {
        if !drop_mask[i] {
            out.extend_from_slice(bytes);
        }
    }
    let tmp = path.with_extension("jsonl.trim");
    fs::write(&tmp, &out).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())?;
    Ok(true)
}

fn file_mtime_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn read_purge_last(bus_dir: &Path) -> u64 {
    fs::read_to_string(bus_dir.join(PURGE_LAST_FILE))
        .ok()
        .and_then(|s| s.trim().parse().ok())
        .unwrap_or(0)
}

fn write_purge_last(bus_dir: &Path) -> Result<(), String> {
    fs::write(bus_dir.join(PURGE_LAST_FILE), now_ms().to_string()).map_err(|e| e.to_string())
}

pub(crate) fn purge_finished_runs(bus_dir: &Path, limits: LogLimits) -> Result<(), String> {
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
        let run_file = path.join(LOG_FILE);
        if !run_file.exists() {
            continue;
        }
        let Ok(meta) = fs::metadata(&run_file) else {
            continue;
        };
        let mtime_age = now.saturating_sub(file_mtime_ms(&meta));
        if mtime_age >= limits.finished_archive_age_ms {
            let messages = read_run_file(&run_file);
            if !run_finished_messages(&messages, limits) {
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
            continue;
        }
        if meta.len() as u64 > limits.run_max_bytes && mtime_age >= limits.run_active_ms {
            let messages = read_run_file(&run_file);
            if run_finished_messages(&messages, limits) {
                let _ = trim_finished_run_log(&run_file, limits)?;
            }
        }
    }
    Ok(())
}

fn maybe_purge(bus_dir: &Path, limits: LogLimits, rotated: bool) -> Result<(), String> {
    if rotated {
        purge_finished_runs(bus_dir, limits)?;
        write_purge_last(bus_dir)?;
        return Ok(());
    }
    let last = read_purge_last(bus_dir);
    if now_ms().saturating_sub(last) >= PURGE_INTERVAL_MS {
        purge_finished_runs(bus_dir, limits)?;
        write_purge_last(bus_dir)?;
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
                run: message.run,
                ts: message.ts,
            });
        }
        physical_start = physical_end;
    }
    (lines, physical_start)
}

fn active_runs_for_rotation(
    bus_dir: &Path,
    lines: &[IndexedLine],
    data: &[u8],
    limits: LogLimits,
) -> HashSet<String> {
    let mut active: HashSet<String> = HashSet::new();
    let mut by_run: HashMap<String, Vec<Message>> = HashMap::new();
    for line in lines {
        let slice = &data[line.physical_start as usize..line.physical_end as usize - 1];
        if let Ok(message) = serde_json::from_slice::<Message>(slice) {
            by_run.entry(line.run.clone()).or_default().push(message);
        }
    }
    for (run, msgs) in by_run {
        if !run_finished_messages(&msgs, limits) {
            active.insert(run);
        }
    }
    let runs_dir = bus_dir.join("runs");
    let Ok(entries) = fs::read_dir(&runs_dir) else {
        return active;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let run_file = path.join(LOG_FILE);
        if !run_file.exists() {
            continue;
        }
        let run_id = fs::read_to_string(path.join("run-id"))
            .unwrap_or_default()
            .trim()
            .to_string();
        if run_id.is_empty() || active.contains(&run_id) {
            continue;
        }
        let messages = read_run_file(&run_file);
        if !run_finished_messages(&messages, limits) {
            active.insert(run_id);
        }
    }
    active
}

fn replay_keep_from_logical(lines: &[IndexedLine], limits: LogLimits) -> u64 {
    let cutoff = now_ms().saturating_sub(limits.replay_window_ms);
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

pub fn recover_rotation(bus_dir: &Path) -> Result<(), String> {
    let pending_path = bus_dir.join(LIVE_BASE_PENDING);
    let rotate_tmp = bus_dir.join(LIVE_ROTATE_TMP);
    let live = live_path(bus_dir);

    if rotate_tmp.exists() {
        if pending_path.exists() {
            fs::rename(&rotate_tmp, &live).map_err(|e| e.to_string())?;
        } else {
            let _ = fs::remove_file(&rotate_tmp);
        }
    }

    if pending_path.exists() {
        let pending_base = fs::read_to_string(&pending_path)
            .ok()
            .and_then(|s| s.trim().parse::<u64>().ok())
            .unwrap_or(0);
        let current_base = read_base(bus_dir);
        if pending_base > current_base {
            write_base_atomic(bus_dir, pending_base)?;
        }
        let _ = fs::remove_file(&pending_path);
    }
    Ok(())
}

fn maybe_rotate_live_log_inner(bus_dir: &Path, limits: LogLimits) -> Result<bool, String> {
    let path = live_path(bus_dir);
    let physical_len = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let state = load_rotate_state(bus_dir);
    if physical_len <= limits.live_max_bytes
        || physical_len < state.physical_len.saturating_add(limits.rotation_growth_bytes)
    {
        return Ok(false);
    }
    let base = read_base(bus_dir);
    let data = fs::read(&path).map_err(|e| e.to_string())?;
    let (lines, partial_start) = index_physical_lines(&data, base);
    if lines.is_empty() && partial_start == 0 {
        let _ = store_rotate_state(bus_dir, physical_len);
        return Ok(false);
    }
    let active = active_runs_for_rotation(bus_dir, &lines, &data, limits);
    let mut keep_from = replay_keep_from_logical(&lines, limits);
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
        return Ok(false);
    }
    let tail = &data[cut_physical as usize..];
    let new_base = base.saturating_add(cut_physical);
    let tmp = bus_dir.join(LIVE_ROTATE_TMP);
    {
        let mut tmp_file = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .open(&tmp)
            .map_err(|e| e.to_string())?;
        tmp_file.write_all(tail).map_err(|e| e.to_string())?;
        tmp_file.sync_all().map_err(|e| e.to_string())?;
    }
    let pending_tmp = bus_dir.join(format!("{LIVE_BASE_PENDING}.tmp"));
    fs::write(&pending_tmp, new_base.to_string()).map_err(|e| e.to_string())?;
    fs::rename(&pending_tmp, bus_dir.join(LIVE_BASE_PENDING)).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    write_base_atomic(bus_dir, new_base)?;
    let _ = fs::remove_file(bus_dir.join(LIVE_BASE_PENDING));
    let new_len = tail.len() as u64;
    let _ = store_rotate_state(bus_dir, new_len);
    Ok(true)
}

pub fn migrate_legacy_log(bus_dir: &Path, limits: LogLimits) -> Result<(), String> {
    with_write_lock(bus_dir, limits, |lim| migrate_legacy_log_inner(bus_dir, lim))
}

fn ensure_run_ids_loaded(
    seen_ids: &mut HashMap<String, HashSet<String>>,
    bus_dir: &Path,
    run: &str,
) {
    if seen_ids.contains_key(run) {
        return;
    }
    let path = run_log_path(bus_dir, run);
    let ids: HashSet<String> = read_run_file(&path).into_iter().map(|m| m.id).collect();
    seen_ids.insert(run.to_string(), ids);
}

fn migrate_legacy_log_inner(bus_dir: &Path, _limits: LogLimits) -> Result<(), String> {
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
    let mut lines_since_progress = 0u64;
    while let Some(pos) = buf[consumed..].iter().position(|b| *b == b'\n') {
        let line = &buf[consumed..consumed + pos + 1];
        consumed += pos + 1;
        if let Ok(message) =
            serde_json::from_slice::<Message>(&line[..line.len().saturating_sub(1)])
        {
            ensure_run_ids_loaded(&mut seen_ids, bus_dir, &message.run);
            let ids = seen_ids.get_mut(&message.run).expect("run ids");
            if !ids.insert(message.id.clone()) {
                continue;
            }
            let path = ensure_run_log(bus_dir, &message.run)?;
            let mut out = OpenOptions::new()
                .create(true)
                .append(true)
                .open(&path)
                .map_err(|e| e.to_string())?;
            out.write_all(line).map_err(|e| e.to_string())?;
        }
        lines_since_progress += 1;
        if lines_since_progress >= MIGRATION_PROGRESS_BATCH {
            lines_since_progress = 0;
            let progress = offset + consumed as u64;
            let _ = fs::write(
                bus_dir.join(MIGRATION_PROGRESS),
                serde_json::to_string(&MigrationProgress { offset: progress }).unwrap_or_default(),
            );
        }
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

pub fn append_line(
    bus_dir: &Path,
    limits: LogLimits,
    run: &str,
    line: &[u8],
) -> Result<(), String> {
    with_write_lock(bus_dir, limits, |lim| append_line_inner(bus_dir, lim, run, line))
}

fn append_line_inner(
    bus_dir: &Path,
    limits: LogLimits,
    run: &str,
    line: &[u8],
) -> Result<(), String> {
    migrate_legacy_log_inner(bus_dir, limits)?;
    let path = live_path(bus_dir);
    let before = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    file.write_all(line).map_err(|e| e.to_string())?;
    if let Err(error) = mirror_line(bus_dir, run, line) {
        OpenOptions::new()
            .write(true)
            .open(&path)
            .map_err(|e| e.to_string())?
            .set_len(before)
            .map_err(|e| e.to_string())?;
        return Err(error);
    }
    let rotated = maybe_rotate_live_log_inner(bus_dir, limits).unwrap_or(false);
    let _ = maybe_purge(bus_dir, limits, rotated);
    Ok(())
}

pub fn read_from(bus_dir: &Path, limits: LogLimits, logical_offset: u64) -> (Vec<Message>, u64) {
    if bus_dir.join(LIVE_BASE_PENDING).exists() {
        let _ = with_write_lock(bus_dir, limits, |_| Ok::<(), String>(()));
    }
    with_read_lock(bus_dir, || read_from_inner(bus_dir, logical_offset))
        .unwrap_or((Vec::new(), logical_offset))
}

fn read_from_inner(bus_dir: &Path, logical_offset: u64) -> Result<(Vec<Message>, u64), String> {
    let path = live_path(bus_dir);
    let base = read_base(bus_dir);
    let Ok(mut file) = fs::File::open(&path) else {
        return Ok((Vec::new(), base));
    };
    let physical_len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let end_logical = base + physical_len;
    if logical_offset >= end_logical {
        return Ok((Vec::new(), end_logical));
    }
    let start = read_from_adjusted_offset(physical_len, logical_offset, base);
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

pub fn read_run_messages(bus_dir: &Path, run: &str, limits: LogLimits) -> Vec<Message> {
    if !bus_dir.join(MIGRATION_MARKER).exists() {
        let _ = migrate_legacy_log(bus_dir, limits);
    }
    with_read_lock(bus_dir, || {
        let path = run_log_path(bus_dir, run);
        Ok(read_run_file(&path))
    })
    .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
    use std::sync::mpsc;
    use std::sync::Arc;
    use std::thread;
    use std::time::{Duration, SystemTime};

    use super::*;
    use crate::orchestra::{Bus, Message};
    use serde_json::{json, Value};

    static TS: AtomicU64 = AtomicU64::new(0);

    fn next_ts() -> u64 {
        now_ms().saturating_sub(TS.fetch_add(50, Ordering::SeqCst))
    }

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

    fn high_live_limits() -> LogLimits {
        LogLimits {
            live_max_bytes: 8 * 1024 * 1024,
            ..tiny_limits()
        }
    }

    fn temp_bus(name: &str, limits: LogLimits) -> Bus {
        let dir =
            std::env::temp_dir().join(format!("gitmoire-log-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        Bus::with_limits(dir, limits)
    }

    fn stale_ts() -> u64 {
        now_ms().saturating_sub(3_600_000)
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

    fn logical_len_snapshot(bus_dir: &Path) -> Result<u64, String> {
        let base = read_base(bus_dir);
        let physical = fs::metadata(live_path(bus_dir))
            .map(|m| m.len())
            .unwrap_or(0);
        Ok(base + physical)
    }

    fn maybe_rotate_live_log(bus_dir: &Path, limits: LogLimits) -> Result<(), String> {
        with_write_lock(bus_dir, limits, |lim| {
            let _ = maybe_rotate_live_log_inner(bus_dir, lim)?;
            Ok(())
        })
    }

    fn touch_file_age(path: &Path, age_ms: u64) {
        let t = SystemTime::now() - Duration::from_millis(age_ms);
        let file = OpenOptions::new().write(true).open(path).unwrap();
        file.set_modified(t).unwrap();
    }

    #[test]
    fn rotation_delivers_unread_behind_cursor_once() {
        let lim = high_live_limits();
        let bus = temp_bus("cursor", lim);
        let old = stale_ts();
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
        maybe_rotate_live_log(&bus.dir, tiny_limits()).unwrap();
        let after = fs::metadata(live_path(&bus.dir)).unwrap().len();
        assert!(after < before);
        let (messages, _) = bus.read_from(cursor_at.saturating_sub(400));
        let ids: Vec<_> = messages.iter().map(|m| m.id.as_str()).collect();
        assert!(ids.contains(&"tail"));
        assert_eq!(ids.iter().filter(|id| **id == "tail").count(), 1);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn in_memory_offset_survives_two_rotations() {
        let bus = temp_bus("mem", tiny_limits());
        let old = stale_ts();
        for i in 0..40 {
            bus.append(&line_message(&format!("f{i}"), "fin", &"y".repeat(50), old))
                .unwrap();
        }
        bus.append(&Message {
            id: "fin-done-k".into(),
            ts: old,
            run: "fin".into(),
            from: "a".into(),
            to: "b".into(),
            kind: "done".into(),
            text: String::new(),
            wake: false,
            data: Value::Null,
        })
        .unwrap();
        let mut offset = 0;
        let (first, next) = bus.read_from(offset);
        offset = next;
        assert!(!first.is_empty());
        write_cursor(&bus, APP_CURSOR_FILE, offset);
        let mut last_base = read_base(&bus.dir);
        for round in 0..2 {
            for i in 0..20 {
                bus.append(&line_message(&format!("n{round}{i}"), "fin", &"z".repeat(50), old))
                    .unwrap();
            }
            maybe_rotate_live_log(&bus.dir, tiny_limits()).unwrap();
            let base = read_base(&bus.dir);
            assert!(base > last_base);
            last_base = base;
            let (_, next) = bus.read_from(offset);
            offset = next;
            write_cursor(&bus, APP_CURSOR_FILE, offset);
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
        let lim = tiny_limits();
        let bus = Arc::new(temp_bus("conc", lim));
        let stale = stale_ts();
        for i in 0..40 {
            bus.append(&line_message(&format!("seed{i}"), "fin", &"y".repeat(50), stale))
                .unwrap();
        }
        bus.append(&Message {
            id: "fin-done-k".into(),
            ts: stale,
            run: "fin".into(),
            from: "a".into(),
            to: "b".into(),
            kind: "done".into(),
            text: String::new(),
            wake: false,
            data: Value::Null,
        })
        .unwrap();
        let mut offset = 0;
        let (first, next) = bus.read_from(offset);
        offset = next;
        assert!(!first.is_empty());
        write_cursor(&bus, APP_CURSOR_FILE, offset);
        let mut rotation_changes = 0u32;
        let mut last_base = read_base(&bus.dir);
        for round in 0..2 {
            for j in 0..20 {
                bus.append(&line_message(
                    &format!("n{round}{j}"),
                    "fin",
                    &"z".repeat(50),
                    stale,
                ))
                .unwrap();
            }
            maybe_rotate_live_log(&bus.dir, lim).unwrap();
            let base = read_base(&bus.dir);
            assert!(base > last_base, "rotation round {round}");
            rotation_changes += 1;
            last_base = base;
            let (_, next) = bus.read_from(offset);
            offset = next;
            write_cursor(&bus, APP_CURSOR_FILE, offset);
        }
        assert!(rotation_changes >= 2);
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
        let (_, seed_end) = bus.read_from(offset);
        let writers_done = Arc::new(AtomicBool::new(false));
        let reader_done = writers_done.clone();
        let reader_dir = bus.dir.clone();
        let reader_lim = lim;
        let reader_start = seed_end;
        let reader = thread::spawn(move || {
            let bus = Bus::with_limits(reader_dir, reader_lim);
            let mut offset = reader_start;
            let mut seen: Vec<String> = Vec::new();
            let mut final_pass = false;
            loop {
                let (batch, next) = bus.read_from(offset);
                offset = next;
                for m in batch {
                    seen.push(m.id);
                }
                if reader_done.load(Ordering::SeqCst) {
                    if final_pass {
                        break;
                    }
                    final_pass = true;
                } else {
                    thread::sleep(Duration::from_millis(2));
                }
            }
            seen
        });
        let bus2 = bus.clone();
        let writer = thread::spawn(move || {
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
        for i in 0..80 {
            let _ = bus.send(
                "live",
                "m",
                "b",
                "info",
                &format!("m{i}"),
                false,
                Value::Null,
            );
            let _ = maybe_rotate_live_log(&bus.dir, lim);
            let base = read_base(&bus.dir);
            if base > last_base {
                rotation_changes += 1;
                last_base = base;
            }
        }
        writer.join().unwrap();
        writers_done.store(true, Ordering::SeqCst);
        let seen = reader.join().unwrap();
        assert!(rotation_changes >= 2);
        let run_msgs = bus.read_run("live");
        let mut seen_sorted = seen;
        seen_sorted.sort();
        let mut run_ids: Vec<String> = run_msgs
            .iter()
            .filter(|m| !m.id.starts_with("seed") && m.kind != "start")
            .map(|m| m.id.clone())
            .collect();
        run_ids.sort();
        assert_eq!(run_ids, seen_sorted);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn throttle_no_rescan() {
        let dir = std::env::temp_dir().join(format!("gitmoire-throttle-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let lim = LogLimits {
            live_max_bytes: 10_000,
            rotation_growth_bytes: 5000,
            replay_window_ms: 0,
            ..tiny_limits()
        };
        let ts = stale_ts();
        let mut body = Vec::new();
        for i in 0..120 {
            let line = format!(
                "{{\"id\":\"t{i}\",\"ts\":{ts},\"run\":\"r\",\"from\":\"a\",\"to\":\"b\",\"kind\":\"info\",\"text\":\"x\",\"wake\":false,\"data\":null}}\n"
            );
            body.extend_from_slice(line.as_bytes());
        }
        let logical_mid = (body.len() as u64) / 2;
        fs::write(live_path(&dir), &body).unwrap();
        write_cursor(
            &Bus::with_limits(dir.clone(), lim),
            APP_CURSOR_FILE,
            logical_mid,
        );
        let state_before = load_rotate_state(&dir).physical_len;
        let cut = maybe_rotate_live_log_inner(&dir, lim).unwrap();
        assert!(cut);
        let state_after = load_rotate_state(&dir).physical_len;
        let cut2 = maybe_rotate_live_log_inner(&dir, lim).unwrap();
        assert!(!cut2);
        assert_eq!(load_rotate_state(&dir).physical_len, state_after);
        assert_ne!(state_before, state_after);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rotation_recovery_orphan_tmp_leaves_live_and_base() {
        let lim = tiny_limits();
        let bus = temp_bus("recov-orphan", lim);
        let old = stale_ts();
        for i in 0..8 {
            bus.append(&line_message(&format!("keep{i}"), "r", "k", old))
                .unwrap();
        }
        let cursor = 0u64;
        let live = live_path(&bus.dir);
        let base_before = read_base(&bus.dir);
        let live_before = fs::read(&live).unwrap();
        fs::write(bus.dir.join(LIVE_ROTATE_TMP), b"truncated").unwrap();
        recover_rotation(&bus.dir).unwrap();
        assert_eq!(fs::read(&live).unwrap(), live_before);
        assert_eq!(read_base(&bus.dir), base_before);
        assert_unread_once(&bus, cursor, &["keep0", "keep7"]);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn rotation_recovery_pending_with_tmp_commits_base_and_tail() {
        let lim = tiny_limits();
        let bus = temp_bus("recov-pend-tmp", lim);
        let old = stale_ts();
        for i in 0..20 {
            bus.append(&line_message(&format!("old{i}"), "fin", &"o".repeat(50), old))
                .unwrap();
        }
        let _pre_tail = logical_len_snapshot(&bus.dir).unwrap();
        bus.append(&line_message("tail-id", "fin", "tail", old))
            .unwrap();
        let live = live_path(&bus.dir);
        let old_live = fs::read(&live).unwrap();
        assert!(old_live.len() > 200);
        let tail_msg = line_message("tail-id", "fin", "tail", old);
        let mut tail_line = serde_json::to_string(&tail_msg).unwrap();
        tail_line.push('\n');
        let tail_only = tail_line.as_bytes();
        let new_base = 400u64;
        fs::write(bus.dir.join(LIVE_ROTATE_TMP), tail_only).unwrap();
        fs::write(bus.dir.join(LIVE_BASE_PENDING), new_base.to_string()).unwrap();
        recover_rotation(&bus.dir).unwrap();
        assert_eq!(fs::read(&live).unwrap(), tail_only);
        assert_eq!(read_base(&bus.dir), new_base);
        assert_unread_once(&bus, new_base, &["tail-id"]);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    fn assert_unread_once(bus: &Bus, cursor: u64, expect_ids: &[&str]) {
        let (batch, end) = bus.read_from(cursor);
        let ids: Vec<_> = batch.iter().map(|m| m.id.as_str()).collect();
        for id in expect_ids {
            assert_eq!(ids.iter().filter(|x| **x == *id).count(), 1);
        }
        let (again, _) = bus.read_from(end);
        let again_ids: Vec<_> = again.iter().map(|m| m.id.as_str()).collect();
        for id in expect_ids {
            assert!(!again_ids.contains(id));
        }
    }

    #[test]
    fn rotation_recovery_pending_only() {
        let dir = std::env::temp_dir().join(format!("gitmoire-recov-pend-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(LIVE_BASE_FILE), "50").unwrap();
        fs::write(dir.join(LIVE_BASE_PENDING), "150").unwrap();
        recover_rotation(&dir).unwrap();
        assert_eq!(read_base(&dir), 150);
        assert!(!dir.join(LIVE_BASE_PENDING).exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn bus_lock_blocks_second_handle() {
        let dir = std::env::temp_dir().join(format!("gitmoire-lock-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let (ready_tx, ready_rx) = mpsc::channel();
        let dir2 = dir.clone();
        let holder = thread::spawn(move || {
            let file = open_bus_lock(&dir2).unwrap();
            file.lock_exclusive().unwrap();
            ready_tx.send(()).unwrap();
            thread::sleep(Duration::from_millis(100));
            let _ = file.unlock();
        });
        ready_rx.recv().unwrap();
        let file = open_bus_lock(&dir).unwrap();
        assert!(file.try_lock_exclusive().is_err());
        holder.join().unwrap();
        assert!(file.try_lock_exclusive().is_ok());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn active_from_per_run_file() {
        let lim = LogLimits {
            finished_archive_age_ms: 900_000,
            run_active_ms: 900_000,
            ..tiny_limits()
        };
        let bus = temp_bus("per-run", lim);
        let ts = next_ts();
        bus.append(&Message {
            id: "only-run".into(),
            ts,
            run: "only-run".into(),
            from: "gitmoire".into(),
            to: "boss".into(),
            kind: "start".into(),
            text: String::new(),
            wake: false,
            data: json!({"name": "w"}),
        })
        .unwrap();
        let path = run_log_path(&bus.dir, "only-run");
        let data = fs::read(&path).unwrap();
        let (lines, _) = index_physical_lines(&data, 0);
        let active = active_runs_for_rotation(&bus.dir, &lines, &data, lim);
        assert!(active.contains("only-run"));
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn stale_run_without_done() {
        let lim = LogLimits {
            finished_archive_age_ms: 100,
            run_active_ms: 1,
            ..tiny_limits()
        };
        let ancient = now_ms().saturating_sub(50_000);
        let msgs = vec![Message {
            id: "s".into(),
            ts: ancient,
            run: "r".into(),
            from: "gitmoire".into(),
            to: "boss".into(),
            kind: "start".into(),
            text: String::new(),
            wake: false,
            data: json!({"name": "w"}),
        }];
        assert!(run_finished_messages(&msgs, lim));
        let msgs2 = vec![Message {
            id: "s2".into(),
            ts: now_ms(),
            run: "r".into(),
            from: "gitmoire".into(),
            to: "boss".into(),
            kind: "start".into(),
            text: String::new(),
            wake: false,
            data: json!({"name": "w"}),
        }];
        assert!(!run_finished_messages(&msgs2, lim));
    }

    #[test]
    fn mirror_append_rollback() {
        let bus = temp_bus("mirror", tiny_limits());
        fs::create_dir_all(&bus.dir).unwrap();
        fs::write(bus.dir.join("runs"), b"x").unwrap();
        let msg = line_message("mr", "r", "t", next_ts());
        let mut line = serde_json::to_string(&msg).unwrap();
        line.push('\n');
        let err = append_line(&bus.dir, tiny_limits(), "r", line.as_bytes());
        assert!(err.is_err());
        let len = fs::metadata(live_path(&bus.dir))
            .map(|m| m.len())
            .unwrap_or(0);
        assert_eq!(len, 0);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn migration_interrupted() {
        let bus = temp_bus("mig-int", tiny_limits());
        bus.send("r", "a", "b", "info", "one", false, Value::Null)
            .unwrap();
        bus.send("r", "a", "b", "info", "two", false, Value::Null)
            .unwrap();
        let live_bytes = fs::read(live_path(&bus.dir)).unwrap();
        let first_line_end = live_bytes
            .iter()
            .position(|b| *b == b'\n')
            .map(|p| p + 1)
            .unwrap_or(live_bytes.len());
        let first_line = &live_bytes[..first_line_end];
        let _ = fs::remove_dir_all(bus.dir.join("runs"));
        let path = ensure_run_log(&bus.dir, "r").unwrap();
        fs::write(&path, first_line).unwrap();
        let _ = fs::remove_file(bus.dir.join(MIGRATION_MARKER));
        fs::write(
            bus.dir.join(MIGRATION_PROGRESS),
            serde_json::to_string(&MigrationProgress {
                offset: first_line_end as u64,
            })
            .unwrap(),
        )
        .unwrap();
        migrate_legacy_log(&bus.dir, tiny_limits()).unwrap();
        let msgs = read_run_messages(&bus.dir, "r", tiny_limits());
        assert_eq!(msgs.len(), 2);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn read_from_past_end_returns_logical_end() {
        let bus = temp_bus("past-end", tiny_limits());
        bus.send("r", "a", "b", "info", "x", false, Value::Null)
            .unwrap();
        let end = logical_len_snapshot(&bus.dir).unwrap();
        let (msgs, next) = bus.read_from(end + 100);
        assert!(msgs.is_empty());
        assert_eq!(next, end);
        let (msgs2, next2) = read_from(&bus.dir, tiny_limits(), end + 50);
        assert!(msgs2.is_empty());
        assert_eq!(next2, end);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn active_run_file_keeps_all_finished_trims_info() {
        let lim = LogLimits {
            run_max_bytes: 200,
            run_active_ms: 1_000,
            finished_archive_age_ms: 300_000,
            ..tiny_limits()
        };
        let bus = temp_bus("trim", lim);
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
            from: "w".into(),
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
        let done_path = run_log_path(&bus.dir, "done-run");
        let done_len_before = fs::metadata(&done_path).unwrap().len();
        touch_file_age(&done_path, 5_000);
        let _ = purge_finished_runs(&bus.dir, lim);
        let done_msgs = read_run_file(&done_path);
        let done_len_after = fs::metadata(&done_path).unwrap().len();
        assert!(done_len_after < done_len_before);
        assert!(done_msgs.iter().any(|m| m.kind == "done"));
        assert!(done_msgs.iter().any(|m| m.kind == "plan-decision"));
        assert!(done_msgs.iter().any(|m| m.kind == "start"));
        assert!(!done_msgs.iter().any(|m| m.kind == "info"));
        let active_msgs = read_run_file(&active_path);
        for i in 0..80 {
            assert!(active_msgs.iter().any(|m| m.id == format!("a{i}")));
        }
        assert!(active_msgs.iter().any(|m| m.kind == "start"));
        assert_eq!(fs::metadata(active_path).unwrap().len(), active_len);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn stale_finished_cursor_does_not_block_rotation() {
        let lim = high_live_limits();
        let bus = temp_bus("stale", lim);
        let old = stale_ts();
        for i in 0..40 {
            bus.append(&line_message(&format!("s{i}"), "old", &"q".repeat(55), old))
                .unwrap();
        }
        write_cursor(&bus, "cursor-old__agent.txt", 10);
        bus.send("old", "a", "b", "done", "", false, Value::Null)
            .unwrap();
        let before = fs::metadata(live_path(&bus.dir)).unwrap().len();
        maybe_rotate_live_log(&bus.dir, tiny_limits()).unwrap();
        let after = fs::metadata(live_path(&bus.dir)).unwrap().len();
        assert!(after < before);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn migration_once_after_parallel_start() {
        let bus = temp_bus("mig", tiny_limits());
        bus.send("r", "a", "b", "info", "one", false, Value::Null)
            .unwrap();
        let _ = fs::remove_dir_all(bus.dir.join("runs"));
        let _ = fs::remove_file(bus.dir.join(MIGRATION_MARKER));
        let dir = bus.dir.clone();
        let lim = tiny_limits();
        let a = thread::spawn(move || migrate_legacy_log(&dir, lim));
        let dir2 = bus.dir.clone();
        let b = thread::spawn(move || migrate_legacy_log(&dir2, lim));
        a.join().unwrap().unwrap();
        b.join().unwrap().unwrap();
        let msgs = read_run_file(&run_log_path(&bus.dir, "r"));
        assert_eq!(msgs.len(), 1);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn archive_removes_old_finished_not_active() {
        let lim = LogLimits {
            finished_archive_age_ms: 100,
            run_active_ms: 60_000,
            ..tiny_limits()
        };
        let bus = temp_bus("arc", lim);
        let ancient = stale_ts();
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
        touch_file_age(
            &run_log_path(&bus.dir, "gone"),
            lim.finished_archive_age_ms + 50,
        );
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
        let _ = purge_finished_runs(&bus.dir, lim);
        assert!(!run_log_path(&bus.dir, "gone").exists());
        assert!(run_log_path(&bus.dir, "stay").exists());
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn run_log_path_slug_vs_hash() {
        let dir = PathBuf::from("/tmp/x");
        assert_eq!(
            run_log_path(&dir, "my-run"),
            dir.join("runs").join("my-run").join(LOG_FILE)
        );
        assert_eq!(
            run_log_path(&dir, "My Run"),
            dir
                .join("runs")
                .join(format!("my-run-{:08x}", fnv1a("My Run")))
                .join(LOG_FILE)
        );
    }
}
