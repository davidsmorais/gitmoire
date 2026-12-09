use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::Manager;

use crate::core::types::RecentRepository;
use crate::error::{AppError, AppResult};

const RECENT_LIMIT: usize = 30;

fn store_path(app: &tauri::AppHandle) -> AppResult<PathBuf> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| AppError::other(e.to_string()))?;
    std::fs::create_dir_all(&dir)?;
    Ok(dir.join("recent-repositories.json"))
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn same_repo(a: &str, b: &str) -> bool {
    normalize_path(a) == normalize_path(b)
}

fn normalize_path(path: &str) -> String {
    path.trim_start_matches(r"\\?\")
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_lowercase()
}

fn write_list(app: &tauri::AppHandle, list: &[RecentRepository]) -> AppResult<()> {
    let path = store_path(app)?;
    let json = serde_json::to_string_pretty(list).map_err(|e| AppError::other(e.to_string()))?;
    crate::core::store_file::write_atomic(&path, json.as_bytes())?;
    Ok(())
}

pub fn recent_list(app: &tauri::AppHandle) -> AppResult<Vec<RecentRepository>> {
    let path = store_path(app)?;
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = std::fs::read_to_string(&path)?;
    match serde_json::from_str(&raw) {
        Ok(list) => Ok(list),
        Err(error) => {
            crate::core::store_file::preserve_corrupt(&path, &error);
            Ok(Vec::new())
        }
    }
}

pub fn recent_add(app: &tauri::AppHandle, repo_path: &str) -> AppResult<Vec<RecentRepository>> {
    let mut list = recent_list(app)?;
    let previous = list.iter().find(|r| same_repo(&r.path, repo_path)).cloned();
    list.retain(|r| !same_repo(&r.path, repo_path));
    list.insert(
        0,
        RecentRepository {
            path: repo_path.to_string(),
            name: crate::core::repo::repo_name(repo_path),
            last_opened_at: now_secs(),
            open_count: previous.as_ref().map(|r| r.open_count).unwrap_or(0) + 1,
            terminal_count: previous.map(|r| r.terminal_count).unwrap_or(0),
        },
    );
    list.truncate(RECENT_LIMIT);
    write_list(app, &list)?;
    Ok(list)
}

pub fn recent_note_terminal(
    app: &tauri::AppHandle,
    repo_path: &str,
) -> AppResult<Vec<RecentRepository>> {
    let mut list = recent_list(app)?;
    if let Some(entry) = list.iter_mut().find(|r| same_repo(&r.path, repo_path)) {
        entry.terminal_count += 1;
    } else {
        list.insert(
            0,
            RecentRepository {
                path: repo_path.to_string(),
                name: crate::core::repo::repo_name(repo_path),
                last_opened_at: now_secs(),
                open_count: 0,
                terminal_count: 1,
            },
        );
        list.truncate(RECENT_LIMIT);
    }
    write_list(app, &list)?;
    Ok(list)
}

pub fn recent_remove(app: &tauri::AppHandle, repo_path: &str) -> AppResult<Vec<RecentRepository>> {
    let mut list = recent_list(app)?;
    list.retain(|r| !same_repo(&r.path, repo_path));
    write_list(app, &list)?;
    Ok(list)
}
