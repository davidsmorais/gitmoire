use std::io::Write;
use std::path::{Path, PathBuf};

pub fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let tmp = sibling(path, "tmp");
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
        assert!(!dir.join("state.json.tmp").exists());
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
