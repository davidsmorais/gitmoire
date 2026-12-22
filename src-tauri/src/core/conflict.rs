use std::path::Path;

use base64::Engine;
use git2::Repository;

use crate::error::{AppError, AppResult};

use super::diff;
use super::types::ConflictFile;

const MAX_IMAGE_BYTES: usize = 10 * 1024 * 1024;
const MAX_BASE_TEXT_BYTES: usize = 512_000;

pub fn list(path: &str) -> AppResult<Vec<String>> {
    let repo = super::repo::open(path)?;
    let index = repo.index()?;
    let mut paths = Vec::new();
    for conflict in index.conflicts()? {
        let conflict = conflict?;
        let entry = conflict.our.or(conflict.their).or(conflict.ancestor);
        if let Some(entry) = entry {
            paths.push(String::from_utf8_lossy(&entry.path).to_string());
        }
    }
    paths.dedup();
    Ok(paths)
}

fn entry_path(entry: &git2::IndexEntry) -> String {
    String::from_utf8_lossy(&entry.path).to_string()
}

fn blob_base64(repo: &Repository, oid: git2::Oid) -> Option<String> {
    if oid.is_zero() {
        return None;
    }
    let blob = repo.find_blob(oid).ok()?;
    if blob.content().len() > MAX_IMAGE_BYTES {
        return None;
    }
    Some(base64::engine::general_purpose::STANDARD.encode(blob.content()))
}

fn file_base64(path: &Path) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    if meta.len() > MAX_IMAGE_BYTES as u64 {
        return None;
    }
    std::fs::read(path)
        .ok()
        .map(|bytes| base64::engine::general_purpose::STANDARD.encode(bytes))
}

fn blob_text(repo: &Repository, oid: git2::Oid) -> Option<String> {
    if oid.is_zero() {
        return None;
    }
    let blob = repo.find_blob(oid).ok()?;
    if blob.is_binary() || blob.content().len() > MAX_BASE_TEXT_BYTES {
        return None;
    }
    String::from_utf8(blob.content().to_vec()).ok()
}

fn index_base_for_file(repo: &Repository, file: &str) -> (Option<String>, bool) {
    let Ok(index) = repo.index() else {
        return (None, false);
    };
    let Ok(conflicts) = index.conflicts() else {
        return (None, false);
    };
    for conflict in conflicts {
        let Ok(conflict) = conflict else {
            continue;
        };
        let marker = conflict
            .our
            .as_ref()
            .or(conflict.their.as_ref())
            .or(conflict.ancestor.as_ref());
        let Some(marker) = marker else {
            continue;
        };
        if entry_path(marker) != file {
            continue;
        }
        let Some(ancestor) = conflict.ancestor else {
            return (None, false);
        };
        if repo.find_blob(ancestor.id).ok().is_some_and(|b| b.is_binary()) {
            return (None, true);
        }
        return (blob_text(repo, ancestor.id), false);
    }
    (None, false)
}

fn read_image_conflict(repo: &Repository, file: &str) -> AppResult<ConflictFile> {
    let index = repo.index()?;
    let mut current_image = None;
    let mut incoming_image = None;
    let mut base_image = None;
    let mut found = false;
    for conflict in index.conflicts()? {
        let conflict = conflict?;
        let marker = conflict
            .our
            .as_ref()
            .or(conflict.their.as_ref())
            .or(conflict.ancestor.as_ref());
        let Some(marker) = marker else {
            continue;
        };
        if entry_path(marker) != file {
            continue;
        }
        found = true;
        if let Some(entry) = conflict.our {
            current_image = blob_base64(repo, entry.id);
        }
        if let Some(entry) = conflict.their {
            incoming_image = blob_base64(repo, entry.id);
        }
        if let Some(entry) = conflict.ancestor {
            base_image = blob_base64(repo, entry.id);
        }
        break;
    }
    if !found {
        if let Some(workdir) = repo.workdir() {
            current_image = file_base64(&workdir.join(file));
        }
    }
    if current_image.is_none() && incoming_image.is_none() {
        return Err(AppError::other(
            "could not load image versions for conflict",
        ));
    }
    let base_unavailable =
        base_image.is_none() && current_image.is_some() && incoming_image.is_some();
    Ok(ConflictFile {
        path: file.to_string(),
        content: String::new(),
        has_markers: false,
        is_image: true,
        current_image,
        incoming_image,
        base_image,
        base_content: None,
        base_unavailable,
    })
}

pub fn read(path: &str, file: &str) -> AppResult<ConflictFile> {
    let repo = super::repo::open(path)?;
    if diff::is_image_path(file) {
        return read_image_conflict(&repo, file);
    }
    let (base_content, base_unavailable) = index_base_for_file(&repo, file);
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("bare repository"))?;
    let work_path = workdir.join(file);
    let content = if work_path.metadata().map(|m| m.len()).unwrap_or(0) > MAX_BASE_TEXT_BYTES as u64 {
        String::new()
    } else {
        std::fs::read_to_string(&work_path).unwrap_or_default()
    };
    let has_markers = content.contains("<<<<<<<");
    let oversized = content.is_empty() && work_path.exists();
    Ok(ConflictFile {
        path: file.to_string(),
        content,
        has_markers,
        is_image: false,
        current_image: None,
        incoming_image: None,
        base_image: None,
        base_content,
        base_unavailable: base_unavailable || oversized,
    })
}

pub fn resolve(path: &str, file: &str, content: &str) -> AppResult<()> {
    resolve_bytes(path, file, content.as_bytes())
}

pub fn resolve_bytes(path: &str, file: &str, bytes: &[u8]) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("bare repository"))?;
    std::fs::write(workdir.join(file), bytes)?;

    let mut index = repo.index()?;
    index.remove_path(Path::new(file)).ok();
    index.add_path(Path::new(file))?;
    index.write()?;
    Ok(())
}
