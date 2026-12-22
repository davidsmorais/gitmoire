use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use git2::{build::CheckoutBuilder, BranchType, ObjectType, Oid, Repository, ResetType};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

use super::types::{
    BranchDetail, BranchInfo, CommitInfo, InteractiveRebaseState, OpOutcome, RebaseTodoEntry,
};

const INTERACTIVE_REBASE_STATE: &str = "gitmoire-interactive-rebase.json";

fn sync_workdir_to_head(repo: &Repository) -> AppResult<()> {
    let head = repo.head()?.peel_to_commit()?;
    let mut builder = CheckoutBuilder::new();
    builder.force();
    repo.checkout_tree(head.as_object(), Some(&mut builder))?;
    Ok(())
}

fn interactive_rebase_state_path(repo: &Repository) -> std::path::PathBuf {
    repo.path().join(INTERACTIVE_REBASE_STATE)
}

fn read_interactive_rebase_state(repo: &Repository) -> AppResult<Option<InteractiveRebaseState>> {
    let path = interactive_rebase_state_path(repo);
    if !path.exists() {
        return Ok(None);
    }
    let text = std::fs::read_to_string(path)?;
    Ok(Some(
        serde_json::from_str(&text).map_err(|e| AppError::other(e.to_string()))?,
    ))
}

fn write_interactive_rebase_state(
    repo: &Repository,
    state: &InteractiveRebaseState,
) -> AppResult<()> {
    std::fs::write(
        interactive_rebase_state_path(repo),
        serde_json::to_string(state).map_err(|e| AppError::other(e.to_string()))?,
    )?;
    Ok(())
}

fn clear_interactive_rebase_state(repo: &Repository) -> AppResult<()> {
    let path = interactive_rebase_state_path(repo);
    if path.exists() {
        std::fs::remove_file(path)?;
    }
    Ok(())
}

pub fn interactive_rebase_paused(path: &str) -> bool {
    super::repo::open(path)
        .ok()
        .is_some_and(|repo| interactive_rebase_state_path(&repo).exists())
}

pub fn interactive_rebase_paused_state(path: &str) -> AppResult<Option<InteractiveRebaseState>> {
    let repo = super::repo::open(path)?;
    read_interactive_rebase_state(&repo)
}

fn head_branch_name(repo: &Repository) -> Option<String> {
    repo.head().ok().and_then(|head| {
        if head.is_branch() {
            head.shorthand().map(String::from)
        } else {
            None
        }
    })
}

fn ensure_interactive_rebase_head(
    repo: &Repository,
    state: &InteractiveRebaseState,
) -> AppResult<()> {
    match &state.head_ref {
        Some(expected) => {
            let current = head_branch_name(repo).ok_or_else(|| {
                AppError::other(
                    "interactive rebase was paused on a branch — checkout that branch before continuing or aborting",
                )
            })?;
            if current != *expected {
                return Err(AppError::other(format!(
                    "interactive rebase paused on branch {expected} — checkout that branch before continuing or aborting"
                )));
            }
        }
        None => {
            if repo.head()?.is_branch() {
                return Err(AppError::other(
                    "interactive rebase was paused with a detached HEAD — stay detached before continuing or aborting",
                ));
            }
        }
    }
    Ok(())
}

fn stage_tracked_worktree_changes(repo: &Repository) -> AppResult<()> {
    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(false).include_ignored(false);
    let statuses = repo.statuses(Some(&mut opts))?;
    let mut index = repo.index()?;
    let mut touched = false;
    for entry in statuses.iter() {
        let flags = entry.status();
        if flags.is_empty() || flags.contains(git2::Status::CONFLICTED) {
            continue;
        }
        if flags.contains(git2::Status::WT_DELETED) {
            let path = entry
                .path()
                .ok_or_else(|| AppError::other("non-UTF-8 path in working tree"))?;
            index.remove_path(std::path::Path::new(path))?;
            touched = true;
            continue;
        }
        if flags.contains(git2::Status::WT_MODIFIED) || flags.contains(git2::Status::WT_TYPECHANGE)
        {
            let path = entry
                .path()
                .ok_or_else(|| AppError::other("non-UTF-8 path in working tree"))?;
            index.add_path(std::path::Path::new(path))?;
            touched = true;
        }
    }
    if touched {
        index.write()?;
    }
    Ok(())
}

fn untracked_overwritten_by_commit(repo: &Repository, tip: Oid) -> AppResult<Vec<String>> {
    let commit = repo.find_commit(tip)?;
    let tree = commit.tree()?;
    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(true)
        .include_ignored(false);
    let statuses = repo.statuses(Some(&mut opts))?;
    let mut blocked = Vec::new();
    for entry in statuses.iter() {
        if !entry.status().contains(git2::Status::WT_NEW) {
            continue;
        }
        let Some(path) = entry.path() else {
            continue;
        };
        let path = std::path::Path::new(path);
        if untracked_path_blocked_by_tree(&tree, path) {
            blocked.push(path.display().to_string());
        }
    }
    Ok(blocked)
}

fn untracked_path_blocked_by_tree(tree: &git2::Tree, path: &std::path::Path) -> bool {
    if tree.get_path(path).is_ok() {
        return true;
    }
    let mut prefix = std::path::PathBuf::new();
    for component in path.components() {
        prefix.push(component.as_os_str());
        let Ok(entry) = tree.get_path(&prefix) else {
            break;
        };
        if entry.kind() != Some(ObjectType::Tree) {
            return true;
        }
    }
    false
}

fn ensure_no_untracked_overwritten(repo: &Repository, tip: Oid) -> AppResult<()> {
    let blocked = untracked_overwritten_by_commit(repo, tip)?;
    if blocked.is_empty() {
        return Ok(());
    }
    let listed = blocked
        .iter()
        .take(3)
        .cloned()
        .collect::<Vec<_>>()
        .join(", ");
    let extra = if blocked.len() > 3 {
        format!(" +{} more", blocked.len() - 3)
    } else {
        String::new()
    };
    Err(AppError::other(format!(
        "untracked file{} would be overwritten by the rebase — move or remove: {listed}{extra}",
        if blocked.len() == 1 { "" } else { "s" }
    )))
}

fn restore_start_tip(
    repo: &Repository,
    start_oid: &str,
    head_ref: &Option<String>,
) -> AppResult<()> {
    let start = git2::Oid::from_str(start_oid)?;
    if let Some(name) = head_ref {
        let refname = format!("refs/heads/{name}");
        repo.reference(&refname, start, true, "interactive rebase rollback")?;
        repo.set_head(&refname)?;
    }
    let commit = repo.find_commit(start)?;
    repo.reset(commit.as_object(), ResetType::Hard, None)?;
    sync_workdir_to_head(repo)
}

fn apply_replay_tip_after_pause_write(
    repo: &Repository,
    tip: Oid,
    head_ref: &Option<String>,
    rollback_start: Option<&str>,
) -> AppResult<()> {
    ensure_no_untracked_overwritten(repo, tip)?;
    let head_before = repo.head()?.peel_to_commit()?.id();
    if let Err(error) = apply_replay_tip(repo, tip, head_ref) {
        let rolled_branch = apply_replay_tip(repo, head_before, head_ref).is_ok();
        let restored_start = match rollback_start {
            Some(start) => restore_start_tip(repo, start, head_ref).is_ok(),
            None => rolled_branch,
        };
        if rolled_branch && restored_start {
            let _ = clear_interactive_rebase_state(repo);
        }
        return Err(error);
    }
    Ok(())
}

struct RebaseReplayPause {
    tip: Oid,
    remaining: Vec<RebaseTodoEntry>,
    built_any: bool,
    label: String,
}

struct RebaseReplayOutcome {
    tip: Oid,
    pause_at: Option<RebaseReplayPause>,
}

enum RebaseReplayContext {
    Initial,
    ContinuingFromEdit,
}

fn replay_interactive_todo(
    repo: &Repository,
    todo: &[RebaseTodoEntry],
    mut parent_oid: Oid,
    mut built_any: bool,
    context: RebaseReplayContext,
) -> AppResult<RebaseReplayOutcome> {
    let sig = super::commit::default_signature(repo)?;
    for (offset, entry) in todo.iter().enumerate() {
        if entry.action == "drop" {
            continue;
        }
        let commit = repo.find_commit(git2::Oid::from_str(&entry.oid)?)?;
        let parent = repo.find_commit(parent_oid)?;
        let mut work_index = repo.cherrypick_commit(&commit, &parent, 0, None)?;
        if work_index.has_conflicts() {
            let summary = commit.summary().unwrap_or("");
            let message = match context {
                RebaseReplayContext::Initial => format!(
                    "'{summary}' would conflict at this position — reorder or drop it (nothing was changed)"
                ),
                RebaseReplayContext::ContinuingFromEdit => format!(
                    "'{summary}' conflicts with the commit you're replaying — resolve at this stop or abort the rebase"
                ),
            };
            return Err(AppError::Conflict(message));
        }
        let tree = repo.find_tree(work_index.write_tree_to(repo)?)?;
        let squashing = matches!(entry.action.as_str(), "squash" | "fixup");
        if squashing {
            if !built_any {
                return Err(AppError::other(
                    "cannot squash the first commit — there is no earlier commit to fold it into",
                ));
            }
            let message = if entry.action == "fixup" {
                parent.message().unwrap_or("").to_string()
            } else {
                match entry.message.as_deref().map(str::trim) {
                    Some(m) if !m.is_empty() => m.to_string(),
                    _ => format!(
                        "{}\n\n{}",
                        parent.message().unwrap_or("").trim_end(),
                        commit.message().unwrap_or("")
                    ),
                }
            };
            let grandparents: Vec<git2::Commit> = parent.parents().collect();
            let parent_refs: Vec<&git2::Commit> = grandparents.iter().collect();
            parent_oid = super::sign::create_commit(
                repo,
                None,
                &parent.author(),
                &sig,
                &message,
                &tree,
                &parent_refs,
            )?;
        } else {
            let message = match entry.message.as_deref().map(str::trim) {
                Some(m) if entry.action == "reword" && !m.is_empty() => m.to_string(),
                _ => commit.message().unwrap_or("").to_string(),
            };
            parent_oid = super::sign::create_commit(
                repo,
                None,
                &commit.author(),
                &sig,
                &message,
                &tree,
                &[&parent],
            )?;
            built_any = true;
            if entry.action == "edit" {
                return Ok(RebaseReplayOutcome {
                    tip: parent_oid,
                    pause_at: Some(RebaseReplayPause {
                        tip: parent_oid,
                        remaining: todo[offset + 1..].to_vec(),
                        built_any,
                        label: commit.summary().unwrap_or("").to_string(),
                    }),
                });
            }
        }
    }
    Ok(RebaseReplayOutcome {
        tip: parent_oid,
        pause_at: None,
    })
}

fn apply_replay_tip(repo: &Repository, tip: Oid, head_ref: &Option<String>) -> AppResult<()> {
    let rollback = repo.head()?.peel_to_commit()?.id();
    if let Some(name) = head_ref {
        let refname = format!("refs/heads/{name}");
        repo.reference(&refname, tip, true, "interactive rebase")?;
        repo.set_head(&refname)?;
    }
    let commit = repo.find_commit(tip)?;
    match repo.reset(commit.as_object(), ResetType::Hard, None) {
        Ok(()) => sync_workdir_to_head(repo),
        Err(error) => {
            if let Some(name) = head_ref {
                let refname = format!("refs/heads/{name}");
                let _ = repo.reference(&refname, rollback, true, "interactive rebase rollback");
                let _ = repo.set_head(&refname);
            }
            Err(error.into())
        }
    }
}

fn restore_interactive_rebase_start(
    repo: &Repository,
    state: &InteractiveRebaseState,
) -> AppResult<()> {
    ensure_interactive_rebase_head(repo, state)?;
    let start = git2::Oid::from_str(&state.start_oid)?;
    if let Some(name) = &state.head_ref {
        let refname = format!("refs/heads/{name}");
        repo.reference(&refname, start, true, "interactive rebase abort")?;
        repo.set_head(&refname)?;
    }
    let start_commit = repo.find_commit(start)?;
    repo.reset(start_commit.as_object(), ResetType::Hard, None)?;
    sync_workdir_to_head(repo)
}

fn write_pause_state(
    repo: &Repository,
    base: &str,
    start_oid: &str,
    head_ref: &Option<String>,
    pause: &RebaseReplayPause,
) -> AppResult<()> {
    write_interactive_rebase_state(
        repo,
        &InteractiveRebaseState {
            base_oid: base.to_string(),
            start_oid: start_oid.to_string(),
            head_ref: head_ref.clone(),
            parent_oid: pause.tip.to_string(),
            remaining: pause.remaining.clone(),
            built_any: pause.built_any,
        },
    )
}

const DETAIL_CACHE_CAP: usize = 4096;

struct DetailEntry {
    local_oid: String,
    upstream_oid: Option<String>,
    ahead: usize,
    behind: usize,
    last_commit_time: i64,
    used: u64,
}

#[derive(Default)]
struct DetailCache {
    tick: u64,
    entries: HashMap<(String, String), DetailEntry>,
}

fn detail_cache() -> &'static Mutex<DetailCache> {
    static CACHE: OnceLock<Mutex<DetailCache>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(DetailCache::default()))
}

fn cached_detail(
    path: &str,
    name: &str,
    local_oid: &str,
    upstream_oid: Option<&str>,
) -> Option<(usize, usize, i64)> {
    let mut cache = detail_cache().lock().ok()?;
    cache.tick += 1;
    let tick = cache.tick;
    let entry = cache
        .entries
        .get_mut(&(path.to_string(), name.to_string()))?;
    if entry.local_oid != local_oid || entry.upstream_oid.as_deref() != upstream_oid {
        return None;
    }
    entry.used = tick;
    Some((entry.ahead, entry.behind, entry.last_commit_time))
}

fn remember_detail(
    path: &str,
    name: &str,
    local_oid: &str,
    upstream_oid: Option<&str>,
    ahead: usize,
    behind: usize,
    last_commit_time: i64,
) {
    let Ok(mut cache) = detail_cache().lock() else {
        return;
    };
    cache.tick += 1;
    let tick = cache.tick;
    cache.entries.insert(
        (path.to_string(), name.to_string()),
        DetailEntry {
            local_oid: local_oid.to_string(),
            upstream_oid: upstream_oid.map(String::from),
            ahead,
            behind,
            last_commit_time,
            used: tick,
        },
    );
    if cache.entries.len() > DETAIL_CACHE_CAP {
        let mut by_age: Vec<(String, String)> = cache.entries.keys().cloned().collect();
        by_age.sort_by_key(|key| cache.entries.get(key).map(|entry| entry.used).unwrap_or(0));
        let excess = cache.entries.len() - DETAIL_CACHE_CAP;
        for key in by_age.into_iter().take(excess) {
            cache.entries.remove(&key);
        }
    }
}

fn resolve_detail(
    repo: &Repository,
    path: &str,
    name: &str,
    local_oid: Oid,
    upstream_oid: Option<Oid>,
) -> (usize, usize, i64) {
    let local_key = local_oid.to_string();
    let upstream_key = upstream_oid.map(|oid| oid.to_string());
    if let Some(hit) = cached_detail(path, name, &local_key, upstream_key.as_deref()) {
        return hit;
    }
    let (ahead, behind) = match upstream_oid {
        Some(up) => repo.graph_ahead_behind(local_oid, up).unwrap_or((0, 0)),
        None => (0, 0),
    };
    let last_commit_time = repo
        .find_commit(local_oid)
        .map(|commit| commit.time().seconds())
        .unwrap_or(0);
    remember_detail(
        path,
        name,
        &local_key,
        upstream_key.as_deref(),
        ahead,
        behind,
        last_commit_time,
    );
    (ahead, behind, last_commit_time)
}

fn branch_row(
    repo: &Repository,
    path: &str,
    branch: &git2::Branch,
    kind: BranchType,
    detailed: bool,
) -> AppResult<Option<BranchInfo>> {
    let name = match branch.name()? {
        Some(name) => name.to_string(),
        None => return Ok(None),
    };
    let is_remote = kind == BranchType::Remote;
    if is_remote && name.ends_with("/HEAD") {
        return Ok(None);
    }
    let Some(local_oid) = branch.get().target() else {
        return Ok(None);
    };
    let is_head = branch.is_head();
    let (upstream, upstream_oid) = if is_remote {
        (None, None)
    } else {
        match branch.upstream() {
            Ok(up) => (up.name()?.map(String::from), up.get().target()),
            Err(_) => (None, None),
        }
    };
    let local_key = local_oid.to_string();
    let upstream_key = upstream_oid.map(|oid| oid.to_string());
    let (ahead, behind, last_commit_time) =
        match cached_detail(path, &name, &local_key, upstream_key.as_deref()) {
            Some(hit) => hit,
            None if detailed || is_head => {
                resolve_detail(repo, path, &name, local_oid, upstream_oid)
            }
            None => (0, 0, 0),
        };
    Ok(Some(BranchInfo {
        is_head,
        name,
        is_remote,
        upstream,
        ahead,
        behind,
        target_oid: local_key,
        last_commit_time,
    }))
}

pub fn list(path: &str) -> AppResult<Vec<BranchInfo>> {
    let repo = super::repo::open(path)?;
    let mut result = Vec::new();
    for entry in repo.branches(None)? {
        let (branch, kind) = entry?;
        if let Some(row) = branch_row(&repo, path, &branch, kind, true)? {
            result.push(row);
        }
    }
    result.sort_by(|a, b| (a.is_remote, &a.name).cmp(&(b.is_remote, &b.name)));
    Ok(result)
}

pub fn list_light(path: &str) -> AppResult<Vec<BranchInfo>> {
    let repo = super::repo::open(path)?;
    let mut result = Vec::new();
    for entry in repo.branches(None)? {
        let (branch, kind) = entry?;
        if let Some(row) = branch_row(&repo, path, &branch, kind, false)? {
            result.push(row);
        }
    }
    result.sort_by(|a, b| (a.is_remote, &a.name).cmp(&(b.is_remote, &b.name)));
    Ok(result)
}

pub fn details(path: &str) -> AppResult<Vec<BranchDetail>> {
    let repo = super::repo::open(path)?;
    let mut result = Vec::new();
    for entry in repo.branches(Some(BranchType::Local))? {
        let (branch, _) = entry?;
        let Some(name) = branch.name()? else {
            continue;
        };
        let Some(local_oid) = branch.get().target() else {
            continue;
        };
        let upstream_oid = branch.upstream().ok().and_then(|up| up.get().target());
        let (ahead, behind, last_commit_time) =
            resolve_detail(&repo, path, name, local_oid, upstream_oid);
        result.push(BranchDetail {
            name: name.to_string(),
            ahead,
            behind,
            last_commit_time,
        });
    }
    Ok(result)
}

pub fn create(path: &str, name: &str, from_oid: Option<&str>, checkout: bool) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    let commit = match from_oid {
        Some(oid) => repo.find_commit(git2::Oid::from_str(oid)?)?,
        None => repo
            .head()
            .map_err(|_| AppError::other("cannot branch: repository has no commits"))?
            .peel_to_commit()?,
    };
    repo.branch(name, &commit, false)?;
    if checkout {
        checkout_branch(path, name)?;
    }
    Ok(())
}

pub fn delete(path: &str, name: &str, remote: bool) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    let kind = if remote {
        BranchType::Remote
    } else {
        BranchType::Local
    };
    let mut branch = repo.find_branch(name, kind)?;
    branch.delete()?;
    Ok(())
}

pub fn rename(path: &str, old_name: &str, new_name: &str) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    let mut branch = repo.find_branch(old_name, BranchType::Local)?;
    branch.rename(new_name, false)?;
    Ok(())
}

pub fn checkout_branch(path: &str, name: &str) -> AppResult<()> {
    super::misc::with_submodule_sync(path, || checkout_branch_impl(path, name))
}

fn checkout_branch_impl(path: &str, name: &str) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    clear_stale_squash_session(&repo);

    if let Ok(remote_branch) = repo.find_branch(name, BranchType::Remote) {
        let local_name = local_name_of(name);
        let remote_commit = remote_branch.get().peel_to_commit()?;
        match repo.find_branch(local_name, BranchType::Local) {
            Err(_) => {
                let mut local = repo.branch(local_name, &remote_commit, false)?;
                local.set_upstream(Some(name))?;
            }
            Ok(mut local) => {
                if local.upstream().is_err() {
                    local.set_upstream(Some(name))?;
                }
                refuse_if_checked_out_elsewhere(&repo, local_name)?;
                let local_oid = local
                    .get()
                    .target()
                    .ok_or_else(|| AppError::other("branch has no target"))?;
                if local_oid != remote_commit.id()
                    && repo.graph_descendant_of(remote_commit.id(), local_oid)?
                {
                    return fast_forward_and_checkout(&repo, local_name, &remote_commit);
                }
            }
        }
        refuse_if_checked_out_elsewhere(&repo, local_name)?;
        return do_checkout(&repo, &format!("refs/heads/{local_name}"));
    }

    refuse_if_checked_out_elsewhere(&repo, name)?;
    do_checkout(&repo, &format!("refs/heads/{name}"))
}

fn refuse_if_checked_out_elsewhere(repo: &Repository, branch: &str) -> AppResult<()> {
    match super::worktree::checked_out_elsewhere(repo, branch) {
        Some(location) => Err(AppError::other(format!(
            "'{branch}' is already checked out in the worktree at {location}. Switch to that worktree to work on it, or check out a different branch here."
        ))),
        None => Ok(()),
    }
}

fn local_name_of(remote_branch: &str) -> &str {
    remote_branch
        .split_once('/')
        .map(|(_, rest)| rest)
        .unwrap_or(remote_branch)
}

pub fn resolve_branch_ref<'repo>(
    repo: &'repo Repository,
    name: &str,
) -> AppResult<git2::Reference<'repo>> {
    if let Ok(local) = repo.find_reference(&format!("refs/heads/{name}")) {
        return Ok(local);
    }
    if let Ok(remote) = repo.find_reference(&format!("refs/remotes/{name}")) {
        return Ok(remote);
    }
    Ok(repo.resolve_reference_from_short_name(name)?)
}

pub fn can_fast_forward(path: &str, target: &str, source: &str) -> AppResult<bool> {
    let repo = super::repo::open(path)?;
    let target_oid = resolve_branch_ref(&repo, target)?.peel_to_commit()?.id();
    let source_oid = resolve_branch_ref(&repo, source)?.peel_to_commit()?.id();
    let (target_unique, source_unique) = repo.graph_ahead_behind(target_oid, source_oid)?;
    Ok(target_unique == 0 && source_unique > 0)
}

fn fast_forward_and_checkout(
    repo: &Repository,
    local_name: &str,
    target: &git2::Commit,
) -> AppResult<()> {
    let refname = format!("refs/heads/{local_name}");
    let previous = super::hooks::head(repo);
    let mut builder = CheckoutBuilder::new();
    builder.safe();
    repo.checkout_tree(target.as_object(), Some(&mut builder))?;
    repo.reference(
        &refname,
        target.id(),
        true,
        &format!("checkout: fast-forward {local_name} to its upstream"),
    )?;
    repo.set_head(&refname)?;
    let _ = super::lfs::smudge_repo(repo);
    super::hooks::post_checkout(repo, &previous, true);
    Ok(())
}

fn do_checkout(repo: &Repository, refname: &str) -> AppResult<()> {
    let previous = super::hooks::head(repo);
    let obj = repo.revparse_single(refname)?;
    let mut builder = CheckoutBuilder::new();
    builder.safe();
    repo.checkout_tree(&obj, Some(&mut builder))?;
    repo.set_head(refname)?;
    let _ = super::lfs::smudge_repo(repo);
    super::hooks::post_checkout(repo, &previous, true);
    Ok(())
}

pub fn checkout_detached(path: &str, rev: &str) -> AppResult<()> {
    super::misc::with_submodule_sync(path, || checkout_detached_impl(path, rev))
}

fn checkout_detached_impl(path: &str, rev: &str) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    clear_stale_squash_session(&repo);
    let previous = super::hooks::head(&repo);
    let obj = repo.revparse_single(rev)?;
    let commit = obj.peel(git2::ObjectType::Commit)?;
    let mut builder = CheckoutBuilder::new();
    builder.safe();
    repo.checkout_tree(&commit, Some(&mut builder))?;
    repo.set_head_detached(commit.id())?;
    let _ = super::lfs::smudge_repo(&repo);
    super::hooks::post_checkout(&repo, &previous, true);
    Ok(())
}

pub fn merge(path: &str, branch: &str, no_ff: bool, squash: bool) -> AppResult<OpOutcome> {
    super::misc::with_submodule_sync(path, || merge_impl(path, branch, no_ff, squash))
}

fn tracked_worktree_paths_differing_from_index(repo: &Repository) -> AppResult<Vec<String>> {
    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(false).include_ignored(false);
    let statuses = repo.statuses(Some(&mut opts))?;
    let mut paths = Vec::new();
    for entry in statuses.iter() {
        let flags = entry.status();
        if flags.contains(git2::Status::WT_MODIFIED)
            || flags.contains(git2::Status::WT_DELETED)
            || flags.contains(git2::Status::WT_RENAMED)
            || flags.contains(git2::Status::WT_TYPECHANGE)
        {
            if let Some(path) = entry.path() {
                paths.push(path.to_string());
            }
        }
    }
    Ok(paths)
}

const SQUASH_PENDING_FILE: &str = "gitmoire-squash-pending.json";

#[derive(Clone, Serialize, Deserialize)]
struct SquashPending {
    head_oid: String,
    branch: Option<String>,
    undo_token: String,
}

fn squash_pending_path(repo: &Repository) -> std::path::PathBuf {
    repo.path().join(SQUASH_PENDING_FILE)
}

fn read_squash_pending(repo: &Repository) -> Option<SquashPending> {
    let text = std::fs::read_to_string(squash_pending_path(repo)).ok()?;
    serde_json::from_str(&text).ok()
}

fn write_squash_pending(repo: &Repository, pending: &SquashPending) -> AppResult<()> {
    std::fs::write(
        squash_pending_path(repo),
        serde_json::to_string(pending).map_err(|e| AppError::other(e.to_string()))?,
    )?;
    Ok(())
}

fn clear_squash_pending_file(repo: &Repository) {
    let path = squash_pending_path(repo);
    if path.exists() {
        let _ = std::fs::remove_file(path);
    }
}

fn clear_squash_message(repo: &Repository) {
    let squash_msg = repo.path().join("SQUASH_MSG");
    if squash_msg.exists() {
        let _ = std::fs::remove_file(squash_msg);
    }
}

pub fn delete_squash_undo_token(repo: &Repository, undo_token: &str) -> AppResult<()> {
    if !undo_token.starts_with("refs/gitmoire/squash-undo/")
        || !git2::Reference::is_valid_name(undo_token)
    {
        return Ok(());
    }
    for suffix in ["work", "index", "staged"] {
        let name = format!("{undo_token}/{suffix}");
        if let Ok(mut reference) = repo.find_reference(&name) {
            let _ = reference.delete();
        }
    }
    Ok(())
}

fn squash_session_still_active(repo: &Repository, pending: &SquashPending) -> bool {
    let Ok(head) = repo.head().and_then(|h| h.peel_to_commit()) else {
        return false;
    };
    if head.id().to_string() != pending.head_oid {
        return false;
    }
    if pending.branch.as_deref() != head_branch_name(repo).as_deref() {
        return false;
    }
    let Ok(mut index) = repo.index() else {
        return false;
    };
    if index.has_conflicts() {
        return true;
    }
    let Ok(head_tree) = head.tree() else {
        return false;
    };
    index.write_tree().ok() != Some(head_tree.id())
}

pub fn squash_merge_pending(repo: &Repository) -> bool {
    read_squash_pending(repo).is_some_and(|pending| squash_session_still_active(repo, &pending))
}

fn clear_stale_squash_session(repo: &Repository) {
    let Some(pending) = read_squash_pending(repo) else {
        return;
    };
    if squash_session_still_active(repo, &pending) {
        return;
    }
    let _ = delete_squash_undo_token(repo, &pending.undo_token);
    clear_squash_pending_file(repo);
    clear_squash_message(repo);
}

pub fn finalize_squash_after_commit(repo: &Repository) {
    let Some(pending) = read_squash_pending(repo) else {
        clear_squash_message(repo);
        return;
    };
    let _ = delete_squash_undo_token(repo, &pending.undo_token);
    clear_squash_pending_file(repo);
    clear_squash_message(repo);
}

pub fn squash_merge_message(path: &str) -> AppResult<Option<String>> {
    let repo = super::repo::open(path)?;
    if !squash_merge_pending(&repo) {
        return Ok(None);
    }
    let squash = repo.path().join("SQUASH_MSG");
    if !squash.exists() {
        return Ok(None);
    }
    let raw = std::fs::read_to_string(squash)?;
    let message = raw
        .lines()
        .filter(|line| !line.starts_with('#'))
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string();
    Ok((!message.is_empty()).then_some(message))
}

fn tracked_paths_with_tree_changes(repo: &Repository) -> AppResult<Vec<String>> {
    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(false).include_ignored(false);
    let statuses = repo.statuses(Some(&mut opts))?;
    let mut paths = Vec::new();
    for entry in statuses.iter() {
        if entry.status().is_empty() {
            continue;
        }
        if let Some(path) = entry.path() {
            paths.push(path.to_string());
        }
    }
    Ok(paths)
}

fn ensure_tracked_clean_for_squash(repo: &Repository) -> AppResult<()> {
    let paths = tracked_paths_with_tree_changes(repo)?;
    if paths.is_empty() {
        return Ok(());
    }
    let listed = paths.iter().take(3).cloned().collect::<Vec<_>>().join(", ");
    let extra = if paths.len() > 3 {
        format!(" +{} more", paths.len() - 3)
    } else {
        String::new()
    };
    Err(AppError::other(format!(
        "commit or stash your changes before squash merge — tracked files have local changes: {listed}{extra}"
    )))
}

pub fn merge_squash_undo(path: &str, undo_token: &str) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    if !undo_token.starts_with("refs/gitmoire/squash-undo/")
        || !git2::Reference::is_valid_name(undo_token)
    {
        return Err(AppError::other("invalid squash undo token"));
    }
    let work_oid = repo
        .find_reference(&format!("{undo_token}/work"))?
        .target()
        .ok_or_else(|| AppError::other("missing squash undo worktree ref"))?;
    let index_oid = repo
        .find_reference(&format!("{undo_token}/index"))?
        .target()
        .ok_or_else(|| AppError::other("missing squash undo index ref"))?;
    let staged_oid = repo
        .find_reference(&format!("{undo_token}/staged"))?
        .target()
        .ok_or_else(|| AppError::other("missing squash undo staged ref"))?;
    let head_oid = repo.head()?.peel_to_commit()?.id();
    if head_oid != work_oid {
        return Err(AppError::other(
            "can't undo the squash merge — new commits were made afterward",
        ));
    }
    let current_index = repo.index()?.write_tree()?;
    if current_index != staged_oid {
        return Err(AppError::other(
            "can't undo the squash merge — the index changed since the squash",
        ));
    }
    let dirty = tracked_worktree_paths_differing_from_index(&repo)?;
    if !dirty.is_empty() {
        let listed = dirty.iter().take(3).cloned().collect::<Vec<_>>().join(", ");
        let extra = if dirty.len() > 3 {
            format!(" +{} more", dirty.len() - 3)
        } else {
            String::new()
        };
        return Err(AppError::other(format!(
            "can't undo the squash merge — commit or discard unstaged changes first: {listed}{extra}"
        )));
    }
    let work_commit = repo.find_commit(work_oid)?;
    let index_tree = repo.find_tree(index_oid)?;
    repo.reset(work_commit.as_object(), ResetType::Hard, None)?;
    let mut idx = repo.index()?;
    idx.read_tree(&index_tree)?;
    idx.write()?;
    let mut builder = git2::build::CheckoutBuilder::new();
    builder.force();
    repo.checkout_index(Some(&mut idx), Some(&mut builder))?;
    delete_squash_undo_token(&repo, undo_token)?;
    clear_squash_pending_file(&repo);
    clear_squash_message(&repo);
    Ok(())
}

fn save_squash_undo(repo: &Repository) -> AppResult<String> {
    let work = repo.head()?.peel_to_commit()?.id();
    let index = repo.index()?.write_tree()?;
    let base = format!(
        "refs/gitmoire/squash-undo/{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    );
    repo.reference(
        &format!("{base}/work"),
        work,
        false,
        "gitmoire: squash merge undo worktree",
    )?;
    repo.reference(
        &format!("{base}/index"),
        index,
        false,
        "gitmoire: squash merge undo index",
    )?;
    Ok(base)
}

fn record_squash_staged(repo: &Repository, undo_token: &str) -> AppResult<()> {
    let staged = repo.index()?.write_tree()?;
    repo.reference(
        &format!("{undo_token}/staged"),
        staged,
        false,
        "gitmoire: squash merge undo staged index",
    )?;
    Ok(())
}

fn squash_messages(
    repo: &Repository,
    head: &git2::Commit,
    theirs: &git2::Commit,
) -> AppResult<String> {
    let mut revwalk = repo.revwalk()?;
    revwalk.push(theirs.id())?;
    revwalk.hide(head.id())?;
    let mut messages = Vec::new();
    for oid in revwalk {
        let commit = repo.find_commit(oid?)?;
        messages.push(commit.message().unwrap_or("").to_string());
    }
    messages.reverse();
    Ok(messages.join("\n\n"))
}

fn merge_squash_impl(path: &str, branch: &str) -> AppResult<OpOutcome> {
    let repo = super::repo::open(path)?;
    clear_stale_squash_session(&repo);
    ensure_tracked_clean_for_squash(&repo)?;
    let reference = resolve_branch_ref(&repo, branch)?;
    let annotated = repo.reference_to_annotated_commit(&reference)?;
    let (analysis, _pref) = repo.merge_analysis(&[&annotated])?;
    if analysis.is_up_to_date() {
        return Ok(OpOutcome::status_message(
            "up_to_date",
            format!("Already up to date with {branch}"),
        ));
    }
    let undo_token = save_squash_undo(&repo)?;
    let head = repo.head()?.peel_to_commit()?;
    let theirs = reference.peel_to_commit()?;
    repo.merge(&[&annotated], None, None)?;
    let had_conflicts = repo.index()?.has_conflicts();
    let message = squash_messages(&repo, &head, &theirs)?;
    std::fs::write(repo.path().join("SQUASH_MSG"), format!("{message}\n"))?;
    repo.cleanup_state()?;
    write_squash_pending(
        &repo,
        &SquashPending {
            head_oid: repo.head()?.peel_to_commit()?.id().to_string(),
            branch: head_branch_name(&repo),
            undo_token: undo_token.clone(),
        },
    )?;
    if had_conflicts {
        return Ok(OpOutcome {
            status: "conflicts".into(),
            message: format!("Squash merge of {branch} has conflicts to resolve"),
            undo_token: None,
        });
    }
    record_squash_staged(&repo, &undo_token)?;
    Ok(OpOutcome {
        status: "squash".into(),
        message,
        undo_token: Some(undo_token),
    })
}

fn merge_impl(path: &str, branch: &str, no_ff: bool, squash: bool) -> AppResult<OpOutcome> {
    if squash {
        return merge_squash_impl(path, branch);
    }
    let repo = super::repo::open(path)?;
    let reference = resolve_branch_ref(&repo, branch)?;
    let annotated = repo.reference_to_annotated_commit(&reference)?;
    let (analysis, _pref) = repo.merge_analysis(&[&annotated])?;

    if analysis.is_up_to_date() {
        return Ok(OpOutcome {
            status: "up_to_date".into(),
            message: format!("Already up to date with {branch}"),
            undo_token: None,
        });
    }

    if analysis.is_fast_forward() && !no_ff {
        let target = annotated.id();
        let target_commit = repo.find_commit(target)?;
        let mut builder = CheckoutBuilder::new();
        builder.safe();
        repo.checkout_tree(target_commit.as_object(), Some(&mut builder))?;
        let mut head_ref = repo.head()?;
        head_ref.set_target(target, &format!("fast-forward merge {branch}"))?;
        let _ = super::lfs::smudge_repo(&repo);
        super::hooks::post(&repo, "post-merge", &["0"]);
        return Ok(OpOutcome {
            status: "fast_forward".into(),
            message: format!("Fast-forwarded to {branch}"),
            undo_token: None,
        });
    }

    let sig = super::commit::default_signature(&repo)?;
    repo.merge(&[&annotated], None, None)?;
    let index = repo.index()?;
    if index.has_conflicts() {
        return Ok(OpOutcome {
            status: "conflicts".into(),
            message: format!("Merge of {branch} has conflicts to resolve"),
            undo_token: None,
        });
    }

    let mut index = repo.index()?;
    let tree = repo.find_tree(index.write_tree()?)?;
    let head_ref = repo.head()?;
    let into = head_ref.shorthand().unwrap_or("HEAD").to_string();
    let head_commit = head_ref.peel_to_commit()?;
    let their_commit = reference.peel_to_commit()?;
    super::sign::create_commit(
        &repo,
        Some("HEAD"),
        &sig,
        &sig,
        &format!("Merge branch '{branch}' into {into}"),
        &tree,
        &[&head_commit, &their_commit],
    )?;
    repo.cleanup_state()?;
    super::hooks::post(&repo, "post-merge", &["0"]);
    Ok(OpOutcome {
        status: "ok".into(),
        message: format!("Merged {branch}"),
        undo_token: None,
    })
}

pub fn abort_merge(path: &str) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    if let Some(pending) = read_squash_pending(&repo) {
        if squash_merge_pending(&repo) {
            let paths = tracked_paths_with_tree_changes(&repo)?;
            let undo_token = pending.undo_token.clone();
            let abort_body = || {
                delete_squash_undo_token(&repo, &undo_token)?;
                clear_squash_pending_file(&repo);
                clear_squash_message(&repo);
                repo.cleanup_state()?;
                let head = repo.head()?.peel(git2::ObjectType::Commit)?;
                repo.reset(&head, ResetType::Hard, None)?;
                clear_pick_queue(&repo)?;
                Ok(())
            };
            if paths.is_empty() {
                abort_body()?;
            } else {
                let refs: Vec<&str> = paths.iter().map(String::as_str).collect();
                super::discard::record(&repo, &refs, false, abort_body)?;
            }
            return Ok(());
        }
        clear_stale_squash_session(&repo);
    }
    let head = repo.head()?.peel(git2::ObjectType::Commit)?;
    repo.reset(&head, ResetType::Hard, None)?;
    repo.cleanup_state()?;
    clear_pick_queue(&repo)?;
    Ok(())
}

pub fn merge_continue(path: &str) -> AppResult<OpOutcome> {
    super::misc::with_submodule_sync(path, || merge_continue_impl(path))
}

fn merge_continue_impl(path: &str) -> AppResult<OpOutcome> {
    let repo = super::repo::open(path)?;
    if repo.state() != git2::RepositoryState::Merge {
        return Err(AppError::other("Not in the middle of a merge"));
    }
    let index = repo.index()?;
    if index.has_conflicts() {
        return Ok(OpOutcome {
            status: "conflicts".into(),
            message: "Conflicts are still unresolved.".into(),
            undo_token: None,
        });
    }
    drop(index);
    let message = super::commit::merge_message(path)?.unwrap_or_else(|| "Merge".into());
    super::commit::commit(path, &message, false)?;
    super::hooks::post(&repo, "post-merge", &["0"]);
    Ok(OpOutcome {
        status: "ok".into(),
        message: "Merge complete".into(),
        undo_token: None,
    })
}

pub fn rebase(path: &str, upstream: &str) -> AppResult<OpOutcome> {
    super::misc::with_submodule_sync(path, || rebase_impl(path, upstream))
}

fn rebase_impl(path: &str, upstream: &str) -> AppResult<OpOutcome> {
    let repo = super::repo::open(path)?;
    let reference = resolve_branch_ref(&repo, upstream)?;
    let upstream_annotated = repo.reference_to_annotated_commit(&reference)?;
    let sig = repo.signature()?;

    let mut opts = git2::RebaseOptions::new();
    let mut rebase = repo.rebase(None, Some(&upstream_annotated), None, Some(&mut opts))?;

    while let Some(op) = rebase.next() {
        op?;
        let index = repo.index()?;
        if index.has_conflicts() {
            return Ok(OpOutcome {
                status: "conflicts".into(),
                message: "Rebase paused on conflicts. Resolve them, then continue.".into(),
                undo_token: None,
            });
        }
        commit_rebase_step(&repo, &mut rebase, &sig)?;
    }
    rebase.finish(Some(&sig))?;
    Ok(OpOutcome {
        status: "ok".into(),
        message: format!("Rebased onto {upstream}"),
        undo_token: None,
    })
}

fn commit_rebase_step(
    repo: &Repository,
    rebase: &mut git2::Rebase<'_>,
    committer: &git2::Signature<'_>,
) -> AppResult<()> {
    let Some(current) = rebase.operation_current() else {
        return Ok(());
    };
    let Some(op) = rebase.nth(current) else {
        return Ok(());
    };
    let original = repo.find_commit(op.id())?;
    let mut index = repo.index()?;
    if index.has_conflicts() {
        return Err(AppError::other(
            "Conflicts are still unresolved — resolve them before continuing the rebase",
        ));
    }
    let tree = repo.find_tree(index.write_tree()?)?;
    let head = repo.head()?.peel_to_commit()?;
    if tree.id() == head.tree_id() {
        return Ok(());
    }
    let oid = super::sign::create_commit(
        repo,
        Some("HEAD"),
        &original.author(),
        committer,
        &String::from_utf8_lossy(original.message_bytes()),
        &tree,
        &[&head],
    )?;
    let rewritten = repo.path().join("rebase-merge").join("rewritten");
    if rewritten.parent().is_some_and(|dir| dir.exists()) {
        use std::io::Write;
        let mut file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(rewritten)?;
        writeln!(file, "{} {oid}", original.id())?;
    }
    Ok(())
}

fn interactive_rebase_dir(repo: &Repository) -> Option<std::path::PathBuf> {
    let dir = repo.path().join("rebase-merge");
    dir.join("interactive").exists().then_some(dir)
}

fn rebase_continue_via_cli(
    path: &str,
    repo: &Repository,
    dir: &std::path::Path,
) -> AppResult<OpOutcome> {
    if repo.index()?.has_conflicts() {
        return Ok(OpOutcome {
            status: "conflicts".into(),
            message: "Conflicts are still unresolved.".into(),
            undo_token: None,
        });
    }
    crate::proc::hidden("git")
        .arg("--version")
        .output()
        .map_err(|e| AppError::other(format!("could not run git: {e}")))?;
    if dir.join("amend").exists() {
        let head_tree = repo.head()?.peel_to_tree()?.id();
        let index_tree = repo.index()?.write_tree()?;
        if head_tree != index_tree {
            super::commit::amend(path, None, true, false)?;
        }
    }
    let output = crate::proc::hidden("git")
        .args(["rebase", "--continue"])
        .current_dir(path)
        .env("GIT_EDITOR", "true")
        .env("GIT_SEQUENCE_EDITOR", "true")
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()
        .map_err(|e| AppError::other(format!("could not run git: {e}")))?;
    let repo = super::repo::open(path)?;
    if repo.index()?.has_conflicts() {
        return Ok(OpOutcome {
            status: "conflicts".into(),
            message: "Rebase paused on conflicts. Resolve them, then continue.".into(),
            undo_token: None,
        });
    }
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(AppError::other(if stderr.is_empty() {
            "git rebase --continue failed".to_string()
        } else {
            stderr
        }));
    }
    if repo.path().join("rebase-merge").exists() {
        return Ok(OpOutcome {
            status: "ok".into(),
            message: "Rebase stopped again. Make your changes, then continue.".into(),
            undo_token: None,
        });
    }
    Ok(OpOutcome {
        status: "ok".into(),
        message: "Rebase complete".into(),
        undo_token: None,
    })
}

pub fn rebase_continue(path: &str) -> AppResult<OpOutcome> {
    super::misc::with_submodule_sync(path, || rebase_continue_impl(path))
}

fn rebase_continue_impl(path: &str) -> AppResult<OpOutcome> {
    let repo = super::repo::open(path)?;
    if read_interactive_rebase_state(&repo)?.is_some() {
        return rebase_interactive_continue(path);
    }
    if let Some(dir) = interactive_rebase_dir(&repo) {
        return rebase_continue_via_cli(path, &repo, &dir);
    }
    let sig = repo.signature()?;
    let mut rebase = repo.open_rebase(None)?;

    {
        let index = repo.index()?;
        if index.has_conflicts() {
            return Ok(OpOutcome {
                status: "conflicts".into(),
                message: "Conflicts are still unresolved.".into(),
                undo_token: None,
            });
        }
    }
    commit_rebase_step(&repo, &mut rebase, &sig)?;

    while let Some(op) = rebase.next() {
        op?;
        let index = repo.index()?;
        if index.has_conflicts() {
            return Ok(OpOutcome {
                status: "conflicts".into(),
                message: "Rebase paused on conflicts. Resolve them, then continue.".into(),
                undo_token: None,
            });
        }
        commit_rebase_step(&repo, &mut rebase, &sig)?;
    }
    rebase.finish(Some(&sig))?;
    Ok(OpOutcome {
        status: "ok".into(),
        message: "Rebase complete".into(),
        undo_token: None,
    })
}

pub fn rebase_abort(path: &str) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    if let Some(state) = read_interactive_rebase_state(&repo)? {
        restore_interactive_rebase_start(&repo, &state)?;
        clear_interactive_rebase_state(&repo)?;
        return Ok(());
    }
    let mut rebase = repo.open_rebase(None)?;
    rebase.abort()?;
    Ok(())
}

const MAX_INTERACTIVE_COMMITS: usize = 500;

pub fn rebase_commits(path: &str, base: &str) -> AppResult<Vec<CommitInfo>> {
    let repo = super::repo::open(path)?;
    let base_oid = git2::Oid::from_str(base)?;
    let head = repo.head()?.peel_to_commit()?;
    if head.id() == base_oid {
        return Ok(Vec::new());
    }
    let decorations = std::collections::HashMap::new();
    let head_oid = Some(head.id());
    let mut page: Vec<git2::Commit> = Vec::new();
    let mut current = head;
    loop {
        if current.parent_count() > 1 {
            return Err(AppError::other(format!(
                "'{}' is a merge commit — interactive rebase across merges isn't supported",
                current.summary().unwrap_or("")
            )));
        }
        let parent = current.parent(0).map_err(|_| {
            AppError::other("the selected base is not a first-parent ancestor of HEAD")
        })?;
        page.push(current);
        if page.len() > MAX_INTERACTIVE_COMMITS {
            return Err(AppError::other(
                "the rebase range is too large — pick a closer base commit",
            ));
        }
        if parent.id() == base_oid {
            break;
        }
        current = parent;
    }
    let oids: Vec<git2::Oid> = page.iter().map(|commit| commit.id()).collect();
    let on_remote = super::history::on_remote_oids(&repo, &oids);
    Ok(page
        .iter()
        .map(|commit| super::history::commit_info(commit, &decorations, head_oid, &on_remote))
        .collect())
}

fn ensure_tracked_clean(repo: &Repository) -> AppResult<()> {
    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(false).include_ignored(false);
    let statuses = repo.statuses(Some(&mut opts))?;
    if !statuses.is_empty() {
        return Err(AppError::other(
            "working tree has uncommitted changes — commit or stash them first",
        ));
    }
    Ok(())
}

pub fn rebase_interactive(
    path: &str,
    base: &str,
    todo: &[RebaseTodoEntry],
) -> AppResult<OpOutcome> {
    super::misc::with_submodule_sync(path, || rebase_interactive_start(path, base, todo))
}

pub fn rebase_interactive_continue(path: &str) -> AppResult<OpOutcome> {
    super::misc::with_submodule_sync(path, || rebase_interactive_continue_impl(path))
}

fn validate_interactive_todo(path: &str, base: &str, todo: &[RebaseTodoEntry]) -> AppResult<()> {
    let range = rebase_commits(path, base)?;
    let allowed: std::collections::HashSet<&str> = range.iter().map(|c| c.oid.as_str()).collect();
    let mut seen = std::collections::HashSet::new();
    for entry in todo {
        if !allowed.contains(entry.oid.as_str()) {
            return Err(AppError::other(
                "the rebase plan contains a commit outside the rebase range",
            ));
        }
        if !seen.insert(entry.oid.as_str()) {
            return Err(AppError::other("the rebase plan lists a commit twice"));
        }
        if !matches!(
            entry.action.as_str(),
            "pick" | "reword" | "squash" | "fixup" | "drop" | "edit"
        ) {
            return Err(AppError::other(format!(
                "unknown rebase action: {}",
                entry.action
            )));
        }
    }
    Ok(())
}

fn rebase_interactive_start(
    path: &str,
    base: &str,
    todo: &[RebaseTodoEntry],
) -> AppResult<OpOutcome> {
    let repo = super::repo::open(path)?;
    if interactive_rebase_state_path(&repo).exists() {
        return Err(AppError::other(
            "An interactive rebase is already paused — continue or abort it first",
        ));
    }
    ensure_tracked_clean(&repo)?;
    validate_interactive_todo(path, base, todo)?;
    let start_oid = repo.head()?.peel_to_commit()?.id().to_string();
    let head_ref = head_branch_name(&repo);
    let base_oid = git2::Oid::from_str(base)?;
    let replay =
        replay_interactive_todo(&repo, todo, base_oid, false, RebaseReplayContext::Initial)?;
    if let Some(pause) = replay.pause_at {
        ensure_no_untracked_overwritten(&repo, pause.tip)?;
        write_pause_state(&repo, base, &start_oid, &head_ref, &pause)?;
        apply_replay_tip_after_pause_write(&repo, pause.tip, &head_ref, Some(&start_oid))?;
        return Ok(OpOutcome::status_message(
            "paused",
            format!(
                "Stopped on {} — edit files, then continue the rebase",
                pause.label
            ),
        ));
    }
    ensure_no_untracked_overwritten(&repo, replay.tip)?;
    if let Err(error) = apply_replay_tip(&repo, replay.tip, &head_ref) {
        let _ = restore_start_tip(&repo, &start_oid, &head_ref);
        return Err(error);
    }
    Ok(OpOutcome::status_message("ok", replay.tip.to_string()))
}

fn rebase_interactive_continue_impl(path: &str) -> AppResult<OpOutcome> {
    let repo = super::repo::open(path)?;
    let state = read_interactive_rebase_state(&repo)?
        .ok_or_else(|| AppError::other("No interactive rebase is paused"))?;
    ensure_interactive_rebase_head(&repo, &state)?;
    stage_tracked_worktree_changes(&repo)?;
    let head_tree = repo.head()?.peel_to_tree()?.id();
    let index_tree = repo.index()?.write_tree()?;
    if head_tree != index_tree {
        super::commit::amend(path, None, true, false)?;
    }
    let repo = super::repo::open(path)?;
    let parent_oid = repo.head()?.peel_to_commit()?.id();
    let replay = replay_interactive_todo(
        &repo,
        &state.remaining,
        parent_oid,
        state.built_any,
        RebaseReplayContext::ContinuingFromEdit,
    );
    match replay {
        Ok(outcome) => {
            if let Some(pause) = outcome.pause_at {
                ensure_no_untracked_overwritten(&repo, pause.tip)?;
                let backup = state.clone();
                write_pause_state(
                    &repo,
                    &state.base_oid,
                    &state.start_oid,
                    &state.head_ref,
                    &pause,
                )?;
                if let Err(error) =
                    apply_replay_tip_after_pause_write(&repo, pause.tip, &state.head_ref, None)
                {
                    let _ = write_interactive_rebase_state(&repo, &backup);
                    return Err(error);
                }
                return Ok(OpOutcome::status_message(
                    "paused",
                    format!(
                        "Stopped on {} — edit files, then continue the rebase",
                        pause.label
                    ),
                ));
            }
            ensure_no_untracked_overwritten(&repo, outcome.tip)?;
            let head_before = repo.head()?.peel_to_commit()?.id();
            if let Err(error) = apply_replay_tip(&repo, outcome.tip, &state.head_ref) {
                let _ = apply_replay_tip(&repo, head_before, &state.head_ref);
                return Err(error);
            }
            clear_interactive_rebase_state(&repo)?;
            Ok(OpOutcome {
                status: "ok".into(),
                message: outcome.tip.to_string(),
                undo_token: Some(state.start_oid),
            })
        }
        Err(error) => {
            if matches!(&error, AppError::Conflict(_)) {
                write_interactive_rebase_state(&repo, &state)?;
            }
            Err(error)
        }
    }
}

fn is_trailer_line(line: &str) -> bool {
    if line.starts_with(' ') || line.starts_with('\t') {
        return true;
    }
    if line.starts_with("(cherry picked from commit ") && line.trim_end().ends_with(')') {
        return true;
    }
    match line.split_once(':') {
        Some((key, _)) => {
            !key.is_empty() && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        }
        None => false,
    }
}

fn ends_with_trailer_block(message: &str) -> bool {
    let trimmed = message.trim_end_matches('\n');
    let Some((_, footer)) = trimmed.rsplit_once("\n\n") else {
        return false;
    };
    let mut lines = footer.lines().filter(|line| !line.trim().is_empty());
    let Some(first) = lines.next() else {
        return false;
    };
    is_trailer_line(first) && lines.all(is_trailer_line)
}

fn append_pick_origin(message: &str, oid: git2::Oid) -> String {
    let mut result = message.to_string();
    if !result.is_empty() && !result.ends_with('\n') {
        result.push('\n');
    }
    if !ends_with_trailer_block(&result) {
        result.push('\n');
    }
    result.push_str(&format!("(cherry picked from commit {oid})\n"));
    result
}

pub fn cherry_pick(path: &str, oid: &str, record_origin: bool) -> AppResult<OpOutcome> {
    cherry_pick_many(path, &[oid.to_string()], record_origin)
}

fn cherry_pick_impl(path: &str, oid: &str, record_origin: bool) -> AppResult<OpOutcome> {
    let repo = super::repo::open(path)?;
    let sig = super::commit::default_signature(&repo)?;
    let commit = repo.find_commit(git2::Oid::from_str(oid)?)?;
    repo.cherrypick(&commit, None)?;

    let index = repo.index()?;
    if index.has_conflicts() {
        return Ok(OpOutcome {
            status: "conflicts".into(),
            message: "Cherry-pick has conflicts to resolve".into(),
            undo_token: None,
        });
    }

    let mut index = repo.index()?;
    let tree = repo.find_tree(index.write_tree()?)?;
    let head_commit = repo.head()?.peel_to_commit()?;
    let author = commit.author().to_owned();
    let base_message = commit.message().unwrap_or("cherry-pick");
    let message = if record_origin {
        append_pick_origin(base_message, commit.id())
    } else {
        base_message.to_string()
    };
    super::sign::create_commit(
        &repo,
        Some("HEAD"),
        &author,
        &sig,
        &message,
        &tree,
        &[&head_commit],
    )?;
    repo.cleanup_state()?;
    Ok(OpOutcome {
        status: "ok".into(),
        message: format!("Cherry-picked {}", &oid[..8.min(oid.len())]),
        undo_token: None,
    })
}

pub fn cherry_pick_many(path: &str, oids: &[String], record_origin: bool) -> AppResult<OpOutcome> {
    if oids.is_empty() {
        return Err(AppError::other("no commits to cherry-pick"));
    }
    let repo = super::repo::open(path)?;
    if repo.state() != git2::RepositoryState::Clean
        || repo.path().join("gitmoire-cherry-pick.json").exists()
    {
        return Err(AppError::other(
            "Finish or abort the current operation before cherry-picking",
        ));
    }
    for oid in oids {
        repo.find_commit(git2::Oid::from_str(oid)?)?;
    }
    super::misc::with_submodule_sync(path, || cherry_pick_many_impl(path, oids, record_origin))
}

fn cherry_pick_many_impl(path: &str, oids: &[String], record_origin: bool) -> AppResult<OpOutcome> {
    let repo = super::repo::open(path)?;
    let queue = PickQueue {
        oids: oids.to_vec(),
        record_origin,
    };
    write_pick_queue(&repo, &queue)?;
    for (applied, oid) in oids.iter().enumerate() {
        let outcome = match cherry_pick_impl(path, oid, record_origin) {
            Ok(outcome) => outcome,
            Err(e) => {
                if repo.state() == git2::RepositoryState::Clean {
                    clear_pick_queue(&repo)?;
                }
                return Err(e);
            }
        };
        if outcome.status == "conflicts" {
            let short = &oid[..8.min(oid.len())];
            let remaining = oids.len() - applied - 1;
            let rest = match remaining {
                0 => String::new(),
                1 => "; 1 more commit is waiting".into(),
                n => format!("; {n} more commits are waiting"),
            };
            return Ok(OpOutcome {
                status: "conflicts".into(),
                message: format!(
                    "Cherry-picked {applied} of {} commits. {short} has conflicts to resolve{rest}",
                    oids.len()
                ),
                undo_token: None,
            });
        }
        write_pick_queue(
            &repo,
            &PickQueue {
                oids: oids[applied + 1..].to_vec(),
                record_origin,
            },
        )?;
    }
    clear_pick_queue(&repo)?;
    Ok(OpOutcome {
        status: "ok".into(),
        message: format!("Cherry-picked {} commits", oids.len()),
        undo_token: None,
    })
}

#[derive(serde::Serialize, serde::Deserialize)]
struct PickQueue {
    oids: Vec<String>,
    record_origin: bool,
}

fn write_pick_queue(repo: &git2::Repository, queue: &PickQueue) -> AppResult<()> {
    let data = serde_json::to_vec(queue).map_err(|e| AppError::other(e.to_string()))?;
    let temporary = repo.path().join("gitmoire-cherry-pick.json.lock");
    std::fs::write(&temporary, data)?;
    std::fs::rename(temporary, repo.path().join("gitmoire-cherry-pick.json"))?;
    Ok(())
}

fn clear_pick_queue(repo: &git2::Repository) -> AppResult<()> {
    match std::fs::remove_file(repo.path().join("gitmoire-cherry-pick.json")) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.into()),
    }
}

pub fn cherry_pick_continue(path: &str) -> AppResult<OpOutcome> {
    super::misc::with_submodule_sync(path, || {
        let repo = super::repo::open(path)?;
        if repo.state() == git2::RepositoryState::CherryPickSequence {
            return Ok(OpOutcome {
                status: "up_to_date".into(),
                message: "All conflicts resolved. This cherry-pick was started outside gitmoire; run git cherry-pick --continue to finish it.".into(),
                undo_token: None,
            });
        }
        if repo.state() != git2::RepositoryState::CherryPick {
            return Err(AppError::other("Not in the middle of a cherry-pick"));
        }
        let mut index = repo.index()?;
        if index.has_conflicts() {
            return Ok(OpOutcome {
                status: "conflicts".into(),
                message: "Conflicts are still unresolved.".into(),
                undo_token: None,
            });
        }
        let queue_path = repo.path().join("gitmoire-cherry-pick.json");
        let queue: Option<PickQueue> = match std::fs::read(queue_path) {
            Ok(data) => {
                Some(serde_json::from_slice(&data).map_err(|e| AppError::other(e.to_string()))?)
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => return Err(e.into()),
        };
        let oid = std::fs::read_to_string(repo.path().join("CHERRY_PICK_HEAD"))?;
        let commit = repo.find_commit(git2::Oid::from_str(oid.trim())?)?;
        let message = commit.message().unwrap_or("cherry-pick");
        let message = if queue.as_ref().is_some_and(|q| q.record_origin) {
            append_pick_origin(message, commit.id())
        } else {
            message.to_string()
        };
        let tree = repo.find_tree(index.write_tree()?)?;
        let head = repo.head()?.peel_to_commit()?;
        let sig = super::commit::default_signature(&repo)?;
        super::sign::create_commit(
            &repo,
            Some("HEAD"),
            &commit.author(),
            &sig,
            &message,
            &tree,
            &[&head],
        )?;
        repo.cleanup_state()?;
        if let Some(queue) = queue {
            if queue.oids.len() > 1 {
                return cherry_pick_many_impl(path, &queue.oids[1..], queue.record_origin);
            }
        }
        clear_pick_queue(&repo)?;
        Ok(OpOutcome {
            status: "ok".into(),
            message: "Cherry-pick complete".into(),
            undo_token: None,
        })
    })
}

pub fn reset(path: &str, oid: &str, mode: &str) -> AppResult<()> {
    if mode == "hard" {
        super::misc::with_submodule_sync(path, || reset_impl(path, oid, mode))
    } else {
        reset_impl(path, oid, mode)
    }
}

fn reset_impl(path: &str, oid: &str, mode: &str) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    clear_stale_squash_session(&repo);
    let obj = repo.find_object(git2::Oid::from_str(oid)?, None)?;
    let kind = match mode {
        "soft" => ResetType::Soft,
        "mixed" => ResetType::Mixed,
        "hard" => ResetType::Hard,
        _ => return Err(AppError::other(format!("unknown reset mode: {mode}"))),
    };
    repo.reset(&obj, kind, None)?;
    if mode == "hard" {
        let _ = super::lfs::smudge_repo(&repo);
    }
    Ok(())
}
