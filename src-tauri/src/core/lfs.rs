use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use git2::{AttrCheckFlags, Repository};
use serde::Serialize;

use crate::error::{AppError, AppResult};

use super::patch::{run_git, run_git_within};
use super::types::{FileStatus, StatusSummary};

const POINTER_VERSION: &str = "version https://git-lfs.github.com/spec/v1";
const POINTER_MAX_BYTES: usize = 1024;
const MAX_SCANNED_DIRS: usize = 5000;
const MAX_ATTRIBUTE_FILES: usize = 200;
const SKIPPED_DIRS: [&str; 3] = [".git", "node_modules", "target"];
const SMUDGE_TIMEOUT: Duration = Duration::from_secs(120);
const SMUDGE_PATH_TIMEOUT: Duration = Duration::from_secs(30);
const VERSION_TTL: Duration = Duration::from_secs(60);
const REPORTED_PATHS: usize = 3;
const MAX_PER_FILE_RETRIES: usize = 32;

static VERSION_PROBE: Mutex<Option<(Instant, Option<String>)>> = Mutex::new(None);

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LfsSnapshot {
    pub detected: bool,
    pub available: bool,
    pub version: Option<String>,
    pub paths: Vec<String>,
}

#[derive(Serialize)]
pub struct WorkingStatus {
    pub status: StatusSummary,
    pub lfs: Option<LfsSnapshot>,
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
    if content.len() >= POINTER_MAX_BYTES {
        return false;
    }
    let Ok(text) = std::str::from_utf8(content) else {
        return false;
    };
    let mut lines = text.lines();
    if lines.next() != Some(POINTER_VERSION) {
        return false;
    }
    let mut has_oid = false;
    let mut has_size = false;
    for line in lines {
        if let Some(oid) = line.strip_prefix("oid sha256:") {
            has_oid = oid.len() == 64 && oid.bytes().all(|b| b.is_ascii_hexdigit());
        } else if let Some(size) = line.strip_prefix("size ") {
            has_size = !size.is_empty() && size.bytes().all(|b| b.is_ascii_digit());
        }
    }
    has_oid && has_size
}

fn declares_lfs(content: &[u8]) -> bool {
    String::from_utf8_lossy(content).lines().any(|line| {
        let line = line.trim();
        if line.starts_with('#') {
            return false;
        }
        let compact = line.split('=').map(str::trim).collect::<Vec<_>>().join("=");
        compact
            .split_whitespace()
            .skip(1)
            .any(|attribute| attribute == "filter=lfs")
    })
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
    if index_declares_lfs(repo) {
        return true;
    }
    let Some(workdir) = repo.workdir() else {
        return false;
    };
    if file_declares_lfs(&workdir.join(".gitattributes")) {
        return true;
    }
    worktree_declares_lfs(workdir)
}

fn version_in(workdir: &str) -> Option<String> {
    let output = run_git(workdir, &["lfs", "version"], None).ok()?;
    let first = output.split_whitespace().next()?;
    Some(first.strip_prefix("git-lfs/").unwrap_or(first).to_string())
}

fn cached_version(workdir: &str) -> Option<String> {
    if let Ok(guard) = VERSION_PROBE.lock() {
        if let Some((probed_at, version)) = guard.as_ref() {
            if probed_at.elapsed() < VERSION_TTL {
                return version.clone();
            }
        }
    }
    let version = version_in(workdir);
    if let Ok(mut guard) = VERSION_PROBE.lock() {
        *guard = Some((Instant::now(), version.clone()));
    }
    version
}

pub(crate) fn cli_workdir(repo: &Repository) -> Option<String> {
    let workdir = workdir_of(repo).ok()?;
    cached_version(&workdir).map(|_| workdir)
}

pub(crate) fn pointer_cli_workdir(repo: &Repository) -> Option<String> {
    let configured = repo.config().ok()?.get_string("filter.lfs.clean").is_ok();
    if !configured {
        return None;
    }
    cli_workdir(repo)
}

pub fn snapshot(path: &str) -> AppResult<LfsSnapshot> {
    let repo = super::repo::open(path)?;
    snapshot_for(&repo, None)
}

pub fn working_status(path: &str) -> AppResult<WorkingStatus> {
    let repo = super::repo::open(path)?;
    let status = super::repo::status_in(&repo)?;
    let lfs = snapshot_for(&repo, Some(&status.files)).ok();
    Ok(WorkingStatus { status, lfs })
}

fn snapshot_for(repo: &Repository, files: Option<&[FileStatus]>) -> AppResult<LfsSnapshot> {
    if !detected(repo) {
        return Ok(LfsSnapshot {
            detected: false,
            available: false,
            version: None,
            paths: Vec::new(),
        });
    }
    let workdir = workdir_of(repo)?;
    let version = cached_version(&workdir);
    let scanned;
    let files = match files {
        Some(files) => files,
        None => {
            scanned = super::repo::status_files(repo)?;
            &scanned
        }
    };
    let paths = files
        .iter()
        .filter(|file| file.staged.is_some() || file.unstaged.is_some())
        .filter(|file| is_tracked(repo, &file.path))
        .map(|file| file.path.clone())
        .collect();
    Ok(LfsSnapshot {
        detected: true,
        available: version.is_some(),
        version,
        paths,
    })
}

pub(crate) fn raw_in_index(repo: &Repository, index: &git2::Index, file: &str) -> bool {
    index
        .get_path(Path::new(file), 0)
        .and_then(|entry| repo.find_blob(entry.id).ok())
        .is_some_and(|blob| !is_pointer(blob.content()))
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
        if is_tracked(&repo, &file) && raw_in_index(&repo, &index, &file) {
            raw.push(file);
        }
    }
    Ok(raw)
}

pub fn ensure_confirmed(path: &str, confirmed: bool) -> AppResult<()> {
    if confirmed {
        return Ok(());
    }
    raw_blob_error(&unconfirmed(path)?)
}

pub(crate) fn raw_blob_error(raw: &[String]) -> AppResult<()> {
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

pub(crate) fn add_paths(workdir: &str, files: &[String]) -> Vec<(String, String)> {
    let run = |batch: &[String]| {
        let mut args = vec!["--literal-pathspecs", "add", "--"];
        args.extend(batch.iter().map(String::as_str));
        run_git(workdir, &args, None)
    };
    let batch_error = match run(files) {
        Ok(_) => return Vec::new(),
        Err(error) => error.to_string(),
    };
    if files.len() == 1 || files.len() > MAX_PER_FILE_RETRIES || batch_error.contains("index.lock")
    {
        return files
            .iter()
            .map(|file| (file.clone(), batch_error.clone()))
            .collect();
    }
    files
        .iter()
        .filter_map(|file| {
            run(std::slice::from_ref(file))
                .err()
                .map(|error| (file.clone(), error.to_string()))
        })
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

pub(crate) fn smudge_path(repo: &Repository, file: &str) -> AppResult<()> {
    if !detected(repo) {
        return Ok(());
    }
    let Some(workdir) = cli_workdir(repo) else {
        return Ok(());
    };
    run_git_within(
        &workdir,
        &["lfs", "checkout", "--", file],
        None,
        Some(SMUDGE_PATH_TIMEOUT),
    )
    .map(|_| ())
}

pub fn smudge_after_checkout(path: &str) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    smudge_repo(&repo)
}
