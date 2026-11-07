use std::path::Path;

use crate::error::{AppError, AppResult};

pub fn append(path: &str, pattern: &str) -> AppResult<bool> {
    let pattern = pattern.trim();
    if pattern.is_empty() || pattern.contains('\n') || pattern.contains('\r') {
        return Err(AppError::other("invalid ignore pattern"));
    }
    let repo = super::repo::open(path)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("bare repository"))?;
    let target = workdir.join(".gitignore");
    let existing = match std::fs::read_to_string(&target) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e.into()),
    };
    if existing.lines().any(|line| line.trim() == pattern) {
        return Ok(false);
    }
    let mut next = existing;
    if !next.is_empty() && !next.ends_with('\n') {
        next.push('\n');
    }
    next.push_str(pattern);
    next.push('\n');
    let temp = workdir.join(".gitignore.gitmoire-tmp");
    std::fs::write(&temp, next)?;
    std::fs::rename(&temp, &target)?;
    Ok(true)
}

pub fn tracked_paths(path: &str, files: &[String]) -> AppResult<Vec<String>> {
    let repo = super::repo::open(path)?;
    let index = repo.index()?;
    let mut tracked = Vec::new();
    for file in files {
        let trimmed = file.trim_end_matches('/');
        let hit = index.get_path(Path::new(trimmed), 0).is_some()
            || index
                .iter()
                .any(|entry| entry.path.starts_with(format!("{trimmed}/").as_bytes()));
        if hit {
            tracked.push(file.clone());
        }
    }
    Ok(tracked)
}

pub fn untrack(path: &str, files: &[String]) -> AppResult<u32> {
    let repo = super::repo::open(path)?;
    let mut index = repo.index()?;
    let mut removed = 0u32;
    for file in files {
        let trimmed = file.trim_end_matches('/');
        let prefix = format!("{trimmed}/");
        let doomed: Vec<String> = index
            .iter()
            .filter_map(|entry| String::from_utf8(entry.path.clone()).ok())
            .filter(|p| p == trimmed || p.starts_with(&prefix))
            .collect();
        for entry in doomed {
            index.remove_path(Path::new(&entry))?;
            removed += 1;
        }
    }
    index.write()?;
    Ok(removed)
}
