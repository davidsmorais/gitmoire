use std::path::Path;
use std::time::Duration;

use git2::{AttrCheckFlags, Repository};
use serde::Serialize;

use crate::error::{AppError, AppResult};

use super::patch::{run_git, run_git_within};

const POINTER_PREFIX: &[u8] = b"version https://git-lfs.github.com/spec/v1";
const POINTER_MAX_BYTES: usize = 1024;
const MAX_SCANNED_DIRS: usize = 5000;
const MAX_ATTRIBUTE_FILES: usize = 200;
const SKIPPED_DIRS: [&str; 3] = [".git", "node_modules", "target"];
const SMUDGE_TIMEOUT: Duration = Duration::from_secs(30);
const REPORTED_PATHS: usize = 3;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LfsSnapshot {
    pub detected: bool,
    pub available: bool,
    pub version: Option<String>,
    pub paths: Vec<String>,
}

fn workdir_of(repo: &Repository) -> AppResult<String> {
    repo.workdir()
        .map(|dir| dir.to_string_lossy().to_string())
        .ok_or_else(|| AppError::other("bare repository"))
}

pub(crate) fn is_tracked(repo: &Repository, path: &str) -> bool {
    matches!(
        repo.get_attr(Path::new(path), "filter", AttrCheckFlags::FILE_THEN_INDEX),
        Ok(Some("lfs"))
    )
}

fn is_pointer(content: &[u8]) -> bool {
    content.len() < POINTER_MAX_BYTES && content.starts_with(POINTER_PREFIX)
}

fn declares_lfs(content: &[u8]) -> bool {
    String::from_utf8_lossy(content).contains("filter=lfs")
}

fn file_declares_lfs(file: &Path) -> bool {
    std::fs::read(file).is_ok_and(|content| declares_lfs(&content))
}

fn worktree_declares_lfs(workdir: &Path) -> bool {
    let mut pending = vec![workdir.to_path_buf()];
    let mut visited_dirs = 0usize;
    let mut attribute_files = 0usize;
    while let Some(dir) = pending.pop() {
        visited_dirs += 1;
        if visited_dirs > MAX_SCANNED_DIRS {
            return false;
        }
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if kind.is_dir() {
                if !SKIPPED_DIRS.contains(&name.as_ref()) {
                    pending.push(entry.path());
                }
            } else if name == ".gitattributes" {
                attribute_files += 1;
                if attribute_files > MAX_ATTRIBUTE_FILES {
                    return false;
                }
                if file_declares_lfs(&entry.path()) {
                    return true;
                }
            }
        }
    }
    false
}

fn index_declares_lfs(repo: &Repository) -> bool {
    let Ok(index) = repo.index() else {
        return false;
    };
    let mut attribute_files = 0usize;
    for entry in index.iter() {
        let is_attributes = entry.path.ends_with(b".gitattributes")
            && (entry.path.len() == ".gitattributes".len()
                || entry.path[entry.path.len() - ".gitattributes".len() - 1] == b'/');
        if !is_attributes {
            continue;
        }
        attribute_files += 1;
        if attribute_files > MAX_ATTRIBUTE_FILES {
            return false;
        }
        if repo
            .find_blob(entry.id)
            .is_ok_and(|blob| declares_lfs(blob.content()))
        {
            return true;
        }
    }
    false
}

pub(crate) fn detected(repo: &Repository) -> bool {
    if file_declares_lfs(&repo.commondir().join("info").join("attributes")) {
        return true;
    }
    if let Some(workdir) = repo.workdir() {
        if worktree_declares_lfs(workdir) {
            return true;
        }
    }
    index_declares_lfs(repo)
}

fn version_in(workdir: &str) -> Option<String> {
    let output = run_git(workdir, &["lfs", "version"], None).ok()?;
    let first = output.split_whitespace().next()?;
    Some(first.strip_prefix("git-lfs/").unwrap_or(first).to_string())
}

pub(crate) fn cli_workdir(repo: &Repository) -> Option<String> {
    let workdir = workdir_of(repo).ok()?;
    version_in(&workdir).map(|_| workdir)
}

pub fn snapshot(path: &str) -> AppResult<LfsSnapshot> {
    let repo = super::repo::open(path)?;
    let workdir = workdir_of(&repo)?;
    let version = version_in(&workdir);
    let detected = detected(&repo);
    let paths = if detected {
        super::repo::status(path)?
            .files
            .into_iter()
            .filter(|file| file.staged.is_some() || file.unstaged.is_some())
            .filter(|file| is_tracked(&repo, &file.path))
            .map(|file| file.path)
            .collect()
    } else {
        Vec::new()
    };
    Ok(LfsSnapshot {
        detected,
        available: version.is_some(),
        version,
        paths,
    })
}

pub fn unconfirmed(path: &str) -> AppResult<Vec<String>> {
    let repo = super::repo::open(path)?;
    let head_tree = repo.head().ok().and_then(|head| head.peel_to_tree().ok());
    let diff = repo.diff_tree_to_index(head_tree.as_ref(), None, None)?;
    let index = repo.index()?;
    let mut raw = Vec::new();
    for delta in diff.deltas() {
        if delta.status() == git2::Delta::Deleted {
            continue;
        }
        let Some(file) = delta.new_file().path() else {
            continue;
        };
        let file = file.to_string_lossy().replace('\\', "/");
        if !is_tracked(&repo, &file) {
            continue;
        }
        let Some(entry) = index.get_path(Path::new(&file), 0) else {
            continue;
        };
        let Ok(blob) = repo.find_blob(entry.id) else {
            continue;
        };
        if !is_pointer(blob.content()) {
            raw.push(file);
        }
    }
    Ok(raw)
}

pub fn ensure_confirmed(path: &str, confirmed: bool) -> AppResult<()> {
    if confirmed {
        return Ok(());
    }
    let raw = unconfirmed(path)?;
    if raw.is_empty() {
        return Ok(());
    }
    let shown = raw
        .iter()
        .take(REPORTED_PATHS)
        .cloned()
        .collect::<Vec<_>>()
        .join(", ");
    let more = raw.len().saturating_sub(REPORTED_PATHS);
    let listed = if more > 0 {
        format!("{shown} and {more} more")
    } else {
        shown
    };
    let noun = if raw.len() == 1 { "file" } else { "files" };
    Err(AppError::coded(
        "lfs_unconfirmed",
        format!(
            "{} LFS-tracked {noun} would be committed as raw blobs instead of LFS pointers: {listed}. Install git-lfs and stage again, or confirm to commit them as-is.",
            raw.len()
        ),
    ))
}

pub(crate) fn refuse_partial_staging(repo: &Repository, file: &str) -> AppResult<()> {
    if is_tracked(repo, file) {
        return Err(AppError::coded(
            "lfs_unsupported",
            format!(
                "{file} is tracked by Git LFS, so hunks and lines cannot be staged or discarded one by one. Stage or discard the whole file instead."
            ),
        ));
    }
    Ok(())
}

pub(crate) fn add_all(workdir: &str) -> AppResult<()> {
    run_git(workdir, &["add", "-A"], None).map(|_| ())
}

pub(crate) fn add_paths(workdir: &str, files: &[String]) -> Vec<String> {
    let run = |batch: &[String]| {
        let mut args = vec!["--literal-pathspecs", "add", "--"];
        args.extend(batch.iter().map(String::as_str));
        run_git(workdir, &args, None)
    };
    if run(files).is_ok() {
        return Vec::new();
    }
    files
        .iter()
        .filter(|file| run(std::slice::from_ref(*file)).is_err())
        .cloned()
        .collect()
}

pub(crate) fn smudge_repo(repo: &Repository) -> AppResult<()> {
    if !detected(repo) {
        return Ok(());
    }
    let Some(workdir) = cli_workdir(repo) else {
        return Ok(());
    };
    run_git_within(&workdir, &["lfs", "checkout"], None, Some(SMUDGE_TIMEOUT)).map(|_| ())
}

pub fn smudge_after_checkout(path: &str) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    smudge_repo(&repo)
}
