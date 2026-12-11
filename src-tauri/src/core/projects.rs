use std::path::{Path, PathBuf};

use base64::Engine;

use crate::error::{AppError, AppResult};

use super::types::{
    DiscoveredRepo, InstalledHerdrLayout, ProjectDirectory, ProjectsState, RepoLogo,
};

const MAX_VISITED_DIRECTORIES: usize = 20_000;
const MAX_DISCOVERED_REPOS: usize = 2_000;
const MAX_LOGO_BYTES: u64 = 2 * 1024 * 1024;

fn store_path(base: &Path) -> PathBuf {
    base.join("projects.json")
}

fn load(base: &Path) -> AppResult<ProjectsState> {
    let path = store_path(base);
    if !path.exists() {
        return Ok(ProjectsState::default());
    }
    let raw = std::fs::read_to_string(path)?;
    match serde_json::from_str(&raw) {
        Ok(state) => Ok(state),
        Err(error) => {
            super::store_file::preserve_corrupt(&store_path(base), &error);
            Ok(ProjectsState::default())
        }
    }
}

fn save(base: &Path, state: &ProjectsState) -> AppResult<()> {
    let json =
        serde_json::to_string_pretty(state).map_err(|error| AppError::other(error.to_string()))?;
    super::store_file::write_atomic(&store_path(base), json.as_bytes())?;
    Ok(())
}

fn base64_decoded_len(payload: &str) -> u64 {
    let data = payload.trim_end().trim_end_matches('=').len() as u64;
    data / 4 * 3
        + match data % 4 {
            2 => 1,
            3 => 2,
            _ => 0,
        }
}

fn validate_logo(data_url: &str) -> AppResult<()> {
    let (header, payload) = data_url
        .split_once(',')
        .ok_or_else(|| AppError::other("a logo must be a data:image URL"))?;
    if !header.starts_with("data:image/") {
        return Err(AppError::other("a logo must be a data:image URL"));
    }
    let decoded = if header.ends_with(";base64") {
        base64_decoded_len(payload)
    } else {
        payload.len() as u64
    };
    if decoded > MAX_LOGO_BYTES {
        return Err(AppError::other("image is larger than 2 MB"));
    }
    Ok(())
}

pub fn list(base: &Path) -> AppResult<ProjectsState> {
    load(base)
}

pub fn add_directory(base: &Path, path: &str) -> AppResult<ProjectsState> {
    let full = std::fs::canonicalize(path)?;
    if !full.is_dir() {
        return Err(AppError::other(format!("{path} is not a directory")));
    }
    let id = full.to_string_lossy().to_string();
    let mut state = load(base)?;
    state.directories.retain(|directory| directory.id != id);
    state.directories.push(ProjectDirectory {
        name: super::repo::repo_name(&id),
        id: id.clone(),
        path: id,
    });
    save(base, &state)?;
    Ok(state)
}

pub fn remove_directory(base: &Path, id: &str) -> AppResult<ProjectsState> {
    let mut state = load(base)?;
    state.directories.retain(|directory| directory.id != id);
    save(base, &state)?;
    Ok(state)
}

pub fn set_logo(
    base: &Path,
    repo_path: &str,
    data_url: &str,
    source: &str,
    source_path: &str,
) -> AppResult<ProjectsState> {
    validate_logo(data_url)?;
    let mut state = load(base)?;
    state.logos.retain(|logo| logo.repo_path != repo_path);
    state.logos.push(RepoLogo {
        repo_path: repo_path.to_string(),
        data_url: data_url.to_string(),
        source: source.to_string(),
        source_path: source_path.to_string(),
    });
    save(base, &state)?;
    Ok(state)
}

pub fn clear_logo(base: &Path, repo_path: &str) -> AppResult<ProjectsState> {
    let mut state = load(base)?;
    state.logos.retain(|logo| logo.repo_path != repo_path);
    save(base, &state)?;
    Ok(state)
}

fn push_repo(out: &mut Vec<DiscoveredRepo>, path: &Path, directory_id: &str, directory_path: &str) {
    let path = path.to_string_lossy().to_string();
    out.push(DiscoveredRepo {
        name: super::repo::repo_name(&path),
        path,
        directory_id: directory_id.to_string(),
        directory_path: directory_path.to_string(),
    });
}

fn collect_repos(root: &Path, directory_id: &str, directory_path: &str) -> Vec<DiscoveredRepo> {
    let mut out: Vec<DiscoveredRepo> = Vec::new();
    if root.join(".git").exists() {
        push_repo(&mut out, root, directory_id, directory_path);
        return out;
    }

    let mut stack = vec![root.to_path_buf()];
    let mut visited = 0usize;
    while let Some(dir) = stack.pop() {
        visited += 1;
        if visited > MAX_VISITED_DIRECTORIES {
            break;
        }
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if !matches!(entry.file_type(), Ok(file_type) if file_type.is_dir()) {
                continue;
            }
            if entry.file_name().to_string_lossy().starts_with('.') {
                continue;
            }
            let child = entry.path();
            if child.join(".git").exists() {
                push_repo(&mut out, &child, directory_id, directory_path);
                if out.len() >= MAX_DISCOVERED_REPOS {
                    out.sort_by(|a, b| a.path.cmp(&b.path));
                    return out;
                }
            } else {
                stack.push(child);
            }
        }
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    out
}

pub fn find_git_repos(
    root: &str,
    directory_id: &str,
    directory_path: &str,
) -> AppResult<Vec<DiscoveredRepo>> {
    let path = Path::new(root);
    if !path.is_dir() {
        return Ok(Vec::new());
    }
    Ok(collect_repos(path, directory_id, directory_path))
}

pub fn scan(base: &Path) -> AppResult<Vec<DiscoveredRepo>> {
    let state = load(base)?;
    let mut out: Vec<DiscoveredRepo> = Vec::new();
    for directory in &state.directories {
        let root = Path::new(&directory.path);
        if !root.is_dir() {
            continue;
        }
        out.extend(collect_repos(root, &directory.id, &directory.path));
    }
    Ok(out)
}

pub fn register_herdr_layout(
    base: &Path,
    entry: &InstalledHerdrLayout,
) -> AppResult<ProjectsState> {
    let mut state = load(base)?;
    let key = normalize_repo_key(&entry.clone_path);
    state
        .herdr_layouts
        .retain(|layout| normalize_repo_key(&layout.clone_path) != key);
    state.herdr_layouts.push(entry.clone());
    save(base, &state)?;
    Ok(state)
}

pub fn unregister_herdr_layout(
    base: &Path,
    clone_path: &str,
) -> AppResult<Option<InstalledHerdrLayout>> {
    let mut state = load(base)?;
    let key = normalize_repo_key(clone_path);
    let index = state
        .herdr_layouts
        .iter()
        .position(|layout| normalize_repo_key(&layout.clone_path) == key);
    let Some(index) = index else {
        return Ok(None);
    };
    let removed = state.herdr_layouts.remove(index);
    save(base, &state)?;
    Ok(Some(removed))
}

pub fn herdr_layout_for_clone(
    base: &Path,
    clone_path: &str,
) -> AppResult<Option<InstalledHerdrLayout>> {
    let state = load(base)?;
    let key = normalize_repo_key(clone_path);
    Ok(state
        .herdr_layouts
        .into_iter()
        .find(|layout| normalize_repo_key(&layout.clone_path) == key))
}

pub(crate) fn normalize_repo_key(path: &str) -> String {
    path.trim_start_matches(r"\\?\")
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_lowercase()
}

pub fn repo_images(path: &str) -> AppResult<Vec<String>> {
    let files = super::repo::list_worktree_files(path, false)?;
    Ok(files
        .into_iter()
        .filter(|file| super::diff::is_image_path(file))
        .collect())
}

fn image_mime(path: &str) -> &'static str {
    match path.rsplit('.').next().map(str::to_lowercase).as_deref() {
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("bmp") => "image/bmp",
        Some("ico") => "image/x-icon",
        Some("svg") => "image/svg+xml",
        Some("avif") => "image/avif",
        _ => "application/octet-stream",
    }
}

pub fn image_data_url(path: &str, repo_path: Option<&str>) -> AppResult<String> {
    if !super::diff::is_image_path(path) {
        return Err(AppError::other(format!("unsupported image type: {path}")));
    }
    let full = match repo_path {
        Some(repo) => {
            let workdir = std::fs::canonicalize(
                super::repo::open(repo)?
                    .workdir()
                    .map(Path::to_path_buf)
                    .ok_or_else(|| AppError::other("repository has no working directory"))?,
            )?;
            let candidate = std::fs::canonicalize(workdir.join(path))
                .map_err(|_| AppError::other(format!("{path} is outside the repository")))?;
            if !candidate.starts_with(&workdir) {
                return Err(AppError::other(format!("{path} is outside the repository")));
            }
            candidate
        }
        None => PathBuf::from(path),
    };
    let meta = std::fs::metadata(&full)?;
    if meta.len() > MAX_LOGO_BYTES {
        return Err(AppError::other("image is larger than 2 MB"));
    }
    let bytes = std::fs::read(&full)?;
    Ok(format!(
        "data:{};base64,{}",
        image_mime(path),
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}
