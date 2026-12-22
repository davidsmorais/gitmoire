#![allow(non_snake_case)] // command args mirror camelCase IPC payloads

mod account_check;
mod actions;
mod ai_cli;
mod ai_sessions;
mod cli;
mod commands;
mod core;
mod diagnostics;
mod editors;
mod error;
mod forge;
mod http;
mod orchestra;
mod orchestra_log;
mod paste;
mod window_placement;
mod proc;
mod state;
mod terminal;
mod watcher;
mod wizard;

pub mod test_api {
    pub use crate::actions::run_background as action_run_background;
    pub use crate::core::agent_runs::{
        finish as agent_run_finish, record as agent_run_record, usage as agent_usage, AgentRun,
        AgentRunQuery,
    };
    pub use crate::core::atomic::{
        commit_batch as atomic_commit_batch, workdir_units as atomic_workdir_units, BatchCommit,
        CreatedCommit, UnitRef, WorkUnit, WorkUnitFile,
    };
    pub use crate::core::bisect::{
        mark as bisect_mark, reset as bisect_reset, start as bisect_start, state as bisect_state,
    };
    pub use crate::core::blame::blame_file;
    pub use crate::core::branch::{
        abort_merge, can_fast_forward, checkout_branch, checkout_detached, cherry_pick,
        cherry_pick_continue, cherry_pick_many, create as branch_create, details as branch_details,
        interactive_rebase_paused_state, list as branches, list_light as branches_light, merge,
        merge_continue, merge_squash_undo, rebase, rebase_abort, rebase_commits, rebase_continue,
        rebase_interactive, rebase_interactive_continue, reset,
    };
    pub use crate::core::commit::{
        amend, amend_checked, amend_message, commit, commit_checked, head_tags, merge_message,
        revert, with_retag,
    };
    pub use crate::core::compare::{compare as compare_refs, compare_file_diff};
    pub use crate::core::conflict::{
        list as conflict_list, read as conflict_read, resolve as conflict_resolve,
        resolve_bytes as conflict_resolve_bytes,
    };
    pub use crate::core::diff::{
        commit_file_diff, commit_file_diff_opts, commit_files, file_diff, file_diff_opts,
        DIFF_LINE_CAP,
    };
    pub use crate::core::discard::{
        list as discard_snapshots, preview as discard_snapshot_preview,
        restore as discard_snapshot_restore,
    };
    pub use crate::core::herdr_layout::{
        apply_remove as herdr_apply_remove, audit_mod_dirs as herdr_audit_mod_dirs,
        discover_layouts as herdr_discover_layouts, merge_keys as herdr_merge_keys,
        plan_install as herdr_plan_install, plan_remove as herdr_plan_remove,
        resolve_layout_target as herdr_resolve_layout_target, AddLayoutOptions, RemovePlan,
    };
    pub use crate::core::history::{
        file_history, list as history, position as history_position, replay as history_replay,
        search as history_search, set_hidden_refs as history_set_hidden, single as history_commit,
    };
    pub use crate::core::hooks::{hook_read, hook_set_enabled, hooks_list};
    pub use crate::core::ignore::{
        append as ignore_append, tracked_paths as ignore_tracked, untrack as ignore_untrack,
    };
    pub use crate::core::lfs::{
        smudge_after_checkout as lfs_smudge, snapshot as lfs_snapshot,
        unconfirmed as lfs_unconfirmed, working_status, LfsSnapshot, WorkingStatus,
    };
    pub use crate::core::misc::{
        stash_create, stash_files, stash_list, stash_pop, stash_rename, stash_restore_files,
        submodule_add, submodule_autosync, submodule_init, submodule_list, submodule_remove,
        tag_create,
        tag_delete, tag_list,
    };
    pub use crate::core::omarchy::{
        is_available as omarchy_is_available, read as omarchy_read,
        wallpapers_data_urls as omarchy_wallpapers_data_urls,
    };
    pub use crate::core::patch::{
        apply as patch_apply, format as patch_format, inspect as patch_inspect, PatchFile,
        PatchSummary,
    };
    pub use crate::core::projects::{
        add_directory as projects_add_directory, clear_logo as projects_clear_logo, find_git_repos,
        image_data_url, list as projects_list,
        register_herdr_layout as projects_register_herdr_layout,
        remove_directory as projects_remove_directory, repo_images, scan as projects_scan,
        set_logo as projects_set_logo, unregister_herdr_layout as projects_unregister_herdr_layout,
    };
    pub use crate::core::reflog::{
        list as reflog_list, preview as reflog_preview, restore as reflog_restore,
    };
    pub use crate::core::remote::{
        add as remote_add, checkout_remote_ref, delete_branch as remote_delete_branch, fetch,
        fetch_remote_ref_branch, list as remote_list, pull, pull_branch, pull_preview, pull_with,
        clone, delete_tag as remote_delete_tag, push, push_tag,
    };
    pub use crate::core::repo::{
        cleanup_state, discover, info as repo_info, init, list_dir_entries, list_ignored_dirs,
        list_worktree_files, ref_fingerprint, set_config, status,
    };
    pub use crate::core::stage::{
        checkout_file, discard_all, discard_file, discard_files, discard_hunk, discard_hunks,
        discard_line, discard_staged_all, discard_staged_file, discard_staged_files, stage_all,
        stage_file, stage_files, stage_hunk, stage_line, unstage_all, unstage_file, unstage_files,
        unstage_hunk, unstage_line,
    };
    pub use crate::core::stats::{
        commit_totals as stats_commit_totals, history as stats_history, index as stats_index,
        repo_records as stats_records, repo_stats as stats_repo, user_stats as stats_user,
        IndexOutcome, RepoCommitTotal, RepoRecords, RepoStats, StatsProgress, StatsQuery,
        UserStats,
    };
    pub use crate::core::sign::verify_commit as commit_verify_signature;
    pub use crate::core::types::HistorySearchQuery;
    pub use crate::core::types::InstalledHerdrLayout as HerdrInstalledLayout;
    pub use crate::core::types::RebaseTodoEntry;
    pub use crate::core::types::WorktreeAddRequest;
    pub use crate::core::types::{HistoryPage, HistoryQuery, ReplayQuery};
    pub use crate::core::working_stat::{working_stat, WorkingStat, WorkingStatFile};
    pub use crate::core::worktree::{
        add as worktree_add, copy_env_files as worktree_copy_env, env_files as worktree_env_files,
        list as worktree_list, list_with as worktree_list_with, prune as worktree_prune,
        remove as worktree_remove, rename as worktree_rename, run_setup as worktree_run_setup,
    };
    pub use crate::cli::DiscardOptions;
    pub use crate::wizard::perform_discard;
}

use tauri::Manager;

pub fn run() {
    let wizard_argv: Vec<String> = std::env::args().collect();
    if let Some(code) = cli::dispatch_headless(&wizard_argv) {
        std::process::exit(code);
    }
    #[cfg(target_os = "linux")]
    proc::prepare_linux_appimage_webview_env();
    use tauri_plugin_window_state::{AppHandleExt, StateFlags};
    let window_state_save_flags =
        StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED;
    let close_save_flags = window_state_save_flags;
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            cli::on_second_instance(app, argv, cwd);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(window_state_save_flags)
                .build(),
        )
        .setup(move |app| {
            let tray_save_flags = window_state_save_flags;
            use tauri::{
                menu::{Menu, MenuItem},
                tray::TrayIconBuilder,
                Emitter, Manager,
            };
            let hook_app = app.handle().clone();
            let _ = core::hooks::FAILURE_HANDLER.set(Box::new(move |output| {
                let _ = hook_app.emit("git-hook-failed", output);
            }));
            if let Ok(dir) = app.path().app_config_dir() {
                diagnostics::init(dir.clone());
                let _ = core::accounts::CONFIG_DIR.set(dir);
            }
            {
                let state = app
                    .state::<std::sync::Arc<orchestra::OrchestraState>>()
                    .inner()
                    .clone();
                orchestra::spawn_tail(app.handle().clone(), state);
            }
            std::thread::spawn(cli::refresh_on_startup);
            let args: Vec<String> = std::env::args().collect();
            if let Some(request) = cli::parse_args(&args, None) {
                cli::queue(request);
            }
            let show = MenuItem::with_id(app, "show", "Show gitmoire", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit gitmoire", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let mut tray = TrayIconBuilder::new();
            if let Some(icon) = app.default_window_icon().cloned() {
                tray = tray.icon(icon);
            }
            let _tray = tray
                .menu(&menu)
                .tooltip("gitmoire")
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "show" => cli::focus_main(app),
                    "quit" => {
                        let _ = app.save_window_state(tray_save_flags);
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;
            if let Some(window) = app.get_webview_window("main") {
                use std::sync::atomic::{AtomicBool, Ordering};
                static WINDOW_CLAMPED: AtomicBool = AtomicBool::new(false);
                let win = window.clone();
                window.on_window_event(move |event| {
                    if WINDOW_CLAMPED.load(Ordering::SeqCst) {
                        return;
                    }
                    let apply = matches!(
                        event,
                        tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Focused(true)
                    );
                    if apply {
                        let settled =
                            window_placement::try_settle_window_clamp(&win).unwrap_or(false);
                        if settled {
                            WINDOW_CLAMPED.store(true, Ordering::SeqCst);
                        }
                    }
                });
            }
            Ok(())
        })
        .manage(terminal::TerminalState::default())
        .manage(std::sync::Arc::new(http::HttpStreams::default()))
        .manage(std::sync::Arc::new(ai_cli::ReviewRuns::default()))
        .manage(std::sync::Arc::new(ai_cli::CliStreamRuns::default()))
        .manage(std::sync::Arc::new(orchestra::OrchestraState::default()))
        .manage(watcher::WatcherState::default())
        .manage(commands::StatsState::default())
        .on_window_event(move |window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let app = window.app_handle();
                let _ = app.save_window_state(close_save_flags);
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::diagnostics_export,
            orchestra::orchestra_drain,
            orchestra::orchestra_send,
            orchestra::orchestra_history,
            orchestra::orchestra_write_file,
            paste::paste_image_save,
            orchestra::orchestra_skill_status,
            orchestra::orchestra_install_skill,
            orchestra::orchestra_opencode_plugin_status,
            orchestra::orchestra_install_opencode_plugin,
            orchestra::orchestra_install_cursor_hooks,
            commands::repo_open,
            commands::repo_info,
            commands::repo_ref_fingerprint,
            commands::repo_init,
            commands::repo_status,
            commands::repo_working_status,
            commands::repo_working_stat,
            commands::state_cleanup,
            commands::repo_clone,
            commands::recent_repositories,
            commands::recent_remove,
            commands::recent_note_terminal,
            commands::config_get,
            commands::config_set,
            commands::stage_file,
            commands::unstage_file,
            commands::stage_files,
            commands::unstage_files,
            commands::stage_all,
            commands::unstage_all,
            commands::discard_file,
            commands::discard_all,
            commands::discard_files,
            commands::discard_staged_file,
            commands::discard_staged_files,
            commands::discard_staged_all,
            commands::stage_hunk,
            commands::unstage_hunk,
            commands::stage_line,
            commands::unstage_line,
            commands::discard_line,
            commands::discard_hunk,
            commands::discard_hunks,
            commands::checkout_file,
            commands::open_path,
            commands::read_file,
            commands::write_file,
            commands::write_file_bytes,
            commands::reveal_path,
            commands::paths_exist,
            commands::delete_file,
            commands::history_set_hidden,
            commands::compare_refs,
            commands::compare_file_diff,
            commands::patch_format,
            commands::patch_inspect,
            commands::patch_apply,
            commands::ignore_append,
            commands::ignore_tracked,
            commands::ignore_untrack,
            commands::commit_create,
            commands::commit_amend,
            commands::lfs_status,
            commands::lfs_unconfirmed,
            commands::commit_amend_message,
            commands::commit_head_tags,
            commands::merge_message,
            commands::merge_can_ff,
            commands::commit_revert,
            commands::history_list,
            commands::history_replay,
            commands::history_position,
            commands::history_search,
            commands::commit_verify_signature,
            commands::history_commit,
            commands::history_file,
            commands::repo_files,
            commands::repo_ignored_dirs,
            commands::repo_dir_entries,
            commands::repo_worktree_files,
            commands::branch_list,
            commands::branch_details,
            commands::branch_create,
            commands::branch_delete,
            commands::branch_delete_remote,
            commands::cleanup_branches,
            commands::branch_rename,
            commands::branch_checkout,
            commands::checkout_detached,
            commands::branch_merge,
            commands::merge_squash_undo,
            commands::merge_abort,
            commands::merge_continue,
            commands::branch_rebase,
            commands::rebase_continue,
            commands::rebase_abort,
            commands::rebase_commits,
            commands::rebase_interactive,
            commands::interactive_rebase_paused_state,
            commands::reflog_list,
            commands::reflog_restore,
            commands::reflog_preview,
            commands::discard_snapshots,
            commands::discard_snapshot_preview,
            commands::discard_snapshot_restore,
            commands::cherry_pick,
            commands::cherry_pick_many,
            commands::cherry_pick_continue,
            commands::reset_to,
            commands::remote_list,
            commands::remote_add,
            commands::remote_edit,
            commands::remote_remove,
            commands::remote_fetch,
            commands::remote_pull,
            commands::remote_pull_preview,
            commands::remote_pull_branch,
            commands::remote_push,
            commands::remote_delete_tag,
            commands::remote_push_tag,
            commands::stash_list,
            commands::stash_create,
            commands::stash_apply,
            commands::stash_pop,
            commands::stash_drop,
            commands::stash_rename,
            commands::stash_files,
            commands::stash_restore_files,
            commands::tag_list,
            commands::tag_create,
            commands::tag_delete,
            commands::submodule_list,
            commands::submodule_update,
            commands::submodule_init,
            commands::submodule_add,
            commands::submodule_remove,
            commands::worktree_list,
            commands::worktree_add,
            commands::worktree_remove,
            commands::worktree_rename,
            commands::worktree_prune,
            commands::worktree_run_setup,
            commands::worktree_env_files,
            commands::worktree_copy_env,
            commands::diff_file,
            commands::diff_commit,
            commands::diff_commit_files,
            commands::diff_commit_file,
            commands::staged_patch,
            commands::workdir_units,
            commands::commit_batch,
            commands::conflict_list,
            commands::conflict_read,
            commands::conflict_resolve,
            commands::bisect_state,
            commands::bisect_start,
            commands::bisect_mark,
            commands::bisect_reset,
            commands::term_create,
            commands::term_write,
            commands::term_resize,
            commands::term_kill,
            commands::watch_repo,
            commands::watch_stop,
            commands::credential_store,
            commands::credential_prefs_set,
            commands::ssh_public_key,
            commands::ssh_key_generate,
            commands::account_list,
            commands::account_add,
            commands::account_remove,
            commands::account_set_default,
            commands::account_check,
            commands::ai_key_get,
            commands::ai_key_set,
            commands::ai_key_delete,
            commands::http_request,
            commands::http_stream_start,
            commands::http_stream_cancel,
            commands::forge_request,
            commands::pr_checkout,
            commands::pr_fetch_branch,
            commands::ai_cli_detect,
            commands::ai_cli_models,
            commands::ai_cli_sessions,
            commands::ai_cli_run,
            commands::ai_cli_stream_start,
            commands::ai_cli_stream_cancel,
            commands::ai_cli_review_start,
            commands::ai_cli_review_cancel,
            commands::review_drafts_load,
            commands::review_drafts_save,
            commands::hooks_list,
            commands::hook_read,
            commands::hook_set_enabled,
            commands::cli_pending_open,
            commands::cli_status,
            commands::cli_install,
            commands::orchestra_cli,
            commands::cli_uninstall,
            commands::editors_detect,
            commands::editor_open,
            commands::file_blame,
            commands::projects_list,
            commands::projects_add_directory,
            commands::projects_remove_directory,
            commands::projects_scan,
            commands::stats_index,
            commands::stats_cancel,
            commands::stats_repo,
            commands::stats_records,
            commands::stats_history,
            commands::stats_commit_totals,
            commands::stats_user,
            commands::agent_run_record,
            commands::agent_run_finish,
            commands::agent_usage,
            commands::projects_set_logo,
            commands::projects_clear_logo,
            commands::repo_images,
            commands::action_run_background,
            commands::image_data_url,
            commands::omarchy_available,
            commands::omarchy_theme,
            commands::omarchy_wallpapers_data_urls,
        ])
        .build(tauri::generate_context!())
        .expect("error while running gitmoire");

    app.run(|app, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = event {
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    cli::request_open(app, path.to_string_lossy().into_owned());
                }
            }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app, event);
    });
}
