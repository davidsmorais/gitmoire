use std::ffi::OsStr;
use std::fs;
use std::path::Path;

use git2::{Repository, RepositoryState, StatusOptions};

use crate::error::{AppError, AppResult};

use super::types::{FileStatus, RepositoryInfo, StatusSummary};

pub fn open(path: &str) -> AppResult<Repository> {
    Ok(Repository::open(path)?)
}

pub fn discover(path: &str) -> AppResult<String> {
    if !Path::new(path).exists() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::NotFound,
            format!("{path}: no such file or directory"),
        )
        .into());
    }
    let repo = Repository::discover(path)?;
    let root = repo
        .workdir()
        .unwrap_or_else(|| repo.path())
        .to_string_lossy()
        .trim_end_matches('/')
        .to_string();
    Ok(root)
}

pub fn repo_name(path: &str) -> String {
    Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string())
}

fn state_name(state: RepositoryState) -> &'static str {
    match state {
        RepositoryState::Merge => "merge",
        RepositoryState::Rebase
        | RepositoryState::RebaseInteractive
        | RepositoryState::RebaseMerge => "rebase",
        RepositoryState::CherryPick | RepositoryState::CherryPickSequence => "cherrypick",
        RepositoryState::Revert | RepositoryState::RevertSequence => "revert",
        RepositoryState::Bisect => "bisect",
        _ => "clean",
    }
}

pub fn cleanup_state(path: &str) -> AppResult<()> {
    let repo = open(path)?;
    repo.cleanup_state()?;
    Ok(())
}

pub fn info(path: &str) -> AppResult<RepositoryInfo> {
    let repo = open(path)?;
    let mut state = state_name(repo.state()).to_string();
    if state == "clean" && super::branch::interactive_rebase_paused(path) {
        state = "rebase".into();
    }
    let (head_branch, head_oid, is_detached) = match repo.head() {
        Ok(head) => {
            let oid = head.target().map(|o| o.to_string());
            let detached = repo.head_detached().unwrap_or(false);
            let branch = if detached {
                None
            } else {
                head.shorthand().map(String::from)
            };
            (branch, oid, detached)
        }
        Err(_) => (None, None, false), // unborn HEAD (fresh repo)
    };
    let is_worktree = repo.is_worktree();
    Ok(RepositoryInfo {
        path: path.to_string(),
        name: repo_name(path),
        head_branch,
        head_oid,
        is_detached,
        is_bare: repo.is_bare(),
        state,
        squash_pending: super::branch::squash_merge_pending(&repo),
        is_worktree,
        main_path: if is_worktree {
            super::worktree::main_workdir(&repo)
        } else {
            None
        },
    })
}

fn status_kind(status: git2::Status, staged: bool) -> Option<String> {
    let kind = if staged {
        if status.is_index_new() {
            "new"
        } else if status.is_index_modified() {
            "modified"
        } else if status.is_index_deleted() {
            "deleted"
        } else if status.is_index_renamed() {
            "renamed"
        } else if status.is_index_typechange() {
            "typechange"
        } else {
            return None;
        }
    } else {
        if status.is_conflicted() {
            "conflicted"
        } else if status.is_wt_new() {
            "untracked"
        } else if status.is_wt_modified() {
            "modified"
        } else if status.is_wt_deleted() {
            "deleted"
        } else if status.is_wt_renamed() {
            "renamed"
        } else if status.is_wt_typechange() {
            "typechange"
        } else {
            return None;
        }
    };
    Some(kind.to_string())
}

pub fn status(path: &str) -> AppResult<StatusSummary> {
    let repo = open(path)?;
    status_in(&repo)
}

pub(super) fn status_in(repo: &Repository) -> AppResult<StatusSummary> {
    let files = status_files(repo)?;
    let (branch, ahead, behind) = upstream_divergence(repo);
    Ok(StatusSummary {
        files,
        branch,
        ahead,
        behind,
    })
}

pub(super) fn status_files(repo: &Repository) -> AppResult<Vec<FileStatus>> {
    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(true)
        .renames_head_to_index(true)
        .include_ignored(false);

    let statuses = repo.statuses(Some(&mut opts))?;
    let mut files = Vec::with_capacity(statuses.len());
    for entry in statuses.iter() {
        let s = entry.status();
        let path = entry
            .index_to_workdir()
            .and_then(|d| d.new_file().path())
            .or_else(|| entry.head_to_index().and_then(|d| d.new_file().path()))
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| entry.path().unwrap_or_default().to_string());
        let orig_path = entry
            .head_to_index()
            .and_then(|d| d.old_file().path())
            .map(|p| p.to_string_lossy().to_string())
            .filter(|old| *old != path);
        files.push(FileStatus {
            path,
            orig_path,
            staged: status_kind(s, true),
            unstaged: status_kind(s, false),
        });
    }

    Ok(files)
}

pub fn upstream_divergence(repo: &Repository) -> (Option<String>, usize, usize) {
    let head = match repo.head() {
        Ok(h) => h,
        Err(_) => return (None, 0, 0),
    };
    let branch_name = head.shorthand().map(String::from);
    let local_oid = match head.target() {
        Some(o) => o,
        None => return (branch_name, 0, 0),
    };
    let upstream_oid = head
        .shorthand()
        .and_then(|name| repo.find_branch(name, git2::BranchType::Local).ok())
        .and_then(|b| b.upstream().ok())
        .and_then(|u| u.get().target());
    match upstream_oid {
        Some(up) => {
            let (ahead, behind) = repo.graph_ahead_behind(local_oid, up).unwrap_or((0, 0));
            (branch_name, ahead, behind)
        }
        None => (branch_name, 0, 0),
    }
}

pub fn ref_fingerprint(path: &str) -> AppResult<String> {
    let repo = open(path)?;
    let mut parts: Vec<String> = Vec::new();
    parts.push(format!("state:{}", state_name(repo.state())));
    match repo.head() {
        Ok(head) => parts.push(format!(
            "HEAD:{}:{}",
            head.shorthand().unwrap_or(""),
            head.target().map(|o| o.to_string()).unwrap_or_default()
        )),
        Err(_) => parts.push("HEAD:unborn".to_string()),
    }
    for reference in repo.references()?.flatten() {
        let name = reference.name().unwrap_or("").to_string();
        let target = reference
            .target()
            .map(|o| o.to_string())
            .or_else(|| reference.symbolic_target().map(String::from))
            .unwrap_or_default();
        parts.push(format!("{name}:{target}"));
    }
    parts.extend(super::worktree::fingerprint_parts(&repo));
    parts.sort();
    Ok(parts.join("\n"))
}

pub fn init(path: &str) -> AppResult<RepositoryInfo> {
    Repository::init(path)?;
    info(path)
}

pub fn list_files(path: &str) -> AppResult<Vec<String>> {
    let repo = open(path)?;
    let index = repo.index()?;
    Ok(index
        .iter()
        .filter_map(|entry| String::from_utf8(entry.path).ok())
        .collect())
}

fn collect_worktree_files(
    repo: &Repository,
    root: &Path,
    dir: &Path,
    out: &mut Vec<String>,
    include_ignored: bool,
) -> AppResult<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name();
        if name == OsStr::new(".git") {
            continue;
        }
        let file_type = entry.file_type()?;
        let full = entry.path();
        let rel = full.strip_prefix(root).unwrap_or(&full);
        let ignored = repo.status_should_ignore(rel).unwrap_or(false);
        if ignored && (!include_ignored || file_type.is_dir()) {
            continue;
        }
        if file_type.is_dir() {
            if full.join(".git").exists() {
                continue;
            }
            collect_worktree_files(repo, root, &full, out, include_ignored)?;
        } else if file_type.is_file() {
            out.push(rel.to_string_lossy().replace('\\', "/"));
        }
    }
    Ok(())
}

fn collect_ignored_dirs(
    repo: &Repository,
    root: &Path,
    dir: &Path,
    out: &mut Vec<String>,
) -> AppResult<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        if entry.file_name() == OsStr::new(".git") || !entry.file_type()?.is_dir() {
            continue;
        }
        let full = entry.path();
        let rel = full.strip_prefix(root).unwrap_or(&full);
        if repo.status_should_ignore(rel).unwrap_or(false) {
            out.push(rel.to_string_lossy().replace('\\', "/"));
            continue;
        }
        if full.join(".git").exists() {
            continue;
        }
        collect_ignored_dirs(repo, root, &full, out)?;
    }
    Ok(())
}

pub fn list_ignored_dirs(path: &str) -> AppResult<Vec<String>> {
    let repo = open(path)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("repository has no working directory"))?
        .to_path_buf();
    let mut dirs = Vec::new();
    collect_ignored_dirs(&repo, &workdir, &workdir, &mut dirs)?;
    dirs.sort();
    Ok(dirs)
}

const DIR_ENTRY_CAP: usize = 5000;

#[derive(serde::Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryInfo {
    pub name: String,
    pub is_dir: bool,
}

#[derive(serde::Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DirListing {
    pub entries: Vec<DirEntryInfo>,
    pub truncated: bool,
}

pub fn list_dir_entries(path: &str, rel_dir: &str) -> AppResult<DirListing> {
    let repo = open(path)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("repository has no working directory"))?
        .to_path_buf();
    let rel = Path::new(rel_dir);
    if rel.is_absolute()
        || rel
            .components()
            .any(|c| !matches!(c, std::path::Component::Normal(_)))
    {
        return Err(AppError::other("invalid folder path"));
    }
    let mut entries = Vec::new();
    let mut truncated = false;
    for entry in fs::read_dir(workdir.join(rel))? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().to_string();
        if name == ".git" {
            continue;
        }
        if entries.len() >= DIR_ENTRY_CAP {
            truncated = true;
            break;
        }
        let file_type = entry.file_type()?;
        entries.push(DirEntryInfo {
            name,
            is_dir: file_type.is_dir(),
        });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(DirListing { entries, truncated })
}

pub fn list_worktree_files(path: &str, include_ignored: bool) -> AppResult<Vec<String>> {
    let repo = open(path)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("repository has no working directory"))?
        .to_path_buf();
    let mut files = Vec::new();
    collect_worktree_files(&repo, &workdir, &workdir, &mut files, include_ignored)?;
    files.sort();
    Ok(files)
}

pub fn get_config(repo_path: Option<&str>, key: &str) -> AppResult<Option<String>> {
    let config = match repo_path {
        Some(p) => open(p)?.config()?,
        None => git2::Config::open_default()?,
    };
    match config.get_string(key) {
        Ok(v) => Ok(Some(v)),
        Err(e) if e.code() == git2::ErrorCode::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

pub fn set_config(repo_path: Option<&str>, key: &str, value: &str, global: bool) -> AppResult<()> {
    let mut config = match (global, repo_path) {
        (false, Some(path)) => open(path)?.config()?,
        _ => git2::Config::open_default()?
            .open_level(git2::ConfigLevel::Global)
            .map_err(AppError::from)?,
    };
    config.set_str(key, value)?;
    Ok(())
}
