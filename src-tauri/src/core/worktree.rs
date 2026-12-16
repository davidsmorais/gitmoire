use std::path::{Path, PathBuf};

use git2::{
    BranchType, Repository, StatusOptions, WorktreeAddOptions, WorktreeLockStatus,
    WorktreePruneOptions,
};

use crate::error::{AppError, AppResult};

use super::types::{WorktreeAddRequest, WorktreeInfo};

fn normalize(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_path_buf())
}

fn clean_string(path: &Path) -> String {
    path.to_string_lossy().trim_end_matches('/').to_string()
}

pub fn open_main(path: &str) -> AppResult<Repository> {
    let repo = super::repo::open(path)?;
    if repo.is_worktree() {
        Ok(Repository::open(repo.commondir())?)
    } else {
        Ok(repo)
    }
}

pub fn main_workdir(repo: &Repository) -> Option<String> {
    if repo.is_worktree() {
        Repository::open(repo.commondir())
            .ok()
            .and_then(|main| main.workdir().map(clean_string))
    } else {
        repo.workdir().map(clean_string)
    }
}

fn head_of(repo: &Repository) -> (Option<String>, Option<String>, bool) {
    match repo.head() {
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
        Err(_) => (None, None, false),
    }
}

fn head_from_file(head_file: &Path) -> (Option<String>, Option<String>, bool) {
    let Ok(raw) = std::fs::read_to_string(head_file) else {
        return (None, None, false);
    };
    let line = raw.trim();
    match line.strip_prefix("ref: ") {
        Some(reference) => (
            Some(
                reference
                    .strip_prefix("refs/heads/")
                    .unwrap_or(reference)
                    .to_string(),
            ),
            None,
            false,
        ),
        None if line.is_empty() => (None, None, false),
        None => (None, Some(line.to_string()), true),
    }
}

fn changed_file_count(repo: &Repository) -> Option<usize> {
    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(false)
        .exclude_submodules(true);
    repo.statuses(Some(&mut opts))
        .ok()
        .map(|statuses| statuses.len())
}

fn is_dirty(repo: &Repository) -> bool {
    changed_file_count(repo).is_some_and(|count| count > 0)
}

fn linked_names(main: &Repository) -> AppResult<Vec<String>> {
    Ok(main
        .worktrees()?
        .iter()
        .flatten()
        .map(String::from)
        .collect())
}

fn is_merged(
    main: &Repository,
    branch: Option<&str>,
    tip: Option<&str>,
    is_detached: bool,
    is_missing: bool,
) -> bool {
    if is_detached || is_missing {
        return false;
    }
    let (Some(branch), Some(tip)) = (branch, tip) else {
        return false;
    };
    let Ok(tip) = tip.parse::<git2::Oid>() else {
        return false;
    };
    let mut targets = Vec::new();
    if let Ok(head) = main.head().and_then(|head| head.peel_to_commit()) {
        targets.push(head.id());
    }
    if let Ok(local) = main.find_branch(branch, BranchType::Local) {
        if let Ok(upstream) = local.upstream() {
            if let Ok(target) = upstream.get().peel_to_commit() {
                targets.push(target.id());
            }
        }
    }
    targets
        .iter()
        .any(|target| *target == tip || main.graph_descendant_of(*target, tip).unwrap_or(false))
}

pub fn list(path: &str) -> AppResult<Vec<WorktreeInfo>> {
    list_with(path, true)
}

pub fn list_with(path: &str, include_dirty: bool) -> AppResult<Vec<WorktreeInfo>> {
    let current = normalize(Path::new(path));
    let main = open_main(path)?;
    let main_workdir = main
        .workdir()
        .ok_or_else(|| AppError::other("bare repositories have no working tree"))?
        .to_path_buf();
    let mut result = Vec::new();

    let main_is_current = normalize(&main_workdir) == current;
    let (branch, head_oid, is_detached) = head_of(&main);
    let main_name = super::repo::repo_name(&clean_string(&main_workdir));
    let main_changed = if main_is_current || !include_dirty {
        None
    } else {
        changed_file_count(&main)
    };
    result.push(WorktreeInfo {
        name: main_name.clone(),
        display_name: main_name,
        path: clean_string(&main_workdir),
        branch,
        head_oid,
        is_main: true,
        is_current: main_is_current,
        is_locked: false,
        is_detached,
        is_missing: false,
        is_dirty: main_changed.map(|count| count > 0),
        changed_file_count: main_changed,
        is_merged: false,
    });

    for name in linked_names(&main)? {
        let Ok(wt) = main.find_worktree(&name) else {
            continue;
        };
        let wt_path = wt.path().to_path_buf();
        let is_locked = matches!(wt.is_locked(), Ok(WorktreeLockStatus::Locked(_)));
        let is_missing = wt.validate().is_err() || !wt_path.exists();
        let is_current = !is_missing && normalize(&wt_path) == current;
        let opened = if is_missing {
            None
        } else {
            Repository::open_from_worktree(&wt).ok()
        };
        let (branch, head_oid, is_detached) = match &opened {
            Some(repo) => head_of(repo),
            None => head_from_file(&main.path().join("worktrees").join(&name).join("HEAD")),
        };
        let wt_changed = match (&opened, is_current, include_dirty) {
            (Some(repo), false, true) => changed_file_count(repo),
            _ => None,
        };
        let merged = is_merged(
            &main,
            branch.as_deref(),
            head_oid.as_deref(),
            is_detached,
            is_missing,
        );
        result.push(WorktreeInfo {
            name,
            display_name: wt_path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default(),
            path: clean_string(&wt_path),
            branch,
            head_oid,
            is_main: false,
            is_current,
            is_locked,
            is_detached,
            is_missing,
            is_dirty: wt_changed.map(|count| count > 0),
            changed_file_count: wt_changed,
            is_merged: merged,
        });
    }
    Ok(result)
}

pub fn checked_out_at(main: &Repository, branch: &str) -> AppResult<Option<String>> {
    let (head, _, _) = head_of(main);
    if head.as_deref() == Some(branch) {
        return Ok(main.workdir().map(clean_string));
    }
    for name in linked_names(main)? {
        let Ok(wt) = main.find_worktree(&name) else {
            continue;
        };
        let (head, _, _) = match Repository::open_from_worktree(&wt) {
            Ok(repo) => head_of(&repo),
            Err(_) => head_from_file(&main.path().join("worktrees").join(&name).join("HEAD")),
        };
        if head.as_deref() == Some(branch) {
            return Ok(Some(clean_string(wt.path())));
        }
    }
    Ok(None)
}

pub fn checked_out_elsewhere(repo: &Repository, branch: &str) -> Option<String> {
    let main = if repo.is_worktree() {
        Repository::open(repo.commondir()).ok()?
    } else {
        Repository::open(repo.path()).ok()?
    };
    let location = checked_out_at(&main, branch).ok()??;
    let own = repo.workdir().map(normalize)?;
    if normalize(Path::new(&location)) == own {
        None
    } else {
        Some(location)
    }
}

fn sanitize_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(|c| c == '-' || c == '.');
    if trimmed.is_empty() {
        "worktree".to_string()
    } else {
        trimmed.to_string()
    }
}

fn unique_name(main: &Repository, base: &str) -> AppResult<String> {
    let existing = linked_names(main)?;
    let base = sanitize_name(base);
    if !existing.iter().any(|n| n == &base) {
        return Ok(base);
    }
    for i in 2.. {
        let candidate = format!("{base}-{i}");
        if !existing.iter().any(|n| n == &candidate) {
            return Ok(candidate);
        }
    }
    unreachable!()
}

pub fn add(path: &str, request: &WorktreeAddRequest) -> AppResult<String> {
    let main = open_main(path)?;
    let target = PathBuf::from(request.directory.trim());
    if request.directory.trim().is_empty() {
        return Err(AppError::other("choose a folder for the new worktree"));
    }
    if target.exists() {
        return Err(AppError::other(format!(
            "{} already exists — pick a folder that does not exist yet",
            clean_string(&target)
        )));
    }
    let branch = request.branch.trim();
    if branch.is_empty() {
        return Err(AppError::other("choose a branch for the new worktree"));
    }
    if !git2::Reference::is_valid_name(&format!("refs/heads/{branch}")) {
        return Err(AppError::other(format!(
            "'{branch}' is not a valid branch name"
        )));
    }

    let local_name: String = if request.create_branch {
        if main.find_branch(branch, BranchType::Local).is_ok() {
            return Err(AppError::other(format!(
                "branch '{branch}' already exists — uncheck \"Create new branch\" to use it"
            )));
        }
        let base = request.base.as_deref().unwrap_or("HEAD");
        let commit = main.revparse_single(base)?.peel_to_commit()?;
        main.branch(branch, &commit, false)?;
        branch.to_string()
    } else if main.find_branch(branch, BranchType::Local).is_ok() {
        branch.to_string()
    } else if let Ok(remote_branch) = main.find_branch(branch, BranchType::Remote) {
        let local = branch
            .split_once('/')
            .map(|(_, rest)| rest)
            .unwrap_or(branch);
        if main.find_branch(local, BranchType::Local).is_err() {
            let commit = remote_branch.get().peel_to_commit()?;
            let mut created = main.branch(local, &commit, false)?;
            created.set_upstream(Some(branch))?;
        }
        local.to_string()
    } else {
        return Err(AppError::other(format!("branch '{branch}' does not exist")));
    };

    if let Some(location) = checked_out_at(&main, &local_name)? {
        return Err(AppError::other(format!(
            "'{local_name}' is already checked out in {location}. Open that worktree instead, or pick another branch."
        )));
    }

    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let name = unique_name(
        &main,
        &target
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| local_name.clone()),
    )?;
    let reference = main.find_reference(&format!("refs/heads/{local_name}"))?;
    let mut opts = WorktreeAddOptions::new();
    opts.reference(Some(&reference));
    let created = main.worktree(&name, &target, Some(&opts))?;
    let worktree_repo = Repository::open_from_worktree(&created)?;
    super::hooks::post_checkout(&worktree_repo, &git2::Oid::zero().to_string(), true);
    Ok(clean_string(created.path()))
}

pub fn rename(path: &str, name: &str, new_name: &str) -> AppResult<String> {
    let main = open_main(path)?;
    let new_name = new_name.trim();
    if new_name.is_empty() {
        return Err(AppError::other("choose a name for the worktree"));
    }
    if new_name == "." || new_name == ".." || new_name.chars().any(|c| c == '/' || c == '\\') {
        return Err(AppError::other(
            "worktree names cannot contain path separators",
        ));
    }
    let wt = main
        .find_worktree(name)
        .map_err(|_| AppError::other(format!("worktree '{name}' not found")))?;
    if matches!(wt.is_locked(), Ok(WorktreeLockStatus::Locked(_))) {
        return Err(AppError::other(format!(
            "worktree '{name}' is locked — unlock it before renaming"
        )));
    }
    let old_path = wt.path().to_path_buf();
    if !old_path.exists() {
        return Err(AppError::other(format!(
            "worktree '{name}' has no folder to rename — forget it instead"
        )));
    }
    if old_path.file_name().and_then(|current| current.to_str()) == Some(new_name) {
        return Ok(clean_string(&old_path));
    }
    let parent = old_path
        .parent()
        .ok_or_else(|| AppError::other("the worktree folder has no parent directory"))?;
    let target = parent.join(new_name);
    if target.exists() {
        return Err(AppError::other(format!(
            "{} already exists — pick another name",
            clean_string(&target)
        )));
    }
    let workdir = main
        .workdir()
        .ok_or_else(|| AppError::other("bare repositories have no working tree"))?;
    let output = crate::proc::hidden("git")
        .arg("-C")
        .arg(workdir)
        .args(["worktree", "move"])
        .arg(&old_path)
        .arg(&target)
        .output()
        .map_err(|error| {
            AppError::other(format!("could not run git to move the worktree: {error}"))
        })?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let detail = stderr.trim();
        return Err(AppError::other(if detail.is_empty() {
            "git could not move the worktree".to_string()
        } else {
            detail.to_string()
        }));
    }
    Ok(clean_string(&target))
}

pub fn remove(path: &str, name: &str, force: bool) -> AppResult<()> {
    let main = open_main(path)?;
    let wt = main
        .find_worktree(name)
        .map_err(|_| AppError::other(format!("worktree '{name}' not found")))?;
    let is_locked = matches!(wt.is_locked(), Ok(WorktreeLockStatus::Locked(_)));
    if is_locked && !force {
        return Err(AppError::other(format!(
            "worktree '{name}' is locked — unlock it (git worktree unlock) or force the removal"
        )));
    }
    let exists = wt.path().exists();
    if exists && !force {
        let repo = Repository::open_from_worktree(&wt)?;
        if is_dirty(&repo) {
            return Err(AppError::other(format!(
                "worktree '{name}' has uncommitted changes — commit or stash them, or force the removal"
            )));
        }
    }
    let mut opts = WorktreePruneOptions::new();
    opts.valid(true).working_tree(exists).locked(force);
    wt.prune(Some(&mut opts))?;
    Ok(())
}

fn is_env_like(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.to_lowercase().contains(".env"))
}

fn main_workdir_buf(path: &str) -> AppResult<PathBuf> {
    let main = open_main(path)?;
    main.workdir()
        .map(Path::to_path_buf)
        .ok_or_else(|| AppError::other("bare repositories have no working tree"))
}

pub fn env_files(path: &str) -> AppResult<Vec<String>> {
    let main = open_main(path)?;
    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .include_ignored(true)
        .recurse_untracked_dirs(true)
        .exclude_submodules(true);
    let statuses = main.statuses(Some(&mut opts))?;
    let mut result = Vec::new();
    for entry in statuses.iter() {
        if !entry.status().is_ignored() {
            continue;
        }
        let Some(rel) = entry.path() else {
            continue;
        };
        if !is_env_like(Path::new(rel)) {
            continue;
        }
        if main
            .workdir()
            .is_some_and(|workdir| workdir.join(rel).is_file())
        {
            result.push(rel.to_string());
        }
    }
    result.sort();
    Ok(result)
}

pub fn copy_env_files(path: &str, worktree_path: &str) -> AppResult<Vec<String>> {
    let main_dir = main_workdir_buf(path)?;
    let dest_root = Path::new(worktree_path);
    if !dest_root.is_dir() {
        return Err(AppError::other("worktree folder does not exist"));
    }
    const MAX_FILES: usize = 100;
    const MAX_BYTES: u64 = 5 * 1024 * 1024;
    let mut copied = Vec::new();
    for rel in env_files(path)?.into_iter().take(MAX_FILES) {
        let rel_path = Path::new(&rel);
        if rel.is_empty() || rel_path.is_absolute() {
            continue;
        }
        let source = main_dir.join(rel_path);
        match source.symlink_metadata() {
            Ok(meta) if meta.is_file() && meta.len() <= MAX_BYTES => {}
            _ => continue,
        }
        let dest = dest_root.join(rel_path);
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::copy(&source, &dest)?;
        copied.push(rel);
    }
    Ok(copied)
}

pub fn run_setup(path: &str, script: &str) -> AppResult<String> {
    let script = script.trim();
    if script.is_empty() {
        return Err(AppError::other("setup script is empty"));
    }
    let workdir = Path::new(path);
    if !workdir.is_dir() {
        return Err(AppError::other("worktree folder does not exist"));
    }
    #[cfg(windows)]
    let mut command = {
        let mut c = crate::proc::hidden("cmd");
        c.args(["/C", script]);
        c
    };
    #[cfg(not(windows))]
    let mut command = {
        let mut c = crate::proc::hidden("sh");
        c.args(["-c", script]);
        c
    };
    command.current_dir(workdir);
    command.env("GITMOIRE_WORKTREE", path);
    let output = command.output()?;
    let mut combined = String::new();
    combined.push_str(&String::from_utf8_lossy(&output.stdout));
    if !output.stderr.is_empty() {
        if !combined.is_empty() && !combined.ends_with('\n') {
            combined.push('\n');
        }
        combined.push_str(&String::from_utf8_lossy(&output.stderr));
    }
    const LIMIT: usize = 4000;
    if combined.len() > LIMIT {
        combined.truncate(LIMIT);
        combined.push_str("\n…(truncated)");
    }
    if !output.status.success() {
        return Err(AppError::other(format!(
            "setup script exited with {}:\n{}",
            output.status,
            combined.trim()
        )));
    }
    Ok(combined)
}

pub fn prune(path: &str) -> AppResult<Vec<String>> {
    let main = open_main(path)?;
    let mut pruned = Vec::new();
    for name in linked_names(&main)? {
        let Ok(wt) = main.find_worktree(&name) else {
            continue;
        };
        if wt.path().exists() {
            continue;
        }
        if matches!(wt.is_locked(), Ok(WorktreeLockStatus::Locked(_))) {
            continue;
        }
        let mut opts = WorktreePruneOptions::new();
        opts.valid(true);
        if wt.prune(Some(&mut opts)).is_ok() {
            pruned.push(name);
        }
    }
    Ok(pruned)
}

pub fn fingerprint_parts(repo: &Repository) -> Vec<String> {
    let mut parts = Vec::new();
    let main = if repo.is_worktree() {
        match Repository::open(repo.commondir()) {
            Ok(main) => main,
            Err(_) => return parts,
        }
    } else {
        match Repository::open(repo.path()) {
            Ok(main) => main,
            Err(_) => return parts,
        }
    };
    let Ok(names) = linked_names(&main) else {
        return parts;
    };
    for name in names {
        let Ok(wt) = main.find_worktree(&name) else {
            continue;
        };
        let head_file = main.path().join("worktrees").join(&name).join("HEAD");
        let (branch, oid, _) = head_from_file(&head_file);
        parts.push(format!(
            "worktree:{name}:{}:{}:{}",
            clean_string(wt.path()),
            branch.unwrap_or_default(),
            oid.unwrap_or_default()
        ));
    }
    parts
}
