use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

pub fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp = sibling(path, &format!("{}.{seq}.tmp", std::process::id()));
    {
        let mut file = std::fs::File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
    }
    std::fs::rename(&tmp, path).inspect_err(|_| {
        let _ = std::fs::remove_file(&tmp);
    })
}

pub fn preserve_corrupt(path: &Path, error: &dyn std::fmt::Display) {
    let backup = sibling(path, "bak");
    match std::fs::copy(path, &backup) {
        Ok(_) => eprintln!(
            "[store] {} is unreadable ({error}); kept a copy at {}",
            path.display(),
            backup.display()
        ),
        Err(copy_error) => eprintln!(
            "[store] {} is unreadable ({error}) and could not be backed up: {copy_error}",
            path.display()
        ),
    }
}

fn sibling(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(".");
    name.push(suffix);
    path.with_file_name(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn concurrent_writes_always_leave_one_complete_payload() {
        let dir = temp_dir("concurrent");
        let file = dir.join("state.json");
        let payloads: Vec<String> = (0..8)
            .map(|i| format!("[{}]", i.to_string().repeat(200_000)))
            .collect();
        std::thread::scope(|scope| {
            for payload in &payloads {
                let file = &file;
                scope.spawn(move || {
                    for _ in 0..5 {
                        write_atomic(file, payload.as_bytes()).unwrap();
                    }
                });
            }
        });
        let written = std::fs::read_to_string(&file).unwrap();
        assert!(payloads.contains(&written));
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("gitmoire-store-file-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn write_atomic_replaces_content_and_leaves_no_temp_file() {
        let dir = temp_dir("write");
        let file = dir.join("state.json");
        write_atomic(&file, b"[1]").unwrap();
        write_atomic(&file, b"[2]").unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "[2]");
        let names: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(names, vec![std::ffi::OsString::from("state.json")]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn preserve_corrupt_keeps_a_backup_copy() {
        let dir = temp_dir("corrupt");
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("state.json");
        std::fs::write(&file, b"{not json").unwrap();
        preserve_corrupt(&file, &"bad json");
        assert_eq!(
            std::fs::read_to_string(dir.join("state.json.bak")).unwrap(),
            "{not json"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}
