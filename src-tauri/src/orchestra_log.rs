use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::orchestra::{slugify, Message, now_ms};

pub const LIVE_LOG_MAX_BYTES: u64 = 4 * 1024 * 1024;
pub const RUN_LOG_MAX_BYTES: u64 = 1024 * 1024;
pub const RUN_ACTIVE_MS: u64 = 60 * 60 * 1000;
pub const FINISHED_ARCHIVE_AGE_MS: u64 = 30 * 24 * 60 * 60 * 1000;
const MIGRATION_MARKER: &str = "migration-v1.done";
const MIGRATION_PROGRESS: &str = "migration-v1.progress";
const LOG_FILE: &str = "messages.jsonl";
const APP_CURSOR_FILE: &str = "app.cursor";
const VISIBLE_EDGE: u64 = 16;

#[derive(Debug, Clone, Serialize, Deserialize)]
struct MigrationProgress {
    offset: u64,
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

pub fn mirror_append(bus_dir: &Path, run: &str, line: &[u8]) -> Result<(), String> {
    let path = ensure_run_log(bus_dir, run)?;
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    file.write_all(line).map_err(|e| e.to_string())?;
    if let Ok(meta) = file.metadata() {
        if meta.len() > RUN_LOG_MAX_BYTES {
            trim_run_log(&path)?;
        }
    }
    Ok(())
}

fn trim_run_log(path: &Path) -> Result<(), String> {
    let data = fs::read(path).map_err(|e| e.to_string())?;
    if data.len() as u64 <= RUN_LOG_MAX_BYTES {
        return Ok(());
    }
    let target = (RUN_LOG_MAX_BYTES * 3) / 4;
    let start = data.len().saturating_sub(target as usize);
    let start = data[start..]
        .iter()
        .position(|b| *b == b'\n')
        .map(|p| start + p + 1)
        .unwrap_or(start);
    let tail = &data[start..];
    let tmp = path.with_extension("jsonl.trim");
    fs::write(&tmp, tail).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())?;
    Ok(())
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

pub fn migrate_legacy_log(bus_dir: &Path) -> Result<(), String> {
    if bus_dir.join(MIGRATION_MARKER).exists() {
        return Ok(());
    }
    let live = bus_dir.join(LOG_FILE);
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
    file.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    file.read_to_end(&mut buf).map_err(|e| e.to_string())?;
    let mut consumed = 0usize;
    while let Some(pos) = buf[consumed..].iter().position(|b| *b == b'\n') {
        let line = &buf[consumed..consumed + pos + 1];
        consumed += pos + 1;
        if let Ok(message) =
            serde_json::from_slice::<Message>(&line[..line.len().saturating_sub(1)])
        {
            let path = ensure_run_log(bus_dir, &message.run)?;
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

fn read_offset(dir: &Path, file: &str) -> u64 {
    fs::read_to_string(dir.join(file))
        .ok()
        .and_then(|s| s.trim().parse().ok())
        .unwrap_or(0)
}

fn write_offset(dir: &Path, file: &str, offset: u64) {
    let _ = fs::create_dir_all(dir);
    let _ = fs::write(dir.join(file), offset.to_string());
}

pub fn all_persisted_cursors(bus_dir: &Path) -> u64 {
    let mut min = read_offset(bus_dir, APP_CURSOR_FILE);
    if let Ok(entries) = fs::read_dir(bus_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if name.starts_with("cursor-") && name.ends_with(".txt") {
                let off = read_offset(bus_dir, name.as_ref());
                min = min.min(off);
            }
        }
    }
    min
}

struct IndexedLine {
    start: u64,
    end: u64,
    run: String,
    ts: u64,
}

fn index_live_log(data: &[u8]) -> (Vec<IndexedLine>, u64) {
    let mut lines = Vec::new();
    let mut start = 0u64;
    let mut offset = 0usize;
    while let Some(pos) = data[offset..].iter().position(|b| *b == b'\n') {
        let line = &data[offset..offset + pos];
        offset += pos + 1;
        let end = offset as u64;
        if let Ok(message) = serde_json::from_slice::<Message>(line) {
            lines.push(IndexedLine {
                start,
                end,
                run: message.run,
                ts: message.ts,
            });
        }
        start = end;
    }
    (lines, start)
}

fn run_finished(messages: &[Message]) -> bool {
    if messages.is_empty() {
        return true;
    }
    let last_ts = messages.iter().map(|m| m.ts).max().unwrap_or(0);
    if now_ms().saturating_sub(last_ts) < RUN_ACTIVE_MS {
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

fn runs_activity(lines: &[IndexedLine], data: &[u8]) -> HashMap<String, bool> {
    let mut by_run: HashMap<String, Vec<Message>> = HashMap::new();
    for line in lines {
        let slice = &data[line.start as usize..line.end as usize - 1];
        if let Ok(message) = serde_json::from_slice::<Message>(slice) {
            by_run.entry(line.run.clone()).or_default().push(message);
        }
    }
    by_run
        .into_iter()
        .map(|(run, msgs)| (run, run_finished(&msgs)))
        .collect()
}

pub fn maybe_rotate_live_log(bus_dir: &Path) -> Result<(), String> {
    let path = bus_dir.join(LOG_FILE);
    let meta = match fs::metadata(&path) {
        Ok(m) => m,
        Err(_) => return Ok(()),
    };
    if meta.len() <= LIVE_LOG_MAX_BYTES {
        return Ok(());
    }
    let data = fs::read(&path).map_err(|e| e.to_string())?;
    let (lines, partial_start) = index_live_log(&data);
    if lines.is_empty() && partial_start == 0 {
        return Ok(());
    }
    let min_cursor = all_persisted_cursors(bus_dir);
    let finished = runs_activity(&lines, &data);
    let mut keep = Vec::new();
    for line in &lines {
        let is_finished = finished.get(&line.run).copied().unwrap_or(false);
        let after_cursor = line.end > min_cursor.saturating_sub(VISIBLE_EDGE);
        if !is_finished || after_cursor {
            keep.push((line.start, line.end));
        }
    }
    let mut ranges: Vec<(u64, u64)> = keep;
    if partial_start < data.len() as u64 {
        ranges.push((partial_start, data.len() as u64));
    }
    if ranges.is_empty() {
        return Ok(());
    }
    ranges.sort_by_key(|r| r.0);
    let mut merged: Vec<(u64, u64)> = Vec::new();
    for (start, end) in ranges {
        if let Some(last) = merged.last_mut() {
            if start <= last.1 {
                last.1 = last.1.max(end);
                continue;
            }
        }
        merged.push((start, end));
    }
    let mut out = Vec::new();
    for (start, end) in merged {
        let s = start as usize;
        let e = end as usize;
        if e > s && e <= data.len() {
            out.extend_from_slice(&data[s..e]);
        }
    }
    if out.len() == data.len() {
        return Ok(());
    }
    let tmp = path.with_extension("jsonl.rotate");
    fs::write(&tmp, &out).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    let new_len = out.len() as u64;
    adjust_cursors_after_rotation(bus_dir, new_len)?;
    Ok(())
}

fn adjust_cursors_after_rotation(bus_dir: &Path, new_len: u64) -> Result<(), String> {
    let adjust = |offset: u64| -> u64 {
        if offset > new_len {
            new_len
        } else {
            offset
        }
    };
    let app = adjust(read_offset(bus_dir, APP_CURSOR_FILE));
    write_offset(bus_dir, APP_CURSOR_FILE, app);
    if let Ok(entries) = fs::read_dir(bus_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if name.starts_with("cursor-") && name.ends_with(".txt") {
                let off = adjust(read_offset(bus_dir, name.as_ref()));
                write_offset(bus_dir, name.as_ref(), off);
            }
        }
    }
    Ok(())
}

pub fn read_from_adjusted_offset(len: u64, offset: u64) -> u64 {
    if offset > len { len } else { offset }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicU64, Ordering};

    use super::*;
    use crate::orchestra::{Bus, Message};
    use serde_json::{json, Value};

    static TS: AtomicU64 = AtomicU64::new(1_700_000_000_000);

    fn next_ts() -> u64 {
        TS.fetch_add(60_000, Ordering::SeqCst)
    }

    fn temp_bus(name: &str) -> Bus {
        let dir = std::env::temp_dir().join(format!("gitmoire-log-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        Bus::new(dir)
    }

    fn append_with_ts(bus: &Bus, message: Message) {
        bus.append(&message).unwrap();
    }

    fn finished_run_messages(run: &str, ts: u64) -> Vec<Message> {
        vec![
            Message {
                id: format!("{run}-start"),
                ts,
                run: run.into(),
                from: "gitmoire".into(),
                to: "boss".into(),
                kind: "start".into(),
                text: String::new(),
                wake: false,
                data: json!({"name": "worker"}),
            },
            Message {
                id: format!("{run}-done"),
                ts,
                run: run.into(),
                from: "worker".into(),
                to: "boss".into(),
                kind: "done".into(),
                text: String::new(),
                wake: false,
                data: Value::Null,
            },
        ]
    }

    #[test]
    fn rotation_keeps_active_run_lines() {
        let bus = temp_bus("active");
        bus.send("active-run", "gitmoire", "boss", "start", "", false, json!({"name": "worker"}))
            .unwrap();
        let old_ts = now_ms().saturating_sub(RUN_ACTIVE_MS + 60_000);
        let filler = "x".repeat(512);
        for i in 0..9000 {
            append_with_ts(
                &bus,
                Message {
                    id: format!("old-{i}"),
                    ts: old_ts,
                    run: "old-finished".into(),
                    from: "a".into(),
                    to: "b".into(),
                    kind: "info".into(),
                    text: filler.clone(),
                    wake: false,
                    data: Value::Null,
                },
            );
        }
        for m in finished_run_messages("old-finished", old_ts) {
            append_with_ts(&bus, m);
        }
        let live = bus.dir.join(LOG_FILE);
        let before = fs::metadata(&live).unwrap().len();
        assert!(before > LIVE_LOG_MAX_BYTES);
        maybe_rotate_live_log(&bus.dir).unwrap();
        let active_path = run_log_path(&bus.dir, "active-run");
        let active_msgs = read_run_file(&active_path);
        assert!(!active_msgs.is_empty());
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn finished_run_log_capped() {
        let bus = temp_bus("cap");
        let big = "z".repeat(2000);
        for _ in 0..600 {
            bus.send("cap-run", "a", "b", "info", &big, false, Value::Null)
                .unwrap();
        }
        let path = run_log_path(&bus.dir, "cap-run");
        assert!(fs::metadata(&path).unwrap().len() <= RUN_LOG_MAX_BYTES);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn offset_past_end_does_not_restart_at_zero() {
        assert_eq!(read_from_adjusted_offset(100, 150), 100);
        let (_, _next) = {
            let bus = temp_bus("offset");
            bus.send("r", "a", "b", "info", "one", false, Value::Null)
                .unwrap();
            let (msgs, off) = bus.read_from(0);
            assert_eq!(msgs.len(), 1);
            bus.read_from(off)
        };
        let bus = temp_bus("offset2");
        bus.send("r", "a", "b", "info", "one", false, Value::Null)
            .unwrap();
        let len = fs::metadata(bus.log_path()).unwrap().len();
        let (again, _) = bus.read_from(len + 50);
        assert!(again.is_empty());
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn migration_splits_runs_and_is_resumable() {
        let bus = temp_bus("migrate");
        bus.send("run-a", "a", "b", "info", "a", false, Value::Null)
            .unwrap();
        bus.send("run-b", "a", "b", "info", "b", false, Value::Null)
            .unwrap();
        let _ = fs::remove_dir_all(bus.dir.join("runs"));
        let _ = fs::remove_file(bus.dir.join(MIGRATION_MARKER));
        migrate_legacy_log(&bus.dir).unwrap();
        assert!(run_log_path(&bus.dir, "run-a").exists());
        migrate_legacy_log(&bus.dir).unwrap();
        let a = read_run_file(&run_log_path(&bus.dir, "run-a"));
        assert_eq!(a.len(), 1);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn read_run_skips_other_runs_data() {
        let bus = temp_bus("readrun");
        for i in 0..2000 {
            bus.send("mine", "a", "b", "info", &format!("m{i}"), false, Value::Null)
                .unwrap();
            bus.send("other", "a", "b", "info", &format!("o{i}"), false, Value::Null)
                .unwrap();
        }
        let mine = bus.read_run("mine");
        assert!(mine.iter().all(|m| m.run == "mine"));
        assert_eq!(mine.len(), 2000);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn concurrent_append_during_rotation() {
        use std::sync::Arc;
        use std::thread;
        let bus = Arc::new(temp_bus("concurrent"));
        let dir = bus.dir.clone();
        bus.send("live", "gitmoire", "boss", "start", "", false, json!({"name": "worker"}))
            .unwrap();
        let bus2 = bus.clone();
        let writer = thread::spawn(move || {
            for i in 0..200 {
                let _ = bus2.send("live", "w", "b", "info", &format!("w{i}"), false, Value::Null);
            }
        });
        for i in 0..200 {
            let _ = maybe_rotate_live_log(&dir);
            let _ = bus.send("live", "m", "b", "info", &format!("m{i}"), false, Value::Null);
        }
        writer.join().unwrap();
        let msgs = bus.read_run("live");
        assert!(msgs.len() >= 200);
        let _ = fs::remove_dir_all(&bus.dir);
    }
}
