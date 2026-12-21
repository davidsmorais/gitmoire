use std::path::PathBuf;

use tauri::{AppHandle, Emitter, Manager, State};

use crate::core::types::*;
use crate::core::{
    atomic, bisect, branch, commit, conflict, diff, history, hooks, lfs, misc, projects, reflog,
    remote, repo, stage, working_stat, worktree,
};
use crate::error::{AppError, AppResult};
use crate::terminal::TerminalState;

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    #[cfg(debug_assertions)]
    let (label, started) = (std::any::type_name_of_val(&f), std::time::Instant::now());
    let result = tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| crate::error::AppError::other(e.to_string()))?;
    #[cfg(debug_assertions)]
    {
        let elapsed = started.elapsed();
        if elapsed.as_millis() > 50 {
            eprintln!("[slow-ipc] {label} took {}ms", elapsed.as_millis());
        }
    }
    result
}

#[tauri::command]
pub async fn diagnostics_export(app: AppHandle) -> AppResult<String> {
    let version = app.package_info().version.to_string();
    blocking(move || Ok(crate::diagnostics::export(&version))).await
}

#[tauri::command]
pub async fn repo_open(app: AppHandle, path: String) -> AppResult<RepositoryInfo> {
    let info = blocking(move || {
        let root = repo::discover(&path)?;
        repo::info(&root)
    })
    .await?;
    crate::state::recent_add(&app, &info.path)?;
    Ok(info)
}

#[tauri::command]
pub async fn repo_info(path: String) -> AppResult<RepositoryInfo> {
    blocking(move || repo::info(&path)).await
}

#[tauri::command]
pub async fn repo_ref_fingerprint(path: String) -> AppResult<String> {
    blocking(move || repo::ref_fingerprint(&path)).await
}

#[tauri::command]
pub async fn repo_init(app: AppHandle, path: String) -> AppResult<RepositoryInfo> {
    let info = blocking(move || repo::init(&path)).await?;
    crate::state::recent_add(&app, &info.path)?;
    Ok(info)
}

#[tauri::command]
pub async fn repo_status(path: String) -> AppResult<StatusSummary> {
    blocking(move || repo::status(&path)).await
}

#[tauri::command]
pub async fn repo_working_status(path: String) -> AppResult<lfs::WorkingStatus> {
    blocking(move || lfs::working_status(&path)).await
}

#[tauri::command]
pub async fn repo_working_stat(path: String) -> AppResult<working_stat::WorkingStat> {
    blocking(move || working_stat::working_stat(&path)).await
}

#[tauri::command]
pub async fn state_cleanup(path: String) -> AppResult<()> {
    blocking(move || repo::cleanup_state(&path)).await
}

#[tauri::command]
pub async fn repo_clone(
    app: AppHandle,
    url: String,
    into: String,
    branch: Option<String>,
) -> AppResult<String> {
    let emitter = app.clone();
    let root = blocking(move || {
        remote::clone(&url, &into, branch.as_deref(), move |pct| {
            let _ = emitter.emit("clone-progress", pct);
        })
    })
    .await?;
    crate::state::recent_add(&app, &root)?;
    Ok(root)
}

#[tauri::command]
pub fn recent_repositories(app: AppHandle) -> AppResult<Vec<RecentRepository>> {
    crate::state::recent_list(&app)
}

#[tauri::command]
pub fn recent_remove(app: AppHandle, path: String) -> AppResult<Vec<RecentRepository>> {
    crate::state::recent_remove(&app, &path)
}

#[tauri::command]
pub fn recent_note_terminal(app: AppHandle, path: String) -> AppResult<Vec<RecentRepository>> {
    crate::state::recent_note_terminal(&app, &path)
}

#[tauri::command]
pub async fn config_get(path: Option<String>, key: String) -> AppResult<Option<String>> {
    blocking(move || repo::get_config(path.as_deref(), &key)).await
}

#[tauri::command]
pub async fn config_set(
    path: Option<String>,
    key: String,
    value: String,
    global: bool,
) -> AppResult<()> {
    blocking(move || repo::set_config(path.as_deref(), &key, &value, global)).await
}

#[tauri::command]
pub async fn stage_file(path: String, file: String) -> AppResult<()> {
    blocking(move || stage::stage_file(&path, &file)).await
}

#[tauri::command]
pub async fn unstage_file(path: String, file: String) -> AppResult<()> {
    blocking(move || stage::unstage_file(&path, &file)).await
}

#[tauri::command]
pub async fn stage_files(path: String, files: Vec<String>) -> AppResult<Vec<String>> {
    blocking(move || stage::stage_files(&path, &files)).await
}

#[tauri::command]
pub async fn unstage_files(path: String, files: Vec<String>) -> AppResult<Vec<String>> {
    blocking(move || stage::unstage_files(&path, &files)).await
}

#[tauri::command]
pub async fn discard_files(path: String, files: Vec<String>) -> AppResult<Vec<String>> {
    blocking(move || stage::discard_files(&path, &files)).await
}

#[tauri::command]
pub async fn discard_staged_files(path: String, files: Vec<String>) -> AppResult<Vec<String>> {
    blocking(move || stage::discard_staged_files(&path, &files)).await
}

#[tauri::command]
pub async fn stage_all(path: String) -> AppResult<()> {
    blocking(move || stage::stage_all(&path)).await
}

#[tauri::command]
pub async fn unstage_all(path: String) -> AppResult<()> {
    blocking(move || stage::unstage_all(&path)).await
}

#[tauri::command]
pub async fn discard_file(path: String, file: String) -> AppResult<bool> {
    blocking(move || stage::discard_file(&path, &file)).await
}

#[tauri::command]
pub async fn discard_all(path: String) -> AppResult<Vec<String>> {
    blocking(move || stage::discard_all(&path)).await
}

#[tauri::command]
pub async fn discard_staged_file(path: String, file: String) -> AppResult<bool> {
    blocking(move || stage::discard_staged_file(&path, &file)).await
}

#[tauri::command]
pub async fn discard_staged_all(path: String) -> AppResult<Vec<String>> {
    blocking(move || stage::discard_staged_all(&path)).await
}

#[tauri::command]
pub async fn stage_hunk(path: String, file: String, hunkIndex: usize) -> AppResult<()> {
    blocking(move || stage::stage_hunk(&path, &file, hunkIndex)).await
}

#[tauri::command]
pub async fn stage_line(path: String, file: String, kind: String, lineNo: u32) -> AppResult<()> {
    blocking(move || stage::stage_line(&path, &file, &kind, lineNo)).await
}

#[tauri::command]
pub async fn unstage_line(path: String, file: String, kind: String, lineNo: u32) -> AppResult<()> {
    blocking(move || stage::unstage_line(&path, &file, &kind, lineNo)).await
}

#[tauri::command]
pub async fn discard_line(path: String, file: String, kind: String, lineNo: u32) -> AppResult<()> {
    blocking(move || stage::discard_line(&path, &file, &kind, lineNo)).await
}

#[tauri::command]
pub async fn discard_hunk(path: String, file: String, hunkIndex: usize) -> AppResult<()> {
    blocking(move || stage::discard_hunk(&path, &file, hunkIndex)).await
}

#[tauri::command]
pub async fn checkout_file(path: String, file: String, rev: String) -> AppResult<()> {
    blocking(move || stage::checkout_file(&path, &file, &rev)).await
}

const MAX_EDITABLE_BYTES: u64 = 5 * 1024 * 1024;

#[tauri::command]
pub async fn read_file(path: String, file: String) -> AppResult<String> {
    blocking(move || {
        let full = std::path::Path::new(&path).join(&file);
        let meta = std::fs::metadata(&full)?;
        if meta.len() > MAX_EDITABLE_BYTES {
            return Err(crate::error::AppError::other(
                "file is larger than 5 MB — open it in an external editor",
            ));
        }
        let bytes = std::fs::read(&full)?;
        String::from_utf8(bytes)
            .map_err(|_| crate::error::AppError::other("file is not valid UTF-8 text"))
    })
    .await
}

#[tauri::command]
pub async fn write_file(path: String, file: String, content: String) -> AppResult<()> {
    blocking(move || {
        let full = std::path::Path::new(&path).join(&file);
        std::fs::write(full, content)?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn write_file_bytes(path: String, bytes_base64: String) -> AppResult<()> {
    blocking(move || {
        let bytes = base64::Engine::decode(
            &base64::engine::general_purpose::STANDARD,
            bytes_base64.as_bytes(),
        )
        .map_err(|_| crate::error::AppError::other("invalid base64 payload"))?;
        std::fs::write(&path, bytes)?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn open_path(path: String) -> AppResult<()> {
    blocking(move || {
        let status = {
            #[cfg(target_os = "macos")]
            {
                crate::proc::hidden("open").arg(&path).status()
            }
            #[cfg(target_os = "windows")]
            {
                crate::proc::hidden("cmd")
                    .args(["/C", "start", "", &path])
                    .status()
            }
            #[cfg(all(unix, not(target_os = "macos")))]
            {
                crate::proc::hidden("xdg-open").arg(&path).status()
            }
        }?;
        if !status.success() {
            return Err(crate::error::AppError::other("could not open path"));
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn paths_exist(paths: Vec<String>) -> AppResult<Vec<bool>> {
    blocking(move || {
        Ok(paths
            .iter()
            .map(|p| std::path::Path::new(p).is_dir())
            .collect())
    })
    .await
}

#[tauri::command]
pub async fn reveal_path(path: String) -> AppResult<()> {
    blocking(move || {
        let status = {
            #[cfg(target_os = "macos")]
            {
                crate::proc::hidden("open").args(["-R", &path]).status()
            }
            #[cfg(target_os = "windows")]
            {
                // Explorer requires backslashes: a forward-slash path causes it to
                // silently open the default folder instead of selecting the file.
                // The /select,<path> token must remain a single argument.
                crate::proc::hidden("explorer")
                    .arg(format!("/select,{}", path.replace('/', "\\")))
                    .status()
            }
            #[cfg(all(unix, not(target_os = "macos")))]
            {
                let parent = std::path::Path::new(&path)
                    .parent()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|| path.clone());
                crate::proc::hidden("xdg-open").arg(parent).status()
            }
        }?;
        let _ = status;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn compare_refs(
    path: String,
    base: String,
    head: String,
) -> AppResult<crate::core::compare::CompareResult> {
    blocking(move || crate::core::compare::compare(&path, &base, &head)).await
}

#[tauri::command]
pub async fn compare_file_diff(
    path: String,
    base_oid: String,
    head_oid: String,
    file: String,
    old_path: Option<String>,
    context_lines: u32,
) -> AppResult<crate::core::types::FileDiff> {
    blocking(move || {
        crate::core::compare::compare_file_diff(
            &path,
            &base_oid,
            &head_oid,
            &file,
            old_path.as_deref(),
            context_lines,
        )
    })
    .await
}

#[tauri::command]
pub async fn patch_format(path: String, oids: Vec<String>) -> AppResult<String> {
    blocking(move || crate::core::patch::format(&path, &oids)).await
}

#[tauri::command]
pub async fn patch_inspect(
    path: String,
    patch: String,
) -> AppResult<crate::core::patch::PatchSummary> {
    blocking(move || crate::core::patch::inspect(&path, &patch)).await
}

#[tauri::command]
pub async fn patch_apply(
    path: String,
    patch: String,
) -> AppResult<crate::core::patch::PatchSummary> {
    blocking(move || crate::core::patch::apply(&path, &patch)).await
}

#[tauri::command]
pub async fn ignore_append(path: String, pattern: String) -> AppResult<bool> {
    blocking(move || crate::core::ignore::append(&path, &pattern)).await
}

#[tauri::command]
pub async fn ignore_tracked(path: String, files: Vec<String>) -> AppResult<Vec<String>> {
    blocking(move || crate::core::ignore::tracked_paths(&path, &files)).await
}

#[tauri::command]
pub async fn ignore_untrack(path: String, files: Vec<String>) -> AppResult<u32> {
    blocking(move || crate::core::ignore::untrack(&path, &files)).await
}

#[tauri::command]
pub async fn delete_file(path: String, file: String) -> AppResult<()> {
    blocking(move || {
        let full = std::path::Path::new(&path).join(&file);
        if full.is_file() {
            std::fs::remove_file(full)?;
        } else if full.is_dir() {
            std::fs::remove_dir_all(full)?;
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn unstage_hunk(path: String, file: String, hunkIndex: usize) -> AppResult<()> {
    blocking(move || stage::unstage_hunk(&path, &file, hunkIndex)).await
}

#[tauri::command]
pub async fn commit_create(
    path: String,
    message: String,
    runHooks: Option<bool>,
    confirmLfs: Option<bool>,
) -> AppResult<String> {
    blocking(move || {
        commit::commit_checked(
            &path,
            &message,
            runHooks.unwrap_or(false),
            confirmLfs == Some(true),
        )
    })
    .await
}

#[tauri::command]
pub async fn lfs_status(path: String) -> AppResult<lfs::LfsSnapshot> {
    blocking(move || lfs::snapshot(&path)).await
}

#[tauri::command]
pub async fn lfs_unconfirmed(path: String) -> AppResult<Vec<String>> {
    blocking(move || lfs::unconfirmed(&path)).await
}

#[tauri::command]
pub async fn commit_amend(
    path: String,
    message: Option<String>,
    noVerify: bool,
    runHooks: Option<bool>,
    confirmLfs: Option<bool>,
    retag: Option<bool>,
) -> AppResult<String> {
    blocking(move || {
        commit::amend_checked(
            &path,
            message.as_deref(),
            noVerify,
            runHooks.unwrap_or(false),
            confirmLfs == Some(true),
            retag == Some(true),
        )
    })
    .await
}

#[tauri::command]
pub async fn commit_amend_message(
    path: String,
    message: String,
    retag: Option<bool>,
) -> AppResult<String> {
    blocking(move || {
        commit::with_retag(&path, retag == Some(true), || {
            commit::amend_message(&path, &message)
        })
    })
    .await
}

#[tauri::command]
pub async fn commit_head_tags(path: String) -> AppResult<Vec<String>> {
    blocking(move || commit::head_tags(&path)).await
}

#[tauri::command]
pub async fn merge_message(path: String) -> AppResult<Option<String>> {
    blocking(move || commit::merge_message(&path)).await
}

#[tauri::command]
pub async fn merge_can_ff(path: String, target: String, source: String) -> AppResult<bool> {
    blocking(move || branch::can_fast_forward(&path, &target, &source)).await
}

#[tauri::command]
pub async fn commit_revert(path: String, oid: String) -> AppResult<OpOutcome> {
    blocking(move || commit::revert(&path, &oid)).await
}

#[tauri::command]
pub async fn history_set_hidden(path: String, refs: Vec<String>) -> AppResult<()> {
    blocking(move || crate::core::history::set_hidden_refs(&path, refs)).await
}

#[tauri::command]
pub async fn history_list(path: String, query: HistoryQuery) -> AppResult<HistoryPage> {
    blocking(move || history::list(&path, query)).await
}

#[tauri::command]
pub async fn history_replay(path: String, query: ReplayQuery) -> AppResult<Vec<ReplayCommit>> {
    blocking(move || history::replay(&path, query)).await
}

#[tauri::command]
pub async fn history_search(path: String, query: HistorySearchQuery) -> AppResult<HistorySearch> {
    blocking(move || history::search(&path, query)).await
}

#[tauri::command]
pub async fn history_commit(path: String, oid: String) -> AppResult<CommitInfo> {
    blocking(move || history::single(&path, &oid)).await
}

#[tauri::command]
pub async fn history_position(path: String, rev: String) -> AppResult<Option<HistoryPosition>> {
    blocking(move || history::position(&path, &rev)).await
}

#[tauri::command]
pub async fn history_file(
    path: String,
    file: String,
    limit: Option<usize>,
    skip: Option<usize>,
) -> AppResult<HistoryPage> {
    blocking(move || history::file_history(&path, &file, limit.unwrap_or(200), skip.unwrap_or(0)))
        .await
}

#[tauri::command]
pub async fn repo_files(path: String) -> AppResult<Vec<String>> {
    blocking(move || repo::list_files(&path)).await
}

#[tauri::command]
pub async fn repo_ignored_dirs(path: String) -> AppResult<Vec<String>> {
    blocking(move || repo::list_ignored_dirs(&path)).await
}

#[tauri::command]
pub async fn repo_dir_entries(path: String, dir: String) -> AppResult<repo::DirListing> {
    blocking(move || repo::list_dir_entries(&path, &dir)).await
}

#[tauri::command]
pub async fn repo_worktree_files(
    path: String,
    includeIgnored: Option<bool>,
) -> AppResult<Vec<String>> {
    let include_ignored = includeIgnored.unwrap_or(false);
    blocking(move || repo::list_worktree_files(&path, include_ignored)).await
}

#[tauri::command]
pub async fn branch_list(path: String) -> AppResult<Vec<BranchInfo>> {
    blocking(move || branch::list_light(&path)).await
}

#[tauri::command]
pub async fn branch_details(path: String) -> AppResult<Vec<BranchDetail>> {
    blocking(move || branch::details(&path)).await
}

#[tauri::command]
pub async fn branch_create(
    path: String,
    name: String,
    fromOid: Option<String>,
    checkout: bool,
) -> AppResult<()> {
    blocking(move || branch::create(&path, &name, fromOid.as_deref(), checkout)).await
}

#[tauri::command]
pub async fn branch_delete(path: String, name: String, remote: bool) -> AppResult<()> {
    blocking(move || branch::delete(&path, &name, remote)).await
}

#[tauri::command]
pub async fn branch_delete_remote(
    path: String,
    remote: String,
    branch: String,
) -> AppResult<OpOutcome> {
    blocking(move || crate::core::remote::delete_branch(&path, &remote, &branch)).await
}

#[tauri::command]
pub async fn cleanup_branches(path: String) -> AppResult<Vec<crate::wizard::CleanupBranch>> {
    blocking(move || crate::wizard::collect_cleanup_branches(&path)).await
}

#[tauri::command]
pub async fn branch_rename(path: String, oldName: String, newName: String) -> AppResult<()> {
    blocking(move || branch::rename(&path, &oldName, &newName)).await
}

#[tauri::command]
pub async fn branch_checkout(path: String, name: String) -> AppResult<()> {
    blocking(move || branch::checkout_branch(&path, &name)).await
}

#[tauri::command]
pub async fn checkout_detached(path: String, rev: String) -> AppResult<()> {
    blocking(move || branch::checkout_detached(&path, &rev)).await
}

#[tauri::command]
pub async fn branch_merge(path: String, name: String, noFf: Option<bool>) -> AppResult<OpOutcome> {
    blocking(move || branch::merge(&path, &name, noFf.unwrap_or(false))).await
}

#[tauri::command]
pub async fn merge_abort(path: String) -> AppResult<()> {
    blocking(move || branch::abort_merge(&path)).await
}

#[tauri::command]
pub async fn merge_continue(path: String) -> AppResult<OpOutcome> {
    blocking(move || branch::merge_continue(&path)).await
}

#[tauri::command]
pub async fn branch_rebase(path: String, upstream: String) -> AppResult<OpOutcome> {
    blocking(move || branch::rebase(&path, &upstream)).await
}

#[tauri::command]
pub async fn rebase_continue(path: String) -> AppResult<OpOutcome> {
    blocking(move || branch::rebase_continue(&path)).await
}

#[tauri::command]
pub async fn rebase_abort(path: String) -> AppResult<()> {
    blocking(move || branch::rebase_abort(&path)).await
}

#[tauri::command]
pub async fn rebase_commits(path: String, baseOid: String) -> AppResult<Vec<CommitInfo>> {
    blocking(move || branch::rebase_commits(&path, &baseOid)).await
}

#[tauri::command]
pub async fn rebase_interactive(
    path: String,
    baseOid: String,
    todo: Vec<RebaseTodoEntry>,
) -> AppResult<String> {
    blocking(move || branch::rebase_interactive(&path, &baseOid, &todo)).await
}

#[tauri::command]
pub async fn cherry_pick(path: String, oid: String, recordOrigin: bool) -> AppResult<OpOutcome> {
    blocking(move || branch::cherry_pick(&path, &oid, recordOrigin)).await
}

#[tauri::command]
pub async fn cherry_pick_continue(path: String) -> AppResult<OpOutcome> {
    blocking(move || branch::cherry_pick_continue(&path)).await
}

#[tauri::command]
pub async fn cherry_pick_many(
    path: String,
    oids: Vec<String>,
    recordOrigin: bool,
) -> AppResult<OpOutcome> {
    blocking(move || branch::cherry_pick_many(&path, &oids, recordOrigin)).await
}

#[tauri::command]
pub async fn reset_to(path: String, oid: String, mode: String) -> AppResult<()> {
    blocking(move || branch::reset(&path, &oid, &mode)).await
}

#[tauri::command]
pub async fn reflog_list(
    path: String,
    refname: Option<String>,
    limit: Option<usize>,
    skip: Option<usize>,
) -> AppResult<Vec<ReflogEntry>> {
    blocking(move || {
        reflog::list(
            &path,
            refname.as_deref(),
            limit.unwrap_or(100),
            skip.unwrap_or(0),
        )
    })
    .await
}

#[tauri::command]
pub async fn reflog_restore(
    path: String,
    oid: String,
    mode: String,
    branchName: Option<String>,
) -> AppResult<ReflogRestoreResult> {
    blocking(move || reflog::restore(&path, &oid, &mode, branchName.as_deref())).await
}

#[tauri::command]
pub async fn reflog_preview(
    path: String,
    oldOid: String,
    newOid: String,
) -> AppResult<reflog::Preview> {
    blocking(move || reflog::preview(&path, &oldOid, &newOid)).await
}

#[tauri::command]
pub async fn discard_snapshots(path: String) -> AppResult<Vec<crate::core::discard::Snapshot>> {
    blocking(move || crate::core::discard::list(&path)).await
}

#[tauri::command]
pub async fn discard_snapshot_preview(path: String, id: String) -> AppResult<Vec<FileDiff>> {
    blocking(move || crate::core::discard::preview(&path, &id)).await
}

#[tauri::command]
pub async fn discard_snapshot_restore(path: String, id: String) -> AppResult<()> {
    blocking(move || crate::core::discard::restore(&path, &id)).await
}

#[tauri::command]
pub async fn remote_list(path: String) -> AppResult<Vec<RemoteInfo>> {
    blocking(move || remote::list(&path)).await
}

#[tauri::command]
pub async fn remote_add(path: String, name: String, url: String) -> AppResult<()> {
    blocking(move || remote::add(&path, &name, &url)).await
}

#[tauri::command]
pub async fn remote_edit(
    path: String,
    name: String,
    newName: String,
    url: String,
) -> AppResult<()> {
    blocking(move || remote::edit(&path, &name, &newName, &url)).await
}

#[tauri::command]
pub async fn remote_remove(path: String, name: String) -> AppResult<()> {
    blocking(move || remote::remove(&path, &name)).await
}

#[tauri::command]
pub async fn remote_fetch(
    path: String,
    remote: String,
    tags: bool,
    prune: bool,
) -> AppResult<OpOutcome> {
    blocking(move || remote::fetch(&path, &remote, tags, prune)).await
}

#[tauri::command]
pub async fn remote_pull_preview(
    path: String,
    remote: String,
    mode: Option<String>,
) -> AppResult<PullPreview> {
    blocking(move || remote::pull_preview(&path, &remote, mode.as_deref())).await
}

#[tauri::command]
pub async fn remote_pull(
    path: String,
    remote: String,
    mode: Option<String>,
    skip_fetch: Option<bool>,
) -> AppResult<OpOutcome> {
    blocking(move || {
        remote::pull_with(&path, &remote, mode.as_deref(), skip_fetch.unwrap_or(false))
    })
    .await
}

#[tauri::command]
pub async fn remote_push(
    path: String,
    remote: String,
    branch: Option<String>,
    force: bool,
    withTags: bool,
    setUpstream: bool,
) -> AppResult<OpOutcome> {
    blocking(move || {
        remote::push(
            &path,
            &remote,
            branch.as_deref(),
            force,
            withTags,
            setUpstream,
        )
    })
    .await
}

#[tauri::command]
pub async fn remote_pull_branch(path: String, branch: String) -> AppResult<OpOutcome> {
    blocking(move || remote::pull_branch(&path, &branch)).await
}

#[tauri::command]
pub async fn remote_push_tag(
    path: String,
    remote: String,
    tag: String,
    force: Option<bool>,
) -> AppResult<OpOutcome> {
    blocking(move || remote::push_tag(&path, &remote, &tag, force == Some(true))).await
}

#[tauri::command]
pub async fn stash_list(path: String) -> AppResult<Vec<StashInfo>> {
    blocking(move || misc::stash_list(&path)).await
}

#[tauri::command]
pub async fn stash_create(
    path: String,
    message: Option<String>,
    includeUntracked: bool,
    paths: Option<Vec<String>>,
    keepIndex: Option<bool>,
) -> AppResult<()> {
    blocking(move || {
        misc::stash_create(
            &path,
            message.as_deref(),
            includeUntracked,
            &paths.unwrap_or_default(),
            keepIndex.unwrap_or(false),
        )
    })
    .await
}

#[tauri::command]
pub async fn stash_apply(path: String, index: usize) -> AppResult<()> {
    blocking(move || misc::stash_apply(&path, index)).await
}

#[tauri::command]
pub async fn stash_pop(path: String, index: usize) -> AppResult<()> {
    blocking(move || misc::stash_pop(&path, index)).await
}

#[tauri::command]
pub async fn stash_drop(path: String, index: usize) -> AppResult<()> {
    blocking(move || misc::stash_drop(&path, index)).await
}

#[tauri::command]
pub async fn stash_rename(path: String, index: usize, message: String) -> AppResult<()> {
    blocking(move || misc::stash_rename(&path, index, &message)).await
}

#[tauri::command]
pub async fn stash_files(path: String, index: usize) -> AppResult<Vec<CommitFileInfo>> {
    blocking(move || misc::stash_files(&path, index)).await
}

#[tauri::command]
pub async fn stash_restore_files(
    path: String,
    index: usize,
    paths: Vec<String>,
) -> AppResult<Vec<String>> {
    blocking(move || misc::stash_restore_files(&path, index, &paths)).await
}

#[tauri::command]
pub async fn hooks_list(path: String) -> AppResult<Vec<hooks::HookInfo>> {
    blocking(move || hooks::hooks_list(&path)).await
}

#[tauri::command]
pub async fn hook_read(path: String, name: String) -> AppResult<String> {
    blocking(move || hooks::hook_read(&path, &name)).await
}

#[tauri::command]
pub async fn hook_set_enabled(path: String, name: String, enabled: bool) -> AppResult<()> {
    blocking(move || hooks::hook_set_enabled(&path, &name, enabled)).await
}

#[tauri::command]
pub async fn tag_list(path: String) -> AppResult<Vec<TagInfo>> {
    blocking(move || misc::tag_list(&path)).await
}

#[tauri::command]
pub async fn tag_create(
    path: String,
    name: String,
    target: Option<String>,
    message: Option<String>,
) -> AppResult<()> {
    blocking(move || misc::tag_create(&path, &name, target.as_deref(), message.as_deref())).await
}

#[tauri::command]
pub async fn tag_delete(path: String, name: String) -> AppResult<()> {
    blocking(move || misc::tag_delete(&path, &name)).await
}

#[tauri::command]
pub async fn submodule_list(path: String) -> AppResult<Vec<SubmoduleInfo>> {
    blocking(move || misc::submodule_list(&path)).await
}

#[tauri::command]
pub async fn submodule_update(path: String, name: String) -> AppResult<()> {
    blocking(move || misc::submodule_update(&path, &name)).await
}

#[tauri::command]
pub async fn worktree_list(
    path: String,
    includeDirty: Option<bool>,
) -> AppResult<Vec<WorktreeInfo>> {
    blocking(move || worktree::list_with(&path, includeDirty.unwrap_or(true))).await
}

#[tauri::command]
pub async fn worktree_add(path: String, request: WorktreeAddRequest) -> AppResult<String> {
    blocking(move || worktree::add(&path, &request)).await
}

#[tauri::command]
pub async fn worktree_remove(path: String, name: String, force: bool) -> AppResult<()> {
    blocking(move || worktree::remove(&path, &name, force)).await
}

#[tauri::command]
pub async fn worktree_rename(path: String, name: String, newName: String) -> AppResult<String> {
    blocking(move || worktree::rename(&path, &name, &newName)).await
}

#[tauri::command]
pub async fn worktree_prune(path: String) -> AppResult<Vec<String>> {
    blocking(move || worktree::prune(&path)).await
}

#[tauri::command]
pub async fn worktree_run_setup(path: String, script: String) -> AppResult<String> {
    blocking(move || worktree::run_setup(&path, &script)).await
}

#[tauri::command]
pub async fn worktree_env_files(path: String) -> AppResult<Vec<String>> {
    blocking(move || worktree::env_files(&path)).await
}

#[tauri::command]
pub async fn worktree_copy_env(path: String, worktreePath: String) -> AppResult<Vec<String>> {
    blocking(move || worktree::copy_env_files(&path, &worktreePath)).await
}

#[tauri::command]
pub async fn diff_file(
    path: String,
    file: String,
    staged: bool,
    contextLines: Option<u32>,
    uncapped: Option<bool>,
    ignoreWhitespace: Option<bool>,
) -> AppResult<FileDiff> {
    blocking(move || {
        diff::file_diff_opts(
            &path,
            &file,
            staged,
            contextLines.unwrap_or(3),
            uncapped.unwrap_or(false),
            ignoreWhitespace.unwrap_or(false),
        )
    })
    .await
}

#[tauri::command]
pub async fn diff_commit(
    path: String,
    oid: String,
    contextLines: Option<u32>,
) -> AppResult<Vec<FileDiff>> {
    blocking(move || diff::commit_diff(&path, &oid, contextLines.unwrap_or(3))).await
}

#[tauri::command]
pub async fn diff_commit_files(path: String, oid: String) -> AppResult<Vec<CommitFileInfo>> {
    blocking(move || diff::commit_files(&path, &oid)).await
}

#[tauri::command]
pub async fn diff_commit_file(
    path: String,
    oid: String,
    file: String,
    oldPath: Option<String>,
    contextLines: Option<u32>,
    uncapped: Option<bool>,
    ignoreWhitespace: Option<bool>,
) -> AppResult<FileDiff> {
    blocking(move || {
        diff::commit_file_diff_opts(
            &path,
            &oid,
            &file,
            oldPath.as_deref(),
            contextLines.unwrap_or(3),
            uncapped.unwrap_or(false),
            ignoreWhitespace.unwrap_or(false),
        )
    })
    .await
}

#[tauri::command]
pub async fn staged_patch(path: String) -> AppResult<String> {
    blocking(move || diff::staged_patch_text(&path)).await
}

#[tauri::command]
pub async fn workdir_units(path: String) -> AppResult<Vec<atomic::WorkUnitFile>> {
    blocking(move || atomic::workdir_units(&path)).await
}

#[tauri::command]
pub async fn commit_batch(
    path: String,
    commits: Vec<atomic::BatchCommit>,
    confirmLfs: Option<bool>,
) -> AppResult<Vec<atomic::CreatedCommit>> {
    blocking(move || atomic::commit_batch(&path, commits, confirmLfs == Some(true))).await
}

#[tauri::command]
pub async fn conflict_list(path: String) -> AppResult<Vec<String>> {
    blocking(move || conflict::list(&path)).await
}

#[tauri::command]
pub async fn conflict_read(path: String, file: String) -> AppResult<ConflictFile> {
    blocking(move || conflict::read(&path, &file)).await
}

#[tauri::command]
pub async fn conflict_resolve(
    path: String,
    file: String,
    content: String,
    content_base64: Option<String>,
) -> AppResult<()> {
    blocking(move || {
        if let Some(encoded) = content_base64 {
            let bytes = base64::Engine::decode(
                &base64::engine::general_purpose::STANDARD,
                encoded.as_bytes(),
            )
            .map_err(|_| crate::error::AppError::other("invalid base64 image data"))?;
            conflict::resolve_bytes(&path, &file, &bytes)
        } else {
            conflict::resolve(&path, &file, &content)
        }
    })
    .await
}

#[tauri::command]
pub async fn bisect_state(path: String) -> AppResult<BisectState> {
    blocking(move || bisect::state(&path)).await
}

#[tauri::command]
pub async fn bisect_start(path: String, bad: String, good: String) -> AppResult<BisectState> {
    blocking(move || bisect::start(&path, &bad, &good)).await
}

#[tauri::command]
pub async fn bisect_mark(
    path: String,
    action: String,
    rev: Option<String>,
) -> AppResult<BisectState> {
    blocking(move || bisect::mark(&path, &action, rev.as_deref())).await
}

#[tauri::command]
pub async fn bisect_reset(path: String) -> AppResult<BisectState> {
    blocking(move || bisect::reset(&path)).await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn term_create(
    app: AppHandle,
    state: State<'_, TerminalState>,
    cwd: String,
    cols: u16,
    rows: u16,
    program: Option<String>,
    args: Option<Vec<String>>,
    env: Option<std::collections::HashMap<String, String>>,
) -> AppResult<u32> {
    let sessions = state.sessions();
    blocking(move || crate::terminal::create(&app, &sessions, &cwd, cols, rows, program, args, env))
        .await
}

#[tauri::command]
pub async fn term_write(state: State<'_, TerminalState>, id: u32, data: String) -> AppResult<()> {
    let sessions = state.sessions();
    blocking(move || crate::terminal::write(&sessions, id, &data)).await
}

#[tauri::command]
pub async fn term_resize(
    state: State<'_, TerminalState>,
    id: u32,
    cols: u16,
    rows: u16,
) -> AppResult<()> {
    let sessions = state.sessions();
    blocking(move || crate::terminal::resize(&sessions, id, cols, rows)).await
}

#[tauri::command]
pub async fn term_kill(state: State<'_, TerminalState>, id: u32) -> AppResult<()> {
    let sessions = state.sessions();
    blocking(move || crate::terminal::kill(&sessions, id)).await
}

#[tauri::command]
pub async fn watch_repo(
    app: AppHandle,
    state: State<'_, crate::watcher::WatcherState>,
    path: String,
) -> AppResult<()> {
    let slot = state.slot();
    let ticket = slot.begin();
    blocking(move || crate::watcher::watch(&app, &slot, ticket, &path)).await
}

#[tauri::command]
pub async fn watch_stop(state: State<'_, crate::watcher::WatcherState>) -> AppResult<()> {
    crate::watcher::stop(&state.slot());
    Ok(())
}

#[tauri::command]
pub async fn credential_store(host: String, username: String, password: String) -> AppResult<()> {
    blocking(move || remote::credential_approve(&host, &username, &password)).await
}

#[tauri::command]
pub fn credential_prefs_set(sshKeyPath: Option<String>, useAgent: bool, useCredentialHelper: bool) {
    remote::set_credential_prefs(sshKeyPath, useAgent, useCredentialHelper);
}

#[tauri::command]
pub async fn ssh_public_key(path: String) -> AppResult<String> {
    blocking(move || remote::ssh_public_key(&path)).await
}

#[tauri::command]
pub async fn ssh_key_generate(path: String, comment: String) -> AppResult<GeneratedKey> {
    blocking(move || remote::ssh_key_generate(&path, &comment)).await
}

#[tauri::command]
pub fn account_list() -> Vec<crate::core::accounts::AccountInfo> {
    crate::core::accounts::list()
}

#[tauri::command]
pub async fn account_add(
    host: String,
    username: String,
    provider: String,
    token: String,
    verified: bool,
    email: Option<String>,
) -> AppResult<Vec<crate::core::accounts::AccountInfo>> {
    blocking(move || {
        crate::core::accounts::add(
            &host,
            &username,
            &provider,
            &token,
            verified,
            email.as_deref(),
        )
    })
    .await
}

#[tauri::command]
pub async fn account_remove(
    host: String,
    username: String,
) -> AppResult<Vec<crate::core::accounts::AccountInfo>> {
    blocking(move || crate::core::accounts::remove(&host, &username)).await
}

#[tauri::command]
pub async fn account_set_default(
    host: String,
    username: String,
) -> AppResult<Vec<crate::core::accounts::AccountInfo>> {
    blocking(move || crate::core::accounts::set_default(&host, &username)).await
}

#[tauri::command]
pub async fn account_check(
    host: String,
    username: String,
) -> AppResult<crate::account_check::AccountCheckResult> {
    crate::account_check::check(host, username).await
}

#[tauri::command]
pub async fn ai_key_get(provider: String) -> AppResult<Option<String>> {
    blocking(move || crate::core::ai_keys::get(&provider)).await
}

#[tauri::command]
pub async fn ai_key_set(provider: String, key: String) -> AppResult<()> {
    blocking(move || crate::core::ai_keys::set(&provider, &key)).await
}

#[tauri::command]
pub async fn ai_key_delete(provider: String) -> AppResult<()> {
    blocking(move || crate::core::ai_keys::delete(&provider)).await
}

#[tauri::command]
pub async fn http_request(
    request: crate::http::HttpRequest,
) -> AppResult<crate::http::HttpResponse> {
    crate::http::request(request).await
}

#[tauri::command]
pub fn http_stream_start(
    app: AppHandle,
    streams: State<'_, std::sync::Arc<crate::http::HttpStreams>>,
    request: crate::http::HttpStreamRequest,
) -> AppResult<String> {
    crate::http::start_stream(app, streams.inner(), request)
}

#[tauri::command]
pub fn http_stream_cancel(
    app: AppHandle,
    streams: State<'_, std::sync::Arc<crate::http::HttpStreams>>,
    streamId: String,
) -> AppResult<()> {
    crate::http::cancel_stream(&app, streams.inner(), &streamId);
    Ok(())
}

#[tauri::command]
pub async fn forge_request(
    repoPath: Option<String>,
    host: String,
    request: crate::http::HttpRequest,
) -> AppResult<crate::http::HttpResponse> {
    crate::forge::request(repoPath, host, request).await
}

#[tauri::command]
pub async fn pr_checkout(
    path: String,
    remote: String,
    sourceRef: String,
    branch: String,
    track: bool,
) -> AppResult<()> {
    blocking(move || remote::checkout_remote_ref(&path, &remote, &sourceRef, &branch, track)).await
}

#[tauri::command]
#[allow(non_snake_case)]
pub async fn pr_fetch_branch(
    path: String,
    remote: String,
    sourceRef: String,
    branch: String,
    track: bool,
) -> AppResult<()> {
    blocking(move || remote::fetch_remote_ref_branch(&path, &remote, &sourceRef, &branch, track))
        .await
}

#[tauri::command]
pub async fn ai_cli_detect() -> AppResult<Vec<crate::ai_cli::CliAgentInfo>> {
    blocking(|| Ok(crate::ai_cli::detect())).await
}

#[tauri::command]
pub async fn ai_cli_models(
    agent_id: String,
    program: String,
) -> AppResult<Vec<crate::ai_cli::CliModel>> {
    blocking(move || crate::ai_cli::list_models(&agent_id, &program)).await
}

#[tauri::command]
pub async fn ai_cli_sessions(
    agent_id: String,
    program: String,
    repo_path: String,
) -> AppResult<Vec<crate::ai_sessions::CliSession>> {
    blocking(move || crate::ai_sessions::list(&agent_id, &program, &repo_path)).await
}

#[tauri::command]
pub async fn ai_cli_run(
    request: crate::ai_cli::CliRunRequest,
) -> AppResult<crate::ai_cli::CliRunResult> {
    blocking(move || crate::ai_cli::run(request)).await
}

#[tauri::command]
pub fn ai_cli_stream_start(
    app: AppHandle,
    runs: State<'_, std::sync::Arc<crate::ai_cli::CliStreamRuns>>,
    request: crate::ai_cli::CliStreamRequest,
) -> AppResult<String> {
    crate::ai_cli::start_stream(app, runs.inner(), request)
}

#[tauri::command]
pub fn ai_cli_stream_cancel(
    runs: State<'_, std::sync::Arc<crate::ai_cli::CliStreamRuns>>,
    streamId: String,
) -> AppResult<()> {
    crate::ai_cli::cancel_stream(runs.inner(), &streamId);
    Ok(())
}

#[tauri::command]
pub fn ai_cli_review_start(
    app: AppHandle,
    runs: State<'_, std::sync::Arc<crate::ai_cli::ReviewRuns>>,
    request: crate::ai_cli::ReviewRunRequest,
) -> AppResult<String> {
    crate::ai_cli::start_review(app, runs.inner(), request)
}

#[tauri::command]
pub fn ai_cli_review_cancel(
    runs: State<'_, std::sync::Arc<crate::ai_cli::ReviewRuns>>,
    runId: String,
) -> AppResult<()> {
    crate::ai_cli::cancel_review(runs.inner(), &runId);
    Ok(())
}

#[tauri::command]
pub async fn action_run_background(
    cwd: String,
    program: String,
    args: Vec<String>,
    timeoutMs: Option<u64>,
) -> AppResult<crate::actions::ActionOutput> {
    blocking(move || crate::actions::run_background(cwd, program, args, timeoutMs)).await
}

#[tauri::command]
pub fn cli_pending_open() -> Option<crate::cli::CliRequest> {
    crate::cli::take_pending()
}

#[tauri::command]
pub fn cli_status() -> Option<crate::cli::CliToolStatus> {
    crate::cli::status()
}

#[tauri::command]
pub fn orchestra_cli() -> AppResult<crate::cli::OrchestraCli> {
    crate::cli::orchestra_cli()
}

#[tauri::command]
pub fn cli_install() -> AppResult<crate::cli::CliToolStatus> {
    crate::cli::install()
}

#[tauri::command]
pub fn cli_uninstall() -> AppResult<()> {
    crate::cli::uninstall()
}

#[tauri::command]
pub async fn editors_detect() -> AppResult<Vec<crate::editors::EditorInfo>> {
    blocking(|| Ok(crate::editors::detect())).await
}

#[tauri::command]
pub async fn editor_open(editorId: String, path: String) -> AppResult<crate::editors::EditorInfo> {
    blocking(move || crate::editors::open(&editorId, &path)).await
}

#[tauri::command]
pub async fn file_blame(
    path: String,
    file: String,
    rev: Option<String>,
) -> AppResult<crate::core::blame::FileBlame> {
    blocking(move || crate::core::blame::blame_file(&path, &file, rev.as_deref())).await
}

fn projects_base(app: &AppHandle) -> AppResult<PathBuf> {
    app.path()
        .app_config_dir()
        .map_err(|e| AppError::other(e.to_string()))
}

#[tauri::command]
pub async fn projects_list(app: AppHandle) -> AppResult<ProjectsState> {
    blocking(move || projects::list(&projects_base(&app)?)).await
}

#[tauri::command]
pub async fn projects_add_directory(app: AppHandle, path: String) -> AppResult<ProjectsState> {
    blocking(move || projects::add_directory(&projects_base(&app)?, &path)).await
}

#[tauri::command]
pub async fn projects_remove_directory(app: AppHandle, id: String) -> AppResult<ProjectsState> {
    blocking(move || projects::remove_directory(&projects_base(&app)?, &id)).await
}

#[tauri::command]
pub async fn projects_scan(app: AppHandle) -> AppResult<Vec<DiscoveredRepo>> {
    blocking(move || projects::scan(&projects_base(&app)?)).await
}

#[tauri::command]
pub async fn projects_set_logo(
    app: AppHandle,
    repoPath: String,
    dataUrl: String,
    source: String,
    sourcePath: String,
) -> AppResult<ProjectsState> {
    blocking(move || {
        projects::set_logo(
            &projects_base(&app)?,
            &repoPath,
            &dataUrl,
            &source,
            &sourcePath,
        )
    })
    .await
}

#[tauri::command]
pub async fn projects_clear_logo(app: AppHandle, repoPath: String) -> AppResult<ProjectsState> {
    blocking(move || projects::clear_logo(&projects_base(&app)?, &repoPath)).await
}

#[tauri::command]
pub async fn herdr_layout_preview(
    app: AppHandle,
    source: String,
    layout: Option<String>,
    branch: Option<String>,
    into: Option<String>,
) -> AppResult<crate::core::types::HerdrLayoutPreview> {
    blocking(move || {
        let base = projects_base(&app)?;
        let home = crate::core::herdr_layout::herdr_home_dir()?;
        crate::core::herdr_layout::preview_add_layout(
            &source,
            layout.as_deref(),
            branch.as_deref(),
            into.as_deref(),
            &base,
            &home,
        )
    })
    .await
}

#[tauri::command]
pub async fn herdr_layout_add(
    app: AppHandle,
    source: String,
    layout: Option<String>,
    branch: Option<String>,
    into: Option<String>,
    noSwitch: bool,
    force: bool,
) -> AppResult<crate::core::types::HerdrLayoutRun> {
    blocking(move || {
        let base = projects_base(&app)?;
        let home = crate::core::herdr_layout::herdr_home_dir()?;
        let opts = crate::core::herdr_layout::AddLayoutOptions {
            source,
            layout,
            branch,
            into,
            subdir: None,
            dry_run: false,
            yes: true,
            no_switch: noSwitch,
            force,
        };
        let mut out: Vec<u8> = Vec::new();
        let code = crate::core::herdr_layout::run_add_layout(&opts, &base, &home, &mut out);
        Ok(crate::core::types::HerdrLayoutRun {
            code,
            output: String::from_utf8_lossy(&out).into_owned(),
        })
    })
    .await
}

fn herdr_captured(
    app: &AppHandle,
    run: impl FnOnce(&PathBuf, &PathBuf, &mut Vec<u8>) -> i32,
) -> AppResult<crate::core::types::HerdrLayoutRun> {
    let base = projects_base(app)?;
    let home = crate::core::herdr_layout::herdr_home_dir()?;
    let mut out: Vec<u8> = Vec::new();
    let code = run(&base, &home, &mut out);
    Ok(crate::core::types::HerdrLayoutRun {
        code,
        output: String::from_utf8_lossy(&out).into_owned(),
    })
}

#[tauri::command]
pub async fn herdr_layout_switch(
    app: AppHandle,
    target: String,
) -> AppResult<crate::core::types::HerdrLayoutRun> {
    blocking(move || {
        herdr_captured(&app, |base, home, out| {
            crate::core::herdr_layout::run_switch_layout(base, home, &target, out)
        })
    })
    .await
}

#[tauri::command]
pub async fn herdr_layout_update(
    app: AppHandle,
    target: Option<String>,
    noSwitch: bool,
    force: bool,
) -> AppResult<crate::core::types::HerdrLayoutRun> {
    blocking(move || {
        herdr_captured(&app, |base, home, out| {
            crate::core::herdr_layout::run_update_layout(
                &crate::core::herdr_layout::UpdateLayoutOptions {
                    target: target.clone(),
                    dry_run: false,
                    yes: true,
                    no_switch: noSwitch,
                    force,
                },
                base,
                home,
                out,
            )
        })
    })
    .await
}

#[tauri::command]
pub async fn herdr_layout_remove_plan(
    app: AppHandle,
    target: String,
    force: bool,
) -> AppResult<crate::core::herdr_layout::RemovePlan> {
    blocking(move || {
        let base = projects_base(&app)?;
        let home = crate::core::herdr_layout::herdr_home_dir()?;
        let state = projects::list(&base)?;
        let entry =
            crate::core::herdr_layout::resolve_layout_target(&state.herdr_layouts, Some(&target))?;
        crate::core::herdr_layout::plan_remove(&base, &home, &entry, force)
    })
    .await
}

#[tauri::command]
pub async fn herdr_layout_remove(
    app: AppHandle,
    target: String,
    force: bool,
) -> AppResult<crate::core::types::HerdrLayoutRun> {
    blocking(move || {
        herdr_captured(&app, |base, home, out| {
            crate::core::herdr_layout::run_remove_layout(
                &crate::core::herdr_layout::RemoveLayoutOptions {
                    yes: true,
                    force,
                    purge_clone: false,
                },
                base,
                home,
                &target,
                out,
            )
        })
    })
    .await
}

#[tauri::command]
pub async fn repo_images(path: String) -> AppResult<Vec<String>> {
    blocking(move || projects::repo_images(&path)).await
}

#[tauri::command]
pub async fn image_data_url(path: String, repoPath: Option<String>) -> AppResult<String> {
    blocking(move || projects::image_data_url(&path, repoPath.as_deref())).await
}

#[tauri::command]
pub fn omarchy_available() -> bool {
    crate::core::omarchy::is_available()
}

#[tauri::command]
pub async fn omarchy_theme() -> AppResult<crate::core::omarchy::OmarchyTheme> {
    blocking(|| Ok(crate::core::omarchy::read())).await
}

#[tauri::command]
pub async fn omarchy_wallpapers_data_urls() -> AppResult<Vec<String>> {
    blocking(|| Ok(crate::core::omarchy::wallpapers_data_urls())).await
}

#[derive(Default)]
pub struct StatsState {
    cancels: std::sync::Mutex<
        std::collections::HashMap<String, std::sync::Arc<std::sync::atomic::AtomicBool>>,
    >,
    /// One indexer per repo at a time: concurrent writers contend for SQLite's lock.
    running:
        std::sync::Mutex<std::collections::HashMap<String, std::sync::Arc<std::sync::Mutex<()>>>>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct StatsProgressEvent {
    path: String,
    #[serde(flatten)]
    progress: crate::core::stats::StatsProgress,
}

#[tauri::command]
pub async fn stats_index(
    app: AppHandle,
    state: State<'_, StatsState>,
    path: String,
) -> AppResult<crate::core::stats::IndexOutcome> {
    let flag = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    // A newer request supersedes an in-flight one for the same repo.
    if let Some(previous) = state
        .cancels
        .lock()
        .map_err(|e| AppError::other(e.to_string()))?
        .insert(path.clone(), flag.clone())
    {
        previous.store(true, std::sync::atomic::Ordering::Relaxed);
    }
    let gate = state
        .running
        .lock()
        .map_err(|e| AppError::other(e.to_string()))?
        .entry(path.clone())
        .or_default()
        .clone();
    let base = projects_base(&app)?;
    let emitter = app.clone();
    let key = path.clone();
    let own_flag = flag.clone();
    let result = blocking(move || {
        let _guard = gate.lock().map_err(|e| AppError::other(e.to_string()))?;
        crate::core::stats::index(&base, &path, &flag, &|progress| {
            let _ = emitter.emit(
                "stats-progress",
                StatsProgressEvent {
                    path: path.clone(),
                    progress,
                },
            );
        })
    })
    .await;
    if let Ok(mut cancels) = state.cancels.lock() {
        if cancels
            .get(&key)
            .is_some_and(|current| std::sync::Arc::ptr_eq(current, &own_flag))
        {
            cancels.remove(&key);
        }
    }
    result
}

#[tauri::command]
pub async fn stats_cancel(state: State<'_, StatsState>, path: String) -> AppResult<()> {
    if let Some(flag) = state
        .cancels
        .lock()
        .map_err(|e| AppError::other(e.to_string()))?
        .get(&path)
    {
        flag.store(true, std::sync::atomic::Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
pub async fn stats_repo(
    app: AppHandle,
    path: String,
    query: crate::core::stats::StatsQuery,
) -> AppResult<crate::core::stats::RepoStats> {
    blocking(move || crate::core::stats::repo_stats(&projects_base(&app)?, &path, &query)).await
}

#[tauri::command]
pub async fn stats_records(
    app: AppHandle,
    path: String,
    query: crate::core::stats::StatsQuery,
) -> AppResult<crate::core::stats::RepoRecords> {
    blocking(move || crate::core::stats::repo_records(&projects_base(&app)?, &path, &query)).await
}

#[tauri::command]
pub async fn stats_history(
    app: AppHandle,
    path: String,
) -> AppResult<Vec<crate::core::stats::Milestone>> {
    blocking(move || crate::core::stats::history(&projects_base(&app)?, &path)).await
}

#[tauri::command]
pub async fn stats_commit_totals(
    app: AppHandle,
    paths: Vec<String>,
) -> AppResult<Vec<crate::core::stats::RepoCommitTotal>> {
    blocking(move || crate::core::stats::commit_totals(&projects_base(&app)?, &paths)).await
}

#[tauri::command]
pub async fn stats_user(
    app: AppHandle,
    repoPaths: Vec<String>,
    emails: Vec<String>,
    query: crate::core::stats::StatsQuery,
) -> AppResult<crate::core::stats::UserStats> {
    blocking(move || {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        crate::core::stats::user_stats(&projects_base(&app)?, &repoPaths, &emails, &query, now)
    })
    .await
}

#[tauri::command]
pub async fn review_drafts_load(
    app: AppHandle,
    repo_path: String,
) -> AppResult<Vec<serde_json::Value>> {
    blocking(move || crate::core::review_store::load(&projects_base(&app)?, &repo_path)).await
}

#[tauri::command]
pub async fn review_drafts_save(
    app: AppHandle,
    repo_path: String,
    sessions: Vec<serde_json::Value>,
) -> AppResult<()> {
    blocking(move || crate::core::review_store::save(&projects_base(&app)?, &repo_path, &sessions))
        .await
}

#[tauri::command]
pub async fn agent_run_record(
    app: AppHandle,
    run: crate::core::agent_runs::AgentRun,
) -> AppResult<()> {
    blocking(move || crate::core::agent_runs::record(&projects_base(&app)?, &run)).await
}

#[tauri::command]
pub async fn agent_run_finish(
    app: AppHandle,
    id: String,
    outcome: String,
    endedAt: i64,
) -> AppResult<()> {
    blocking(move || crate::core::agent_runs::finish(&projects_base(&app)?, &id, &outcome, endedAt))
        .await
}

#[tauri::command]
pub async fn agent_usage(
    app: AppHandle,
    query: crate::core::agent_runs::AgentRunQuery,
) -> AppResult<crate::core::agent_runs::AgentUsage> {
    blocking(move || crate::core::agent_runs::usage(&projects_base(&app)?, &query)).await
}
