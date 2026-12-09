use std::fs;
use std::io::Write;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use base64::Engine;

use crate::core::repo;
use crate::error::{AppError, AppResult};

const MAX_IMAGE_BYTES: usize = 20 * 1024 * 1024;
const EXCLUDE_LINE: &str = "/.gitmoire/";

fn ensure_excluded(common_dir: &Path) -> AppResult<()> {
    let info = common_dir.join("info");
    fs::create_dir_all(&info)?;
    let exclude = info.join("exclude");
    let existing = fs::read_to_string(&exclude).unwrap_or_default();
    if existing.lines().any(|line| line.trim() == EXCLUDE_LINE) {
        return Ok(());
    }
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&exclude)?;
    if !existing.is_empty() && !existing.ends_with('\n') {
        file.write_all(b"\n")?;
    }
    file.write_all(format!("{EXCLUDE_LINE}\n").as_bytes())?;
    Ok(())
}

#[tauri::command]
pub fn paste_image_save(repo_path: String, data_base64: String) -> AppResult<String> {
    let repository = repo::open(&repo_path)?;
    let workdir = repository
        .workdir()
        .ok_or_else(|| AppError::other("repository has no working directory"))?
        .to_path_buf();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_base64.trim())
        .map_err(|e| AppError::other(format!("invalid image data: {e}")))?;
    if bytes.is_empty() {
        return Err(AppError::other("empty image"));
    }
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err(AppError::other("image is larger than 20 MB"));
    }
    ensure_excluded(repository.commondir())?;
    let dir = workdir.join(".gitmoire").join("paste");
    fs::create_dir_all(&dir)?;
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let path = dir.join(format!("paste-{stamp}.png"));
    fs::write(&path, &bytes)?;
    Ok(path.to_string_lossy().into_owned())
}
