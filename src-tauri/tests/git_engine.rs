use std::path::PathBuf;
use std::process::Command;

use gitmoire_lib::test_api as core;

struct TempRepo {
    dir: PathBuf,
}

impl TempRepo {
    fn new() -> Self {
        static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "gitmoire-test-{}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.to_str().unwrap();
        core::init(path).unwrap();
        core::set_config(Some(path), "user.name", "Test User", false).unwrap();
        core::set_config(Some(path), "user.email", "test@gitmoire.dev", false).unwrap();
        core::set_config(Some(path), "core.autocrlf", "false", false).unwrap();
        Self { dir }
    }

    fn path(&self) -> &str {
        self.dir.to_str().unwrap()
    }

    fn write(&self, file: &str, content: &str) {
        let full = self.dir.join(file);
        if let Some(parent) = full.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(full, content).unwrap();
    }

    fn read(&self, file: &str) -> String {
        std::fs::read_to_string(self.dir.join(file)).unwrap()
    }
}

impl Drop for TempRepo {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn commit_all(repo: &TempRepo, message: &str) -> String {
    core::stage_all(repo.path()).unwrap();
    core::commit(repo.path(), message, false).unwrap()
}

#[test]
fn discover_does_not_walk_up_from_a_missing_path() {
    let repo = TempRepo::new();
    let root = PathBuf::from(repo.path());
    let err = core::discover(root.join("aaa").to_str().unwrap()).unwrap_err();
    assert!(err.to_string().contains("no such file or directory"));
    std::fs::create_dir(root.join("src")).unwrap();
    let found = core::discover(root.join("src").to_str().unwrap()).unwrap();
    assert_eq!(
        std::fs::canonicalize(&found).unwrap(),
        std::fs::canonicalize(&root).unwrap()
    );
}

#[test]
fn stage_commit_and_history() {
    let repo = TempRepo::new();
    repo.write("a.txt", "hello\n");
    core::stage_file(repo.path(), "a.txt").unwrap();

    let status = core::status(repo.path()).unwrap();
    assert_eq!(status.files.len(), 1);
    assert_eq!(status.files[0].staged.as_deref(), Some("new"));

    let oid = core::commit(repo.path(), "feat: initial commit", false).unwrap();
    assert_eq!(oid.len(), 40);

    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 10,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert_eq!(page.commits.len(), 1);
    assert_eq!(page.commits[0].summary, "feat: initial commit");
    assert!(page.commits[0].is_head);
}

#[test]
fn branch_light_list_defers_divergence_until_details_are_requested() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    let base = commit_all(&repo, "feat: base");
    let head = core::repo_info(repo.path()).unwrap().head_branch.unwrap();
    core::branch_create(repo.path(), "topic", None, true).unwrap();
    repo.write("a.txt", "two\n");
    commit_all(&repo, "feat: topic work");
    core::checkout_branch(repo.path(), &head).unwrap();

    let git = git2::Repository::open(repo.path()).unwrap();
    git.reference(
        "refs/remotes/origin/topic",
        git2::Oid::from_str(&base).unwrap(),
        false,
        "test upstream",
    )
    .unwrap();
    core::remote_add(repo.path(), "origin", "https://example.com/repo.git").unwrap();
    core::set_config(Some(repo.path()), "branch.topic.remote", "origin", false).unwrap();
    core::set_config(
        Some(repo.path()),
        "branch.topic.merge",
        "refs/heads/topic",
        false,
    )
    .unwrap();

    let light = core::branches_light(repo.path()).unwrap();
    let topic = light.iter().find(|branch| branch.name == "topic").unwrap();
    assert!(!topic.is_head);
    assert_eq!((topic.ahead, topic.behind), (0, 0));

    let details = core::branch_details(repo.path()).unwrap();
    let topic = details
        .iter()
        .find(|detail| detail.name == "topic")
        .unwrap();
    assert_eq!((topic.ahead, topic.behind), (1, 0));
    assert!(topic.last_commit_time > 0);

    let warm = core::branches_light(repo.path()).unwrap();
    let topic = warm.iter().find(|branch| branch.name == "topic").unwrap();
    assert_eq!((topic.ahead, topic.behind), (1, 0));
}

#[test]
fn commit_refuses_an_empty_index() {
    let repo = TempRepo::new();
    repo.write("a.txt", "hello\n");
    commit_all(&repo, "feat: initial commit");
    let err = core::commit(repo.path(), "feat: empty", false).unwrap_err();
    assert!(err.to_string().contains("Nothing staged"));
}

#[test]
fn unstage_and_amend() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    commit_all(&repo, "first");

    repo.write("a.txt", "two\n");
    core::stage_file(repo.path(), "a.txt").unwrap();
    core::unstage_file(repo.path(), "a.txt").unwrap();
    let status = core::status(repo.path()).unwrap();
    assert_eq!(status.files[0].staged, None);
    assert_eq!(status.files[0].unstaged.as_deref(), Some("modified"));

    core::stage_file(repo.path(), "a.txt").unwrap();
    core::amend(repo.path(), Some("first (amended)"), false, false).unwrap();
    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 10,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert_eq!(page.commits.len(), 1);
    assert_eq!(page.commits[0].summary, "first (amended)");
}

#[test]
fn branch_create_checkout_merge_ff_and_normal() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");

    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("b.txt", "feature work\n");
    commit_all(&repo, "feature work");

    core::checkout_branch(repo.path(), "master").unwrap();
    let outcome = core::merge(repo.path(), "feature", false, false).unwrap();
    assert_eq!(outcome.status, "fast_forward");
    assert!(repo.dir.join("b.txt").exists());

    core::branch_create(repo.path(), "topic", None, true).unwrap();
    repo.write("c.txt", "topic\n");
    commit_all(&repo, "topic work");
    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("d.txt", "master\n");
    commit_all(&repo, "master work");
    let outcome = core::merge(repo.path(), "topic", false, false).unwrap();
    assert_eq!(outcome.status, "ok");
}

#[test]
fn merge_image_conflict_read_and_resolve() {
    let repo = TempRepo::new();
    std::fs::create_dir_all(repo.dir.join("imgs")).unwrap();
    repo.write("imgs/logo.webp", "webp-bytes-base");
    commit_all(&repo, "base");

    core::branch_create(repo.path(), "other", None, true).unwrap();
    std::fs::write(repo.dir.join("imgs/logo.webp"), b"webp-bytes-other").unwrap();
    commit_all(&repo, "other");

    core::checkout_branch(repo.path(), "master").unwrap();
    std::fs::write(repo.dir.join("imgs/logo.webp"), b"webp-bytes-master").unwrap();
    commit_all(&repo, "master");

    let outcome = core::merge(repo.path(), "other", false, false).unwrap();
    assert_eq!(outcome.status, "conflicts");

    let file = core::conflict_read(repo.path(), "imgs/logo.webp").unwrap();
    assert!(file.is_image);
    assert!(file.current_image.is_some());
    assert!(file.incoming_image.is_some());

    let keep = file.incoming_image.clone().unwrap();
    core::conflict_resolve_bytes(
        repo.path(),
        "imgs/logo.webp",
        &base64::Engine::decode(&base64::engine::general_purpose::STANDARD, keep.as_bytes())
            .unwrap(),
    )
    .unwrap();
    assert_eq!(core::conflict_list(repo.path()).unwrap().len(), 0);
    assert_eq!(
        std::fs::read(repo.dir.join("imgs/logo.webp")).unwrap(),
        b"webp-bytes-other".as_slice()
    );
}

#[test]
fn merge_conflict_detect_and_resolve() {
    let repo = TempRepo::new();
    repo.write("a.txt", "line\n");
    commit_all(&repo, "base");

    core::branch_create(repo.path(), "other", None, true).unwrap();
    repo.write("a.txt", "other change\n");
    commit_all(&repo, "other");

    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("a.txt", "master change\n");
    commit_all(&repo, "master");

    let outcome = core::merge(repo.path(), "other", false, false).unwrap();
    assert_eq!(outcome.status, "conflicts");

    let conflicts = core::conflict_list(repo.path()).unwrap();
    assert_eq!(conflicts, vec!["a.txt".to_string()]);
    let file = core::conflict_read(repo.path(), "a.txt").unwrap();
    assert!(file.has_markers);
    assert_eq!(file.base_content.as_deref(), Some("line\n"));
    assert!(!file.base_unavailable);

    core::conflict_resolve(repo.path(), "a.txt", "resolved content\n").unwrap();
    assert_eq!(core::conflict_list(repo.path()).unwrap().len(), 0);
    let outcome = core::merge_continue(repo.path()).unwrap();
    assert_eq!(outcome.status, "ok");
    assert_eq!(core::repo_info(repo.path()).unwrap().state, "clean");
    assert_eq!(repo.read("a.txt"), "resolved content\n");
}

#[test]
fn rebase_continue_after_conflict_resolve() {
    let repo = TempRepo::new();
    repo.write("f.txt", "base\n");
    commit_all(&repo, "base");

    core::branch_create(repo.path(), "topic", None, true).unwrap();
    repo.write("f.txt", "topic\n");
    commit_all(&repo, "topic change");

    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("f.txt", "master\n");
    commit_all(&repo, "master change");

    core::checkout_branch(repo.path(), "topic").unwrap();
    let outcome = core::rebase(repo.path(), "master").unwrap();
    assert_eq!(outcome.status, "conflicts");

    core::conflict_resolve(repo.path(), "f.txt", "resolved\n").unwrap();
    let outcome = core::rebase_continue(repo.path()).unwrap();
    assert_eq!(outcome.status, "ok");
    assert_eq!(core::repo_info(repo.path()).unwrap().state, "clean");
    assert_eq!(repo.read("f.txt"), "resolved\n");
}

#[test]
fn unstage_all_and_discard_all() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    repo.write("b.txt", "two\n");
    commit_all(&repo, "base");

    repo.write("a.txt", "changed\n");
    repo.write("new.txt", "untracked\n");
    core::stage_all(repo.path()).unwrap();
    core::unstage_all(repo.path()).unwrap();
    let status = core::status(repo.path()).unwrap();
    assert!(status.files.iter().all(|f| f.staged.is_none()));
    assert_eq!(status.files.len(), 2);

    let remaining = core::discard_all(repo.path()).unwrap();
    assert!(remaining.is_empty());
    assert_eq!(repo.read("a.txt"), "one\n");
    assert!(!repo.dir.join("new.txt").exists());
    assert_eq!(core::status(repo.path()).unwrap().files.len(), 0);
}

#[test]
fn discard_all_with_autocrlf_true_leaves_no_leftovers() {
    let repo = TempRepo::new();
    core::set_config(Some(repo.path()), "core.autocrlf", "true", false).unwrap();
    repo.write("a.txt", "one\n");
    commit_all(&repo, "base");
    repo.write("a.txt", "changed\n");
    repo.write("wild.txt", "wild\n");
    let remaining = core::discard_all(repo.path()).unwrap();
    assert!(remaining.is_empty(), "leftovers: {remaining:?}");
    assert_eq!(core::status(repo.path()).unwrap().files.len(), 0);
    assert_eq!(repo.read("a.txt").replace("\r\n", "\n"), "one\n");
    assert!(!repo.dir.join("wild.txt").exists());
}

#[test]
fn perform_discard_unstaged_only_with_autocrlf_true_leaves_no_leftovers() {
    let repo = TempRepo::new();
    core::set_config(Some(repo.path()), "core.autocrlf", "true", false).unwrap();
    repo.write("a.txt", "one\n");
    commit_all(&repo, "base");
    repo.write("a.txt", "two\n");
    core::stage_file(repo.path(), "a.txt").unwrap();
    repo.write("a.txt", "three\n");
    let options = core::DiscardOptions {
        unstaged_only: true,
        ..core::DiscardOptions::default()
    };
    let (leftovers, _) = core::perform_discard(repo.path(), &options).unwrap();
    assert!(leftovers.is_empty(), "leftovers: {leftovers:?}");
    let status = core::status(repo.path()).unwrap();
    assert_eq!(status.files.len(), 1);
    assert_eq!(status.files[0].staged.as_deref(), Some("modified"));
    assert_eq!(status.files[0].unstaged, None);
    assert_eq!(repo.read("a.txt").replace("\r\n", "\n"), "two\n");
}

#[test]
fn discard_all_untracked_only_autocrlf_true_succeeds() {
    let repo = TempRepo::new();
    core::set_config(Some(repo.path()), "core.autocrlf", "true", false).unwrap();
    repo.write("orphan.txt", "data\n");
    let remaining = core::discard_all(repo.path()).unwrap();
    assert!(remaining.is_empty());
    assert!(!repo.dir.join("orphan.txt").exists());
}

fn prepare_mid_merge_with_other_branch_changes(with_added_file: bool, autocrlf: &str) -> TempRepo {
    let repo = TempRepo::new();
    core::set_config(Some(repo.path()), "core.autocrlf", autocrlf, false).unwrap();
    repo.write("a.txt", "base a\n");
    repo.write("clean.txt", "ours clean\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "other", None, true).unwrap();
    repo.write("a.txt", "other a\n");
    repo.write("clean.txt", "other clean\n");
    if with_added_file {
        repo.write("added.txt", "added from other\n");
    }
    commit_all(&repo, "other");
    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("a.txt", "master a\n");
    commit_all(&repo, "master");
    let outcome = core::merge(repo.path(), "other", false, false).unwrap();
    assert_eq!(outcome.status, "conflicts");
    repo
}

#[derive(Debug, PartialEq, Eq)]
struct DiscardMidMergeSnapshot {
    clean_staged: Option<String>,
    clean_unstaged: Option<String>,
    clean_text: String,
    conflicts: Vec<String>,
    added_staged: Option<String>,
    added_unstaged: Option<String>,
    added_text: Option<String>,
}

fn discard_all_mid_merge_snapshot(with_added_file: bool, autocrlf: &str) -> DiscardMidMergeSnapshot {
    let repo = prepare_mid_merge_with_other_branch_changes(with_added_file, autocrlf);
    repo.write("clean.txt", "dirty worktree\n");
    if with_added_file {
        repo.write("added.txt", "dirty added worktree\n");
    }
    let _ = core::discard_all(repo.path()).unwrap();
    let status = core::status(repo.path()).unwrap();
    let clean = status
        .files
        .iter()
        .find(|file| file.path == "clean.txt")
        .expect("clean.txt in status");
    let added = if with_added_file {
        let row = status
            .files
            .iter()
            .find(|file| file.path == "added.txt")
            .expect("added.txt in status");
        Some((
            row.staged.clone(),
            row.unstaged.clone(),
            repo.read("added.txt").replace("\r\n", "\n"),
        ))
    } else {
        None
    };
    DiscardMidMergeSnapshot {
        clean_staged: clean.staged.clone(),
        clean_unstaged: clean.unstaged.clone(),
        clean_text: repo.read("clean.txt").replace("\r\n", "\n"),
        conflicts: core::conflict_list(repo.path()).unwrap(),
        added_staged: added.as_ref().map(|row| row.0.clone()).flatten(),
        added_unstaged: added.as_ref().map(|row| row.1.clone()).flatten(),
        added_text: added.map(|row| row.2),
    }
}

#[test]
fn discard_all_mid_merge_preserves_staged_clean_from_other_branch() {
    let false_snap = discard_all_mid_merge_snapshot(false, "false");
    let true_snap = discard_all_mid_merge_snapshot(false, "true");
    assert_eq!(true_snap, false_snap);
    assert_eq!(false_snap.clean_text, "other clean\n");
    assert_eq!(false_snap.clean_staged.as_deref(), Some("modified"));
    assert_eq!(false_snap.clean_unstaged, None);
    assert_eq!(false_snap.conflicts, vec!["a.txt".to_string()]);
}

#[test]
fn discard_all_mid_merge_preserves_staged_added_from_other_branch() {
    let false_snap = discard_all_mid_merge_snapshot(true, "false");
    let true_snap = discard_all_mid_merge_snapshot(true, "true");
    assert_eq!(true_snap, false_snap);
    assert_eq!(false_snap.clean_text, "other clean\n");
    assert_eq!(false_snap.clean_staged.as_deref(), Some("modified"));
    assert_eq!(false_snap.clean_unstaged, None);
    assert_eq!(false_snap.added_staged.as_deref(), Some("new"));
    assert_eq!(false_snap.added_unstaged, None);
    assert_eq!(false_snap.added_text.as_deref(), Some("added from other\n"));
    assert_eq!(false_snap.conflicts, vec!["a.txt".to_string()]);
}

#[test]
fn merge_message_includes_into_branch() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");

    core::branch_create(repo.path(), "topic", None, true).unwrap();
    repo.write("t.txt", "topic\n");
    commit_all(&repo, "topic work");
    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("m.txt", "master\n");
    commit_all(&repo, "master work");

    let outcome = core::merge(repo.path(), "topic", false, false).unwrap();
    assert_eq!(outcome.status, "ok");
    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 1,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert_eq!(page.commits[0].summary, "Merge branch 'topic' into master");
}

#[test]
fn stash_roundtrip() {
    let repo = TempRepo::new();
    repo.write("a.txt", "committed\n");
    commit_all(&repo, "base");

    repo.write("a.txt", "dirty\n");
    core::stash_create(repo.path(), Some("wip"), true, &[], false).unwrap();
    assert_eq!(repo.read("a.txt"), "committed\n");
    assert_eq!(core::stash_list(repo.path()).unwrap().len(), 1);

    core::stash_pop(repo.path(), 0).unwrap();
    assert_eq!(repo.read("a.txt"), "dirty\n");
    assert_eq!(core::stash_list(repo.path()).unwrap().len(), 0);
}

#[test]
fn stash_keep_index_leaves_staged_changes_behind() {
    let repo = TempRepo::new();
    repo.write("a.txt", "a\n");
    repo.write("b.txt", "b\n");
    commit_all(&repo, "base");

    repo.write("a.txt", "A\n");
    core::stage_file(repo.path(), "a.txt").unwrap();
    repo.write("b.txt", "B\n");

    core::stash_create(repo.path(), Some("keep index"), true, &[], true).unwrap();

    assert_eq!(repo.read("a.txt"), "A\n");
    assert_eq!(repo.read("b.txt"), "b\n");
    let status = core::status(repo.path()).unwrap();
    let a = status
        .files
        .iter()
        .find(|f| f.path == "a.txt")
        .expect("a.txt staged");
    assert!(a.staged.is_some(), "staged change must stay in the index");
    assert_eq!(core::stash_list(repo.path()).unwrap().len(), 1);
}

#[test]
fn stash_rename_preserves_other_entries_and_updates_message() {
    let repo = TempRepo::new();
    repo.write("a.txt", "a\n");
    commit_all(&repo, "base");

    repo.write("a.txt", "first\n");
    core::stash_create(repo.path(), Some("first stash"), true, &[], false).unwrap();
    repo.write("a.txt", "second\n");
    core::stash_create(repo.path(), Some("second stash"), true, &[], false).unwrap();

    core::stash_rename(repo.path(), 1, "renamed stash").unwrap();

    let stashes = core::stash_list(repo.path()).unwrap();
    assert_eq!(stashes.len(), 2);
    assert!(stashes[0].message.contains("second stash"));
    assert!(stashes[1].message.contains("renamed stash"));

    let files = core::stash_files(repo.path(), 1).unwrap();
    assert!(files.iter().any(|f| f.path == "a.txt"));

    let listed = Command::new("git")
        .args(["stash", "list"])
        .current_dir(&repo.dir)
        .output()
        .expect("git CLI available");
    assert!(String::from_utf8_lossy(&listed.stdout).contains("renamed stash"));

    core::stash_pop(repo.path(), 1).unwrap();
    assert_eq!(repo.read("a.txt"), "first\n");
}

#[test]
fn history_single_truncates_stash_parents() {
    let repo = TempRepo::new();
    repo.write("a.txt", "a\n");
    commit_all(&repo, "base");
    repo.write("a.txt", "dirty\n");
    repo.write("new.txt", "untracked\n");
    core::stash_create(repo.path(), Some("wip single"), true, &[], false).unwrap();
    let stash_oid = core::stash_list(repo.path()).unwrap()[0].oid.clone();

    let info = core::history_commit(repo.path(), &stash_oid).unwrap();
    assert_eq!(
        info.parents.len(),
        1,
        "stash must expose only its base parent"
    );
}

fn write_hook(repo: &TempRepo, name: &str, body: &str) {
    install_hook(repo, name, body);
}

#[test]
fn hooks_list_reports_present_and_disabled_hooks() {
    let repo = TempRepo::new();
    write_hook(&repo, "pre-commit", "exit 0");

    let hooks = core::hooks_list(repo.path()).unwrap();
    let pre = hooks.iter().find(|h| h.name == "pre-commit").unwrap();
    assert!(pre.exists && pre.enabled);
    assert_eq!(pre.source, "gitdir");
    let commit_msg = hooks.iter().find(|h| h.name == "commit-msg").unwrap();
    assert!(!commit_msg.exists);

    core::hook_set_enabled(repo.path(), "pre-commit", false).unwrap();
    let pre = core::hooks_list(repo.path())
        .unwrap()
        .into_iter()
        .find(|h| h.name == "pre-commit")
        .unwrap();
    assert!(pre.exists && !pre.enabled);
    assert!(pre.path.ends_with("pre-commit.disabled"));

    core::hook_set_enabled(repo.path(), "pre-commit", true).unwrap();
    let pre = core::hooks_list(repo.path())
        .unwrap()
        .into_iter()
        .find(|h| h.name == "pre-commit")
        .unwrap();
    assert!(pre.enabled);
    assert!(core::hook_read(repo.path(), "pre-commit")
        .unwrap()
        .contains("exit 0"));
}

#[test]
fn hooks_list_honours_core_hookspath() {
    let repo = TempRepo::new();
    let custom = repo.dir.join("githooks");
    std::fs::create_dir_all(&custom).unwrap();
    std::fs::write(custom.join("pre-commit"), "#!/bin/sh\nexit 0\n").unwrap();
    core::set_config(Some(repo.path()), "core.hooksPath", "githooks", false).unwrap();

    let hooks = core::hooks_list(repo.path()).unwrap();
    let pre = hooks.iter().find(|h| h.name == "pre-commit").unwrap();
    assert_eq!(pre.source, "hooksPath");
    assert!(pre.path.contains("githooks"));
    assert!(pre.exists);
}

#[test]
fn commit_reports_hook_failure_output() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    commit_all(&repo, "base");
    install_hook(&repo, "pre-commit", "echo 'nope from hook'\nexit 1");
    repo.write("a.txt", "two\n");
    core::stage_all(repo.path()).unwrap();
    let head_before = core::repo_info(repo.path()).unwrap().head_oid.unwrap();

    let err = core::commit(repo.path(), "should fail", true).unwrap_err();
    assert!(err.to_string().contains("nope from hook"), "{err}");
    assert_eq!(
        core::repo_info(repo.path()).unwrap().head_oid.unwrap(),
        head_before
    );

    core::commit(repo.path(), "ignores hooks", false).unwrap();
    assert_ne!(
        core::repo_info(repo.path()).unwrap().head_oid.unwrap(),
        head_before
    );
}

#[test]
fn commit_runs_successful_hooks_when_enabled() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    commit_all(&repo, "base");
    install_hook(&repo, "pre-commit", "echo ran > hook-ran.txt");
    repo.write("a.txt", "two\n");
    core::stage_all(repo.path()).unwrap();

    core::commit(repo.path(), "with hooks", true).unwrap();
    assert!(repo.dir.join("hook-ran.txt").exists());
}

#[test]
fn action_run_background_captures_output() {
    let repo = TempRepo::new();
    let out = core::action_run_background(
        repo.path().to_string(),
        "git".to_string(),
        vec!["--version".to_string()],
        Some(10_000),
    )
    .unwrap();
    assert_eq!(out.status, 0);
    assert!(out.stdout.to_lowercase().contains("git"));
}

#[cfg(unix)]
#[test]
fn action_run_background_times_out() {
    let repo = TempRepo::new();
    let err = core::action_run_background(
        repo.path().to_string(),
        "sh".to_string(),
        vec!["-c".to_string(), "sleep 5".to_string()],
        Some(1_000),
    )
    .unwrap_err();
    assert!(err.to_string().contains("timed out"), "{err}");
}

#[test]
fn stash_selected_files_leaves_the_rest_in_place() {
    let repo = TempRepo::new();
    repo.write("a.txt", "a\n");
    repo.write("b.txt", "b\n");
    commit_all(&repo, "base");

    repo.write("a.txt", "a dirty\n");
    repo.write("b.txt", "b dirty\n");
    repo.write("new.txt", "untracked\n");
    core::stash_create(repo.path(), Some("only a"), true, &["a.txt".into()], false).unwrap();

    assert_eq!(repo.read("a.txt"), "a\n");
    assert_eq!(repo.read("b.txt"), "b dirty\n");
    assert_eq!(repo.read("new.txt"), "untracked\n");
    let stashes = core::stash_list(repo.path()).unwrap();
    assert_eq!(stashes.len(), 1);
    assert!(stashes[0].message.contains("only a"));

    core::stash_pop(repo.path(), 0).unwrap();
    assert_eq!(repo.read("a.txt"), "a dirty\n");
    assert_eq!(repo.read("b.txt"), "b dirty\n");
}

#[test]
fn stash_selected_staged_file_leaves_other_staged_files_alone() {
    let repo = TempRepo::new();
    repo.write("a.txt", "a\n");
    repo.write("b.txt", "b\n");
    commit_all(&repo, "base");

    repo.write("a.txt", "A\n");
    repo.write("b.txt", "B\n");
    repo.write("c.txt", "new staged\n");
    core::stage_all(repo.path()).unwrap();
    core::stash_create(repo.path(), Some("only a"), true, &["a.txt".into()], false).unwrap();

    let status = core::status(repo.path()).unwrap();
    let mut paths: Vec<_> = status.files.iter().map(|f| f.path.clone()).collect();
    paths.sort();
    assert_eq!(paths, vec!["b.txt", "c.txt"]);
    assert!(status.files.iter().all(|f| f.staged.is_some()));
    assert_eq!(repo.read("a.txt"), "a\n");

    let files = core::stash_files(repo.path(), 0).unwrap();
    assert_eq!(files.len(), 1);
    assert_eq!(files[0].path, "a.txt");
    let stashes = core::stash_list(repo.path()).unwrap();
    assert_eq!(stashes[0].message, "On master: only a");

    core::stash_pop(repo.path(), 0).unwrap();
    assert_eq!(repo.read("a.txt"), "A\n");
    assert_eq!(repo.read("b.txt"), "B\n");
    assert_eq!(repo.read("c.txt"), "new staged\n");

    let status = Command::new("git")
        .args(["stash", "list"])
        .current_dir(&repo.dir)
        .output()
        .expect("git CLI available");
    assert!(String::from_utf8_lossy(&status.stdout).trim().is_empty());
}

#[test]
fn stash_selected_new_staged_file_is_removed_and_restored() {
    let repo = TempRepo::new();
    repo.write("a.txt", "a\n");
    commit_all(&repo, "base");
    repo.write("fresh.txt", "fresh\n");
    core::stage_file(repo.path(), "fresh.txt").unwrap();
    core::stash_create(repo.path(), None, true, &["fresh.txt".into()], false).unwrap();
    assert!(!repo.dir.join("fresh.txt").exists());
    assert_eq!(core::status(repo.path()).unwrap().files.len(), 0);

    let stashes = core::stash_list(repo.path()).unwrap();
    assert!(stashes[0].message.starts_with("WIP on master: "));
    let listed = Command::new("git")
        .args(["stash", "show", "--name-only", "stash@{0}"])
        .current_dir(&repo.dir)
        .output()
        .expect("git CLI available");
    assert_eq!(String::from_utf8_lossy(&listed.stdout).trim(), "fresh.txt");

    core::stash_pop(repo.path(), 0).unwrap();
    assert_eq!(repo.read("fresh.txt"), "fresh\n");
}

#[test]
fn discard_staged_file_restores_head_for_index_and_worktree() {
    let repo = TempRepo::new();
    repo.write("a.txt", "a\n");
    repo.write("b.txt", "b\n");
    commit_all(&repo, "base");
    repo.write("a.txt", "staged\n");
    core::stage_file(repo.path(), "a.txt").unwrap();
    repo.write("a.txt", "staged then edited\n");
    repo.write("b.txt", "B\n");
    core::stage_file(repo.path(), "b.txt").unwrap();
    repo.write("fresh.txt", "new\n");
    core::stage_file(repo.path(), "fresh.txt").unwrap();

    assert!(core::discard_staged_file(repo.path(), "a.txt").unwrap());
    assert_eq!(repo.read("a.txt"), "a\n");
    let status = core::status(repo.path()).unwrap();
    assert!(status.files.iter().all(|f| f.path != "a.txt"));
    assert!(status
        .files
        .iter()
        .any(|f| f.path == "b.txt" && f.staged.is_some()));

    assert!(core::discard_staged_file(repo.path(), "fresh.txt").unwrap());
    assert!(!repo.dir.join("fresh.txt").exists());

    let leftovers = core::discard_staged_all(repo.path()).unwrap();
    assert!(leftovers.is_empty());
    assert_eq!(repo.read("b.txt"), "b\n");
    assert_eq!(core::status(repo.path()).unwrap().files.len(), 0);
}

#[test]
fn checkout_file_restores_any_revision_and_removes_absent_paths() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    repo.write("b.txt", "b\n");
    let base = commit_all(&repo, "base");

    repo.write("a.txt", "changed\n");
    let second = commit_all(&repo, "second");
    repo.write("fresh.txt", "new\n");
    let third = commit_all(&repo, "add fresh");

    core::checkout_file(repo.path(), "a.txt", &base).unwrap();
    assert_eq!(repo.read("a.txt"), "base\n");

    core::checkout_file(repo.path(), "a.txt", &second).unwrap();
    assert_eq!(repo.read("a.txt"), "changed\n");

    core::checkout_file(repo.path(), "fresh.txt", &second).unwrap();
    assert!(!repo.dir.join("fresh.txt").exists());

    core::checkout_file(repo.path(), "fresh.txt", &third).unwrap();
    assert_eq!(repo.read("fresh.txt"), "new\n");

    let err = core::checkout_file(repo.path(), "a.txt", "deadbeef").unwrap_err();
    assert!(err.to_string().contains("invalid revision"));
}

#[test]
fn history_shows_stashes_as_single_parent_commits_and_hides_their_helpers() {
    let repo = TempRepo::new();
    repo.write("a.txt", "a\n");
    let base = commit_all(&repo, "base");
    repo.write("a.txt", "dirty\n");
    repo.write("new.txt", "untracked\n");
    core::stash_create(repo.path(), Some("wip graph"), true, &[], false).unwrap();
    let stash_oid = core::stash_list(repo.path()).unwrap()[0].oid.clone();

    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 20,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    let summaries: Vec<_> = page.commits.iter().map(|c| c.summary.as_str()).collect();
    assert_eq!(page.commits.len(), 2, "{summaries:?}");
    assert!(summaries
        .iter()
        .all(|s| !s.starts_with("index on") && !s.starts_with("untracked files on")));

    let stash = page
        .commits
        .iter()
        .find(|c| c.oid == stash_oid)
        .expect("stash listed");
    assert_eq!(stash.parents, vec![base.clone()]);
    let decoration = stash
        .refs
        .iter()
        .find(|r| r.kind == "stash")
        .expect("stash decoration");
    assert_eq!(decoration.name, "stash@{0}");
    assert_eq!(decoration.shorthand, "On master: wip graph");

    let position = core::history_position(repo.path(), &stash_oid)
        .unwrap()
        .expect("position");
    assert_eq!(position.index, 0);

    let branch_only = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 20,
            search: None,
            author: None,
            branch: Some("master".into()),
        },
    )
    .unwrap();
    assert!(branch_only.commits.iter().all(|c| c.oid != stash_oid));
}

#[test]
fn stash_selected_untracked_file_only() {
    let repo = TempRepo::new();
    repo.write("a.txt", "a\n");
    commit_all(&repo, "base");

    repo.write("a.txt", "a dirty\n");
    repo.write("new.txt", "untracked\n");
    core::stash_create(repo.path(), None, true, &["new.txt".into()], false).unwrap();

    assert!(!repo.dir.join("new.txt").exists());
    assert_eq!(repo.read("a.txt"), "a dirty\n");

    core::stash_pop(repo.path(), 0).unwrap();
    assert_eq!(repo.read("new.txt"), "untracked\n");
}

#[test]
fn stash_files_lists_tracked_and_untracked_entries() {
    let repo = TempRepo::new();
    repo.write("a.txt", "a\n");
    repo.write("b.txt", "b\n");
    commit_all(&repo, "base");
    repo.write("a.txt", "a dirty\n");
    repo.write("new/fresh.txt", "one\ntwo\n");
    core::stash_create(repo.path(), Some("wip"), true, &[], false).unwrap();

    let mut files = core::stash_files(repo.path(), 0).unwrap();
    files.sort_by(|x, y| x.path.cmp(&y.path));
    assert_eq!(files.len(), 2);
    assert_eq!(files[0].path, "a.txt");
    assert_eq!(files[0].status, "modified");
    assert!(files[0].source_oid.is_none());
    assert_eq!(files[1].path, "new/fresh.txt");
    assert_eq!(files[1].status, "new");
    assert_eq!(files[1].additions, 2);
    assert!(files[1].source_oid.is_some());
}

#[test]
fn stash_restore_files_brings_back_only_the_chosen_files_and_keeps_the_stash() {
    let repo = TempRepo::new();
    repo.write("a.txt", "a\n");
    repo.write("b.txt", "b\n");
    repo.write("gone.txt", "bye\n");
    commit_all(&repo, "base");
    repo.write("a.txt", "a dirty\n");
    repo.write("b.txt", "b dirty\n");
    repo.write("new/fresh.txt", "fresh\n");
    std::fs::remove_file(repo.dir.join("gone.txt")).unwrap();
    core::stash_create(repo.path(), None, true, &[], false).unwrap();
    assert_eq!(repo.read("a.txt"), "a\n");
    assert!(!repo.dir.join("new/fresh.txt").exists());

    let restored = core::stash_restore_files(
        repo.path(),
        0,
        &["a.txt".into(), "new/fresh.txt".into(), "gone.txt".into()],
    )
    .unwrap();
    assert_eq!(restored.len(), 3);
    assert_eq!(repo.read("a.txt"), "a dirty\n");
    assert_eq!(repo.read("b.txt"), "b\n");
    assert_eq!(repo.read("new/fresh.txt"), "fresh\n");
    assert!(!repo.dir.join("gone.txt").exists());
    assert_eq!(core::stash_list(repo.path()).unwrap().len(), 1);

    let status = core::status(repo.path()).unwrap();
    let paths: Vec<_> = status.files.iter().map(|f| f.path.as_str()).collect();
    assert!(paths.contains(&"a.txt"));
    assert!(paths.contains(&"new/fresh.txt"));
    assert!(!paths.contains(&"b.txt"));

    let err = core::stash_restore_files(repo.path(), 0, &["nope.txt".into()]).unwrap_err();
    assert!(err.to_string().contains("not part of this stash"));
}

#[test]
fn checkout_remote_branch_fast_forwards_a_stale_local_branch() {
    let origin = TempRepo::new();
    origin.write("a.txt", "base\n");
    commit_all(&origin, "base");
    core::branch_create(origin.path(), "feature", None, true).unwrap();
    origin.write("f.txt", "one\n");
    commit_all(&origin, "feature one");

    let local = TempRepo::new();
    local.write("readme.md", "local\n");
    commit_all(&local, "local base");
    add_origin(&local, &origin);
    core::fetch(local.path(), "origin", false, false).unwrap();

    core::checkout_branch(local.path(), "origin/feature").unwrap();
    assert_eq!(local.read("f.txt"), "one\n");
    core::checkout_branch(local.path(), "master").unwrap();

    origin.write("f.txt", "two\n");
    let newest = commit_all(&origin, "feature two");
    core::fetch(local.path(), "origin", false, false).unwrap();

    local.write("notes.txt", "kept across checkout\n");
    core::checkout_branch(local.path(), "origin/feature").unwrap();
    let info = core::repo_info(local.path()).unwrap();
    assert_eq!(info.head_branch.as_deref(), Some("feature"));
    assert_eq!(info.head_oid.as_deref(), Some(newest.as_str()));
    assert_eq!(local.read("f.txt"), "two\n");
    assert_eq!(local.read("notes.txt"), "kept across checkout\n");
    let feature = core::branches(local.path())
        .unwrap()
        .into_iter()
        .find(|b| b.name == "feature" && !b.is_remote)
        .unwrap();
    assert_eq!(feature.upstream.as_deref(), Some("origin/feature"));
    assert_eq!(feature.behind, 0);
}

#[test]
fn checkout_remote_branch_keeps_a_diverged_local_branch() {
    let origin = TempRepo::new();
    origin.write("a.txt", "base\n");
    commit_all(&origin, "base");
    core::branch_create(origin.path(), "feature", None, true).unwrap();
    origin.write("f.txt", "one\n");
    commit_all(&origin, "feature one");

    let local = TempRepo::new();
    local.write("readme.md", "local\n");
    commit_all(&local, "local base");
    add_origin(&local, &origin);
    core::fetch(local.path(), "origin", false, false).unwrap();
    core::checkout_branch(local.path(), "origin/feature").unwrap();
    local.write("mine.txt", "local work\n");
    let mine = commit_all(&local, "local feature work");
    core::checkout_branch(local.path(), "master").unwrap();

    origin.write("f.txt", "two\n");
    commit_all(&origin, "feature two");
    core::fetch(local.path(), "origin", false, false).unwrap();

    core::checkout_branch(local.path(), "origin/feature").unwrap();
    let info = core::repo_info(local.path()).unwrap();
    assert_eq!(info.head_oid.as_deref(), Some(mine.as_str()));
    assert_eq!(local.read("f.txt"), "one\n");
}

#[test]
fn tags_create_list_delete() {
    let repo = TempRepo::new();
    repo.write("a.txt", "x\n");
    commit_all(&repo, "base");

    core::tag_create(repo.path(), "v1.0.0", None, Some("release 1.0.0")).unwrap();
    core::tag_create(repo.path(), "light", None, None).unwrap();

    let tags = core::tag_list(repo.path()).unwrap();
    assert_eq!(tags.len(), 2);
    let annotated = tags.iter().find(|t| t.name == "v1.0.0").unwrap();
    assert!(annotated.is_annotated);

    core::tag_delete(repo.path(), "light").unwrap();
    assert_eq!(core::tag_list(repo.path()).unwrap().len(), 1);
}

#[test]
fn tag_list_sorts_semver_tags_descending() {
    let repo = TempRepo::new();
    repo.write("a.txt", "x\n");
    commit_all(&repo, "base");
    for name in [
        "v0.9",
        "v0.10",
        "v1.0.0",
        "1.0.0",
        "v1.1.0",
        "v1.2.0",
        "v1.2.0-beta",
        "v1.2.0-rc.1",
        "banana",
        "zebra",
    ] {
        core::tag_create(repo.path(), name, None, None).unwrap();
    }
    let names: Vec<_> = core::tag_list(repo.path())
        .unwrap()
        .into_iter()
        .map(|tag| tag.name)
        .collect();
    assert_eq!(
        names,
        vec![
            "v1.2.0".to_string(),
            "v1.2.0-rc.1".to_string(),
            "v1.2.0-beta".to_string(),
            "v1.1.0".to_string(),
            "v1.0.0".to_string(),
            "1.0.0".to_string(),
            "v0.10".to_string(),
            "v0.9".to_string(),
            "zebra".to_string(),
            "banana".to_string(),
        ]
    );
}

#[test]
fn remote_delete_tag_removes_tag_from_bare_origin() {
    let local = TempRepo::new();
    local.write("a.txt", "one\n");
    commit_all(&local, "one");
    core::tag_create(local.path(), "v-remote", None, None).unwrap();
    let origin = bare_origin(&local);
    core::push_tag(local.path(), "origin", "v-remote", false).unwrap();
    let bare = git2::Repository::open_bare(&origin).unwrap();
    assert!(bare.find_reference("refs/tags/v-remote").is_ok());
    core::remote_delete_tag(local.path(), "origin", "v-remote").unwrap();
    assert!(bare.find_reference("refs/tags/v-remote").is_err());
}

#[test]
fn cherry_pick_applies_commit() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");

    core::branch_create(repo.path(), "source", None, true).unwrap();
    repo.write("picked.txt", "cherry\n");
    let picked_oid = commit_all(&repo, "add picked file");

    core::checkout_branch(repo.path(), "master").unwrap();
    assert!(!repo.dir.join("picked.txt").exists());
    let outcome = core::cherry_pick(repo.path(), &picked_oid, false).unwrap();
    assert_eq!(outcome.status, "ok");
    assert!(repo.dir.join("picked.txt").exists());
    assert_eq!(head_message(&repo), "add picked file\n");
}

fn head_message(repo: &TempRepo) -> String {
    let output = Command::new("git")
        .args(["log", "-1", "--format=%B"])
        .current_dir(&repo.dir)
        .output()
        .expect("git CLI available");
    assert!(output.status.success());
    String::from_utf8(output.stdout).unwrap()
}

#[test]
fn cherry_pick_many_applies_in_order_with_origin_lines() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");

    core::branch_create(repo.path(), "source", None, true).unwrap();
    repo.write("one.txt", "1\n");
    let first = commit_all(&repo, "feat: one");
    repo.write("two.txt", "2\n");
    let second = commit_all(&repo, "feat: two");

    core::checkout_branch(repo.path(), "master").unwrap();
    let outcome =
        core::cherry_pick_many(repo.path(), &[first.clone(), second.clone()], true).unwrap();
    assert_eq!(outcome.status, "ok");
    assert_eq!(outcome.message, "Cherry-picked 2 commits");
    assert!(repo.dir.join("one.txt").exists());
    assert!(repo.dir.join("two.txt").exists());

    assert_eq!(
        head_message(&repo),
        format!("feat: two\n\n(cherry picked from commit {second})\n\n")
    );
    let output = Command::new("git")
        .args(["log", "-1", "--format=%B", "HEAD~1"])
        .current_dir(&repo.dir)
        .output()
        .expect("git CLI available");
    assert_eq!(
        String::from_utf8(output.stdout).unwrap(),
        format!("feat: one\n\n(cherry picked from commit {first})\n\n")
    );
}

#[test]
fn cherry_pick_many_stops_at_the_first_conflict_and_reports_progress() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");

    core::branch_create(repo.path(), "source", None, true).unwrap();
    repo.write("clean.txt", "clean\n");
    let clean = commit_all(&repo, "feat: clean pick");
    repo.write("a.txt", "source change\n");
    let conflicting = commit_all(&repo, "feat: conflicting pick");
    repo.write("after.txt", "later\n");
    let after = commit_all(&repo, "feat: after the conflict");

    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("a.txt", "master change\n");
    commit_all(&repo, "diverge on master");

    let outcome =
        core::cherry_pick_many(repo.path(), &[clean, conflicting.clone(), after], true).unwrap();
    assert_eq!(outcome.status, "conflicts");
    assert_eq!(
        outcome.message,
        format!(
            "Cherry-picked 1 of 3 commits. {} has conflicts to resolve; 1 more commit is waiting",
            &conflicting[..8]
        )
    );
    assert!(repo.dir.join("clean.txt").exists());
    assert!(!repo.dir.join("after.txt").exists());
    assert!(head_message(&repo).starts_with("feat: clean pick\n"));
    assert!(!core::conflict_list(repo.path()).unwrap().is_empty());
    let queue = repo.dir.join(".git/gitmoire-cherry-pick.json");
    assert!(queue.exists());
    assert_eq!(
        core::cherry_pick_continue(repo.path()).unwrap().status,
        "conflicts"
    );
    repo.write("a.txt", "resolved\n");
    core::stage_all(repo.path()).unwrap();
    assert_eq!(
        core::cherry_pick_continue(repo.path()).unwrap().status,
        "ok"
    );
    assert!(repo.dir.join("after.txt").exists());
    assert!(head_message(&repo).starts_with("feat: after the conflict\n"));
    assert!(!queue.exists());
    assert!(core::cherry_pick_continue(repo.path()).is_err());
}

#[test]
fn cherry_pick_queue_stops_again_and_abort_clears_remaining_picks() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    repo.write("b.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "source", None, true).unwrap();
    repo.write("clean.txt", "clean\n");
    let first = commit_all(&repo, "first");
    repo.write("a.txt", "source\n");
    let second = commit_all(&repo, "second");
    repo.write("b.txt", "source\n");
    let third = commit_all(&repo, "third");
    repo.write("last.txt", "last\n");
    let fourth = commit_all(&repo, "fourth");
    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("a.txt", "target\n");
    repo.write("b.txt", "target\n");
    commit_all(&repo, "target");
    assert_eq!(
        core::cherry_pick_many(
            repo.path(),
            &[first, second, third.clone(), fourth.clone()],
            true
        )
        .unwrap()
        .status,
        "conflicts"
    );
    repo.write("a.txt", "resolved\n");
    core::stage_file(repo.path(), "a.txt").unwrap();
    assert_eq!(
        core::cherry_pick_continue(repo.path()).unwrap().status,
        "conflicts"
    );
    let queue = repo.dir.join(".git/gitmoire-cherry-pick.json");
    let saved: serde_json::Value = serde_json::from_slice(&std::fs::read(&queue).unwrap()).unwrap();
    assert_eq!(saved["oids"], serde_json::json!([third, fourth]));
    core::abort_merge(repo.path()).unwrap();
    assert!(!queue.exists());
    assert!(!repo.dir.join("last.txt").exists());
    assert!(core::conflict_list(repo.path()).unwrap().is_empty());
    assert!(core::cherry_pick_continue(repo.path()).is_err());
}

#[test]
fn cherry_pick_queue_is_cleared_when_local_changes_block_the_pick() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "source", None, true).unwrap();
    repo.write("a.txt", "source\n");
    let first = commit_all(&repo, "first");
    repo.write("b.txt", "second\n");
    let second = commit_all(&repo, "second");
    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("a.txt", "local edit\n");

    let picks = [first, second];
    assert!(core::cherry_pick_many(repo.path(), &picks, false).is_err());
    assert!(!repo.dir.join(".git/gitmoire-cherry-pick.json").exists());
    assert_eq!(core::repo_info(repo.path()).unwrap().state, "clean");

    repo.write("a.txt", "base\n");
    assert_eq!(
        core::cherry_pick_many(repo.path(), &picks, false)
            .unwrap()
            .status,
        "ok"
    );
    assert!(repo.dir.join("b.txt").exists());
}

#[test]
fn cherry_pick_queue_rejects_empty_and_invalid_inputs_without_persisting() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    assert!(core::cherry_pick_many(repo.path(), &[], false).is_err());
    assert!(core::cherry_pick_many(repo.path(), &["invalid".into()], false).is_err());
    assert!(!repo.dir.join(".git/gitmoire-cherry-pick.json").exists());
}

#[test]
fn cherry_pick_record_origin_matches_git_cli() {
    let messages = [
        "feat: add picked file\n\nSome body text.",
        "fix: adjust\n\nSigned-off-by: Test User <test@gitmoire.dev>",
    ];
    for message in messages {
        let repo = TempRepo::new();
        repo.write("a.txt", "base\n");
        let base = commit_all(&repo, "base");

        core::branch_create(repo.path(), "source", None, true).unwrap();
        repo.write("picked.txt", "cherry\n");
        let picked = commit_all(&repo, message);

        core::checkout_branch(repo.path(), "master").unwrap();
        let outcome = core::cherry_pick(repo.path(), &picked, true).unwrap();
        assert_eq!(outcome.status, "ok");
        let engine_message = head_message(&repo);
        assert!(
            engine_message.contains(&format!("(cherry picked from commit {picked})")),
            "missing origin line in: {engine_message:?}"
        );

        core::reset(repo.path(), &base, "hard").unwrap();
        let output = Command::new("git")
            .args(["cherry-pick", "-x", &picked])
            .current_dir(&repo.dir)
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_SYSTEM", "/dev/null")
            .output()
            .expect("git CLI available");
        assert!(
            output.status.success(),
            "git cherry-pick -x failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        assert_eq!(engine_message, head_message(&repo), "message {message:?}");
    }
}

#[test]
fn revert_creates_inverse_commit() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    repo.write("bad.txt", "mistake\n");
    let bad = commit_all(&repo, "add bad file");

    let outcome = core::revert(repo.path(), &bad).unwrap();
    assert_eq!(outcome.status, "ok");
    assert!(!repo.dir.join("bad.txt").exists());

    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 1,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert_eq!(page.commits[0].summary, "Revert \"add bad file\"");
}

#[test]
fn reset_modes() {
    let repo = TempRepo::new();
    repo.write("a.txt", "v1\n");
    let first = commit_all(&repo, "v1");
    repo.write("a.txt", "v2\n");
    commit_all(&repo, "v2");

    core::reset(repo.path(), &first, "hard").unwrap();
    assert_eq!(repo.read("a.txt"), "v1\n");
    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 10,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert_eq!(page.commits.len(), 1);
}

#[cfg(unix)]
#[test]
fn staging_a_broken_symlink_adds_it_to_the_index() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");

    std::os::unix::fs::symlink("missing-target", repo.dir.join("dangling")).unwrap();
    core::stage_file(repo.path(), "dangling").unwrap();

    let status = core::status(repo.path()).unwrap();
    let entry = status.files.iter().find(|f| f.path == "dangling").unwrap();
    assert_eq!(entry.staged.as_deref(), Some("new"));
}

#[test]
fn reset_rejects_unknown_mode() {
    let repo = TempRepo::new();
    repo.write("a.txt", "v1\n");
    let first = commit_all(&repo, "v1");
    repo.write("a.txt", "v2\n");
    commit_all(&repo, "v2");

    assert!(core::reset(repo.path(), &first, "sneaky").is_err());
    assert_eq!(repo.read("a.txt"), "v2\n");
}

#[test]
fn history_pagination_without_filters() {
    let repo = TempRepo::new();
    for i in 0..5 {
        repo.write("a.txt", &format!("v{i}\n"));
        commit_all(&repo, &format!("commit {i}"));
    }

    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 2,
            limit: 2,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    let summaries: Vec<_> = page.commits.iter().map(|c| c.summary.as_str()).collect();
    assert_eq!(summaries, vec!["commit 2", "commit 1"]);
    assert!(page.has_more);

    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 4,
            limit: 2,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert_eq!(page.commits.len(), 1);
    assert_eq!(page.commits[0].summary, "commit 0");
    assert!(!page.has_more);
}

#[test]
fn history_pagination_with_search_filter() {
    let repo = TempRepo::new();
    for i in 0..4 {
        repo.write("a.txt", &format!("f{i}\n"));
        commit_all(&repo, &format!("feature {i}"));
        repo.write("a.txt", &format!("c{i}\n"));
        commit_all(&repo, &format!("chore {i}"));
    }

    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 1,
            limit: 2,
            search: Some("feature".into()),
            author: None,
            branch: None,
        },
    )
    .unwrap();
    let summaries: Vec<_> = page.commits.iter().map(|c| c.summary.as_str()).collect();
    assert_eq!(summaries, vec!["feature 2", "feature 1"]);
    assert!(page.has_more);
}

#[test]
fn history_lists_head_tip_first_when_another_branch_is_newer() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "other", None, false).unwrap();
    repo.write("a.txt", "head work\n");
    let head_oid = commit_all(&repo, "head work");
    core::checkout_branch(repo.path(), "other").unwrap();
    std::thread::sleep(std::time::Duration::from_millis(1100));
    repo.write("a.txt", "other work\n");
    commit_all(&repo, "other work");
    core::checkout_branch(repo.path(), "master").unwrap();

    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 20,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert!(page.commits.len() >= 3);
    assert_eq!(page.commits[0].oid, head_oid);
    assert!(page.commits[0].is_head);
    let index_of = |oid: &str| page.commits.iter().position(|c| c.oid == oid);
    for (index, commit) in page.commits.iter().enumerate() {
        for parent in &commit.parents {
            if let Some(parent_index) = index_of(parent) {
                assert!(parent_index > index);
            }
        }
    }
}

#[test]
fn line_level_stage_unstage_discard() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\ntwo\nthree\nfour\nfive\n");
    commit_all(&repo, "base");

    repo.write("a.txt", "one\nTWO\nthree\nFOUR\nfive\n");
    let diff = core::file_diff(repo.path(), "a.txt", false, 3).unwrap();
    assert_eq!(diff.hunks.len(), 1);
    let first_addition = diff.hunks[0]
        .lines
        .iter()
        .find(|l| l.kind == "addition")
        .unwrap()
        .new_line_no
        .unwrap();

    core::stage_line(repo.path(), "a.txt", "addition", first_addition).unwrap();
    let status = core::status(repo.path()).unwrap();
    let entry = &status.files[0];
    assert_eq!(entry.staged.as_deref(), Some("modified"));
    assert_eq!(entry.unstaged.as_deref(), Some("modified"));

    let staged = core::file_diff(repo.path(), "a.txt", true, 3).unwrap();
    assert_eq!(staged.additions, 1); // only TWO staged
    let unstaged = core::file_diff(repo.path(), "a.txt", false, 3).unwrap();
    assert_eq!(unstaged.additions, 1); // FOUR still unstaged

    let staged_addition = staged.hunks[0]
        .lines
        .iter()
        .find(|l| l.kind == "addition")
        .unwrap()
        .new_line_no
        .unwrap();
    core::unstage_line(repo.path(), "a.txt", "addition", staged_addition).unwrap();
    let status = core::status(repo.path()).unwrap();
    assert_eq!(status.files[0].staged, None);

    let diff = core::file_diff(repo.path(), "a.txt", false, 3).unwrap();
    let four_line = diff.hunks[0]
        .lines
        .iter()
        .find(|l| l.kind == "addition" && l.content.contains("FOUR"))
        .unwrap()
        .new_line_no
        .unwrap();
    core::discard_line(repo.path(), "a.txt", "addition", four_line).unwrap();
    assert_eq!(repo.read("a.txt"), "one\nTWO\nthree\nfour\nfive\n");
}

#[test]
fn line_ops_handle_missing_trailing_newline() {
    let repo = TempRepo::new();
    repo.write("README.md", "alpha\nbeta\ngamma");
    commit_all(&repo, "base");

    repo.write("README.md", "alpha\nbeta\ngamma\n\n\nkhlhlihho");

    let find_addition = |staged: bool, needle: &str| {
        let diff = core::file_diff(repo.path(), "README.md", staged, 3).unwrap();
        diff.hunks[0]
            .lines
            .iter()
            .find(|l| l.kind == "addition" && l.content.contains(needle))
            .map(|l| l.new_line_no.unwrap())
    };

    let last = find_addition(false, "khlhlihho").unwrap();
    core::discard_line(repo.path(), "README.md", "addition", last).unwrap();
    assert_eq!(repo.read("README.md"), "alpha\nbeta\ngamma\n\n\n");

    repo.write("README.md", "alpha\nbeta\ngamma\n\n\nkhlhlihho");
    let last = find_addition(false, "khlhlihho").unwrap();
    core::stage_line(repo.path(), "README.md", "addition", last).unwrap();
    let staged = find_addition(true, "khlhlihho");
    assert!(staged.is_some(), "line should be staged");

    core::unstage_line(repo.path(), "README.md", "addition", staged.unwrap()).unwrap();
    assert!(find_addition(true, "khlhlihho").is_none());
    assert_eq!(repo.read("README.md"), "alpha\nbeta\ngamma\n\n\nkhlhlihho");
}

#[test]
fn hunk_ops_handle_missing_trailing_newline() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\ntwo");
    commit_all(&repo, "base");

    repo.write("a.txt", "one\ntwo\nthree");
    core::stage_hunk(repo.path(), "a.txt", 0).unwrap();
    let status = core::status(repo.path()).unwrap();
    assert_eq!(status.files[0].staged.as_deref(), Some("modified"));
    assert_eq!(status.files[0].unstaged, None);

    core::unstage_hunk(repo.path(), "a.txt", 0).unwrap();
    let status = core::status(repo.path()).unwrap();
    assert_eq!(status.files[0].staged, None);
}

#[test]
fn discard_hunk_reverts_only_that_hunk() {
    let repo = TempRepo::new();
    let base: String = (1..=40).map(|i| format!("line {i}\n")).collect();
    repo.write("a.txt", &base);
    commit_all(&repo, "base");
    let mut lines: Vec<String> = (1..=40).map(|i| format!("line {i}")).collect();
    lines.insert(2, "inserted near top".to_string());
    lines[30] = "line 31 changed".to_string();
    repo.write("a.txt", &(lines.join("\n") + "\n"));
    assert_eq!(
        core::file_diff(repo.path(), "a.txt", false, 3)
            .unwrap()
            .hunks
            .len(),
        2
    );

    core::discard_hunk(repo.path(), "a.txt", 0).unwrap();
    let content = repo.read("a.txt");
    assert!(!content.contains("inserted near top"));
    assert!(content.contains("line 31 changed"));
    assert_eq!(
        core::file_diff(repo.path(), "a.txt", false, 3)
            .unwrap()
            .hunks
            .len(),
        1
    );

    core::discard_hunk(repo.path(), "a.txt", 0).unwrap();
    assert_eq!(repo.read("a.txt"), base);
    assert_eq!(
        core::status(repo.path()).unwrap().files.len(),
        0,
        "discarding every hunk leaves a clean tree"
    );
}

#[test]
fn file_history_lists_only_touching_commits() {
    let repo = TempRepo::new();
    repo.write("a.txt", "a1\n");
    repo.write("b.txt", "b1\n");
    commit_all(&repo, "add a and b");

    repo.write("b.txt", "b2\n");
    commit_all(&repo, "change b only");

    repo.write("a.txt", "a2\n");
    commit_all(&repo, "change a");

    repo.write("a.txt", "a3\n");
    repo.write("b.txt", "b3\n");
    commit_all(&repo, "change both");

    let page = core::file_history(repo.path(), "a.txt", 100, 0).unwrap();
    let summaries: Vec<_> = page.commits.iter().map(|c| c.summary.as_str()).collect();
    assert_eq!(summaries, vec!["change both", "change a", "add a and b"]);
    assert!(!page.has_more);

    let page = core::file_history(repo.path(), "a.txt", 2, 0).unwrap();
    assert_eq!(page.commits.len(), 2);
    assert!(page.has_more);
}

fn todo_entry(oid: &str, action: &str, message: Option<&str>) -> core::RebaseTodoEntry {
    core::RebaseTodoEntry {
        oid: oid.to_string(),
        action: action.to_string(),
        message: message.map(String::from),
    }
}

fn history_summaries(repo: &TempRepo) -> Vec<String> {
    core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 20,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap()
    .commits
    .iter()
    .map(|c| c.summary.clone())
    .collect()
}

#[test]
fn interactive_rebase_reorders_drops_and_lists_range() {
    let repo = TempRepo::new();
    repo.write("base.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("f1.txt", "1\n");
    let c1 = commit_all(&repo, "one");
    repo.write("f2.txt", "2\n");
    let c2 = commit_all(&repo, "two");
    repo.write("f3.txt", "3\n");
    let c3 = commit_all(&repo, "three");

    let range = core::rebase_commits(repo.path(), &base).unwrap();
    let summaries: Vec<_> = range.iter().map(|c| c.summary.as_str()).collect();
    assert_eq!(summaries, vec!["three", "two", "one"]);

    let todo = vec![
        todo_entry(&c3, "pick", None),
        todo_entry(&c2, "drop", None),
        todo_entry(&c1, "pick", None),
    ];
    core::rebase_interactive(repo.path(), &base, &todo).unwrap();

    assert_eq!(history_summaries(&repo), vec!["one", "three", "base"]);
    assert_eq!(repo.read("f1.txt"), "1\n");
    assert_eq!(repo.read("f3.txt"), "3\n");
    assert!(!repo.dir.join("f2.txt").exists());
}

#[test]
fn interactive_rebase_squashes_and_rewords() {
    let repo = TempRepo::new();
    repo.write("base.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("f1.txt", "1\n");
    let c1 = commit_all(&repo, "one");
    repo.write("f2.txt", "2\n");
    let c2 = commit_all(&repo, "two");
    repo.write("f3.txt", "3\n");
    let c3 = commit_all(&repo, "three");

    let todo = vec![
        todo_entry(&c1, "pick", None),
        todo_entry(&c2, "squash", None),
        todo_entry(&c3, "reword", Some("three renamed")),
    ];
    core::rebase_interactive(repo.path(), &base, &todo).unwrap();

    assert_eq!(
        history_summaries(&repo),
        vec!["three renamed", "one", "base"]
    );
    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 1,
            limit: 1,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert!(page.commits[0].body.contains("two"));
    assert_eq!(repo.read("f1.txt"), "1\n");
    assert_eq!(repo.read("f2.txt"), "2\n");
    assert_eq!(repo.read("f3.txt"), "3\n");
}

#[test]
fn reword_of_an_older_commit_keeps_its_descendants_and_leaves_the_base_alone() {
    let repo = TempRepo::new();
    repo.write("base.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("f1.txt", "1\n");
    let c1 = commit_all(&repo, "one");
    repo.write("f2.txt", "2\n");
    let c2 = commit_all(&repo, "two");
    repo.write("f3.txt", "3\n");
    let c3 = commit_all(&repo, "three");

    let range = core::rebase_commits(repo.path(), &base).unwrap();
    let mut todo = Vec::new();
    for commit in range.iter().rev() {
        if commit.oid == c1 {
            todo.push(todo_entry(
                &commit.oid,
                "reword",
                Some("one reworded\n\nNew detail."),
            ));
        } else {
            todo.push(todo_entry(&commit.oid, "pick", None));
        }
    }
    assert_eq!(
        todo.iter().map(|e| e.oid.as_str()).collect::<Vec<_>>(),
        vec![c1.as_str(), c2.as_str(), c3.as_str()]
    );

    core::rebase_interactive(repo.path(), &base, &todo).unwrap();

    assert_eq!(
        history_summaries(&repo),
        vec!["three", "two", "one reworded", "base"]
    );
    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 10,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert_eq!(page.commits[3].oid, base, "the base commit is untouched");
    assert_eq!(page.commits[2].body, "New detail.");
    assert_ne!(page.commits[1].oid, c2, "the descendants are rewritten");
    assert_ne!(page.commits[0].oid, c3);
    assert_eq!(page.commits[1].parents, vec![page.commits[2].oid.clone()]);
    assert_eq!(repo.read("f1.txt"), "1\n");
    assert_eq!(repo.read("f2.txt"), "2\n");
    assert_eq!(repo.read("f3.txt"), "3\n");
    assert_eq!(core::status(repo.path()).unwrap().files.len(), 0);
}

#[test]
fn interactive_rebase_conflict_aborts_without_touching_the_repo() {
    let repo = TempRepo::new();
    repo.write("f.txt", "zero\n");
    let base = commit_all(&repo, "base");
    repo.write("f.txt", "one\n");
    let c1 = commit_all(&repo, "one");
    repo.write("f.txt", "two\n");
    let c2 = commit_all(&repo, "two");

    let todo = vec![todo_entry(&c2, "pick", None), todo_entry(&c1, "pick", None)];
    let result = core::rebase_interactive(repo.path(), &base, &todo);
    assert!(result.is_err());

    assert_eq!(history_summaries(&repo), vec!["two", "one", "base"]);
    assert_eq!(repo.read("f.txt"), "two\n");
}

#[test]
fn interactive_rebase_rejects_invalid_plans() {
    let repo = TempRepo::new();
    repo.write("base.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("f1.txt", "1\n");
    let c1 = commit_all(&repo, "one");

    assert!(
        core::rebase_interactive(repo.path(), &base, &[todo_entry(&c1, "squash", None)]).is_err()
    );
    assert!(
        core::rebase_interactive(repo.path(), &base, &[todo_entry(&c1, "explode", None)]).is_err()
    );
    assert!(
        core::rebase_interactive(repo.path(), &base, &[todo_entry(&base, "pick", None)]).is_err()
    );

    repo.write("f1.txt", "dirty\n");
    assert!(
        core::rebase_interactive(repo.path(), &base, &[todo_entry(&c1, "pick", None)]).is_err()
    );

    assert_eq!(history_summaries(&repo), vec!["one", "base"]);
}

#[test]
fn squash_merge_stages_with_message_and_undo_restores() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("b.txt", "feature\n");
    commit_all(&repo, "feature work");
    core::checkout_branch(repo.path(), "master").unwrap();
    let outcome = core::merge(repo.path(), "feature", false, true).unwrap();
    assert_eq!(outcome.status, "squash");
    let token = outcome.undo_token.expect("undo token");
    let message = core::merge_message(repo.path()).unwrap().unwrap();
    assert!(message.contains("feature work"));
    assert!(!core::status(repo.path()).unwrap().files.is_empty());
    core::merge_squash_undo(repo.path(), &token).unwrap();
    assert!(core::merge_message(repo.path()).unwrap().is_none());
    assert!(core::status(repo.path()).unwrap().files.is_empty());
}

#[test]
fn interactive_rebase_edit_pauses_and_continue_applies_edits() {
    let repo = TempRepo::new();
    repo.write("base.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("f1.txt", "1\n");
    let c1 = commit_all(&repo, "one");
    repo.write("f2.txt", "2\n");
    let c2 = commit_all(&repo, "two");
    let paused = core::rebase_interactive(
        repo.path(),
        &base,
        &[todo_entry(&c1, "edit", None), todo_entry(&c2, "pick", None)],
    )
    .unwrap();
    assert_eq!(paused.status, "paused");
    repo.write("f1.txt", "edited\n");
    core::stage_file(repo.path(), "f1.txt").unwrap();
    let done = core::rebase_continue(repo.path()).unwrap();
    assert_eq!(done.status, "ok");
    assert_eq!(repo.read("f1.txt"), "edited\n");
    assert_eq!(repo.read("f2.txt"), "2\n");
}

#[test]
fn interactive_rebase_continue_stages_unstaged_edits_at_edit_stop() {
    let repo = TempRepo::new();
    repo.write("base.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("f1.txt", "1\n");
    let c1 = commit_all(&repo, "one");
    repo.write("f2.txt", "2\n");
    let _c2 = commit_all(&repo, "two");
    let paused =
        core::rebase_interactive(repo.path(), &base, &[todo_entry(&c1, "edit", None)]).unwrap();
    assert_eq!(paused.status, "paused");
    repo.write("f1.txt", "edited unstaged\n");
    let done = core::rebase_continue(repo.path()).unwrap();
    assert_eq!(done.status, "ok");
    assert_eq!(repo.read("f1.txt"), "edited unstaged\n");
}

#[test]
fn interactive_rebase_continue_conflict_keeps_paused_edit() {
    let repo = TempRepo::new();
    repo.write("base.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("g.txt", "one\n");
    let c1 = commit_all(&repo, "one");
    repo.write("g.txt", "two\n");
    let c2 = commit_all(&repo, "two");
    core::rebase_interactive(
        repo.path(),
        &base,
        &[todo_entry(&c1, "edit", None), todo_entry(&c2, "pick", None)],
    )
    .unwrap();
    repo.write("g.txt", "edited at stop\n");
    core::stage_file(repo.path(), "g.txt").unwrap();
    let err = core::rebase_continue(repo.path()).unwrap_err();
    assert!(err.to_string().contains("conflict") || err.to_string().contains("Conflict"));
    assert_eq!(repo.read("g.txt"), "edited at stop\n");
    assert!(core::interactive_rebase_paused_state(repo.path())
        .unwrap()
        .is_some());
}

#[test]
fn interactive_rebase_continue_refuses_wrong_branch() {
    let repo = TempRepo::new();
    repo.write("f.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("f.txt", "1\n");
    let c1 = commit_all(&repo, "one");
    core::rebase_interactive(repo.path(), &base, &[todo_entry(&c1, "edit", None)]).unwrap();
    core::branch_create(repo.path(), "other", None, true).unwrap();
    assert!(core::rebase_continue(repo.path()).is_err());
}

#[test]
fn interactive_rebase_finish_after_edit_returns_undo_to_start_tip() {
    let repo = TempRepo::new();
    repo.write("base.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("f1.txt", "1\n");
    let c1 = commit_all(&repo, "one");
    repo.write("f2.txt", "2\n");
    let _c2 = commit_all(&repo, "two");
    let start = core::repo_info(repo.path()).unwrap().head_oid.unwrap();
    core::rebase_interactive(repo.path(), &base, &[todo_entry(&c1, "edit", None)]).unwrap();
    repo.write("f1.txt", "edited\n");
    let done = core::rebase_continue(repo.path()).unwrap();
    assert_eq!(done.status, "ok");
    assert_eq!(done.undo_token.as_deref(), Some(start.as_str()));
    let after = core::repo_info(repo.path()).unwrap().head_oid.unwrap();
    assert_ne!(after, start);
}

#[test]
fn squash_merge_refuses_tracked_worktree_edits() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("b.txt", "feature\n");
    commit_all(&repo, "feature work");
    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("a.txt", "local edit\n");
    let err = core::merge(repo.path(), "feature", false, true).unwrap_err();
    assert!(err.to_string().contains("commit or stash"));
}

#[test]
fn squash_pending_cleared_after_reset_and_branch_switch() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("b.txt", "feature\n");
    commit_all(&repo, "feature work");
    core::checkout_branch(repo.path(), "master").unwrap();
    core::merge(repo.path(), "feature", false, true).unwrap();
    assert!(core::repo_info(repo.path()).unwrap().squash_pending);
    let head = core::repo_info(repo.path()).unwrap().head_oid.unwrap();
    core::reset(repo.path(), &head, "hard").unwrap();
    assert!(!core::repo_info(repo.path()).unwrap().squash_pending);
    assert!(core::merge_message(repo.path()).unwrap().is_none());
    core::merge(repo.path(), "feature", false, true).unwrap();
    core::branch_create(repo.path(), "other", None, true).unwrap();
    assert!(!core::repo_info(repo.path()).unwrap().squash_pending);
}

#[test]
fn squash_abort_preserves_post_squash_edits_in_discard_snapshot() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("b.txt", "feature\n");
    commit_all(&repo, "feature work");
    core::checkout_branch(repo.path(), "master").unwrap();
    core::merge(repo.path(), "feature", false, true).unwrap();
    repo.write("a.txt", "edited after squash\n");
    core::abort_merge(repo.path()).unwrap();
    assert_eq!(
        std::fs::read_to_string(repo.dir.join("a.txt")).unwrap(),
        "base\n"
    );
    let snapshots = core::discard_snapshots(repo.path()).unwrap();
    assert_eq!(snapshots.len(), 1);
    core::discard_snapshot_restore(repo.path(), &snapshots[0].id).unwrap();
    assert_eq!(
        std::fs::read_to_string(repo.dir.join("a.txt")).unwrap(),
        "edited after squash\n"
    );
}

#[test]
fn squash_merge_commit_removes_undo_refs() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("b.txt", "feature\n");
    commit_all(&repo, "feature work");
    core::checkout_branch(repo.path(), "master").unwrap();
    let outcome = core::merge(repo.path(), "feature", false, true).unwrap();
    let token = outcome.undo_token.clone().unwrap();
    core::commit(repo.path(), "squashed", false).unwrap();
    let git = git2::Repository::open(repo.path()).unwrap();
    for suffix in ["work", "index", "staged"] {
        assert!(git.find_reference(&format!("{token}/{suffix}")).is_err());
    }
}

#[test]
fn squash_merge_commit_has_single_parent() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("b.txt", "feature\n");
    commit_all(&repo, "feature work");
    core::checkout_branch(repo.path(), "master").unwrap();
    let outcome = core::merge(repo.path(), "feature", false, true).unwrap();
    assert_eq!(outcome.status, "squash");
    let oid = core::commit(repo.path(), "squashed", false).unwrap();
    let parents = git2::Repository::open(repo.path())
        .unwrap()
        .find_commit(git2::Oid::from_str(&oid).unwrap())
        .unwrap()
        .parent_count();
    assert_eq!(parents, 1);
    assert!(core::merge_message(repo.path()).unwrap().is_none());
}

#[test]
fn squash_merge_conflict_keeps_message_and_single_parent_after_commit() {
    let repo = TempRepo::new();
    repo.write("f.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("f.txt", "feature\n");
    commit_all(&repo, "feature side");
    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("f.txt", "master\n");
    commit_all(&repo, "master side");
    let outcome = core::merge(repo.path(), "feature", false, true).unwrap();
    assert_eq!(outcome.status, "conflicts");
    assert!(outcome.undo_token.is_none());
    assert!(core::merge_message(repo.path()).unwrap().is_some());
    assert!(core::repo_info(repo.path()).unwrap().squash_pending);
    core::abort_merge(repo.path()).unwrap();
    assert!(core::merge_message(repo.path()).unwrap().is_none());
    assert!(!core::repo_info(repo.path()).unwrap().squash_pending);
    core::merge(repo.path(), "feature", false, true).unwrap();
    core::conflict_resolve(repo.path(), "f.txt", "resolved\n").unwrap();
    let message = core::merge_message(repo.path())
        .unwrap()
        .expect("squash message");
    assert!(message.contains("feature side"));
    let oid = core::commit(repo.path(), "squashed", false).unwrap();
    assert_eq!(
        git2::Repository::open(repo.path())
            .unwrap()
            .find_commit(git2::Oid::from_str(&oid).unwrap())
            .unwrap()
            .parent_count(),
        1
    );
    assert!(core::merge_message(repo.path()).unwrap().is_none());
}

#[test]
fn squash_messages_lists_feature_commits_not_on_master() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("b.txt", "feature one\n");
    commit_all(&repo, "feature one");
    repo.write("c.txt", "feature two\n");
    commit_all(&repo, "feature two");
    core::checkout_branch(repo.path(), "master").unwrap();
    let outcome = core::merge(repo.path(), "feature", false, true).unwrap();
    assert_eq!(outcome.status, "squash");
    assert!(outcome.message.contains("feature one"));
    assert!(outcome.message.contains("feature two"));
}

#[test]
fn merge_squash_undo_refuses_after_extra_commit() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("b.txt", "feature\n");
    commit_all(&repo, "feature work");
    core::checkout_branch(repo.path(), "master").unwrap();
    let outcome = core::merge(repo.path(), "feature", false, true).unwrap();
    let token = outcome.undo_token.unwrap();
    commit_all(&repo, "extra after squash");
    assert!(core::merge_squash_undo(repo.path(), &token).is_err());
}

#[test]
fn conflict_read_keeps_working_file_and_allows_empty_base() {
    let repo = TempRepo::new();
    repo.write("f.txt", "");
    commit_all(&repo, "empty base");
    core::branch_create(repo.path(), "side", None, true).unwrap();
    repo.write("f.txt", "side\n");
    commit_all(&repo, "side change");
    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("f.txt", "master\n");
    commit_all(&repo, "master change");
    core::merge(repo.path(), "side", false, false).unwrap();
    repo.write(
        "f.txt",
        "<<<<<<< master\nmaster\n=======\nside\n>>>>>>> side\n",
    );
    let read = core::conflict_read(repo.path(), "f.txt").unwrap();
    assert!(read.has_markers);
    assert_eq!(read.base_content.as_deref(), Some(""));
    assert!(!read.base_unavailable);
    assert!(read.content.contains("master"));
}

#[test]
fn conflict_read_keeps_working_file_when_base_is_too_large() {
    let repo = TempRepo::new();
    let large = format!("{}\n", "x".repeat(512_001));
    repo.write("a.txt", &large);
    commit_all(&repo, "large base");
    core::branch_create(repo.path(), "side", None, true).unwrap();
    repo.write("a.txt", "side\n");
    commit_all(&repo, "side");
    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("a.txt", "master\n");
    commit_all(&repo, "master");
    core::merge(repo.path(), "side", false, false).unwrap();
    let marked = "<<<<<<< master\nmaster\n=======\nside\n>>>>>>> side\n";
    repo.write("a.txt", marked);
    let read = core::conflict_read(repo.path(), "a.txt").unwrap();
    assert_eq!(read.base_unavailable_reason.as_deref(), Some("too_large"));
    assert_eq!(read.content, marked);
}

#[test]
fn interactive_rebase_continue_after_unstaged_deletion_at_edit_stop() {
    let repo = TempRepo::new();
    repo.write("keep.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("drop.txt", "gone\n");
    let c1 = commit_all(&repo, "add file");
    core::rebase_interactive(repo.path(), &base, &[todo_entry(&c1, "edit", None)]).unwrap();
    std::fs::remove_file(repo.dir.join("drop.txt")).unwrap();
    let done = core::rebase_continue(repo.path()).unwrap();
    assert_eq!(done.status, "ok");
    assert!(!repo.dir.join("drop.txt").exists());
}

#[test]
fn interactive_rebase_start_untracked_collision_leaves_repo_unchanged() {
    let repo = TempRepo::new();
    repo.write("base.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("x.txt", "from a\n");
    let a = commit_all(&repo, "add x");
    std::fs::remove_file(repo.dir.join("x.txt")).unwrap();
    let b = commit_all(&repo, "remove x");
    repo.write("c.txt", "c\n");
    let head_before = commit_all(&repo, "add c");
    repo.write("x.txt", "untracked local\n");
    let err = core::rebase_interactive(
        repo.path(),
        &base,
        &[
            todo_entry(&a, "edit", None),
            todo_entry(&b, "pick", None),
            todo_entry(&head_before, "pick", None),
        ],
    )
    .unwrap_err();
    let message = err.to_string();
    assert!(message.contains("untracked"), "unexpected error: {message}");
    assert!(
        core::interactive_rebase_paused_state(repo.path())
            .unwrap()
            .is_none()
    );
    assert_eq!(
        core::repo_info(repo.path()).unwrap().head_oid.unwrap(),
        head_before
    );
    assert_eq!(
        std::fs::read_to_string(repo.dir.join("x.txt")).unwrap(),
        "untracked local\n"
    );
    std::fs::remove_file(repo.dir.join("x.txt")).unwrap();
    assert!(core::rebase_interactive(
        repo.path(),
        &base,
        &[todo_entry(&a, "edit", None)],
    )
    .is_ok());
}

#[test]
fn interactive_rebase_refuses_untracked_directory_under_file() {
    let repo = TempRepo::new();
    repo.write("base.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("step.txt", "one\n");
    let c1 = commit_all(&repo, "step one");
    repo.write("foo", "file content\n");
    let c2 = commit_all(&repo, "add foo file");
    core::rebase_interactive(
        repo.path(),
        &base,
        &[todo_entry(&c1, "edit", None), todo_entry(&c2, "pick", None)],
    )
    .unwrap();
    std::fs::create_dir_all(repo.dir.join("foo")).unwrap();
    repo.write("foo/mine.txt", "keep me\n");
    let err = core::rebase_continue(repo.path()).unwrap_err();
    let message = err.to_string();
    assert!(message.contains("untracked"), "unexpected error: {message}");
    assert!(repo.dir.join("foo/mine.txt").exists());
}

#[test]
fn interactive_rebase_refuses_untracked_overwrite_before_start() {
    let repo = TempRepo::new();
    repo.write("base.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("mid.txt", "mid\n");
    let mid = commit_all(&repo, "mid");
    repo.write("collision.txt", "in commit\n");
    let tip = commit_all(&repo, "add collision");
    core::rebase_interactive(
        repo.path(),
        &base,
        &[
            todo_entry(&mid, "edit", None),
            todo_entry(&tip, "pick", None),
        ],
    )
    .unwrap();
    repo.write("collision.txt", "untracked local\n");
    let err = core::rebase_continue(repo.path()).unwrap_err();
    let message = err.to_string();
    assert!(message.contains("untracked"), "unexpected error: {message}");
    assert!(core::interactive_rebase_paused_state(repo.path())
        .unwrap()
        .is_some());
}

#[test]
fn interactive_rebase_continue_conflict_keeps_paused_without_nothing_changed_message() {
    let repo = TempRepo::new();
    repo.write("base.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("g.txt", "one\n");
    let c1 = commit_all(&repo, "one");
    repo.write("g.txt", "two\n");
    let c2 = commit_all(&repo, "two");
    core::rebase_interactive(
        repo.path(),
        &base,
        &[todo_entry(&c1, "edit", None), todo_entry(&c2, "pick", None)],
    )
    .unwrap();
    repo.write("g.txt", "edited at stop\n");
    core::stage_file(repo.path(), "g.txt").unwrap();
    let err = core::rebase_continue(repo.path()).unwrap_err();
    let message = err.to_string();
    assert!(!message.contains("nothing was changed"));
    assert!(message.contains("resolve at this stop") || message.contains("Conflict"));
}

#[test]
fn merge_squash_undo_refuses_unstaged_worktree_changes() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("b.txt", "feature\n");
    commit_all(&repo, "feature work");
    core::checkout_branch(repo.path(), "master").unwrap();
    let outcome = core::merge(repo.path(), "feature", false, true).unwrap();
    let token = outcome.undo_token.unwrap();
    repo.write("b.txt", "unstaged edit\n");
    let err = core::merge_squash_undo(repo.path(), &token).unwrap_err();
    assert!(err.to_string().contains("unstaged"));
    core::discard_file(repo.path(), "b.txt").unwrap();
    core::merge_squash_undo(repo.path(), &token).unwrap();
}

#[test]
fn discard_untracked_file_snapshot_restores_on_undo() {
    let repo = TempRepo::new();
    repo.write("tracked.txt", "start\n");
    commit_all(&repo, "base");
    repo.write("fresh.txt", "unique content\n");
    core::discard_file(repo.path(), "fresh.txt").unwrap();
    assert!(!repo.dir.join("fresh.txt").exists());
    let snapshots = core::discard_snapshots(repo.path()).unwrap();
    assert_eq!(snapshots.len(), 1);
    core::discard_snapshot_restore(repo.path(), &snapshots[0].id).unwrap();
    assert_eq!(repo.read("fresh.txt"), "unique content\n");
}

#[test]
fn interactive_rebase_signing_failure_leaves_tip_and_pause_state_intact() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("a.txt", "two\n");
    let c1 = commit_all(&repo, "one");
    let start = core::repo_info(repo.path()).unwrap().head_oid.unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let gpg = repo.dir.join("fail-gpg.sh");
        std::fs::write(&gpg, "#!/bin/sh\nexit 1\n").unwrap();
        std::fs::set_permissions(&gpg, std::fs::Permissions::from_mode(0o755)).unwrap();
        core::set_config(Some(repo.path()), "commit.gpgsign", "true", false).unwrap();
        core::set_config(Some(repo.path()), "gpg.format", "gpg", false).unwrap();
        core::set_config(
            Some(repo.path()),
            "gpg.program",
            gpg.to_str().unwrap(),
            false,
        )
        .unwrap();
    }
    #[cfg(not(unix))]
    {
        return;
    }
    assert!(core::rebase_interactive(
        repo.path(),
        &base,
        &[todo_entry(&c1, "reword", Some("signed"))]
    )
    .is_err());
    assert_eq!(
        core::repo_info(repo.path()).unwrap().head_oid.as_deref(),
        Some(start.as_str())
    );
    let head = Command::new("git")
        .args(["rev-parse", "HEAD"])
        .current_dir(&repo.dir)
        .output()
        .expect("git CLI available");
    assert_eq!(String::from_utf8_lossy(&head.stdout).trim(), start);
    let worktree = Command::new("git")
        .args(["diff", "--name-only"])
        .current_dir(&repo.dir)
        .output()
        .expect("git CLI available");
    assert!(worktree.stdout.is_empty());
    let index = Command::new("git")
        .args(["diff", "--cached", "--name-only"])
        .current_dir(&repo.dir)
        .output()
        .expect("git CLI available");
    assert!(index.stdout.is_empty());
    assert!(core::interactive_rebase_paused_state(repo.path())
        .unwrap()
        .is_none());
}

#[test]
fn discard_hunks_single_snapshot_restores_all() {
    let repo = TempRepo::new();
    let base: String = (1..=20).map(|i| format!("line {i}\n")).collect();
    repo.write("a.txt", &base);
    commit_all(&repo, "base");
    let mut lines: Vec<String> = (1..=20).map(|i| format!("line {i}")).collect();
    lines[2] = "changed line 3".to_string();
    lines[15] = "changed line 16".to_string();
    repo.write("a.txt", &(lines.join("\n") + "\n"));
    let before = repo.read("a.txt");
    core::discard_hunks(repo.path(), "a.txt", &[0, 1]).unwrap();
    let snapshots = core::discard_snapshots(repo.path()).unwrap();
    assert_eq!(snapshots.len(), 1);
    core::discard_snapshot_restore(repo.path(), &snapshots[0].id).unwrap();
    assert_eq!(repo.read("a.txt"), before);
}

#[test]
fn cleanup_state_clears_a_stale_rebase_without_touching_files() {
    let repo = TempRepo::new();
    repo.write("f.txt", "base\n");
    commit_all(&repo, "base");

    core::branch_create(repo.path(), "topic", None, true).unwrap();
    repo.write("f.txt", "topic\n");
    commit_all(&repo, "topic change");

    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("f.txt", "master\n");
    commit_all(&repo, "master change");

    core::checkout_branch(repo.path(), "topic").unwrap();
    let outcome = core::rebase(repo.path(), "master").unwrap();
    assert_eq!(outcome.status, "conflicts");
    assert_eq!(core::repo_info(repo.path()).unwrap().state, "rebase");

    core::conflict_resolve(repo.path(), "f.txt", "resolved\n").unwrap();
    core::commit(repo.path(), "resolved by hand", false).unwrap();
    assert_eq!(core::repo_info(repo.path()).unwrap().state, "rebase");

    core::cleanup_state(repo.path()).unwrap();
    assert_eq!(core::repo_info(repo.path()).unwrap().state, "clean");
    assert_eq!(repo.read("f.txt"), "resolved\n");
    assert_eq!(core::status(repo.path()).unwrap().files.len(), 0);
}

#[test]
fn file_history_paginates_with_skip() {
    let repo = TempRepo::new();
    for i in 0..5 {
        repo.write("a.txt", &format!("a{i}\n"));
        commit_all(&repo, &format!("change a {i}"));
        repo.write("b.txt", &format!("b{i}\n"));
        commit_all(&repo, &format!("change b {i}"));
    }

    let first = core::file_history(repo.path(), "a.txt", 2, 0).unwrap();
    let second = core::file_history(repo.path(), "a.txt", 2, 2).unwrap();
    let third = core::file_history(repo.path(), "a.txt", 2, 4).unwrap();

    let all: Vec<_> = first
        .commits
        .iter()
        .chain(&second.commits)
        .chain(&third.commits)
        .map(|c| c.summary.as_str())
        .collect();
    assert_eq!(
        all,
        vec![
            "change a 4",
            "change a 3",
            "change a 2",
            "change a 1",
            "change a 0"
        ]
    );
    assert!(first.has_more);
    assert!(second.has_more);
    assert!(!third.has_more);
}

#[test]
fn file_diff_reports_hunks() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\ntwo\nthree\n");
    commit_all(&repo, "base");

    repo.write("a.txt", "one\nTWO\nthree\n");
    let diff = core::file_diff(repo.path(), "a.txt", false, 3).unwrap();
    assert_eq!(diff.hunks.len(), 1);
    assert_eq!(diff.additions, 1);
    assert_eq!(diff.deletions, 1);

    let full = core::file_diff(repo.path(), "a.txt", false, u32::MAX).unwrap();
    let context_lines = full.hunks[0]
        .lines
        .iter()
        .filter(|l| l.kind == "context")
        .count();
    assert_eq!(context_lines, 2);
}

#[test]
fn file_diff_ignore_whitespace_hides_whitespace_only_edits() {
    let repo = TempRepo::new();
    repo.write("ws.txt", "alpha beta\n");
    commit_all(&repo, "base");
    repo.write("ws.txt", "alpha  beta\n");
    let normal = core::file_diff(repo.path(), "ws.txt", false, 3).unwrap();
    assert!(!normal.hunks.is_empty());
    let ignored = core::file_diff_opts(repo.path(), "ws.txt", false, 3, false, true).unwrap();
    assert_eq!(ignored.hunks.len(), 0);
    assert_eq!(ignored.additions, 0);
    assert_eq!(ignored.deletions, 0);
}

#[test]
fn oversized_text_diff_is_capped_unless_uncapped_requested() {
    let repo = TempRepo::new();
    repo.write("seed.txt", "seed\n");
    commit_all(&repo, "base");

    let total = core::DIFF_LINE_CAP + 500;
    let body: String = (0..total).map(|i| format!("line {i}\n")).collect();
    repo.write("big.txt", &body);

    let capped = core::file_diff(repo.path(), "big.txt", false, 3).unwrap();
    let shown: usize = capped.hunks.iter().map(|h| h.lines.len()).sum();
    assert!(capped.truncated);
    assert_eq!(shown, core::DIFF_LINE_CAP);
    assert_eq!(capped.additions as usize, total);

    let full = core::file_diff_opts(repo.path(), "big.txt", false, 3, true, false).unwrap();
    let all: usize = full.hunks.iter().map(|h| h.lines.len()).sum();
    assert!(!full.truncated);
    assert_eq!(all, total);
    assert_eq!(full.additions as usize, total);
}

#[test]
fn rebase_linearizes_history() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");

    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("feature.txt", "f\n");
    commit_all(&repo, "feature commit");

    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("master.txt", "m\n");
    commit_all(&repo, "master commit");

    core::checkout_branch(repo.path(), "feature").unwrap();
    let outcome = core::rebase(repo.path(), "master").unwrap();
    assert_eq!(outcome.status, "ok");
    assert!(repo.dir.join("master.txt").exists());
    assert!(repo.dir.join("feature.txt").exists());
}

#[test]
fn interoperates_with_git_cli() {
    let repo = TempRepo::new();
    repo.write("a.txt", "cli\n");
    commit_all(&repo, "from engine");

    let output = Command::new("git")
        .args(["log", "--oneline"])
        .current_dir(&repo.dir)
        .output()
        .expect("git CLI available");
    let stdout = String::from_utf8_lossy(&output.stdout);
    assert!(stdout.contains("from engine"));
}

#[test]
fn merge_prefers_branch_over_same_named_tag() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    let base = commit_all(&repo, "base");

    core::branch_create(repo.path(), "production", None, false).unwrap();
    core::branch_create(repo.path(), "demo", None, true).unwrap();
    repo.write("demo.txt", "demo work\n");
    commit_all(&repo, "demo work");
    core::tag_create(repo.path(), "demo", Some(&base), None).unwrap();

    core::checkout_branch(repo.path(), "production").unwrap();
    let outcome = core::merge(repo.path(), "demo", false, false).unwrap();
    assert_eq!(outcome.status, "fast_forward");
    assert!(repo.dir.join("demo.txt").exists());
    assert_eq!(repo.read("demo.txt"), "demo work\n");
}

#[test]
fn rebase_prefers_branch_over_same_named_tag() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    let base = commit_all(&repo, "base");

    core::branch_create(repo.path(), "demo", None, true).unwrap();
    repo.write("demo.txt", "demo work\n");
    commit_all(&repo, "demo work");
    core::tag_create(repo.path(), "demo", Some(&base), None).unwrap();

    core::checkout_branch(repo.path(), "master").unwrap();
    core::branch_create(repo.path(), "production", None, true).unwrap();
    repo.write("prod.txt", "prod work\n");
    commit_all(&repo, "prod work");

    let outcome = core::rebase(repo.path(), "demo").unwrap();
    assert_eq!(outcome.status, "ok");
    assert!(repo.dir.join("demo.txt").exists());
    assert!(repo.dir.join("prod.txt").exists());
}

#[test]
fn history_branch_filter_prefers_branch_over_tag() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    let base = commit_all(&repo, "base");

    core::branch_create(repo.path(), "demo", None, true).unwrap();
    repo.write("demo.txt", "demo work\n");
    commit_all(&repo, "demo work");
    core::tag_create(repo.path(), "demo", Some(&base), None).unwrap();

    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 10,
            search: None,
            author: None,
            branch: Some("demo".into()),
        },
    )
    .unwrap();
    assert_eq!(page.commits.len(), 2);
    assert_eq!(page.commits[0].summary, "demo work");
}

#[test]
fn merge_fast_forward_preserves_uncommitted_changes() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");

    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("b.txt", "feature\n");
    commit_all(&repo, "feature work");

    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("a.txt", "local edit\n");
    repo.write("wip.txt", "untracked\n");

    let outcome = core::merge(repo.path(), "feature", false, false).unwrap();
    assert_eq!(outcome.status, "fast_forward");
    assert!(repo.dir.join("b.txt").exists());
    assert_eq!(repo.read("a.txt"), "local edit\n");
    assert_eq!(repo.read("wip.txt"), "untracked\n");
}

#[test]
fn drag_merge_sequence_checkout_target_then_merge_source() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");

    core::branch_create(repo.path(), "production", None, false).unwrap();
    core::branch_create(repo.path(), "demo", None, true).unwrap();
    repo.write("feature.txt", "demo change\n");
    commit_all(&repo, "demo change");

    core::checkout_branch(repo.path(), "production").unwrap();
    repo.write("prod.txt", "production change\n");
    commit_all(&repo, "production change");
    core::checkout_branch(repo.path(), "master").unwrap();

    core::checkout_branch(repo.path(), "production").unwrap();
    let outcome = core::merge(repo.path(), "demo", false, false).unwrap();
    assert_eq!(outcome.status, "ok");
    assert_eq!(repo.read("feature.txt"), "demo change\n");
    assert_eq!(repo.read("prod.txt"), "production change\n");

    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 1,
            search: None,
            author: None,
            branch: Some("production".into()),
        },
    )
    .unwrap();
    assert_eq!(
        page.commits[0].summary,
        "Merge branch 'demo' into production"
    );
    assert_eq!(page.commits[0].parents.len(), 2);
}

#[test]
fn merge_no_ff_creates_merge_commit_when_fast_forward_possible() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");

    core::branch_create(repo.path(), "production", None, true).unwrap();
    repo.write("prod.txt", "released\n");
    commit_all(&repo, "release work");

    core::checkout_branch(repo.path(), "master").unwrap();
    let outcome = core::merge(repo.path(), "production", true, false).unwrap();
    assert_eq!(outcome.status, "ok");
    assert_eq!(repo.read("prod.txt"), "released\n");

    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 1,
            search: None,
            author: None,
            branch: Some("master".into()),
        },
    )
    .unwrap();
    assert_eq!(
        page.commits[0].summary,
        "Merge branch 'production' into master"
    );
    assert_eq!(page.commits[0].parents.len(), 2);

    let outcome = core::merge(repo.path(), "production", true, false).unwrap();
    assert_eq!(outcome.status, "up_to_date");
}

#[test]
fn merge_message_available_during_conflicted_merge_only() {
    let repo = TempRepo::new();
    repo.write("a.txt", "line\n");
    commit_all(&repo, "base");

    assert_eq!(core::merge_message(repo.path()).unwrap(), None);

    core::branch_create(repo.path(), "other", None, true).unwrap();
    repo.write("a.txt", "other change\n");
    commit_all(&repo, "other");
    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("a.txt", "master change\n");
    commit_all(&repo, "master");

    let outcome = core::merge(repo.path(), "other", false, false).unwrap();
    assert_eq!(outcome.status, "conflicts");

    let message = core::merge_message(repo.path()).unwrap().unwrap();
    assert!(message.starts_with("Merge branch 'other'"));
    assert!(!message.contains('#'));

    core::conflict_resolve(repo.path(), "a.txt", "resolved\n").unwrap();
    core::commit(repo.path(), &message, false).unwrap();
    assert_eq!(core::merge_message(repo.path()).unwrap(), None);
}

#[test]
fn can_fast_forward_only_when_target_is_strictly_behind() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");

    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("b.txt", "feature\n");
    commit_all(&repo, "feature work");

    assert!(core::can_fast_forward(repo.path(), "master", "feature").unwrap());
    assert!(!core::can_fast_forward(repo.path(), "feature", "master").unwrap());

    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("c.txt", "master\n");
    commit_all(&repo, "master work");

    assert!(!core::can_fast_forward(repo.path(), "master", "feature").unwrap());
    assert!(!core::can_fast_forward(repo.path(), "feature", "feature").unwrap());
}

struct SigningKey {
    dir: PathBuf,
    key: PathBuf,
}

impl SigningKey {
    fn generate() -> Self {
        let dir = std::env::temp_dir().join(format!(
            "gitmoire-signkey-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let key = dir.join("signing_key");
        let status = Command::new("ssh-keygen")
            .args(["-t", "ed25519", "-N", "", "-q", "-f", key.to_str().unwrap()])
            .status()
            .expect("ssh-keygen available");
        assert!(status.success());
        Self { dir, key }
    }

    fn enable_for(&self, repo: &TempRepo) {
        core::set_config(Some(repo.path()), "commit.gpgsign", "true", false).unwrap();
        core::set_config(Some(repo.path()), "gpg.format", "ssh", false).unwrap();
        core::set_config(
            Some(repo.path()),
            "user.signingkey",
            self.key.to_str().unwrap(),
            false,
        )
        .unwrap();
    }
}

impl Drop for SigningKey {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn commit_header(repo: &TempRepo, rev: &str) -> String {
    let output = Command::new("git")
        .args(["cat-file", "commit", rev])
        .current_dir(&repo.dir)
        .output()
        .expect("git CLI available");
    assert!(output.status.success());
    String::from_utf8_lossy(&output.stdout).into_owned()
}

#[test]
fn commit_signs_with_ssh_key_when_config_enables_it() {
    let repo = TempRepo::new();
    let signing = SigningKey::generate();
    signing.enable_for(&repo);

    repo.write("a.txt", "signed\n");
    commit_all(&repo, "feat: signed commit");

    let header = commit_header(&repo, "HEAD");
    assert!(header.contains("gpgsig"));
    assert!(header.contains("SSH SIGNATURE"));

    let pubkey = std::fs::read_to_string(signing.key.with_extension("pub")).unwrap();
    let signers = signing.dir.join("allowed_signers");
    std::fs::write(&signers, format!("test@gitmoire.dev {pubkey}")).unwrap();
    let verify = Command::new("git")
        .args([
            "-c",
            &format!("gpg.ssh.allowedSignersFile={}", signers.display()),
            "verify-commit",
            "HEAD",
        ])
        .current_dir(&repo.dir)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .output()
        .expect("git CLI available");
    assert!(
        verify.status.success(),
        "git verify-commit failed: {}",
        String::from_utf8_lossy(&verify.stderr)
    );
}

#[test]
fn commits_stay_unsigned_without_signing_config() {
    let repo = TempRepo::new();
    core::set_config(Some(repo.path()), "commit.gpgsign", "false", false).unwrap();
    repo.write("a.txt", "plain\n");
    commit_all(&repo, "plain commit");
    assert!(!commit_header(&repo, "HEAD").contains("gpgsig"));
}

#[test]
fn amend_re_signs_the_commit() {
    let repo = TempRepo::new();
    let signing = SigningKey::generate();
    signing.enable_for(&repo);

    repo.write("a.txt", "one\n");
    commit_all(&repo, "feat: original");
    repo.write("a.txt", "two\n");
    core::stage_all(repo.path()).unwrap();
    core::amend(repo.path(), Some("feat: amended"), false, false).unwrap();

    let header = commit_header(&repo, "HEAD");
    assert!(header.contains("SSH SIGNATURE"));
    assert!(header.contains("feat: amended"));
    assert_eq!(repo.read("a.txt"), "two\n");
}

fn message_body(repo: &TempRepo) -> String {
    let output = Command::new("git")
        .args(["log", "-1", "--format=%B"])
        .current_dir(&repo.dir)
        .output()
        .expect("git CLI available");
    assert!(output.status.success());
    String::from_utf8_lossy(&output.stdout).into_owned()
}

fn file_remote_url(path: &std::path::Path) -> String {
    let normalized = path.to_string_lossy().replace('\\', "/");
    if normalized.starts_with('/') {
        format!("file://{normalized}")
    } else {
        format!("file:///{normalized}")
    }
}

fn install_hook(repo: &TempRepo, name: &str, body: &str) {
    let hooks = repo.dir.join(".git/hooks");
    std::fs::create_dir_all(&hooks).unwrap();
    let path = hooks.join(name);
    std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
}

fn hook_push_fixture() -> (TempRepo, TempRepo, String, String) {
    let repo = TempRepo::new();
    let remote = TempRepo::new();
    let bare = remote.dir.join("remote.git");
    git2::Repository::init_bare(&bare).unwrap();
    core::remote_add(repo.path(), "origin", &file_remote_url(&bare)).unwrap();
    repo.write("a.txt", "one\n");
    let oid = commit_all(&repo, "initial");
    let branch = git2::Repository::open(repo.path())
        .unwrap()
        .head()
        .unwrap()
        .shorthand()
        .unwrap()
        .to_string();
    (repo, remote, branch, oid)
}

#[test]
fn operation_hooks_pre_push_contract_failure_and_toggle() {
    let (repo, remote, branch, oid) = hook_push_fixture();
    install_hook(&repo, "pre-push", "printf '%s\\n' \"$@\" > .git/hook-args; cat > .git/hook-input; echo blocked-out; echo blocked-err >&2; exit 1");
    let error = core::push(repo.path(), "origin", None, false, false, false, false)
        .err()
        .unwrap();
    let serialized = serde_json::to_value(&error).unwrap();
    assert_eq!(serialized["code"], "hook_failed");
    assert!(error.to_string().contains("blocked-out"));
    assert!(error.to_string().contains("blocked-err"));
    assert_eq!(
        repo.read(".git/hook-args"),
        format!(
            "origin\n{}\n",
            file_remote_url(&remote.dir.join("remote.git"))
        )
    );
    assert_eq!(
        repo.read(".git/hook-input"),
        format!(
            "refs/heads/{branch} {oid} refs/heads/{branch} {}\n",
            git2::Oid::zero()
        )
    );
    let bare = git2::Repository::open_bare(remote.dir.join("remote.git")).unwrap();
    assert!(bare
        .find_reference(&format!("refs/heads/{branch}"))
        .is_err());
    core::hook_set_enabled(repo.path(), "pre-push", false).unwrap();
    core::push(repo.path(), "origin", None, false, false, true, false).unwrap();
    assert_eq!(
        bare.refname_to_id(&format!("refs/heads/{branch}"))
            .unwrap()
            .to_string(),
        oid
    );
}

#[test]
fn operation_hooks_pre_push_updates_tags_and_deletion() {
    let (repo, remote, branch, first) = hook_push_fixture();
    core::push(repo.path(), "origin", None, false, false, false, false).unwrap();
    install_hook(&repo, "pre-push", "cat > .git/hook-input");
    repo.write("a.txt", "two\n");
    let second = commit_all(&repo, "second");
    core::push(repo.path(), "origin", None, false, false, false, false).unwrap();
    assert_eq!(
        repo.read(".git/hook-input"),
        format!("refs/heads/{branch} {second} refs/heads/{branch} {first}\n")
    );
    core::tag_create(repo.path(), "v-test", None, None).unwrap();
    core::push_tag(repo.path(), "origin", "v-test", false).unwrap();
    assert_eq!(
        repo.read(".git/hook-input"),
        format!(
            "refs/tags/v-test {second} refs/tags/v-test {}\n",
            git2::Oid::zero()
        )
    );
    core::remote_delete_branch(repo.path(), "origin", &branch).unwrap();
    assert_eq!(
        repo.read(".git/hook-input"),
        format!(
            "(delete) {} refs/heads/{branch} {second}\n",
            git2::Oid::zero()
        )
    );
    let bare = git2::Repository::open_bare(remote.dir.join("remote.git")).unwrap();
    assert!(bare
        .find_reference(&format!("refs/heads/{branch}"))
        .is_err());
}

#[test]
fn operation_hooks_pre_push_with_tags_and_push_url() {
    let (repo, remote, branch, oid) = hook_push_fixture();
    let url = remote.dir.join("push.git");
    git2::Repository::init_bare(&url).unwrap();
    core::set_config(
        Some(repo.path()),
        "remote.origin.pushurl",
        url.to_str().unwrap(),
        false,
    )
    .unwrap();
    core::tag_create(repo.path(), "v-test", None, None).unwrap();
    install_hook(
        &repo,
        "pre-push",
        "printf '%s\\n' \"$@\" > .git/hook-args; cat > .git/hook-input",
    );
    core::push(repo.path(), "origin", None, false, true, false, false).unwrap();
    assert_eq!(
        repo.read(".git/hook-args"),
        format!("origin\n{}\n", url.display())
    );
    let input = repo.read(".git/hook-input");
    assert!(input.contains(&format!(
        "refs/heads/{branch} {oid} refs/heads/{branch} {}\n",
        git2::Oid::zero()
    )));
    assert!(input.contains(&format!(
        "refs/tags/v-test {oid} refs/tags/v-test {}\n",
        git2::Oid::zero()
    )));
}

#[test]
fn operation_hooks_pre_push_custom_path_empty_input_and_nonexecutable() {
    let (repo, _remote, _branch, _oid) = hook_push_fixture();
    install_hook(&repo, "pre-push", "cat > .git/hook-input");
    std::fs::create_dir(repo.dir.join(".git/custom-hooks")).unwrap();
    std::fs::rename(
        repo.dir.join(".git/hooks/pre-push"),
        repo.dir.join(".git/custom-hooks/pre-push"),
    )
    .unwrap();
    core::set_config(
        Some(repo.path()),
        "core.hooksPath",
        ".git/custom-hooks",
        false,
    )
    .unwrap();
    core::push(repo.path(), "origin", None, false, false, false, false).unwrap();
    assert!(!repo.read(".git/hook-input").is_empty());
    core::push(repo.path(), "origin", None, false, false, false, false).unwrap();
    assert_eq!(repo.read(".git/hook-input"), "");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let hook = repo.dir.join(".git/custom-hooks/pre-push");
        std::fs::write(&hook, "#!/bin/sh\nexit 1\n").unwrap();
        std::fs::set_permissions(hook, std::fs::Permissions::from_mode(0o644)).unwrap();
        core::push(repo.path(), "origin", None, false, false, false, false).unwrap();
    }
}

#[test]
fn operation_hooks_checkout_branch_detached_and_file_are_nonblocking() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    let first = commit_all(&repo, "initial");
    core::branch_create(repo.path(), "other", None, false).unwrap();
    repo.write("a.txt", "two\n");
    let second = commit_all(&repo, "second");
    install_hook(
        &repo,
        "post-checkout",
        "printf '%s %s %s\\n' \"$@\" >> .git/hook-args; echo checkout-failed >&2; exit 1",
    );
    core::checkout_branch(repo.path(), "other").unwrap();
    assert_eq!(repo.read("a.txt"), "one\n");
    core::checkout_detached(repo.path(), &second).unwrap();
    core::checkout_file(repo.path(), "a.txt", &first).unwrap();
    assert_eq!(
        repo.read(".git/hook-args"),
        format!("{second} {first} 1\n{first} {second} 1\n{second} {second} 0\n")
    );
}

#[test]
fn operation_hooks_checkout_honours_custom_path_and_toggle() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    commit_all(&repo, "initial");
    core::branch_create(repo.path(), "other", None, false).unwrap();
    install_hook(&repo, "post-checkout", "echo ran >> .git/hook-ran");
    std::fs::create_dir(repo.dir.join(".git/custom-hooks")).unwrap();
    std::fs::rename(
        repo.dir.join(".git/hooks/post-checkout"),
        repo.dir.join(".git/custom-hooks/post-checkout"),
    )
    .unwrap();
    core::set_config(
        Some(repo.path()),
        "core.hooksPath",
        ".git/custom-hooks",
        false,
    )
    .unwrap();
    core::checkout_branch(repo.path(), "other").unwrap();
    assert_eq!(repo.read(".git/hook-ran"), "ran\n");
    core::hook_set_enabled(repo.path(), "post-checkout", false).unwrap();
    core::checkout_branch(repo.path(), "other").unwrap();
    assert_eq!(repo.read(".git/hook-ran"), "ran\n");
}

#[test]
fn operation_hooks_merge_fast_forward_normal_and_up_to_date() {
    for no_ff in [false, true] {
        let repo = TempRepo::new();
        repo.write("a.txt", "one\n");
        commit_all(&repo, "initial");
        core::branch_create(repo.path(), "base", None, false).unwrap();
        core::branch_create(repo.path(), "feature", None, true).unwrap();
        repo.write("b.txt", "two\n");
        commit_all(&repo, "feature");
        core::checkout_branch(repo.path(), "base").unwrap();
        install_hook(
            &repo,
            "post-merge",
            "printf '%s\\n' \"$@\" >> .git/hook-args; echo merge-failed >&2; exit 1",
        );
        let result = core::merge(repo.path(), "feature", no_ff, false).unwrap();
        assert_eq!(result.status, if no_ff { "ok" } else { "fast_forward" });
        assert_eq!(repo.read(".git/hook-args"), "0\n");
        assert_eq!(
            core::merge(repo.path(), "feature", no_ff, false)
                .unwrap()
                .status,
            "up_to_date"
        );
        assert_eq!(repo.read(".git/hook-args"), "0\n");
    }
}

#[test]
fn operation_hooks_pull_merge_and_remote_checkout() {
    let (repo, _remote, branch, first) = hook_push_fixture();
    core::push(repo.path(), "origin", None, false, false, true, false).unwrap();
    repo.write("a.txt", "two\n");
    let second = commit_all(&repo, "second");
    core::branch_create(repo.path(), "feature", None, false).unwrap();
    core::push(
        repo.path(),
        "origin",
        Some("feature"),
        false,
        false,
        false,
        false,
    )
    .unwrap();
    core::push(repo.path(), "origin", None, false, false, false, false).unwrap();
    core::reset(repo.path(), &first, "hard").unwrap();
    install_hook(&repo, "post-merge", "echo \"$1\" >> .git/merge-args");
    assert_eq!(
        core::pull(repo.path(), "origin", Some("merge"))
            .unwrap()
            .status,
        "fast_forward"
    );
    assert_eq!(repo.read(".git/merge-args"), "0\n");
    install_hook(
        &repo,
        "post-checkout",
        "printf '%s %s %s\\n' \"$@\" >> .git/checkout-args",
    );
    core::checkout_remote_ref(repo.path(), "origin", "refs/heads/feature", "pr", false).unwrap();
    assert_eq!(
        repo.read(".git/checkout-args"),
        format!("{second} {second} 1\n")
    );
    assert_ne!(branch, "pr");
}

#[test]
fn operation_hooks_remote_branch_fast_forward_and_checkout_failure() {
    let (repo, _remote, branch, first) = hook_push_fixture();
    core::push(repo.path(), "origin", None, false, false, true, false).unwrap();
    repo.write("a.txt", "two\n");
    let second = commit_all(&repo, "second");
    core::push(repo.path(), "origin", None, false, false, false, false).unwrap();
    core::reset(repo.path(), &first, "hard").unwrap();
    install_hook(
        &repo,
        "post-checkout",
        "printf '%s %s %s\\n' \"$@\" >> .git/hook-args",
    );
    core::checkout_branch(repo.path(), &format!("origin/{branch}")).unwrap();
    assert_eq!(repo.read(".git/hook-args"), format!("{first} {second} 1\n"));
    core::branch_create(repo.path(), "old", Some(&first), false).unwrap();
    repo.write("a.txt", "dirty\n");
    assert!(core::checkout_branch(repo.path(), "old").is_err());
    assert_eq!(repo.read(".git/hook-args"), format!("{first} {second} 1\n"));
}

#[test]
fn operation_hooks_worktree_uses_shared_hooks() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    let oid = commit_all(&repo, "initial");
    core::branch_create(repo.path(), "feature", None, false).unwrap();
    install_hook(
        &repo,
        "post-checkout",
        "printf '%s %s %s\\n' \"$@\" >> \"$GIT_DIR/hook-args\"",
    );
    let (dir, _cleanup) = worktree_target(&repo, "hook-feature");
    let created = add_worktree(&repo, &dir, "feature", false);
    let linked = git2::Repository::open(&created).unwrap();
    let args = linked.path().join("hook-args");
    assert_eq!(
        std::fs::read_to_string(&args).unwrap(),
        format!("{} {oid} 1\n", git2::Oid::zero())
    );
    core::checkout_detached(&created, &oid).unwrap();
    assert_eq!(
        std::fs::read_to_string(args).unwrap(),
        format!("{} {oid} 1\n{oid} {oid} 1\n", git2::Oid::zero())
    );
}

#[test]
fn operation_hooks_conflicted_merge_waits_until_continue() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "base", None, false).unwrap();
    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("a.txt", "feature\n");
    commit_all(&repo, "feature");
    core::checkout_branch(repo.path(), "base").unwrap();
    repo.write("a.txt", "base change\n");
    commit_all(&repo, "base change");
    install_hook(&repo, "post-merge", "echo \"$1\" >> .git/hook-args; exit 1");
    assert_eq!(
        core::merge(repo.path(), "feature", false, false)
            .unwrap()
            .status,
        "conflicts"
    );
    assert!(!repo.dir.join(".git/hook-args").exists());
    repo.write("a.txt", "resolved\n");
    core::stage_all(repo.path()).unwrap();
    assert_eq!(core::merge_continue(repo.path()).unwrap().status, "ok");
    assert_eq!(repo.read(".git/hook-args"), "0\n");
}

#[test]
fn amend_without_message_keeps_the_message_byte_identical() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    commit_all(&repo, "yolo: keep me\n\nBody line one\nBody line two");
    let before = message_body(&repo);

    repo.write("a.txt", "two\n");
    core::stage_all(repo.path()).unwrap();
    core::amend(repo.path(), None, true, false).unwrap();

    assert_eq!(message_body(&repo), before);
    assert_eq!(repo.read("a.txt"), "two\n");
}

#[test]
fn amend_runs_hooks_only_when_enabled() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    commit_all(&repo, "hooked");
    install_hook(&repo, "pre-commit", "exit 1");
    install_hook(&repo, "post-commit", "touch post-commit-ran");

    let probe = Command::new("git")
        .args(["commit", "--allow-empty", "-m", "cli probe"])
        .current_dir(&repo.dir)
        .output()
        .expect("git CLI available");
    assert!(!probe.status.success());

    repo.write("a.txt", "two\n");
    core::stage_all(repo.path()).unwrap();
    core::amend(repo.path(), None, false, false).unwrap();
    assert_eq!(repo.read("a.txt"), "two\n");

    repo.write("a.txt", "three\n");
    core::stage_all(repo.path()).unwrap();
    core::amend(repo.path(), None, true, false).unwrap();
    assert_eq!(repo.read("a.txt"), "three\n");
    assert!(!repo.dir.join("post-commit-ran").exists());

    repo.write("a.txt", "four\n");
    core::stage_all(repo.path()).unwrap();
    assert!(core::amend(repo.path(), None, false, true).is_err());
    assert!(!repo.dir.join("post-commit-ran").exists());

    std::fs::remove_file(repo.dir.join(".git/hooks/pre-commit")).unwrap();
    repo.write("a.txt", "five\n");
    core::stage_all(repo.path()).unwrap();
    core::amend(repo.path(), None, false, true).unwrap();
    assert!(repo.dir.join("post-commit-ran").exists());
}

fn rev_parse(repo: &TempRepo, rev: &str) -> String {
    let output = Command::new("git")
        .args(["rev-parse", rev])
        .current_dir(&repo.dir)
        .output()
        .expect("git CLI available");
    assert!(output.status.success());
    String::from_utf8_lossy(&output.stdout).trim().to_string()
}

#[test]
fn amend_message_keeps_the_tree_and_touches_only_the_message() {
    let repo = TempRepo::new();
    repo.write("base.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("a.txt", "one\n");
    repo.write("b.txt", "two\n");
    let original = commit_all(&repo, "feat: original\n\nBody kept in the history.");
    let head_tree = rev_parse(&repo, "HEAD^{tree}");
    let before = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 1,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap()
    .commits[0]
        .clone();

    repo.write("a.txt", "staged edit\n");
    core::stage_file(repo.path(), "a.txt").unwrap();
    repo.write("b.txt", "unstaged edit\n");

    let amended = core::amend_message(repo.path(), "feat: reworded\n\nNew body.").unwrap();
    assert_ne!(amended, original);
    assert_eq!(rev_parse(&repo, "HEAD"), amended);
    assert_eq!(
        rev_parse(&repo, "HEAD^{tree}"),
        head_tree,
        "the commit keeps its own tree"
    );

    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 10,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert_eq!(page.commits.len(), 2);
    let head = &page.commits[0];
    assert_eq!(head.summary, "feat: reworded");
    assert_eq!(head.body, "New body.");
    assert_eq!(head.parents, vec![base]);
    assert_eq!(head.author.name, before.author.name);
    assert_eq!(head.author.email, before.author.email);
    assert_eq!(head.author.time, before.author.time);
    assert_eq!(head.committer.name, before.committer.name);

    let status = core::status(repo.path()).unwrap();
    let staged = status.files.iter().find(|f| f.path == "a.txt").unwrap();
    assert_eq!(staged.staged.as_deref(), Some("modified"));
    let unstaged = status.files.iter().find(|f| f.path == "b.txt").unwrap();
    assert_eq!(unstaged.staged, None);
    assert_eq!(unstaged.unstaged.as_deref(), Some("modified"));
    assert_eq!(repo.read("a.txt"), "staged edit\n");
    assert_eq!(repo.read("b.txt"), "unstaged edit\n");
}

#[test]
fn amend_message_signs_when_signing_is_enabled() {
    let repo = TempRepo::new();
    let signing = SigningKey::generate();
    signing.enable_for(&repo);
    repo.write("a.txt", "one\n");
    commit_all(&repo, "feat: original");

    core::amend_message(repo.path(), "feat: reworded").unwrap();

    let header = commit_header(&repo, "HEAD");
    assert!(header.contains("SSH SIGNATURE"));
    assert!(header.contains("feat: reworded"));
    assert_eq!(core::status(repo.path()).unwrap().files.len(), 0);
}

#[test]
fn interactive_rebase_reword_signs_when_signing_is_enabled() {
    let repo = TempRepo::new();
    let signing = SigningKey::generate();
    signing.enable_for(&repo);

    repo.write("base.txt", "base\n");
    let base = commit_all(&repo, "base");
    repo.write("f1.txt", "1\n");
    let c1 = commit_all(&repo, "one");
    repo.write("f2.txt", "2\n");
    let c2 = commit_all(&repo, "two");

    let todo = vec![
        todo_entry(&c1, "pick", None),
        todo_entry(&c2, "reword", Some("two reworded")),
    ];
    core::rebase_interactive(repo.path(), &base, &todo).unwrap();

    assert_eq!(
        history_summaries(&repo),
        vec!["two reworded", "one", "base"]
    );
    let header = commit_header(&repo, "HEAD");
    assert!(header.contains("SSH SIGNATURE"));
    assert!(header.contains("two reworded"));
    assert_eq!(repo.read("f2.txt"), "2\n");
}

#[test]
fn amend_signing_failure_with_no_verify_leaves_index_and_head_untouched() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    let first = commit_all(&repo, "first");

    core::set_config(Some(repo.path()), "commit.gpgsign", "true", false).unwrap();
    core::set_config(Some(repo.path()), "gpg.format", "ssh", false).unwrap();
    core::set_config(
        Some(repo.path()),
        "user.signingkey",
        "/nonexistent/signing_key",
        false,
    )
    .unwrap();

    repo.write("a.txt", "two\n");
    core::stage_all(repo.path()).unwrap();
    let err = core::amend(repo.path(), None, true, false).unwrap_err();
    assert!(err.to_string().contains("user.signingKey"));

    let head = Command::new("git")
        .args(["rev-parse", "HEAD"])
        .current_dir(&repo.dir)
        .output()
        .expect("git CLI available");
    assert_eq!(String::from_utf8_lossy(&head.stdout).trim(), first);
    let status = core::status(repo.path()).unwrap();
    assert_eq!(status.files.len(), 1);
    assert_eq!(status.files[0].staged.as_deref(), Some("modified"));
}

#[test]
fn merge_commit_is_signed_when_signing_enabled() {
    let repo = TempRepo::new();
    let signing = SigningKey::generate();
    signing.enable_for(&repo);

    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("b.txt", "feature\n");
    commit_all(&repo, "feature work");
    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("c.txt", "master\n");
    commit_all(&repo, "master work");

    let outcome = core::merge(repo.path(), "feature", false, false).unwrap();
    assert_eq!(outcome.status, "ok");

    let header = commit_header(&repo, "HEAD");
    assert!(header.contains("SSH SIGNATURE"));
    assert!(header.contains("Merge branch 'feature'"));
}

#[test]
fn signing_failure_blocks_the_commit_and_leaves_the_repo_untouched() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    let first = commit_all(&repo, "first");

    core::set_config(Some(repo.path()), "commit.gpgsign", "true", false).unwrap();
    core::set_config(Some(repo.path()), "gpg.format", "ssh", false).unwrap();
    core::set_config(
        Some(repo.path()),
        "user.signingkey",
        "/nonexistent/signing_key",
        false,
    )
    .unwrap();

    repo.write("a.txt", "two\n");
    core::stage_all(repo.path()).unwrap();
    let err = core::commit(repo.path(), "second", false).unwrap_err();
    assert!(err.to_string().contains("user.signingKey"));

    let head = Command::new("git")
        .args(["rev-parse", "HEAD"])
        .current_dir(&repo.dir)
        .output()
        .expect("git CLI available");
    assert_eq!(String::from_utf8_lossy(&head.stdout).trim(), first);
    let status = core::status(repo.path()).unwrap();
    assert_eq!(status.files.len(), 1);
    assert_eq!(status.files[0].staged.as_deref(), Some("modified"));
}

fn enable_broken_signing(repo: &TempRepo) {
    core::set_config(Some(repo.path()), "commit.gpgsign", "true", false).unwrap();
    core::set_config(Some(repo.path()), "gpg.format", "ssh", false).unwrap();
    core::set_config(
        Some(repo.path()),
        "user.signingkey",
        "/nonexistent/signing_key",
        false,
    )
    .unwrap();
}

#[test]
fn cherry_pick_signs_when_signing_is_enabled() {
    let repo = TempRepo::new();
    let signing = SigningKey::generate();
    signing.enable_for(&repo);

    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "source", None, true).unwrap();
    repo.write("picked.txt", "cherry\n");
    let picked = commit_all(&repo, "add picked file");
    core::checkout_branch(repo.path(), "master").unwrap();

    let outcome = core::cherry_pick(repo.path(), &picked, true).unwrap();
    assert_eq!(outcome.status, "ok");
    let header = commit_header(&repo, "HEAD");
    assert!(header.contains("SSH SIGNATURE"));
    assert!(header.contains(&format!("(cherry picked from commit {picked})")));
    assert_eq!(repo.read("picked.txt"), "cherry\n");
    assert_eq!(core::repo_info(repo.path()).unwrap().state, "clean");
}

#[test]
fn revert_signs_when_signing_is_enabled() {
    let repo = TempRepo::new();
    let signing = SigningKey::generate();
    signing.enable_for(&repo);

    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    repo.write("bad.txt", "mistake\n");
    let bad = commit_all(&repo, "add bad file");

    let outcome = core::revert(repo.path(), &bad).unwrap();
    assert_eq!(outcome.status, "ok");
    let header = commit_header(&repo, "HEAD");
    assert!(header.contains("SSH SIGNATURE"));
    assert!(header.contains(&format!("This reverts commit {bad}.")));
    assert!(!repo.dir.join("bad.txt").exists());
}

#[cfg(unix)]
#[test]
fn rebase_keeps_commit_messages_that_are_not_utf8() {
    use std::os::unix::ffi::OsStringExt;
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("f.txt", "f\n");
    let output = Command::new("git")
        .args(["add", "f.txt"])
        .current_dir(&repo.dir)
        .output()
        .unwrap();
    assert!(output.status.success());
    let message = std::ffi::OsString::from_vec(b"caf\xe9 latin-1".to_vec());
    let output = Command::new("git")
        .args(["-c", "i18n.commitEncoding=ISO-8859-1", "commit", "-q", "-m"])
        .arg(message)
        .current_dir(&repo.dir)
        .output()
        .unwrap();
    assert!(output.status.success());
    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("m.txt", "m\n");
    commit_all(&repo, "master commit");
    core::checkout_branch(repo.path(), "feature").unwrap();

    assert_eq!(core::rebase(repo.path(), "master").unwrap().status, "ok");
    let rewritten = head_message(&repo);
    assert!(rewritten.starts_with("caf"));
    assert!(rewritten.contains("latin-1"));
}

#[test]
fn rebase_signs_every_rewritten_commit_when_signing_is_enabled() {
    let repo = TempRepo::new();
    let signing = SigningKey::generate();
    signing.enable_for(&repo);

    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("f1.txt", "1\n");
    commit_all(&repo, "feature one");
    repo.write("f2.txt", "2\n");
    commit_all(&repo, "feature two");
    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("master.txt", "m\n");
    commit_all(&repo, "master commit");

    core::checkout_branch(repo.path(), "feature").unwrap();
    let outcome = core::rebase(repo.path(), "master").unwrap();
    assert_eq!(outcome.status, "ok");
    assert_eq!(core::repo_info(repo.path()).unwrap().state, "clean");
    assert_eq!(
        history_summaries(&repo),
        vec!["feature two", "feature one", "master commit", "base"]
    );
    assert_eq!(rev_parse(&repo, "HEAD~2"), rev_parse(&repo, "master"));
    for rev in ["HEAD", "HEAD~1"] {
        assert!(commit_header(&repo, rev).contains("SSH SIGNATURE"));
    }
    assert!(repo.dir.join("master.txt").exists());
    assert!(repo.dir.join("f2.txt").exists());
}

#[test]
fn rebase_continue_signs_the_resolved_and_remaining_commits() {
    let repo = TempRepo::new();
    let signing = SigningKey::generate();
    signing.enable_for(&repo);

    repo.write("f.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "topic", None, true).unwrap();
    repo.write("f.txt", "topic\n");
    commit_all(&repo, "topic change");
    repo.write("g.txt", "more\n");
    commit_all(&repo, "topic follow-up");
    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("f.txt", "master\n");
    commit_all(&repo, "master change");

    core::checkout_branch(repo.path(), "topic").unwrap();
    let outcome = core::rebase(repo.path(), "master").unwrap();
    assert_eq!(outcome.status, "conflicts");
    core::conflict_resolve(repo.path(), "f.txt", "resolved\n").unwrap();
    let outcome = core::rebase_continue(repo.path()).unwrap();
    assert_eq!(outcome.status, "ok");

    assert_eq!(core::repo_info(repo.path()).unwrap().state, "clean");
    assert_eq!(
        history_summaries(&repo),
        vec!["topic follow-up", "topic change", "master change", "base"]
    );
    for rev in ["HEAD", "HEAD~1"] {
        assert!(commit_header(&repo, rev).contains("SSH SIGNATURE"));
    }
    assert_eq!(repo.read("f.txt"), "resolved\n");
}

fn diverged_feature_and_master(repo: &TempRepo) -> (String, String) {
    repo.write("a.txt", "base\n");
    commit_all(repo, "base");
    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("feature.txt", "f\n");
    let feature = commit_all(repo, "feature commit");
    core::checkout_branch(repo.path(), "master").unwrap();
    repo.write("master.txt", "m\n");
    let master = commit_all(repo, "master commit");
    (feature, master)
}

fn signing_error<T, E: std::fmt::Display>(result: Result<T, E>) -> String {
    match result {
        Ok(_) => panic!("expected the signing failure to block the operation"),
        Err(err) => err.to_string(),
    }
}

#[test]
fn signing_failure_blocks_cherry_pick() {
    let repo = TempRepo::new();
    let (feature, master) = diverged_feature_and_master(&repo);
    enable_broken_signing(&repo);

    let err = signing_error(core::cherry_pick(repo.path(), &feature, false));
    assert!(err.contains("user.signingKey"));
    assert_eq!(rev_parse(&repo, "HEAD"), master);
}

#[test]
fn signing_failure_blocks_revert() {
    let repo = TempRepo::new();
    let (_, master) = diverged_feature_and_master(&repo);
    enable_broken_signing(&repo);

    let err = signing_error(core::revert(repo.path(), &master));
    assert!(err.contains("user.signingKey"));
    assert_eq!(rev_parse(&repo, "HEAD"), master);
}

#[test]
fn signing_failure_blocks_rebase_and_leaves_the_branch_untouched() {
    let repo = TempRepo::new();
    let (feature, _) = diverged_feature_and_master(&repo);
    enable_broken_signing(&repo);

    core::checkout_branch(repo.path(), "feature").unwrap();
    let err = signing_error(core::rebase(repo.path(), "master"));
    assert!(err.contains("user.signingKey"));
    assert_eq!(rev_parse(&repo, "refs/heads/feature"), feature);
}

fn add_origin(local: &TempRepo, origin: &TempRepo) {
    let status = Command::new("git")
        .args(["remote", "add", "origin", origin.path()])
        .current_dir(&local.dir)
        .status()
        .expect("git CLI available");
    assert!(status.success());
}

fn set_pull_head(origin: &TempRepo, oid: &str) {
    let status = Command::new("git")
        .args(["update-ref", "refs/pull/1/head", oid])
        .current_dir(&origin.dir)
        .status()
        .expect("git CLI available");
    assert!(status.success());
}

fn remote_entries(repo: &TempRepo) -> Vec<(String, String)> {
    core::remote_list(repo.path())
        .unwrap()
        .into_iter()
        .map(|remote| (remote.name, remote.url))
        .collect()
}

#[test]
fn on_remote_flags_commits_reachable_from_a_remote_tracking_ref() {
    let local = TempRepo::new();
    local.write("a.txt", "base\n");
    commit_all(&local, "base");
    let origin = bare_origin(&local);
    core::push(local.path(), "origin", None, false, false, true, false).unwrap();

    local.write("b.txt", "next\n");
    let unpushed = commit_all(&local, "unpushed work");
    core::fetch(local.path(), "origin", false, false).unwrap();

    let page = core::history(
        local.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 10,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    let published = page
        .commits
        .iter()
        .find(|c| c.summary == "base")
        .expect("published commit listed");
    assert!(published.on_remote);
    assert!(published.refs.iter().any(|r| r.kind == "remoteBranch"));
    let pending = page
        .commits
        .iter()
        .find(|c| c.oid == unpushed)
        .expect("unpushed commit listed");
    assert!(!pending.on_remote);

    let single = core::history_commit(local.path(), &unpushed).unwrap();
    assert!(!single.on_remote);
    let single_published = core::history_commit(local.path(), &published.oid).unwrap();
    assert!(single_published.on_remote);

    let file_page = core::file_history(local.path(), "a.txt", 10, 0).unwrap();
    assert!(file_page.commits.iter().all(|c| c.on_remote));

    let _ = std::fs::remove_dir_all(&origin);
}

#[test]
fn on_remote_flags_published_and_unpushed_commits_across_a_multi_commit_page() {
    let local = TempRepo::new();
    local.write("a.txt", "one\n");
    commit_all(&local, "published one");
    local.write("a.txt", "two\n");
    commit_all(&local, "published two");
    local.write("a.txt", "three\n");
    commit_all(&local, "published three");
    let origin = bare_origin(&local);
    core::push(local.path(), "origin", None, false, false, true, false).unwrap();

    local.write("b.txt", "next\n");
    commit_all(&local, "unpushed one");
    local.write("c.txt", "later\n");
    commit_all(&local, "unpushed two");
    core::fetch(local.path(), "origin", false, false).unwrap();

    let page = core::history(
        local.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 10,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert_eq!(page.commits.len(), 5);
    let flags: Vec<(&str, bool)> = page
        .commits
        .iter()
        .map(|commit| (commit.summary.as_str(), commit.on_remote))
        .collect();
    assert!(flags.contains(&("published one", true)));
    assert!(flags.contains(&("published two", true)));
    assert!(flags.contains(&("published three", true)));
    assert!(flags.contains(&("unpushed one", false)));
    assert!(flags.contains(&("unpushed two", false)));

    let _ = std::fs::remove_dir_all(&origin);
}

#[test]
fn adding_a_remote_registers_the_trimmed_name_and_url() {
    let repo = TempRepo::new();
    repo.write("readme.md", "hello\n");
    commit_all(&repo, "base");

    core::remote_add(
        repo.path(),
        " upstream ",
        " https://github.com/demo/upstream.git ",
    )
    .unwrap();

    assert_eq!(
        remote_entries(&repo),
        vec![(
            "upstream".to_string(),
            "https://github.com/demo/upstream.git".to_string()
        )]
    );
}

#[test]
fn adding_a_remote_leaves_existing_remotes_untouched() {
    let origin = TempRepo::new();
    origin.write("a.txt", "a\n");
    commit_all(&origin, "origin base");
    let local = TempRepo::new();
    local.write("readme.md", "local\n");
    commit_all(&local, "local base");
    add_origin(&local, &origin);

    core::remote_add(
        local.path(),
        "upstream",
        "https://github.com/demo/upstream.git",
    )
    .unwrap();

    let entries = remote_entries(&local);
    assert_eq!(entries.len(), 2);
    assert!(entries.contains(&("origin".to_string(), origin.path().to_string())));
    assert!(entries.contains(&(
        "upstream".to_string(),
        "https://github.com/demo/upstream.git".to_string()
    )));
}

#[test]
fn adding_a_remote_rejects_an_empty_name_or_url() {
    let repo = TempRepo::new();
    repo.write("readme.md", "hello\n");
    commit_all(&repo, "base");

    assert!(core::remote_add(repo.path(), "   ", "https://github.com/demo/upstream.git").is_err());
    assert!(core::remote_add(repo.path(), "upstream", "   ").is_err());
    assert!(remote_entries(&repo).is_empty());
}

#[test]
fn adding_a_remote_rejects_an_invalid_name() {
    let repo = TempRepo::new();
    repo.write("readme.md", "hello\n");
    commit_all(&repo, "base");

    assert!(core::remote_add(
        repo.path(),
        "bad name",
        "https://github.com/demo/upstream.git"
    )
    .is_err());
    assert!(core::remote_add(repo.path(), "a/b", "https://github.com/demo/upstream.git").is_err());
    assert!(remote_entries(&repo).is_empty());
}

#[test]
fn adding_a_remote_rejects_a_url_without_a_recognized_scheme() {
    let repo = TempRepo::new();
    repo.write("readme.md", "hello\n");
    commit_all(&repo, "base");

    assert!(core::remote_add(repo.path(), "upstream", "not-a-remote").is_err());
    assert!(core::remote_add(repo.path(), "upstream", "ext::sh -c evil").is_err());
    assert!(core::remote_add(repo.path(), "upstream", "https:/one-slash-only").is_err());
    assert!(remote_entries(&repo).is_empty());

    core::remote_add(repo.path(), "upstream", "git@github.com:demo/upstream.git").unwrap();
    core::remote_add(repo.path(), "backup", "ssh://git@example.com/demo.git").unwrap();
    let entries = remote_entries(&repo);
    assert_eq!(entries.len(), 2);
    assert!(entries.contains(&(
        "upstream".to_string(),
        "git@github.com:demo/upstream.git".to_string()
    )));
    assert!(entries.contains(&(
        "backup".to_string(),
        "ssh://git@example.com/demo.git".to_string()
    )));
}

#[test]
fn adding_a_remote_twice_is_rejected() {
    let repo = TempRepo::new();
    repo.write("readme.md", "hello\n");
    commit_all(&repo, "base");

    core::remote_add(
        repo.path(),
        "upstream",
        "https://github.com/demo/upstream.git",
    )
    .unwrap();
    assert!(
        core::remote_add(repo.path(), "upstream", "https://github.com/demo/other.git").is_err()
    );
    assert_eq!(remote_entries(&repo).len(), 1);
}

#[test]
fn pr_checkout_fetches_the_pull_head_and_updates_on_rerun() {
    let origin = TempRepo::new();
    origin.write("a.txt", "base\n");
    commit_all(&origin, "base");
    core::branch_create(origin.path(), "feature", None, true).unwrap();
    origin.write("pr.txt", "one\n");
    let first = commit_all(&origin, "pr work");
    set_pull_head(&origin, &first);

    let local = TempRepo::new();
    local.write("readme.md", "local\n");
    commit_all(&local, "local base");
    add_origin(&local, &origin);

    core::checkout_remote_ref(local.path(), "origin", "refs/pull/1/head", "pr/1", false).unwrap();
    let info = core::repo_info(local.path()).unwrap();
    assert_eq!(info.head_branch.as_deref(), Some("pr/1"));
    assert_eq!(local.read("pr.txt"), "one\n");

    origin.write("pr.txt", "two\n");
    let second = commit_all(&origin, "pr follow-up");
    set_pull_head(&origin, &second);

    core::checkout_remote_ref(local.path(), "origin", "refs/pull/1/head", "pr/1", false).unwrap();
    assert_eq!(local.read("pr.txt"), "two\n");
    assert_eq!(core::status(local.path()).unwrap().files.len(), 0);
}

#[test]
fn pr_checkout_refuses_a_diverged_local_branch() {
    let origin = TempRepo::new();
    origin.write("a.txt", "base\n");
    commit_all(&origin, "base");
    core::branch_create(origin.path(), "feature", None, true).unwrap();
    origin.write("pr.txt", "one\n");
    let first = commit_all(&origin, "pr work");
    set_pull_head(&origin, &first);

    let local = TempRepo::new();
    local.write("readme.md", "local\n");
    commit_all(&local, "local base");
    add_origin(&local, &origin);
    core::checkout_remote_ref(local.path(), "origin", "refs/pull/1/head", "pr/1", false).unwrap();

    local.write("mine.txt", "local work\n");
    let mine = commit_all(&local, "local divergence");

    origin.write("pr.txt", "two\n");
    let second = commit_all(&origin, "pr follow-up");
    set_pull_head(&origin, &second);

    let err = core::checkout_remote_ref(local.path(), "origin", "refs/pull/1/head", "pr/1", false)
        .unwrap_err();
    assert!(err.to_string().contains("delete or rename"));
    let head = Command::new("git")
        .args(["rev-parse", "HEAD"])
        .current_dir(&local.dir)
        .output()
        .expect("git CLI available");
    assert_eq!(String::from_utf8_lossy(&head.stdout).trim(), mine);
}

#[test]
fn pr_checkout_tracks_the_source_branch_for_same_repo_pull_requests() {
    let origin = TempRepo::new();
    origin.write("a.txt", "base\n");
    commit_all(&origin, "base");
    core::branch_create(origin.path(), "feature", None, true).unwrap();
    origin.write("pr.txt", "one\n");
    commit_all(&origin, "pr work");

    let local = TempRepo::new();
    local.write("readme.md", "local\n");
    commit_all(&local, "local base");
    add_origin(&local, &origin);

    core::checkout_remote_ref(
        local.path(),
        "origin",
        "refs/heads/feature",
        "feature",
        true,
    )
    .unwrap();
    let info = core::repo_info(local.path()).unwrap();
    assert_eq!(info.head_branch.as_deref(), Some("feature"));
    assert_eq!(local.read("pr.txt"), "one\n");

    let upstream = Command::new("git")
        .args(["rev-parse", "--abbrev-ref", "feature@{upstream}"])
        .current_dir(&local.dir)
        .output()
        .expect("git CLI available");
    assert_eq!(
        String::from_utf8_lossy(&upstream.stdout).trim(),
        "origin/feature"
    );

    origin.write("pr.txt", "two\n");
    commit_all(&origin, "pr follow-up");
    core::checkout_remote_ref(
        local.path(),
        "origin",
        "refs/heads/feature",
        "feature",
        true,
    )
    .unwrap();
    assert_eq!(local.read("pr.txt"), "two\n");

    local.write("mine.txt", "local work\n");
    commit_all(&local, "local divergence");
    origin.write("pr.txt", "three\n");
    commit_all(&origin, "pr third");
    let err = core::checkout_remote_ref(
        local.path(),
        "origin",
        "refs/heads/feature",
        "feature",
        true,
    )
    .unwrap_err();
    assert!(err.to_string().contains("delete or rename"));
    assert_eq!(local.read("pr.txt"), "two\n");
}

#[test]
fn history_position_locates_a_commit_in_the_default_walk() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    let first = commit_all(&repo, "first");
    repo.write("a.txt", "two\n");
    commit_all(&repo, "second");
    repo.write("a.txt", "three\n");
    let third = commit_all(&repo, "third");

    let head = core::history_position(repo.path(), &third)
        .unwrap()
        .unwrap();
    assert_eq!(head.index, 0);
    assert_eq!(head.oid, third);

    let oldest = core::history_position(repo.path(), &first[..8])
        .unwrap()
        .unwrap();
    assert_eq!(oldest.index, 2);
    assert_eq!(oldest.oid, first);

    assert!(core::history_position(repo.path(), "deadbeef")
        .unwrap()
        .is_none());
    assert!(core::history_position(repo.path(), "not a rev")
        .unwrap()
        .is_none());
}

#[test]
fn history_search_lists_match_positions_in_the_displayed_walk() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    let first = commit_all(&repo, "feature: lanes");
    repo.write("a.txt", "two\n");
    commit_all(&repo, "chore: bump");
    repo.write("a.txt", "three\n");
    let third = commit_all(&repo, "fix(lanes): colors");

    let found = core::history_search(
        repo.path(),
        core::HistorySearchQuery {
            search: "LANES".into(),
            author: None,
            branch: None,
        
            ..Default::default()
        },
    )
    .unwrap();
    let positions: Vec<_> = found
        .matches
        .iter()
        .map(|m| (m.index, m.oid.as_str()))
        .collect();
    assert_eq!(positions, vec![(0, third.as_str()), (2, first.as_str())]);
    assert!(!found.truncated);

    let by_hash = core::history_search(
        repo.path(),
        core::HistorySearchQuery {
            search: first[..7].to_string(),
            author: None,
            branch: None,
        
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(by_hash.matches.len(), 1);
    assert_eq!(by_hash.matches[0].oid, first);

    let none = core::history_search(
        repo.path(),
        core::HistorySearchQuery {
            search: "nothing here".into(),
            author: None,
            branch: None,
        
            ..Default::default()
        },
    )
    .unwrap();
    assert!(none.matches.is_empty());

    let blank = core::history_search(
        repo.path(),
        core::HistorySearchQuery {
            search: "   ".into(),
            author: None,
            branch: None,
        
            ..Default::default()
        },
    )
    .unwrap();
    assert!(blank.matches.is_empty());

    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 1,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    let author_name = page.commits[0].author.name.clone();
    let by_author = core::history_search(
        repo.path(),
        core::HistorySearchQuery {
            search: String::new(),
            author: Some(author_name.to_uppercase()),
            branch: None,
        
            ..Default::default()
        },
    )
    .unwrap();
    let indices: Vec<_> = by_author.matches.iter().map(|m| m.index).collect();
    assert_eq!(indices, vec![0, 1, 2]);

    let both = core::history_search(
        repo.path(),
        core::HistorySearchQuery {
            search: "lanes".into(),
            author: Some(author_name),
            branch: None,
        
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(both.matches.len(), 2);

    let stranger = core::history_search(
        repo.path(),
        core::HistorySearchQuery {
            search: String::new(),
            author: Some("nobody-else".into()),
            branch: None,
        
            ..Default::default()
        },
    )
    .unwrap();
    assert!(stranger.matches.is_empty());
}

#[test]
fn history_search_filters_by_path_pickaxe_and_dates() {
    let repo = TempRepo::new();
    repo.write("docs/readme.md", "alpha\n");
    commit_all(&repo, "docs: alpha");
    repo.write("docs/readme.md", "beta-token\n");
    commit_all(&repo, "docs: beta");
    repo.write("other.txt", "gamma\n");
    commit_all(&repo, "other: gamma");

    let by_path = core::history_search(
        repo.path(),
        core::HistorySearchQuery {
            path: Some("readme".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(by_path.matches.len(), 2);

    let by_content = core::history_search(
        repo.path(),
        core::HistorySearchQuery {
            content: Some("beta-token".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(by_content.matches.len(), 1);
    assert_eq!(by_content.matches[0].index, 1);

    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 3,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    let oldest = page.commits[2].author.time;
    let by_since = core::history_search(
        repo.path(),
        core::HistorySearchQuery {
            since: Some(oldest),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(by_since.matches.len(), 3);
}

#[test]
fn history_search_pickaxe_ignores_context_lines() {
    let repo = TempRepo::new();
    repo.write("pick.txt", "context-token\n");
    commit_all(&repo, "add context-token");
    repo.write("pick.txt", "context-token\nmore-added\n");
    commit_all(&repo, "append line");

    let found = core::history_search(
        repo.path(),
        core::HistorySearchQuery {
            content: Some("context-token".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(found.matches.len(), 1);
    assert_eq!(found.matches[0].index, 1);
}

#[test]
fn commit_info_marks_signed_commits_without_verifying() {
    let repo = TempRepo::new();
    repo.write("a.txt", "plain\n");
    commit_all(&repo, "plain commit");
    let unsigned = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 1,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert!(!unsigned.commits[0].has_signature);

    let signing = SigningKey::generate();
    signing.enable_for(&repo);
    repo.write("b.txt", "signed\n");
    commit_all(&repo, "signed commit");
    let signed = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 1,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert!(signed.commits[0].has_signature);
}

#[test]
fn commit_verify_signature_handles_unsigned_and_signed_commits() {
    let repo = TempRepo::new();
    repo.write("a.txt", "plain\n");
    let plain = commit_all(&repo, "plain commit");
    let unsigned = core::commit_verify_signature(repo.path(), &plain).unwrap();
    assert_eq!(unsigned.status, "unsigned");

    let signing = SigningKey::generate();
    signing.enable_for(&repo);
    repo.write("b.txt", "signed\n");
    let signed = commit_all(&repo, "signed commit");
    let status = core::commit_verify_signature(repo.path(), &signed).unwrap();
    assert!(status.status == "verified" || status.status == "unknown" || status.status == "invalid");
}

#[test]
fn ref_fingerprint_tracks_refs_but_not_file_edits() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    commit_all(&repo, "first");
    let base = core::ref_fingerprint(repo.path()).unwrap();

    repo.write("a.txt", "two\n");
    assert_eq!(core::ref_fingerprint(repo.path()).unwrap(), base);

    commit_all(&repo, "second");
    let after_commit = core::ref_fingerprint(repo.path()).unwrap();
    assert_ne!(after_commit, base);

    core::branch_create(repo.path(), "feature", None, false).unwrap();
    assert_ne!(core::ref_fingerprint(repo.path()).unwrap(), after_commit);
}

#[test]
fn commit_files_reports_per_file_counts_without_hunks() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    repo.write("b.txt", "keep\n");
    commit_all(&repo, "add files");
    repo.write("a.txt", "one\nplus\n");
    repo.write("c.txt", "new\n");
    let oid = commit_all(&repo, "change a add c");

    let files = core::commit_files(repo.path(), &oid).unwrap();
    assert_eq!(files.len(), 2);
    let a = files.iter().find(|f| f.path == "a.txt").unwrap();
    assert_eq!(a.status, "modified");
    assert_eq!(a.additions, 1);
    assert_eq!(a.deletions, 0);
    let c = files.iter().find(|f| f.path == "c.txt").unwrap();
    assert_eq!(c.status, "new");
    assert_eq!(c.additions, 1);
}

#[test]
fn commit_file_diff_scopes_hunks_to_one_file() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    repo.write("b.txt", "keep\n");
    commit_all(&repo, "add files");
    repo.write("a.txt", "one\nplus\n");
    repo.write("b.txt", "keep\nmore\n");
    let oid = commit_all(&repo, "change both");

    let diff = core::commit_file_diff(repo.path(), &oid, "a.txt", None, 3).unwrap();
    assert_eq!(diff.path, "a.txt");
    assert_eq!(diff.hunks.len(), 1);
    assert_eq!(diff.additions, 1);

    let untouched = core::commit_file_diff(repo.path(), &oid, "z.txt", None, 3).unwrap();
    assert!(untouched.hunks.is_empty());
}

struct CleanupDir(PathBuf);

impl Drop for CleanupDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn worktree_target(repo: &TempRepo, suffix: &str) -> (PathBuf, CleanupDir) {
    let name = repo.dir.file_name().unwrap().to_string_lossy().to_string();
    let dir = std::env::temp_dir().join(format!("{name}-{suffix}"));
    let _ = std::fs::remove_dir_all(&dir);
    (dir.clone(), CleanupDir(dir))
}

fn canonical(path: &str) -> PathBuf {
    std::fs::canonicalize(path).unwrap()
}

fn add_worktree(repo: &TempRepo, dir: &std::path::Path, branch: &str, create: bool) -> String {
    core::worktree_add(
        repo.path(),
        &core::WorktreeAddRequest {
            directory: dir.to_string_lossy().to_string(),
            branch: branch.to_string(),
            create_branch: create,
            base: None,
        },
    )
    .unwrap()
}

#[test]
fn worktree_add_lists_and_checks_out_the_branch() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, false).unwrap();
    let (dir, _cleanup) = worktree_target(&repo, "feature");

    let created = add_worktree(&repo, &dir, "feature", false);
    assert_eq!(canonical(&created), canonical(dir.to_str().unwrap()));
    assert!(dir.join("a.txt").exists());

    let list = core::worktree_list(repo.path()).unwrap();
    assert_eq!(list.len(), 2);
    assert!(list[0].is_main);
    assert!(list[0].is_current);
    assert_eq!(list[0].branch.as_deref(), Some("master"));
    let linked = &list[1];
    assert!(!linked.is_main);
    assert!(!linked.is_current);
    assert_eq!(linked.branch.as_deref(), Some("feature"));
    assert_eq!(linked.is_dirty, Some(false));
    assert!(!linked.is_missing);

    let info = core::repo_info(&created).unwrap();
    assert!(info.is_worktree);
    assert_eq!(info.head_branch.as_deref(), Some("feature"));
    assert_eq!(
        canonical(info.main_path.as_deref().unwrap()),
        canonical(repo.path())
    );

    let from_linked = core::worktree_list(&created).unwrap();
    assert_eq!(from_linked.len(), 2);
    assert!(from_linked[0].is_main && !from_linked[0].is_current);
    assert!(from_linked[1].is_current);
}

#[test]
fn worktree_add_can_create_a_branch_from_a_base_commit() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    let first = commit_all(&repo, "first");
    repo.write("a.txt", "two\n");
    commit_all(&repo, "second");
    let (dir, _cleanup) = worktree_target(&repo, "hotfix");

    let created = core::worktree_add(
        repo.path(),
        &core::WorktreeAddRequest {
            directory: dir.to_string_lossy().to_string(),
            branch: "hotfix/one".to_string(),
            create_branch: true,
            base: Some(first.clone()),
        },
    )
    .unwrap();
    let info = core::repo_info(&created).unwrap();
    assert_eq!(info.head_branch.as_deref(), Some("hotfix/one"));
    assert_eq!(info.head_oid.as_deref(), Some(first.as_str()));
    assert_eq!(std::fs::read_to_string(dir.join("a.txt")).unwrap(), "one\n");

    let duplicate = core::worktree_add(
        repo.path(),
        &core::WorktreeAddRequest {
            directory: dir.to_string_lossy().to_string(),
            branch: "hotfix/one".to_string(),
            create_branch: true,
            base: None,
        },
    );
    assert!(duplicate.is_err());
}

#[test]
fn worktree_add_refuses_a_branch_checked_out_elsewhere() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    let (dir, _cleanup) = worktree_target(&repo, "dup");

    let err = core::worktree_add(
        repo.path(),
        &core::WorktreeAddRequest {
            directory: dir.to_string_lossy().to_string(),
            branch: "master".to_string(),
            create_branch: false,
            base: None,
        },
    )
    .expect_err("adding a worktree for the checked-out branch must fail");
    assert!(err.to_string().contains("already checked out"), "{err}");
    assert!(!dir.exists());
}

#[test]
fn checkout_refuses_a_branch_held_by_another_worktree() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, false).unwrap();
    let (dir, _cleanup) = worktree_target(&repo, "held");
    add_worktree(&repo, &dir, "feature", false);

    let err = core::checkout_branch(repo.path(), "feature")
        .expect_err("checkout must refuse a branch checked out in a worktree");
    assert!(err.to_string().contains("worktree"), "{err}");
    assert_eq!(
        core::repo_info(repo.path()).unwrap().head_branch.as_deref(),
        Some("master")
    );

    core::branch_create(repo.path(), "free", None, false).unwrap();
    core::checkout_branch(repo.path(), "free").unwrap();
}

#[test]
fn worktree_env_files_lists_only_ignored_env_files() {
    let repo = TempRepo::new();
    repo.write(".gitignore", ".env\n.env.local\nSECRET_KEY\n");
    repo.write("tracked.txt", "tracked\n");
    commit_all(&repo, "base");
    repo.write(".env", "TOKEN=abc\n");
    repo.write(".env.local", "LOCAL=1\n");
    repo.write("SECRET_KEY", "shh\n");
    repo.write("notes.txt", "hello\n");

    let files = core::worktree_env_files(repo.path()).unwrap();
    assert_eq!(files, vec![".env".to_string(), ".env.local".to_string()]);
}

#[test]
fn worktree_copy_env_files_into_new_worktree() {
    let repo = TempRepo::new();
    repo.write(".gitignore", ".env*\n");
    repo.write("app.txt", "app\n");
    commit_all(&repo, "base");
    repo.write(".env", "TOKEN=abc\n");
    repo.write("config/.env.production", "PROD=1\n");
    let (dir, _cleanup) = worktree_target(&repo, "envcopy");

    let created = add_worktree(&repo, &dir, "env-branch", true);
    let copied = core::worktree_copy_env(repo.path(), &created).unwrap();
    assert_eq!(
        copied,
        vec![".env".to_string(), "config/.env.production".to_string()]
    );
    assert_eq!(
        std::fs::read_to_string(dir.join(".env")).unwrap(),
        "TOKEN=abc\n"
    );
    assert_eq!(
        std::fs::read_to_string(dir.join("config/.env.production")).unwrap(),
        "PROD=1\n"
    );
}

#[test]
fn worktree_copy_env_skips_tracked_files_and_missing_folders() {
    let repo = TempRepo::new();
    repo.write(".env", "TOKEN=abc\n");
    commit_all(&repo, "base");

    let (dir, _cleanup) = worktree_target(&repo, "envtracked");
    let created = add_worktree(&repo, &dir, "env-tracked", true);
    let copied = core::worktree_copy_env(repo.path(), &created).unwrap();
    assert!(copied.is_empty());

    let err = core::worktree_copy_env(repo.path(), dir.join("nope").to_str().unwrap())
        .expect_err("copying into a missing folder must fail");
    assert!(err.to_string().contains("does not exist"), "{err}");
}

#[test]
fn worktree_rename_moves_the_folder_and_keeps_the_worktree_usable() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, false).unwrap();
    let (dir, _cleanup) = worktree_target(&repo, "rename");
    add_worktree(&repo, &dir, "feature", false);

    let original = core::worktree_list(repo.path())
        .unwrap()
        .into_iter()
        .find(|wt| !wt.is_main)
        .unwrap();
    let old_path = PathBuf::from(&original.path);
    let new_name = "renamed-worktree";
    let new_path = old_path.parent().unwrap().join(new_name);
    let _new_cleanup = CleanupDir(new_path.clone());

    let invalid = core::worktree_rename(repo.path(), &original.name, "../escape");
    assert!(invalid.is_err());

    let returned = core::worktree_rename(repo.path(), &original.name, new_name).unwrap();
    assert_eq!(canonical(&returned), canonical(new_path.to_str().unwrap()));
    assert!(!old_path.exists());
    assert!(new_path.join("a.txt").exists());

    let list = core::worktree_list(repo.path()).unwrap();
    let renamed = list.iter().find(|wt| !wt.is_main).unwrap();
    assert_eq!(renamed.name, original.name);
    assert_eq!(renamed.display_name, new_name);
    assert_eq!(
        canonical(&renamed.path),
        canonical(new_path.to_str().unwrap())
    );
    assert_eq!(
        core::repo_info(&renamed.path)
            .unwrap()
            .head_branch
            .as_deref(),
        Some("feature")
    );

    let again_path = new_path.with_file_name("renamed-again");
    let _again_cleanup = CleanupDir(again_path.clone());
    let again = core::worktree_rename(repo.path(), &original.name, "renamed-again").unwrap();
    assert_eq!(canonical(&again), canonical(again_path.to_str().unwrap()));
}

#[test]
fn worktree_list_reports_changed_file_count_for_other_worktrees() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    repo.write("b.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, false).unwrap();
    core::branch_create(repo.path(), "ghost", None, false).unwrap();
    let (dir, _cleanup) = worktree_target(&repo, "counts");
    let created = add_worktree(&repo, &dir, "feature", false);
    let (missing_dir, _missing_cleanup) = worktree_target(&repo, "missing-counts");
    add_worktree(&repo, &missing_dir, "ghost", false);
    std::fs::remove_dir_all(&missing_dir).unwrap();

    let clean = core::worktree_list(repo.path()).unwrap();
    let main = clean.iter().find(|wt| wt.is_main).unwrap();
    assert!(main.is_current);
    assert_eq!(main.is_dirty, None);
    assert_eq!(main.changed_file_count, None);

    let linked = clean
        .iter()
        .find(|wt| wt.branch.as_deref() == Some("feature"))
        .unwrap();
    assert_eq!(linked.is_dirty, Some(false));
    assert_eq!(linked.changed_file_count, Some(0));

    let missing = clean
        .iter()
        .find(|wt| wt.branch.as_deref() == Some("ghost"))
        .unwrap();
    assert!(missing.is_missing);
    assert_eq!(missing.is_dirty, None);
    assert_eq!(missing.changed_file_count, None);

    std::fs::write(dir.join("a.txt"), "edited\n").unwrap();
    std::fs::write(dir.join("b.txt"), "staged\n").unwrap();
    core::stage_file(&created, "b.txt").unwrap();
    std::fs::write(dir.join("untracked.txt"), "new\n").unwrap();

    let dirty = core::worktree_list(repo.path()).unwrap();
    let linked = dirty
        .iter()
        .find(|wt| wt.branch.as_deref() == Some("feature"))
        .unwrap();
    assert_eq!(linked.is_dirty, Some(true));
    assert_eq!(linked.changed_file_count, Some(3));

    let skipped = core::worktree_list_with(repo.path(), false).unwrap();
    for wt in &skipped {
        assert_eq!(wt.is_dirty, None);
        assert_eq!(wt.changed_file_count, None);
    }

    repo.write("a.txt", "main edit\n");
    let from_linked = core::worktree_list(&created).unwrap();
    let main_from_linked = from_linked.iter().find(|wt| wt.is_main).unwrap();
    assert!(!main_from_linked.is_current);
    assert_eq!(main_from_linked.is_dirty, Some(true));
    assert_eq!(main_from_linked.changed_file_count, Some(1));
    let self_linked = from_linked
        .iter()
        .find(|wt| wt.branch.as_deref() == Some("feature"))
        .unwrap();
    assert!(self_linked.is_current);
    assert_eq!(self_linked.is_dirty, None);
    assert_eq!(self_linked.changed_file_count, None);
}

#[test]
fn worktree_list_excludes_submodules_from_changed_file_count() {
    let fx = submodule_fixture();
    let (dir, _cleanup) = worktree_target(&fx.parent, "sub-counts");
    let created = add_worktree(&fx.parent, &dir, "sub-check", true);

    std::fs::write(
        std::path::Path::new(&fx.sub_dir).join("lib.txt"),
        "dirty submodule\n",
    )
    .unwrap();

    let list = core::worktree_list(&created).unwrap();
    let main = list.iter().find(|wt| wt.is_main).unwrap();
    assert!(!main.is_current);
    assert_eq!(main.is_dirty, Some(false));
    assert_eq!(main.changed_file_count, Some(0));

    fx.parent.write("extra.txt", "untracked\n");
    let after = core::worktree_list(&created).unwrap();
    let main = after.iter().find(|wt| wt.is_main).unwrap();
    assert_eq!(main.is_dirty, Some(true));
    assert_eq!(main.changed_file_count, Some(1));
}

#[test]
fn worktree_remove_refuses_dirty_trees_unless_forced() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, false).unwrap();
    let (dir, _cleanup) = worktree_target(&repo, "dirty");
    add_worktree(&repo, &dir, "feature", false);
    let name = core::worktree_list(repo.path()).unwrap()[1].name.clone();

    std::fs::write(dir.join("wip.txt"), "unsaved\n").unwrap();
    assert_eq!(
        core::worktree_list(repo.path()).unwrap()[1].is_dirty,
        Some(true)
    );
    let err = core::worktree_remove(repo.path(), &name, false)
        .expect_err("dirty worktree must not be removed");
    assert!(err.to_string().contains("uncommitted"), "{err}");
    assert!(dir.exists());

    core::worktree_remove(repo.path(), &name, true).unwrap();
    assert!(!dir.exists());
    assert_eq!(core::worktree_list(repo.path()).unwrap().len(), 1);
    assert!(
        core::repo_info(repo.path()).unwrap().head_branch.is_some(),
        "main repo stays intact"
    );
}

#[test]
fn worktree_prune_drops_folders_deleted_outside_the_app() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, false).unwrap();
    let (dir, _cleanup) = worktree_target(&repo, "gone");
    add_worktree(&repo, &dir, "feature", false);

    std::fs::remove_dir_all(&dir).unwrap();
    let list = core::worktree_list(repo.path()).unwrap();
    assert_eq!(list.len(), 2);
    assert!(list[1].is_missing);
    assert_eq!(list[1].branch.as_deref(), Some("feature"));

    let pruned = core::worktree_prune(repo.path()).unwrap();
    assert_eq!(pruned, vec![list[1].name.clone()]);
    assert_eq!(core::worktree_list(repo.path()).unwrap().len(), 1);
    assert!(core::worktree_prune(repo.path()).unwrap().is_empty());
}

#[test]
fn worktree_list_reports_merged_once_the_branch_tip_is_contained() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, false).unwrap();
    core::branch_create(repo.path(), "wip", None, false).unwrap();
    let (feature_dir, _feature_cleanup) = worktree_target(&repo, "merged");
    let (wip_dir, _wip_cleanup) = worktree_target(&repo, "wip");
    add_worktree(&repo, &feature_dir, "feature", false);
    add_worktree(&repo, &wip_dir, "wip", false);

    let merged = |branch: &str| {
        core::worktree_list(repo.path())
            .unwrap()
            .into_iter()
            .find(|wt| wt.branch.as_deref() == Some(branch))
            .unwrap()
            .is_merged
    };
    assert!(merged("feature"));
    assert!(merged("wip"));

    for (dir, file) in [(&feature_dir, "feature.txt"), (&wip_dir, "wip.txt")] {
        let dir = dir.to_str().unwrap();
        std::fs::write(std::path::Path::new(dir).join(file), "work\n").unwrap();
        core::stage_all(dir).unwrap();
        core::commit(dir, "unique work", false).unwrap();
    }
    assert!(!merged("feature"));
    assert!(!merged("wip"));

    core::merge(repo.path(), "feature", false, false).unwrap();
    assert!(merged("feature"));
    assert!(!merged("wip"));

    let main = &core::worktree_list(repo.path()).unwrap()[0];
    assert!(main.is_main);
    assert!(!main.is_merged);
}

#[test]
fn worktree_list_never_reports_detached_or_missing_trees_as_merged() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, false).unwrap();
    let (dir, _cleanup) = worktree_target(&repo, "detached");
    let created = add_worktree(&repo, &dir, "feature", false);

    let status = Command::new("git")
        .args(["checkout", "--detach", "HEAD", "-q"])
        .current_dir(&created)
        .status()
        .expect("git CLI available");
    assert!(status.success());

    let list = core::worktree_list(repo.path()).unwrap();
    let linked = list.iter().find(|wt| !wt.is_main).unwrap();
    assert!(linked.is_detached);
    assert!(!linked.is_merged);

    std::fs::remove_dir_all(&dir).unwrap();
    let gone = core::worktree_list(repo.path()).unwrap();
    let missing = gone.iter().find(|wt| !wt.is_main).unwrap();
    assert!(missing.is_missing);
    assert!(!missing.is_merged);
}

#[test]
fn ref_fingerprint_changes_when_a_worktree_is_added() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, false).unwrap();
    let before = core::ref_fingerprint(repo.path()).unwrap();
    let (dir, _cleanup) = worktree_target(&repo, "fp");
    add_worktree(&repo, &dir, "feature", false);
    let after = core::ref_fingerprint(repo.path()).unwrap();
    assert_ne!(before, after);
}

#[test]
fn git_cli_recognizes_worktrees_created_by_the_engine() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    core::branch_create(repo.path(), "feature", None, false).unwrap();
    let (dir, _cleanup) = worktree_target(&repo, "cli");
    let created = add_worktree(&repo, &dir, "feature", false);

    let output = Command::new("git")
        .args(["worktree", "list", "--porcelain"])
        .current_dir(repo.path())
        .output()
        .unwrap();
    let listing = String::from_utf8_lossy(&output.stdout);
    let canonical_created = canonical(&created);
    let listed = listing
        .lines()
        .filter_map(|line| line.strip_prefix("worktree "))
        .any(|p| std::fs::canonicalize(p).ok().as_deref() == Some(canonical_created.as_path()));
    assert!(
        listed,
        "git worktree list did not report the new worktree:\n{listing}"
    );
    assert!(listing.contains("branch refs/heads/feature"), "{listing}");

    let status = Command::new("git")
        .args(["status", "--porcelain"])
        .current_dir(&created)
        .output()
        .unwrap();
    assert!(status.status.success());
    assert!(String::from_utf8_lossy(&status.stdout).trim().is_empty());
}

fn bare_origin(local: &TempRepo) -> PathBuf {
    let dir = local.dir.with_file_name(format!(
        "{}-origin.git",
        local.dir.file_name().unwrap().to_string_lossy()
    ));
    let status = Command::new("git")
        .args(["init", "--bare", "-q", dir.to_str().unwrap()])
        .status()
        .expect("git CLI available");
    assert!(status.success());
    let status = Command::new("git")
        .args(["remote", "add", "origin", dir.to_str().unwrap()])
        .current_dir(&local.dir)
        .status()
        .unwrap();
    assert!(status.success());
    dir
}

#[test]
fn push_reports_up_to_date_instead_of_pushing_again() {
    let local = TempRepo::new();
    local.write("a.txt", "one\n");
    let first_tip = commit_all(&local, "one");
    let origin = bare_origin(&local);

    let first = core::push(local.path(), "origin", None, false, false, true, false).unwrap();
    assert_eq!(first.status, "ok");
    let remote_tip = |name: &str| {
        let out = Command::new("git")
            .args(["rev-parse", name])
            .current_dir(&origin)
            .output()
            .unwrap();
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    };
    assert_eq!(remote_tip("master"), first_tip);

    let again = core::push(local.path(), "origin", None, false, false, true, false).unwrap();
    assert_eq!(again.status, "up_to_date", "{}", again.message);
    assert!(
        again.message.contains("already up to date"),
        "{}",
        again.message
    );

    let cli = Command::new("git")
        .args(["push", "origin", "master"])
        .current_dir(&local.dir)
        .output()
        .unwrap();
    assert!(
        String::from_utf8_lossy(&cli.stderr).contains("Everything up-to-date"),
        "{}",
        String::from_utf8_lossy(&cli.stderr)
    );

    local.write("a.txt", "two\n");
    let second_tip = commit_all(&local, "two");
    let moved = core::push(local.path(), "origin", None, false, false, true, false).unwrap();
    assert_eq!(moved.status, "ok");
    assert_eq!(remote_tip("master"), second_tip);

    let _ = std::fs::remove_dir_all(&origin);
}

#[test]
fn force_push_with_lease_refuses_when_remote_moved_and_keeps_tracking_ref() {
    let local = TempRepo::new();
    local.write("a.txt", "one\n");
    let _ = commit_all(&local, "one");
    let origin = bare_origin(&local);
    core::push(local.path(), "origin", None, false, false, true, false).unwrap();
    let other = clone_of(&origin, &local, "lease");
    other.write("a.txt", "other\n");
    commit_all(&other, "other push");
    core::push(other.path(), "origin", None, false, false, true, false).unwrap();
    local.write("a.txt", "rewrite\n");
    commit_all(&local, "rewrite local");
    let tracked_before = git2::Repository::open(local.path())
        .unwrap()
        .find_reference("refs/remotes/origin/master")
        .unwrap()
        .target()
        .unwrap();
    let err = core::push(local.path(), "origin", None, true, false, true, false).unwrap_err();
    assert!(err.to_string().contains("force push refused"));
    let tracked_after = git2::Repository::open(local.path())
        .unwrap()
        .find_reference("refs/remotes/origin/master")
        .unwrap()
        .target()
        .unwrap();
    assert_eq!(tracked_before, tracked_after);
    core::push(local.path(), "origin", None, true, false, true, true).unwrap();
    let _ = std::fs::remove_dir_all(&origin);
}

#[test]
fn force_push_lease_uses_pushurl_when_querying_remote_tip() {
    let local = TempRepo::new();
    local.write("a.txt", "one\n");
    commit_all(&local, "one");
    let fetch_bare = bare_origin(&local);
    let push_dir = local.dir.with_file_name(format!(
        "{}-push-origin",
        local.dir.file_name().unwrap().to_string_lossy()
    ));
    git2::Repository::init_bare(&push_dir).unwrap();
    core::set_config(
        Some(local.path()),
        "remote.origin.url",
        &format!("file://{}", fetch_bare.display()),
        false,
    )
    .unwrap();
    core::set_config(
        Some(local.path()),
        "remote.origin.pushurl",
        &format!("file://{}", push_dir.display()),
        false,
    )
    .unwrap();
    core::push(local.path(), "origin", None, false, false, false, false).unwrap();
    let other_dir = local.dir.with_file_name(format!(
        "{}-pusher",
        local.dir.file_name().unwrap().to_string_lossy()
    ));
    let status = Command::new("git")
        .args([
            "-c",
            "core.autocrlf=false",
            "clone",
            "-q",
            push_dir.to_str().unwrap(),
            other_dir.to_str().unwrap(),
        ])
        .status()
        .unwrap();
    assert!(status.success());
    let other = TempRepo { dir: other_dir };
    core::set_config(Some(other.path()), "user.name", "Other User", false).unwrap();
    core::set_config(
        Some(other.path()),
        "user.email",
        "other@gitmoire.dev",
        false,
    )
    .unwrap();
    core::set_config(Some(other.path()), "core.autocrlf", "false", false).unwrap();
    other.write("a.txt", "on push remote\n");
    commit_all(&other, "on push remote");
    core::push(other.path(), "origin", None, false, false, true, false).unwrap();
    let drop_tracking = Command::new("git")
        .args(["update-ref", "-d", "refs/remotes/origin/master"])
        .current_dir(&local.dir)
        .status()
        .expect("git CLI available");
    assert!(drop_tracking.success());
    local.write("a.txt", "rewrite\n");
    commit_all(&local, "rewrite local");
    let push_out = core::push(local.path(), "origin", None, true, false, false, false);
    let err = push_out.expect_err("expected force push refusal from pushurl remote");
    let message = err.to_string();
    assert!(
        message.contains("no tracking ref"),
        "unexpected error: {message}"
    );
    let _ = std::fs::remove_dir_all(&fetch_bare);
    let _ = std::fs::remove_dir_all(&push_dir);
}

#[test]
fn force_push_lease_allows_missing_remote_branch_and_no_tracking_ref() {
    let local = TempRepo::new();
    local.write("a.txt", "one\n");
    commit_all(&local, "one");
    let origin = bare_origin(&local);
    core::push(local.path(), "origin", None, false, false, true, false).unwrap();
    core::branch_create(local.path(), "fresh", None, true).unwrap();
    core::push(
        local.path(),
        "origin",
        Some("fresh"),
        true,
        false,
        true,
        false,
    )
    .unwrap();
    core::remote_delete_branch(local.path(), "origin", "fresh").unwrap();
    core::push(
        local.path(),
        "origin",
        Some("fresh"),
        true,
        false,
        true,
        false,
    )
    .unwrap();
    let _ = std::fs::remove_dir_all(&origin);
}

fn clone_of(origin: &std::path::Path, local: &TempRepo, suffix: &str) -> TempRepo {
    let dir = local.dir.with_file_name(format!(
        "{}-{suffix}",
        local.dir.file_name().unwrap().to_string_lossy()
    ));
    let status = Command::new("git")
        .args([
            "-c",
            "core.autocrlf=false",
            "clone",
            "-q",
            "-b",
            "master",
            origin.to_str().unwrap(),
            dir.to_str().unwrap(),
        ])
        .status()
        .unwrap();
    assert!(status.success());
    let clone = TempRepo { dir };
    core::set_config(Some(clone.path()), "user.name", "Other User", false).unwrap();
    core::set_config(
        Some(clone.path()),
        "user.email",
        "other@gitmoire.dev",
        false,
    )
    .unwrap();
    core::set_config(Some(clone.path()), "core.autocrlf", "false", false).unwrap();
    clone
}

fn head_summary_and_parents(repo: &TempRepo) -> (String, usize) {
    let out = Command::new("git")
        .args(["log", "-1", "--format=%s%x00%P"])
        .current_dir(&repo.dir)
        .output()
        .unwrap();
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let (summary, parents) = text.split_once('\0').unwrap();
    (summary.to_string(), parents.split_whitespace().count())
}

#[test]
fn pull_with_skip_fetch_does_not_touch_the_network() {
    let local = TempRepo::new();
    local.write(
        "a.txt", "base
",
    );
    commit_all(&local, "base");
    let origin = bare_origin(&local);
    core::push(local.path(), "origin", None, false, false, true, false).unwrap();
    let other = clone_of(&origin, &local, "other");

    local.write(
        "a.txt", "two
",
    );
    commit_all(&local, "two");
    core::push(local.path(), "origin", None, false, false, true, false).unwrap();

    core::pull_with(other.path(), "origin", None, true).unwrap();
    assert_eq!(
        other.read("a.txt"),
        "base
"
    );
    core::pull_with(other.path(), "origin", None, false).unwrap();
    assert_eq!(
        other.read("a.txt"),
        "two
"
    );
    let _ = std::fs::remove_dir_all(&origin);
}

#[test]
fn pull_rebases_when_asked_or_configured_and_merges_otherwise() {
    let local = TempRepo::new();
    local.write("a.txt", "base\n");
    commit_all(&local, "base");
    let origin = bare_origin(&local);
    core::push(local.path(), "origin", None, false, false, true, false).unwrap();
    let other = clone_of(&origin, &local, "other");

    local.write("a.txt", "two\n");
    commit_all(&local, "two");
    core::push(local.path(), "origin", None, false, false, true, false).unwrap();
    other.write("b.txt", "mine\n");
    commit_all(&other, "mine");
    let outcome = core::pull(other.path(), "origin", Some("rebase")).unwrap();
    assert_eq!(outcome.status, "ok", "{}", outcome.message);
    assert_eq!(head_summary_and_parents(&other), ("mine".to_string(), 1));
    assert_eq!(other.read("a.txt"), "two\n");

    local.write("a.txt", "three\n");
    commit_all(&local, "three");
    core::push(local.path(), "origin", None, false, false, true, false).unwrap();
    other.write("c.txt", "again\n");
    commit_all(&other, "again");
    core::set_config(Some(other.path()), "pull.rebase", "true", false).unwrap();
    let outcome = core::pull(other.path(), "origin", None).unwrap();
    assert_eq!(outcome.status, "ok", "{}", outcome.message);
    assert_eq!(head_summary_and_parents(&other), ("again".to_string(), 1));

    local.write("a.txt", "four\n");
    commit_all(&local, "four");
    core::push(local.path(), "origin", None, false, false, true, false).unwrap();
    other.write("d.txt", "merge me\n");
    commit_all(&other, "merge me");
    let outcome = core::pull(other.path(), "origin", Some("merge")).unwrap();
    assert_eq!(outcome.status, "ok", "{}", outcome.message);
    assert_eq!(head_summary_and_parents(&other).1, 2);

    let _ = std::fs::remove_dir_all(&origin);
}

#[test]
fn blame_of_an_uncommitted_edit_inside_a_committed_block_keeps_the_author() {
    let repo = TempRepo::new();
    repo.write("a.txt", "l1\nl2\nl3\nl4\nl5\nl6\n");
    let base = commit_all(&repo, "base");
    repo.write("a.txt", "l1\nl2\nCHANGED\nl4\nl5\nl6\n");

    let blame = core::blame_file(repo.path(), "a.txt", None).unwrap();
    let shape: Vec<(usize, usize, bool)> = blame
        .hunks
        .iter()
        .map(|h| (h.start_line, h.line_count, h.committed))
        .collect();
    assert_eq!(shape, vec![(1, 2, true), (3, 1, false), (4, 3, true)]);
    for hunk in blame.hunks.iter().filter(|h| h.committed) {
        assert_eq!(hunk.oid, base);
        assert_eq!(hunk.author_name, "Test User");
        assert_eq!(hunk.author_email, "test@gitmoire.dev");
        assert_eq!(hunk.summary, "base");
        assert!(hunk.time > 0);
    }
    assert_eq!(blame.hunks[1].author_name, "Not committed yet");

    repo.write("a.txt", "l1\nSTAGED\nl3\nl4\nl5\nl6\n");
    core::stage_file(repo.path(), "a.txt").unwrap();
    repo.write("a.txt", "l1\nSTAGED\nl3\nl4\nUNSTAGED\nl6\nnew\n");
    let mixed = core::blame_file(repo.path(), "a.txt", None).unwrap();
    assert_eq!(mixed.hunks.iter().map(|h| h.line_count).sum::<usize>(), 7);
    assert_eq!(
        mixed.hunks.iter().filter(|h| !h.committed).count(),
        3,
        "staged, unstaged and appended lines are all uncommitted"
    );
    assert!(mixed
        .hunks
        .iter()
        .filter(|h| h.committed)
        .all(|h| h.author_name == "Test User" && h.oid == base));
}

#[test]
fn stage_and_unstage_a_later_hunk_in_a_multi_hunk_file() {
    let repo = TempRepo::new();
    let base: String = (1..=40).map(|i| format!("line {i}\n")).collect();
    repo.write("a.txt", &base);
    commit_all(&repo, "base");
    let mut lines: Vec<String> = (1..=40).map(|i| format!("line {i}")).collect();
    lines.insert(2, "inserted near top".to_string());
    lines[30] = "line 31 changed".to_string();
    repo.write("a.txt", &(lines.join("\n") + "\n"));
    assert_eq!(
        core::file_diff(repo.path(), "a.txt", false, 3)
            .unwrap()
            .hunks
            .len(),
        2
    );

    core::stage_hunk(repo.path(), "a.txt", 1).unwrap();
    let staged = index_content(&repo, "a.txt");
    assert!(staged.contains("line 31 changed"));
    assert!(!staged.contains("inserted near top"));
    let status = core::status(repo.path()).unwrap();
    assert_eq!(status.files[0].staged.as_deref(), Some("modified"));
    assert_eq!(status.files[0].unstaged.as_deref(), Some("modified"));

    core::stage_hunk(repo.path(), "a.txt", 0).unwrap();
    assert!(index_content(&repo, "a.txt").contains("inserted near top"));
    assert_eq!(core::status(repo.path()).unwrap().files[0].unstaged, None);

    core::unstage_hunk(repo.path(), "a.txt", 1).unwrap();
    let after = index_content(&repo, "a.txt");
    assert!(after.contains("inserted near top"));
    assert!(!after.contains("line 31 changed"));
    assert_eq!(repo.read("a.txt"), lines.join("\n") + "\n");
}

fn index_content(repo: &TempRepo, file: &str) -> String {
    let out = Command::new("git")
        .args(["show", &format!(":{file}")])
        .current_dir(&repo.dir)
        .output()
        .unwrap();
    assert!(out.status.success());
    String::from_utf8(out.stdout).unwrap()
}

#[test]
fn blame_explains_files_without_history_instead_of_failing_on_the_tree() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    repo.write("gone.txt", "bye\n");
    let first = commit_all(&repo, "first");
    std::fs::remove_file(repo.dir.join("gone.txt")).unwrap();
    let second = commit_all(&repo, "delete gone");
    repo.write("new.txt", "fresh\n");

    let untracked = core::blame_file(repo.path(), "new.txt", None).unwrap_err();
    assert!(untracked.to_string().contains("no committed history yet"));
    core::stage_file(repo.path(), "new.txt").unwrap();
    let staged = core::blame_file(repo.path(), "new.txt", None).unwrap_err();
    assert!(staged.to_string().contains("no committed history yet"));

    let deleted = core::blame_file(repo.path(), "gone.txt", Some(&second)).unwrap_err();
    assert!(deleted.to_string().contains("does not exist in commit"));
    let alive = core::blame_file(repo.path(), "gone.txt", Some(&first)).unwrap();
    assert_eq!(alive.lines, vec!["bye"]);
}

#[test]
fn blame_attributes_lines_to_their_commits_and_uncommitted_edits() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\ntwo\n");
    let first = commit_all(&repo, "first");
    core::set_config(Some(repo.path()), "user.name", "Second Dev", false).unwrap();
    repo.write("a.txt", "one\nTWO\n");
    let second = commit_all(&repo, "second");

    let blame = core::blame_file(repo.path(), "a.txt", None).unwrap();
    assert_eq!(blame.lines, vec!["one", "TWO"]);
    assert_eq!(blame.hunks.len(), 2);
    assert_eq!(blame.hunks[0].oid, first);
    assert_eq!(
        (blame.hunks[0].start_line, blame.hunks[0].line_count),
        (1, 1)
    );
    assert_eq!(blame.hunks[1].oid, second);
    assert_eq!(blame.hunks[1].author_name, "Second Dev");
    assert_eq!(blame.hunks[1].summary, "second");
    assert!(blame.hunks.iter().all(|hunk| hunk.committed));
    assert_eq!(blame.rev, None);

    repo.write("a.txt", "one\nTWO\nthree\n");
    let dirty = core::blame_file(repo.path(), "a.txt", None).unwrap();
    assert_eq!(dirty.lines.len(), 3);
    let last = dirty.hunks.last().unwrap();
    assert!(!last.committed);
    assert_eq!((last.start_line, last.line_count), (3, 1));
    assert_eq!(last.summary, "Uncommitted changes");

    let old = core::blame_file(repo.path(), "a.txt", Some(&first)).unwrap();
    assert_eq!(old.lines, vec!["one", "two"]);
    assert_eq!(old.hunks.len(), 1);
    assert_eq!(old.hunks[0].oid, first);
    assert_eq!(old.rev.as_deref(), Some(first.as_str()));

    let before = core::blame_file(repo.path(), "a.txt", Some(&format!("{second}^"))).unwrap();
    assert_eq!(before.rev.as_deref(), Some(first.as_str()));
}

#[test]
fn worktree_files_lists_tracked_and_untracked_but_skips_ignored_and_nested_repos() {
    let repo = TempRepo::new();
    repo.write(".gitignore", "ignored.txt\nbuild/\n");
    repo.write("README.md", "# readme\n");
    repo.write("src/main.rs", "fn main() {}\n");
    commit_all(&repo, "initial");
    repo.write("src/untracked.rs", "// new\n");
    repo.write("ignored.txt", "secret\n");
    repo.write("build/out.bin", "cache\n");
    repo.write("vendor/lib/.git", "gitdir: ../.git/modules/lib\n");
    repo.write("vendor/lib/code.rs", "// vendored\n");

    let files = core::list_worktree_files(repo.path(), false).unwrap();
    assert_eq!(
        files,
        vec![".gitignore", "README.md", "src/main.rs", "src/untracked.rs",]
    );
    let with_ignored = core::list_worktree_files(repo.path(), true).unwrap();
    assert!(with_ignored.contains(&"ignored.txt".to_string()));
    assert!(!with_ignored.iter().any(|f| f.starts_with("build/")));
    assert!(!with_ignored.iter().any(|f| f.starts_with("vendor/lib/")));
}

#[test]
fn ignored_dirs_are_listed_shallow_and_expand_one_level_at_a_time() {
    let repo = TempRepo::new();
    repo.write(".gitignore", "build/\nnode_modules/\n");
    repo.write("src/main.rs", "fn main() {}\n");
    commit_all(&repo, "initial");
    repo.write("build/out.bin", "cache\n");
    repo.write("build/deep/inner.bin", "x\n");
    repo.write("src/node_modules/pkg/index.js", "x\n");
    repo.write("vendor/lib/.git", "gitdir: ../.git/modules/lib\n");

    let dirs = core::list_ignored_dirs(repo.path()).unwrap();
    assert_eq!(
        dirs,
        vec!["build".to_string(), "src/node_modules".to_string()]
    );

    let top = core::list_dir_entries(repo.path(), "build").unwrap();
    let names: Vec<(&str, bool)> = top
        .entries
        .iter()
        .map(|e| (e.name.as_str(), e.is_dir))
        .collect();
    assert_eq!(names, vec![("deep", true), ("out.bin", false)]);
    assert!(!top.truncated);

    assert!(core::list_dir_entries(repo.path(), "../outside").is_err());
    assert!(core::list_dir_entries(repo.path(), "/etc").is_err());
}

struct TempDir {
    dir: PathBuf,
}

impl TempDir {
    fn new() -> Self {
        static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "gitmoire-tree-{}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        Self { dir }
    }

    fn dir(&self, rel: &str) -> PathBuf {
        let full = self.dir.join(rel);
        std::fs::create_dir_all(&full).unwrap();
        full
    }

    fn repo(&self, rel: &str) -> PathBuf {
        let full = self.dir(rel);
        let path = full.to_str().unwrap();
        core::init(path).unwrap();
        core::set_config(Some(path), "user.name", "Test User", false).unwrap();
        core::set_config(Some(path), "user.email", "test@gitmoire.dev", false).unwrap();
        full
    }

    fn canonical(&self) -> PathBuf {
        std::fs::canonicalize(&self.dir).unwrap()
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[test]
fn projects_scan_finds_nested_repos() {
    let tree = TempDir::new();
    let base = tree.dir("store");
    tree.repo("alpha");
    tree.repo("nested/beta");
    let root = tree.canonical();
    let root_path = root.to_str().unwrap();

    let state = core::projects_add_directory(&base, root_path).unwrap();
    let id = state.directories[0].id.clone();
    tree.repo("gamma");

    let repos = core::projects_scan(&base).unwrap();
    let paths: Vec<&str> = repos.iter().map(|repo| repo.path.as_str()).collect();
    for name in ["alpha", "nested/beta", "gamma"] {
        let expected = root.join(name).to_string_lossy().to_string();
        assert!(paths.contains(&expected.as_str()), "missing {expected}");
    }
    assert!(repos.iter().all(|repo| repo.directory_id == id));
    assert!(repos.iter().all(|repo| repo.directory_path == root_path));
    assert!(repos.iter().all(|repo| !repo.name.is_empty()));
}

#[test]
fn projects_scan_skips_dot_directories() {
    let tree = TempDir::new();
    tree.repo("visible");
    tree.repo(".hidden/secret");
    let root = tree.canonical();
    let root_path = root.to_str().unwrap();

    let repos = core::find_git_repos(root_path, "id", root_path).unwrap();
    let paths: Vec<&str> = repos.iter().map(|repo| repo.path.as_str()).collect();
    assert!(paths.iter().any(|path| path.ends_with("visible")));
    assert!(!paths.iter().any(|path| path.contains(".hidden")));
    assert!(!paths.iter().any(|path| path.ends_with("secret")));
}

#[test]
fn projects_scan_prunes_descent_inside_found_repo() {
    let tree = TempDir::new();
    tree.repo("outer");
    tree.repo("outer/inner");
    let root = tree.canonical();
    let root_path = root.to_str().unwrap();

    let repos = core::find_git_repos(root_path, "id", root_path).unwrap();
    let paths: Vec<&str> = repos.iter().map(|repo| repo.path.as_str()).collect();
    assert_eq!(paths.len(), 1);
    assert!(paths[0].ends_with("outer"));
    assert!(!paths.iter().any(|path| path.ends_with("inner")));
}

#[test]
fn projects_directory_add_remove_round_trip() {
    let tree = TempDir::new();
    let base = tree.dir("store");
    let projects = tree.dir("projects");
    let projects_path = projects.to_str().unwrap();
    let expected = std::fs::canonicalize(&projects).unwrap();
    let expected_id = expected.to_str().unwrap();

    let state = core::projects_add_directory(&base, projects_path).unwrap();
    assert_eq!(state.directories.len(), 1);
    assert_eq!(state.directories[0].id, expected_id);
    assert_eq!(state.directories[0].path, expected_id);
    assert_eq!(
        state.directories[0].name,
        expected.file_name().unwrap().to_string_lossy()
    );

    let again = core::projects_add_directory(&base, projects_path).unwrap();
    assert_eq!(again.directories.len(), 1);

    let missing = base.join("does-not-exist");
    assert!(core::projects_add_directory(&base, missing.to_str().unwrap()).is_err());

    let file = projects.join("readme.txt");
    std::fs::write(&file, "hi").unwrap();
    assert!(core::projects_add_directory(&base, file.to_str().unwrap()).is_err());

    let emptied = core::projects_remove_directory(&base, expected_id).unwrap();
    assert!(emptied.directories.is_empty());
    assert!(core::projects_list(&base).unwrap().directories.is_empty());
}

#[test]
fn projects_logo_set_clear_round_trip() {
    let tree = TempDir::new();
    let base = tree.dir("store");
    let alpha = tree.dir("alpha").to_string_lossy().to_string();
    let beta = tree.dir("beta").to_string_lossy().to_string();

    let one = core::projects_set_logo(
        &base,
        &alpha,
        "data:image/png;base64,AAA",
        "file",
        "/tmp/a.png",
    )
    .unwrap();
    assert_eq!(one.logos.len(), 1);
    assert_eq!(one.logos[0].repo_path, alpha);
    assert_eq!(one.logos[0].source, "file");
    assert_eq!(one.logos[0].source_path, "/tmp/a.png");

    let replaced = core::projects_set_logo(
        &base,
        &alpha,
        "data:image/png;base64,BBB",
        "repo",
        "logo.png",
    )
    .unwrap();
    assert_eq!(replaced.logos.len(), 1);
    assert_eq!(replaced.logos[0].data_url, "data:image/png;base64,BBB");
    assert_eq!(replaced.logos[0].source, "repo");
    assert_eq!(replaced.logos[0].source_path, "logo.png");

    let two = core::projects_set_logo(
        &base,
        &beta,
        "data:image/png;base64,CCC",
        "file",
        "/tmp/b.png",
    )
    .unwrap();
    assert_eq!(two.logos.len(), 2);

    let cleared = core::projects_clear_logo(&base, &alpha).unwrap();
    assert_eq!(cleared.logos.len(), 1);
    assert_eq!(cleared.logos[0].repo_path, beta);
    assert_eq!(core::projects_list(&base).unwrap().logos.len(), 1);
}

#[test]
fn repo_images_finds_images_and_excludes_text() {
    let repo = TempRepo::new();
    repo.write("logo.png", "png-bytes");
    repo.write("art/icon.svg", "<svg></svg>");
    repo.write("notes.txt", "hello");
    repo.write("src/main.rs", "fn main() {}\n");

    let images = core::repo_images(repo.path()).unwrap();
    assert_eq!(
        images,
        vec!["art/icon.svg".to_string(), "logo.png".to_string()]
    );
}

#[test]
fn image_data_url_returns_data_url_for_in_repo_png() {
    let repo = TempRepo::new();
    repo.write("logo.png", "hello");

    let in_repo = core::image_data_url("logo.png", Some(repo.path())).unwrap();
    assert_eq!(in_repo, "data:image/png;base64,aGVsbG8=");

    let absolute = core::image_data_url(repo.dir.join("logo.png").to_str().unwrap(), None).unwrap();
    assert_eq!(absolute, in_repo);
}

#[test]
fn image_data_url_rejects_non_images_and_oversized_files() {
    let tree = TempDir::new();
    let clip = tree.dir("clip");

    let text = clip.join("notes.txt");
    std::fs::write(&text, "hello").unwrap();
    let err = core::image_data_url(text.to_str().unwrap(), None).unwrap_err();
    assert!(err.to_string().contains("unsupported image type"));

    let huge = clip.join("huge.png");
    std::fs::write(&huge, vec![0u8; 2 * 1024 * 1024 + 1]).unwrap();
    let err = core::image_data_url(huge.to_str().unwrap(), None).unwrap_err();
    assert!(err.to_string().contains("2 MB"));
}

#[test]
fn image_data_url_rejects_repo_relative_traversal() {
    let tree = TempDir::new();
    let repo = tree.repo("alpha");
    let outside = tree.dir("outside");
    let secret = outside.join("secret.png");
    std::fs::write(&secret, "top secret").unwrap();

    let err =
        core::image_data_url("../outside/secret.png", Some(repo.to_str().unwrap())).unwrap_err();
    assert!(err.to_string().contains("outside the repository"));
    assert!(!err.to_string().contains("top secret"));
}

#[test]
fn image_data_url_rejects_absolute_path_outside_repo() {
    let tree = TempDir::new();
    let repo = tree.repo("alpha");
    let outside = tree.dir("outside");
    let secret = outside.join("secret.png");
    std::fs::write(&secret, "top secret").unwrap();

    let err =
        core::image_data_url(secret.to_str().unwrap(), Some(repo.to_str().unwrap())).unwrap_err();
    assert!(err.to_string().contains("outside the repository"));
    assert!(!err.to_string().contains("top secret"));
}

#[cfg(unix)]
#[test]
fn image_data_url_rejects_symlink_escaping_the_repo() {
    let tree = TempDir::new();
    let repo = tree.repo("alpha");
    let outside = tree.dir("outside");
    let secret = outside.join("secret.png");
    std::fs::write(&secret, "top secret").unwrap();
    std::os::unix::fs::symlink(&secret, repo.join("link.png")).unwrap();

    let err = core::image_data_url("link.png", Some(repo.to_str().unwrap())).unwrap_err();
    assert!(err.to_string().contains("outside the repository"));
    assert!(!err.to_string().contains("top secret"));
}

#[test]
fn projects_set_logo_rejects_non_image_and_oversized_payloads() {
    let tree = TempDir::new();
    let base = tree.dir("store");
    let repo = tree.dir("alpha").to_string_lossy().to_string();

    let stored = core::projects_set_logo(
        &base,
        &repo,
        "data:image/png;base64,AAAA",
        "file",
        "/tmp/a.png",
    )
    .unwrap();
    assert_eq!(stored.logos.len(), 1);

    let Err(non_image) =
        core::projects_set_logo(&base, &repo, "not-an-image", "file", "/tmp/a.txt")
    else {
        panic!("a non-image payload must be rejected");
    };
    assert!(non_image.to_string().contains("data:image"));

    let oversized = format!("data:image/png;base64,{}", "A".repeat(4 * 1024 * 1024));
    let Err(too_big) = core::projects_set_logo(&base, &repo, &oversized, "file", "/tmp/big.png")
    else {
        panic!("an oversized payload must be rejected");
    };
    assert!(too_big.to_string().contains("2 MB"));

    let boundary = format!("data:image/png;base64,{}", "A".repeat(2_796_204));
    let Err(just_over) = core::projects_set_logo(&base, &repo, &boundary, "file", "/tmp/edge.png")
    else {
        panic!("a payload just over the cap must be rejected");
    };
    assert!(just_over.to_string().contains("2 MB"));

    let state = core::projects_list(&base).unwrap();
    assert_eq!(state.logos.len(), 1);
    assert_eq!(state.logos[0].data_url, "data:image/png;base64,AAAA");
}

#[test]
fn atomic_workdir_units_splits_modified_files_by_hunk() {
    let repo = TempRepo::new();
    let base: String = (1..=40).map(|n| format!("line {n}\n")).collect();
    repo.write("a.txt", &base);
    repo.write("b.txt", "bee\n");
    commit_all(&repo, "chore: base");

    let mut changed = base.clone();
    changed = changed.replace("line 2\n", "line 2 changed\n");
    changed = changed.replace("line 35\n", "line 35 changed\n");
    repo.write("a.txt", &changed);
    repo.write("b.txt", "bee changed\n");

    let units = core::atomic_workdir_units(repo.path()).unwrap();
    let file_a = units.iter().find(|f| f.path == "a.txt").unwrap();
    assert_eq!(file_a.status, "modified");
    assert!(file_a.splittable);
    assert_eq!(file_a.units.len(), 2);
    assert_eq!(file_a.units[0].id, 0);
    assert_eq!(file_a.units[1].id, 1);
    assert!(file_a.units[0].preview.contains("line 2 changed"));

    let file_b = units.iter().find(|f| f.path == "b.txt").unwrap();
    assert!(file_b.splittable);
    assert_eq!(file_b.units.len(), 1);
}

#[test]
fn atomic_commit_batch_splits_hunks_across_commits() {
    let repo = TempRepo::new();
    let base: String = (1..=40).map(|n| format!("line {n}\n")).collect();
    repo.write("a.txt", &base);
    repo.write("b.txt", "bee\n");
    commit_all(&repo, "chore: base");

    let mut changed = base.clone();
    changed = changed.replace("line 2\n", "line 2 changed\n");
    changed = changed.replace("line 35\n", "line 35 changed\n");
    repo.write("a.txt", &changed);
    repo.write("b.txt", "bee changed\n");

    let created = core::atomic_commit_batch(
        repo.path(),
        vec![
            core::BatchCommit {
                message: "fix(a): tweak the second line".into(),
                units: vec![core::UnitRef {
                    file: "a.txt".into(),
                    id: 0,
                }],
            },
            core::BatchCommit {
                message: "feat(a,b): tweak the rest".into(),
                units: vec![
                    core::UnitRef {
                        file: "a.txt".into(),
                        id: 1,
                    },
                    core::UnitRef {
                        file: "b.txt".into(),
                        id: 0,
                    },
                ],
            },
        ],
        false,
    )
    .unwrap();

    assert_eq!(created.len(), 2);
    assert_eq!(created[0].files, vec!["a.txt".to_string()]);
    assert_eq!(
        created[1].files,
        vec!["a.txt".to_string(), "b.txt".to_string()]
    );

    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 10,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert_eq!(page.commits.len(), 3);
    assert_eq!(page.commits[0].summary, "feat(a,b): tweak the rest");
    assert_eq!(page.commits[1].summary, "fix(a): tweak the second line");

    let status = core::status(repo.path()).unwrap();
    assert!(
        status.files.is_empty(),
        "working tree should be clean, got {:?}",
        status
            .files
            .iter()
            .map(|f| f.path.clone())
            .collect::<Vec<_>>()
    );
}

#[test]
fn atomic_commit_batch_stages_new_and_deleted_files_as_whole_units() {
    let repo = TempRepo::new();
    repo.write("keep.txt", "keep\n");
    repo.write("gone.txt", "gone\n");
    commit_all(&repo, "chore: base");

    std::fs::remove_file(std::path::Path::new(repo.path()).join("gone.txt")).unwrap();
    repo.write("fresh.txt", "fresh content\n");

    let units = core::atomic_workdir_units(repo.path()).unwrap();
    let gone = units.iter().find(|f| f.path == "gone.txt").unwrap();
    assert_eq!(gone.status, "deleted");
    assert!(!gone.splittable);
    assert_eq!(gone.units[0].kind, "whole");
    let fresh = units.iter().find(|f| f.path == "fresh.txt").unwrap();
    assert_eq!(fresh.status, "added");
    assert!(!fresh.splittable);
    assert!(fresh.units[0].preview.contains("fresh content"));

    let created = core::atomic_commit_batch(
        repo.path(),
        vec![core::BatchCommit {
            message: "chore: swap gone for fresh".into(),
            units: vec![
                core::UnitRef {
                    file: "gone.txt".into(),
                    id: 0,
                },
                core::UnitRef {
                    file: "fresh.txt".into(),
                    id: 0,
                },
            ],
        }],
        false,
    )
    .unwrap();
    assert_eq!(created.len(), 1);

    let head_files = core::commit_files(repo.path(), &created[0].oid).unwrap();
    assert_eq!(head_files.len(), 2);
    assert!(head_files
        .iter()
        .any(|f| f.path == "fresh.txt" && f.status == "new"));
    assert!(head_files.iter().any(|f| f.status == "deleted"));

    let status = core::status(repo.path()).unwrap();
    assert!(status.files.is_empty());
}

#[test]
fn atomic_commit_batch_stages_hunks_assigned_out_of_order() {
    let repo = TempRepo::new();
    let base: String = (1..=40).map(|n| format!("line {n}\n")).collect();
    repo.write("a.txt", &base);
    commit_all(&repo, "chore: base");

    let mut changed = base.clone();
    changed = changed.replace("line 2\n", "line 2 changed\n");
    changed = changed.replace("line 35\n", "line 35 changed\n");
    repo.write("a.txt", &changed);

    let created = core::atomic_commit_batch(
        repo.path(),
        vec![
            core::BatchCommit {
                message: "fix(a): the later hunk first".into(),
                units: vec![core::UnitRef {
                    file: "a.txt".into(),
                    id: 1,
                }],
            },
            core::BatchCommit {
                message: "fix(a): then the earlier hunk".into(),
                units: vec![core::UnitRef {
                    file: "a.txt".into(),
                    id: 0,
                }],
            },
        ],
        false,
    )
    .unwrap();
    assert_eq!(created.len(), 2);

    let status = core::status(repo.path()).unwrap();
    assert!(status.files.is_empty());
}

#[test]
fn atomic_commit_batch_rejects_a_unit_used_twice() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    commit_all(&repo, "chore: base");
    repo.write("a.txt", "two\n");

    let err = core::atomic_commit_batch(
        repo.path(),
        vec![
            core::BatchCommit {
                message: "fix: first".into(),
                units: vec![core::UnitRef {
                    file: "a.txt".into(),
                    id: 0,
                }],
            },
            core::BatchCommit {
                message: "fix: again".into(),
                units: vec![core::UnitRef {
                    file: "a.txt".into(),
                    id: 0,
                }],
            },
        ],
        false,
    )
    .unwrap_err();
    assert!(err.to_string().contains("more than one commit"));
}

#[test]
fn atomic_commit_batch_rejects_unknown_units_without_committing() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    commit_all(&repo, "chore: base");
    repo.write("a.txt", "two\n");

    let err = core::atomic_commit_batch(
        repo.path(),
        vec![core::BatchCommit {
            message: "fix: nope".into(),
            units: vec![core::UnitRef {
                file: "a.txt".into(),
                id: 7,
            }],
        }],
        false,
    )
    .unwrap_err();
    assert!(err.to_string().contains("unknown change"));

    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 10,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert_eq!(page.commits.len(), 1);
}

#[test]
fn reflog_lists_and_recovers_after_reset_hard() {
    let repo = TempRepo::new();
    repo.write("a.txt", "v1\n");
    let first = commit_all(&repo, "feat: first");
    repo.write("a.txt", "v2\n");
    let second = commit_all(&repo, "feat: second");

    let entries = core::reflog_list(repo.path(), None, 50, 0).unwrap();
    assert!(entries.len() >= 2);
    assert!(entries.iter().any(|e| e.new_oid == second));
    assert!(entries.iter().all(|e| !e.message.is_empty()));
    let head_entry = entries.iter().find(|e| e.new_oid == second).unwrap();
    assert!(head_entry.reachable);

    core::reset(repo.path(), &first, "hard").unwrap();
    assert_eq!(repo.read("a.txt"), "v1\n");

    let after = core::reflog_list(repo.path(), None, 50, 0).unwrap();
    let lost = after.iter().find(|e| e.new_oid == second).unwrap();
    assert!(!lost.reachable);

    let restored = core::reflog_restore(repo.path(), &second, "branch", None).unwrap();
    let expected_branch = format!("recovered/{}", &second[..7]);
    assert_eq!(restored.branch.as_deref(), Some(expected_branch.as_str()));
    let branches = core::branches(repo.path()).unwrap();
    assert!(branches
        .iter()
        .any(|b| b.name == expected_branch && b.target_oid == second));

    let reset_back = core::reflog_restore(repo.path(), &second, "reset-hard", None).unwrap();
    assert_eq!(reset_back.branch, None);
    assert_eq!(repo.read("a.txt"), "v2\n");

    let page = core::reflog_list(repo.path(), Some("HEAD"), 1, 0).unwrap();
    assert_eq!(page.len(), 1);
    let skipped = core::reflog_list(repo.path(), None, 50, 10_000).unwrap();
    assert!(skipped.is_empty());

    assert!(core::reflog_restore(repo.path(), &second, "teleport", None).is_err());
}

#[test]
fn time_machine_previews_rebased_away_commit_and_restores_both_directions() {
    let repo = TempRepo::new();
    repo.write("base", "base\n");
    commit_all(&repo, "base");
    let branch = core::repo_info(repo.path()).unwrap().head_branch.unwrap();
    git_cli(&repo, &["checkout", "-b", "topic"]);
    repo.write("topic", "topic\n");
    let original = commit_all(&repo, "topic");
    git_cli(&repo, &["checkout", &branch]);
    repo.write("new-base", "new base\n");
    commit_all(&repo, "new base");
    git_cli(&repo, &["checkout", "topic"]);
    git_cli(&repo, &["rebase", &branch]);
    let rewritten = core::repo_info(repo.path()).unwrap().head_oid.unwrap();
    let preview = core::reflog_preview(repo.path(), &rewritten, &original).unwrap();
    assert_eq!(preview.commits[0].oid, original);
    assert_eq!((preview.gained, preview.lost), (Some(1), Some(2)));
    assert!(preview.diffs.iter().any(|diff| diff.path == "new-base"));
    assert_eq!(repo.read("new-base"), "new base\n");
    assert!(core::reflog_list(repo.path(), None, 50, 0)
        .unwrap()
        .iter()
        .any(|e| e.new_oid == original));
    core::reflog_restore(repo.path(), &original, "reset-hard", None).unwrap();
    assert!(!repo.dir.join("new-base").exists());
    core::reflog_restore(repo.path(), &rewritten, "reset-hard", None).unwrap();
    assert_eq!(repo.read("new-base"), "new base\n");
}

#[test]
fn time_machine_previews_and_restores_discarded_hunk_without_overwriting_new_edits() {
    let repo = TempRepo::new();
    repo.write("file", "original\n");
    commit_all(&repo, "base");
    repo.write("file", "discarded\n");
    core::discard_hunk(repo.path(), "file", 0).unwrap();
    assert_eq!(repo.read("file"), "original\n");
    let snapshots = core::discard_snapshots(repo.path()).unwrap();
    assert_eq!(snapshots.len(), 1);
    let snapshot = &snapshots[0];
    let preview = core::discard_snapshot_preview(repo.path(), &snapshot.id).unwrap();
    assert_eq!(preview[0].path, "file");
    assert_eq!(preview[0].additions, 1);
    assert!(core::status(repo.path()).unwrap().files.is_empty());
    repo.write("file", "new edits\n");
    assert!(core::discard_snapshot_restore(repo.path(), &snapshot.id).is_err());
    assert_eq!(repo.read("file"), "new edits\n");
    repo.write("file", "original\n");
    core::discard_snapshot_restore(repo.path(), &snapshot.id).unwrap();
    assert_eq!(repo.read("file"), "discarded\n");
    let inverse = &core::discard_snapshots(repo.path()).unwrap()[0];
    assert!(inverse.is_restore);
    core::discard_snapshot_restore(repo.path(), &inverse.id).unwrap();
    assert_eq!(repo.read("file"), "original\n");
}

#[test]
fn time_machine_restores_untracked_and_staged_contents() {
    let repo = TempRepo::new();
    repo.write("tracked", "base\n");
    commit_all(&repo, "base");
    repo.write("tracked", "staged\n");
    core::stage_file(repo.path(), "tracked").unwrap();
    repo.write("tracked", "unstaged\n");
    core::discard_staged_file(repo.path(), "tracked").unwrap();
    let snapshots = core::discard_snapshots(repo.path()).unwrap();
    core::discard_snapshot_restore(repo.path(), &snapshots[0].id).unwrap();
    assert_eq!(repo.read("tracked"), "unstaged\n");
    assert_eq!(git_out(repo.path(), &["show", ":tracked"]), "staged");

    repo.write("nested/untracked", "untracked\n");
    core::discard_all(repo.path()).unwrap();
    assert!(!repo.dir.join("nested/untracked").exists());
    let snapshots = core::discard_snapshots(repo.path()).unwrap();
    core::discard_snapshot_restore(repo.path(), &snapshots[0].id).unwrap();
    assert_eq!(repo.read("nested/untracked"), "untracked\n");
    assert_eq!(repo.read("tracked"), "unstaged\n");
}

#[cfg(target_os = "linux")]
#[test]
fn time_machine_discard_all_preserves_changes_at_non_utf8_paths() {
    use std::os::unix::ffi::OsStrExt;

    let repo = TempRepo::new();
    let name = std::ffi::OsStr::from_bytes(b"non-utf8-\xff");
    let file = repo.dir.join(name);
    std::fs::write(&file, b"base\n").unwrap();
    commit_all(&repo, "base");
    std::fs::write(&file, b"keep me\n").unwrap();

    let error = core::discard_all(repo.path()).unwrap_err();
    assert!(error.to_string().contains("not UTF-8"), "{error}");
    assert_eq!(std::fs::read(&file).unwrap(), b"keep me\n");
    assert!(core::discard_snapshots(repo.path()).unwrap().is_empty());
}

#[test]
fn time_machine_discard_all_refuses_file_directory_replacements_before_mutating() {
    let repo = TempRepo::new();
    repo.write("node", "tracked file\n");
    repo.write("other", "base\n");
    commit_all(&repo, "base");
    std::fs::remove_file(repo.dir.join("node")).unwrap();
    repo.write("node/child", "new file\n");
    repo.write("other", "keep this too\n");

    let error = core::discard_all(repo.path()).unwrap_err();
    assert!(error.to_string().contains("replaces a file"), "{error}");
    assert_eq!(repo.read("node/child"), "new file\n");
    assert_eq!(repo.read("other"), "keep this too\n");
    assert!(core::discard_snapshots(repo.path()).unwrap().is_empty());
}

#[test]
fn time_machine_preserves_large_worktree_files_without_git_filters() {
    let repo = TempRepo::new();
    repo.write(".gitattributes", "asset.bin text eol=lf\n");
    commit_all(&repo, "base");
    let data = b"asset bytes\r\n".repeat(700_000);
    let path = repo.dir.join("asset.bin");
    std::fs::write(&path, &data).unwrap();

    assert!(core::discard_file(repo.path(), "asset.bin").unwrap());
    let snapshots = core::discard_snapshots(repo.path()).unwrap();
    core::discard_snapshot_restore(repo.path(), &snapshots[0].id).unwrap();
    assert_eq!(std::fs::read(&path).unwrap(), data);
    let inverse = &core::discard_snapshots(repo.path()).unwrap()[0];
    core::discard_snapshot_restore(repo.path(), &inverse.id).unwrap();
    assert!(!path.exists());
}

#[test]
fn bisect_converges_skips_and_resets() {
    let repo = TempRepo::new();
    let mut oids = Vec::new();
    for i in 0..8 {
        repo.write("n.txt", &format!("v{i}\n"));
        oids.push(commit_all(&repo, &format!("feat: change {i}")));
    }
    let bad = oids.last().unwrap().clone();
    let good = oids.first().unwrap().clone();

    let idle = core::bisect_state(repo.path()).unwrap();
    assert!(!idle.active);

    repo.write("n.txt", "dirty\n");
    let blocked = core::bisect_start(repo.path(), &bad, &good);
    assert!(blocked.is_err());
    assert!(blocked.unwrap_err().to_string().contains("uncommitted"));
    repo.write("n.txt", "v7\n");

    let started = core::bisect_start(repo.path(), &bad, &good).unwrap();
    assert!(started.active);
    assert_eq!(started.bad_oid.as_deref(), Some(bad.as_str()));
    assert!(started.good_oids.iter().any(|o| o == &good));
    assert!(started.current_oid.is_some());
    assert_ne!(started.current_oid.as_deref(), Some(bad.as_str()));

    let skipped = core::bisect_mark(repo.path(), "skip", None).unwrap();
    assert!(skipped.active);
    assert!(skipped.steps_done >= started.steps_done);

    let mut converged = skipped;
    for _ in 0..12 {
        if converged.result_oid.is_some() {
            break;
        }
        converged = core::bisect_mark(repo.path(), "good", None).unwrap();
    }
    assert!(converged.active);
    assert_eq!(converged.result_oid.as_deref(), Some(bad.as_str()));

    assert!(core::bisect_mark(repo.path(), "maybe", None).is_err());

    let reset = core::bisect_reset(repo.path()).unwrap();
    assert!(!reset.active);
    assert_eq!(reset.result_oid, None);
    let page = core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 1,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap();
    assert_eq!(page.commits[0].oid, bad);
    assert!(core::bisect_start(repo.path(), "", &good).is_err());
}

#[test]
fn bulk_stage_files_stages_hundreds_and_expands_directories() {
    let repo = TempRepo::new();
    for i in 0..300 {
        repo.write(&format!("f{i:03}.txt"), "bulk\n");
    }
    repo.write("sub/nested.txt", "nested\n");
    let mut batch: Vec<String> = (0..300).map(|i| format!("f{i:03}.txt")).collect();
    batch.push("sub".to_string());
    batch.push("ghost.txt".to_string());
    let leftovers = core::stage_files(repo.path(), &batch).unwrap();
    assert!(leftovers.is_empty(), "unexpected leftovers: {leftovers:?}");
    let status = core::status(repo.path()).unwrap();
    assert_eq!(status.files.len(), 301);
    assert!(status.files.iter().all(|f| f.staged.is_some()));
}

#[test]
fn bulk_unstage_files_expands_directories() {
    let repo = TempRepo::new();
    repo.write("top.txt", "top\n");
    repo.write("sub/a.txt", "a\n");
    repo.write("sub/b.txt", "b\n");
    commit_all(&repo, "init");
    repo.write("top.txt", "top2\n");
    repo.write("sub/a.txt", "a2\n");
    repo.write("sub/b.txt", "b2\n");
    core::stage_all(repo.path()).unwrap();
    let leftovers = core::unstage_files(repo.path(), &["sub".to_string()]).unwrap();
    assert!(leftovers.is_empty(), "unexpected leftovers: {leftovers:?}");
    let status = core::status(repo.path()).unwrap();
    let staged: Vec<&str> = status
        .files
        .iter()
        .filter(|f| f.staged.is_some())
        .map(|f| f.path.as_str())
        .collect();
    assert_eq!(staged, vec!["top.txt"]);
}

#[test]
fn bulk_discard_files_handles_mixed_changes_and_prunes_empty_dirs() {
    let repo = TempRepo::new();
    repo.write("mod.txt", "v1\n");
    repo.write("dir/a.txt", "a\n");
    commit_all(&repo, "init");
    repo.write("mod.txt", "v2\n");
    repo.write("dir/a.txt", "a2\n");
    repo.write("new.txt", "new\n");
    repo.write("dir/c.txt", "c\n");
    repo.write("gone/x.txt", "x\n");
    repo.write("gone/y.txt", "y\n");
    let leftovers = core::discard_files(
        repo.path(),
        &[
            "mod.txt".to_string(),
            "new.txt".to_string(),
            "dir".to_string(),
            "gone".to_string(),
        ],
    )
    .unwrap();
    assert!(leftovers.is_empty(), "unexpected leftovers: {leftovers:?}");
    assert_eq!(repo.read("mod.txt"), "v1\n");
    assert_eq!(repo.read("dir/a.txt"), "a\n");
    assert!(!repo.dir.join("new.txt").exists());
    assert!(!repo.dir.join("dir/c.txt").exists());
    assert!(!repo.dir.join("gone").exists());
    assert!(repo.dir.join("dir").exists());
    let status = core::status(repo.path()).unwrap();
    assert!(status.files.is_empty());
}

#[test]
fn bulk_discard_staged_files_restores_head() {
    let repo = TempRepo::new();
    repo.write("mod.txt", "v1\n");
    commit_all(&repo, "init");
    repo.write("mod.txt", "v2\n");
    repo.write("added.txt", "added\n");
    core::stage_all(repo.path()).unwrap();
    let leftovers = core::discard_staged_files(
        repo.path(),
        &["mod.txt".to_string(), "added.txt".to_string()],
    )
    .unwrap();
    assert!(leftovers.is_empty(), "unexpected leftovers: {leftovers:?}");
    assert_eq!(repo.read("mod.txt"), "v1\n");
    assert!(!repo.dir.join("added.txt").exists());
    let status = core::status(repo.path()).unwrap();
    assert!(status.files.is_empty());
}

fn history_query(skip: usize, limit: usize) -> core::HistoryQuery {
    core::HistoryQuery {
        skip,
        limit,
        search: None,
        author: None,
        branch: None,
    }
}

fn git_cli(repo: &TempRepo, args: &[&str]) {
    let status = Command::new("git")
        .args(args)
        .current_dir(&repo.dir)
        .status()
        .expect("git CLI available");
    assert!(status.success());
}

#[test]
fn history_cache_reflects_new_commits_and_ref_changes() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    let first = commit_all(&repo, "first");

    let before = core::history(repo.path(), history_query(0, 10)).unwrap();
    assert_eq!(before.commits.len(), 1);
    assert_eq!(
        core::history_position(repo.path(), &first)
            .unwrap()
            .unwrap()
            .index,
        0
    );

    repo.write("a.txt", "two\n");
    let second = commit_all(&repo, "second");

    let after = core::history(repo.path(), history_query(0, 10)).unwrap();
    let summaries: Vec<_> = after.commits.iter().map(|c| c.summary.as_str()).collect();
    assert_eq!(summaries, vec!["second", "first"]);
    assert_eq!(
        core::history_position(repo.path(), &first)
            .unwrap()
            .unwrap()
            .index,
        1
    );
    assert_eq!(
        core::history_position(repo.path(), &second)
            .unwrap()
            .unwrap()
            .index,
        0
    );

    let found = core::history_search(
        repo.path(),
        core::HistorySearchQuery {
            search: "second".to_string(),
            author: None,
            branch: None,
        
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(found.matches.len(), 1);
    assert_eq!(found.matches[0].oid, second);

    core::branch_create(repo.path(), "topic", Some(first.as_str()), false).unwrap();
    let topic = core::history(
        repo.path(),
        core::HistoryQuery {
            branch: Some("topic".to_string()),
            ..history_query(0, 10)
        },
    )
    .unwrap();
    assert_eq!(topic.commits.len(), 1);
    assert_eq!(topic.commits[0].oid, first);
}

#[test]
fn history_cache_tracks_stash_drops() {
    let repo = TempRepo::new();
    repo.write("a.txt", "a\n");
    commit_all(&repo, "base");
    repo.write("a.txt", "one\n");
    core::stash_create(repo.path(), Some("first stash"), false, &[], false).unwrap();
    repo.write("a.txt", "two\n");
    core::stash_create(repo.path(), Some("second stash"), false, &[], false).unwrap();

    let both = core::history(repo.path(), history_query(0, 20)).unwrap();
    assert_eq!(both.commits.len(), 3);

    git_cli(&repo, &["stash", "drop", "stash@{1}"]);

    let one = core::history(repo.path(), history_query(0, 20)).unwrap();
    assert_eq!(one.commits.len(), 2);
}

#[test]
fn file_history_paging_matches_one_large_page_and_follows_new_commits() {
    let repo = TempRepo::new();
    for i in 0..7 {
        repo.write("a.txt", &format!("a{i}\n"));
        commit_all(&repo, &format!("touch a {i}"));
        repo.write("b.txt", &format!("b{i}\n"));
        commit_all(&repo, &format!("touch b {i}"));
    }

    let whole = core::file_history(repo.path(), "a.txt", 100, 0).unwrap();
    assert_eq!(whole.commits.len(), 7);
    assert!(!whole.has_more);

    let mut paged = Vec::new();
    let mut skip = 0;
    loop {
        let page = core::file_history(repo.path(), "a.txt", 3, skip).unwrap();
        skip += page.commits.len();
        paged.extend(page.commits.iter().map(|c| c.oid.clone()));
        if !page.has_more {
            break;
        }
    }
    let expected: Vec<_> = whole.commits.iter().map(|c| c.oid.clone()).collect();
    assert_eq!(paged, expected);

    repo.write("a.txt", "newest\n");
    let newest = commit_all(&repo, "touch a newest");
    let refreshed = core::file_history(repo.path(), "a.txt", 3, 0).unwrap();
    assert_eq!(refreshed.commits[0].oid, newest);
    assert!(refreshed.has_more);
}

#[test]
fn on_remote_handles_many_remote_branches_and_partially_published_branches() {
    let local = TempRepo::new();
    local.write("a.txt", "base\n");
    let base = commit_all(&local, "base");
    let origin = bare_origin(&local);
    core::push(local.path(), "origin", None, false, false, true, false).unwrap();

    for i in 0..5 {
        core::branch_create(
            local.path(),
            &format!("side-{i}"),
            Some(base.as_str()),
            true,
        )
        .unwrap();
        local.write(&format!("s{i}.txt"), "x\n");
        commit_all(&local, &format!("side {i} published"));
        core::push(
            local.path(),
            "origin",
            Some(&format!("side-{i}")),
            false,
            false,
            true,
            false,
        )
        .unwrap();
        local.write(&format!("t{i}.txt"), "y\n");
        commit_all(&local, &format!("side {i} unpushed"));
    }
    core::fetch(local.path(), "origin", false, false).unwrap();

    let page = core::history(local.path(), history_query(0, 100)).unwrap();
    for commit in &page.commits {
        let expected = !commit.summary.ends_with("unpushed");
        assert_eq!(
            commit.on_remote, expected,
            "{} on_remote mismatch",
            commit.summary
        );
    }

    let _ = std::fs::remove_dir_all(&origin);
}

#[test]
fn ignore_append_dedupes_and_untrack_keeps_the_file() {
    let repo = TempRepo::new();
    repo.write("keep.txt", "k\n");
    repo.write("build/out.bin", "b\n");
    commit_all(&repo, "init");

    assert!(core::ignore_append(repo.path(), "/build/").unwrap());
    assert!(!core::ignore_append(repo.path(), "/build/").unwrap());
    assert_eq!(repo.read(".gitignore"), "/build/\n");

    let tracked = core::ignore_tracked(
        repo.path(),
        &[
            "build/".to_string(),
            "keep.txt".to_string(),
            "nope.txt".to_string(),
        ],
    )
    .unwrap();
    assert_eq!(tracked, vec!["build/".to_string(), "keep.txt".to_string()]);

    let removed = core::ignore_untrack(repo.path(), &["build/".to_string()]).unwrap();
    assert_eq!(removed, 1);
    assert_eq!(repo.read("build/out.bin"), "b\n");
    let status = core::status(repo.path()).unwrap();
    let entry = status
        .files
        .iter()
        .find(|f| f.path == "build/out.bin")
        .unwrap();
    assert_eq!(entry.staged.as_deref(), Some("deleted"));
    assert!(entry.unstaged.is_none());
}

#[test]
fn ignore_append_adds_a_newline_before_the_pattern() {
    let repo = TempRepo::new();
    repo.write(".gitignore", "dist");
    assert!(core::ignore_append(repo.path(), "*.log").unwrap());
    assert_eq!(repo.read(".gitignore"), "dist\n*.log\n");
    assert!(core::ignore_append(repo.path(), "a\nb").is_err());
}

#[test]
fn patch_round_trip_applies_a_formatted_commit() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    let first = commit_all(&repo, "first");
    repo.write("a.txt", "one\ntwo\n");
    repo.write("b.txt", "bee\n");
    let second = commit_all(&repo, "second");

    let patch = core::patch_format(repo.path(), std::slice::from_ref(&second)).unwrap();
    assert!(patch.contains("Subject: [PATCH] second"));

    core::reset(repo.path(), &first, "hard").unwrap();
    assert_eq!(repo.read("a.txt"), "one\n");

    let summary = core::patch_inspect(repo.path(), &patch).unwrap();
    assert_eq!(summary.files.len(), 2);
    assert_eq!(summary.additions, 2);
    assert_eq!(summary.deletions, 0);

    core::patch_apply(repo.path(), &patch).unwrap();
    assert_eq!(repo.read("a.txt"), "one\ntwo\n");
    assert_eq!(repo.read("b.txt"), "bee\n");
    let status = core::status(repo.path()).unwrap();
    assert!(status.files.iter().all(|f| f.staged.is_some()));
}

#[test]
fn patch_rejects_empty_and_non_patch_input() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    commit_all(&repo, "first");
    assert!(core::patch_inspect(repo.path(), "   ").is_err());
    assert!(core::patch_inspect(repo.path(), "just some text\n").is_err());
    assert!(core::patch_format(repo.path(), &["not-an-oid".to_string()]).is_err());
    assert!(core::patch_format(repo.path(), &[]).is_err());
}

#[test]
fn compare_refs_reports_ahead_behind_and_merge_base_files() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    let default = core::branches(repo.path())
        .unwrap()
        .into_iter()
        .find(|b| b.is_head)
        .unwrap()
        .name;

    core::branch_create(repo.path(), "feature", None, true).unwrap();
    repo.write("feature.txt", "f1\n");
    commit_all(&repo, "feature one");
    repo.write("feature.txt", "f1\nf2\n");
    commit_all(&repo, "feature two");

    core::checkout_branch(repo.path(), &default).unwrap();
    repo.write("main.txt", "m\n");
    commit_all(&repo, "main one");

    let result = core::compare_refs(repo.path(), &default, "feature").unwrap();
    assert_eq!(result.ahead_count, 2);
    assert_eq!(result.behind_count, 1);
    assert_eq!(result.ahead[0].summary, "feature two");
    assert_eq!(result.behind[0].summary, "main one");
    assert!(result.merge_base.is_some());
    let files: Vec<&str> = result.files.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(files, vec!["feature.txt"]);
    assert_eq!(result.files[0].additions, 2);

    let diff = core::compare_file_diff(
        repo.path(),
        result.merge_base.as_ref().unwrap(),
        &result.head_oid,
        "feature.txt",
        None,
        3,
    )
    .unwrap();
    assert_eq!(diff.additions, 2);
    assert!(core::compare_refs(repo.path(), "nope", "feature").is_err());
}

fn head_oid_of(repo: &TempRepo) -> String {
    core::history(
        repo.path(),
        core::HistoryQuery {
            skip: 0,
            limit: 1,
            search: None,
            author: None,
            branch: None,
        },
    )
    .unwrap()
    .commits[0]
        .oid
        .clone()
}

#[test]
fn compare_refs_accepts_commit_ids_for_two_graph_commits() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    commit_all(&repo, "first");
    let older = head_oid_of(&repo);
    repo.write("a.txt", "one\ntwo\n");
    commit_all(&repo, "second");
    let newer = head_oid_of(&repo);

    let result = core::compare_refs(repo.path(), &older, &newer).unwrap();
    assert_eq!(result.base_oid, older);
    assert_eq!(result.head_oid, newer);
    assert_eq!(result.ahead_count, 1);
    assert_eq!(result.behind_count, 0);
    assert_eq!(result.files.len(), 1);
    assert!(core::compare_refs(repo.path(), "deadbeef00", &newer).is_err());
}

#[test]
fn hidden_refs_drop_their_exclusive_commits_from_the_graph() {
    let repo = TempRepo::new();
    repo.write("a.txt", "base\n");
    commit_all(&repo, "base");
    let default = core::branches(repo.path())
        .unwrap()
        .into_iter()
        .find(|b| b.is_head)
        .unwrap()
        .name;
    core::branch_create(repo.path(), "side", None, true).unwrap();
    repo.write("s.txt", "s\n");
    commit_all(&repo, "side only");
    core::checkout_branch(repo.path(), &default).unwrap();
    repo.write("m.txt", "m\n");
    commit_all(&repo, "main only");

    let query = || core::HistoryQuery {
        skip: 0,
        limit: 50,
        search: None,
        author: None,
        branch: None,
    };
    let summaries = |page: core::HistoryPage| -> Vec<String> {
        page.commits.into_iter().map(|c| c.summary).collect()
    };

    let all = summaries(core::history(repo.path(), query()).unwrap());
    assert!(all.contains(&"side only".to_string()));

    core::history_set_hidden(repo.path(), vec!["side".to_string()]).unwrap();
    let hidden = summaries(core::history(repo.path(), query()).unwrap());
    assert!(!hidden.contains(&"side only".to_string()));
    assert!(hidden.contains(&"main only".to_string()));
    assert!(hidden.contains(&"base".to_string()));

    core::history_set_hidden(repo.path(), vec![]).unwrap();
    let restored = summaries(core::history(repo.path(), query()).unwrap());
    assert!(restored.contains(&"side only".to_string()));
}

#[test]
fn pr_fetch_branch_creates_the_branch_without_moving_head() {
    let origin = TempRepo::new();
    origin.write("a.txt", "base\n");
    commit_all(&origin, "base");
    core::branch_create(origin.path(), "feature", None, true).unwrap();
    origin.write("pr.txt", "one\n");
    let first = commit_all(&origin, "pr work");
    set_pull_head(&origin, &first);

    let local = TempRepo::new();
    local.write("readme.md", "local\n");
    commit_all(&local, "local base");
    add_origin(&local, &origin);
    let before = core::repo_info(local.path()).unwrap().head_branch;

    core::fetch_remote_ref_branch(local.path(), "origin", "refs/pull/1/head", "pr/1", false)
        .unwrap();

    assert_eq!(core::repo_info(local.path()).unwrap().head_branch, before);
    assert!(!std::path::Path::new(local.path()).join("pr.txt").exists());
    let names: Vec<String> = core::branches(local.path())
        .unwrap()
        .into_iter()
        .map(|b| b.name)
        .collect();
    assert!(names.contains(&"pr/1".to_string()));

    origin.write("pr.txt", "two\n");
    let second = commit_all(&origin, "pr follow-up");
    set_pull_head(&origin, &second);
    core::fetch_remote_ref_branch(local.path(), "origin", "refs/pull/1/head", "pr/1", false)
        .unwrap();
    assert!(
        core::fetch_remote_ref_branch(local.path(), "origin", "pull/1/head", "pr/1", false)
            .is_err()
    );
}

#[test]
fn working_stat_combines_staged_unstaged_and_untracked() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\ntwo\nthree\n");
    repo.write("gone.txt", "x\ny\n");
    commit_all(&repo, "base");

    let empty = core::working_stat(repo.path()).unwrap();
    assert!(empty.files.is_empty());

    repo.write("a.txt", "one\nTWO\nthree\nfour\n");
    repo.write("new.txt", "1\n2\n3\n");
    std::fs::remove_file(repo.dir.join("gone.txt")).unwrap();
    Command::new("git")
        .args(["-C", repo.path(), "add", "a.txt"])
        .output()
        .unwrap();

    let stat = core::working_stat(repo.path()).unwrap();
    let by = |p: &str| stat.files.iter().find(|f| f.path == p).unwrap();
    assert_eq!((by("a.txt").additions, by("a.txt").deletions), (2, 1));
    assert!(by("a.txt").staged && !by("a.txt").unstaged);
    assert_eq!(by("new.txt").status, "new");
    assert_eq!(by("new.txt").additions, 3);
    assert!(by("new.txt").unstaged);
    assert_eq!(by("gone.txt").status, "deleted");
    assert_eq!(by("gone.txt").deletions, 2);
    assert_eq!(stat.additions, 5);
    assert_eq!(stat.deletions, 3);
}

#[test]
fn working_stat_reports_binary_files_without_line_counts() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    commit_all(&repo, "base");

    std::fs::write(
        repo.dir.join("blob.bin"),
        [0u8, 159, 146, 150, 0, 1, 2, 0, 255],
    )
    .unwrap();

    let stat = core::working_stat(repo.path()).unwrap();
    let blob = stat.files.iter().find(|f| f.path == "blob.bin").unwrap();
    assert!(blob.is_binary);
    assert_eq!((blob.additions, blob.deletions), (0, 0));
    assert_eq!((stat.additions, stat.deletions), (0, 0));
}

#[test]
fn working_stat_treats_oversized_files_as_binary() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    commit_all(&repo, "base");

    repo.write("big.txt", &"line\n".repeat(500_000));

    let stat = core::working_stat(repo.path()).unwrap();
    let big = stat.files.iter().find(|f| f.path == "big.txt").unwrap();
    assert!(big.is_binary);
    assert_eq!((big.additions, big.deletions), (0, 0));
}

#[test]
fn working_stat_detects_renames() {
    let repo = TempRepo::new();
    repo.write("old.txt", "alpha\nbeta\ngamma\ndelta\nepsilon\n");
    commit_all(&repo, "base");

    Command::new("git")
        .args(["-C", repo.path(), "mv", "old.txt", "renamed.txt"])
        .output()
        .unwrap();

    let stat = core::working_stat(repo.path()).unwrap();
    assert_eq!(stat.files.len(), 1);
    let file = &stat.files[0];
    assert_eq!(file.path, "renamed.txt");
    assert_eq!(file.status, "renamed");
    assert_eq!(file.old_path.as_deref(), Some("old.txt"));
    assert!(file.staged);
    assert_eq!((file.additions, file.deletions), (0, 0));
}

fn git_in(repo: &TempRepo, args: &[&str], envs: &[(&str, &str)]) {
    let mut cmd = Command::new("git");
    cmd.args(args).current_dir(repo.path());
    for (k, v) in envs {
        cmd.env(k, v);
    }
    let out = cmd.output().unwrap();
    assert!(
        out.status.success(),
        "git {:?} failed: {}",
        args,
        String::from_utf8_lossy(&out.stderr)
    );
}

fn subjects(repo: &TempRepo) -> Vec<String> {
    let out = Command::new("git")
        .args(["log", "--format=%s"])
        .current_dir(repo.path())
        .output()
        .unwrap();
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .map(|l| l.to_string())
        .collect()
}

fn rebase_stopped_on_edit(repo: &TempRepo) {
    repo.write("f.txt", "base\n");
    commit_all(repo, "base");
    repo.write("a.txt", "one\n");
    commit_all(repo, "first");
    repo.write("b.txt", "two\n");
    commit_all(repo, "second");
    repo.write("c.txt", "three\n");
    commit_all(repo, "third");
    git_in(
        repo,
        &["rebase", "-i", "HEAD~3"],
        &[("GIT_SEQUENCE_EDITOR", "sed -i.bak '2s/^pick/edit/'")],
    );
    assert_eq!(core::repo_info(repo.path()).unwrap().state, "rebase");
}

#[test]
fn rebase_continue_keeps_the_stopped_commit_on_an_edit_stop() {
    let repo = TempRepo::new();
    rebase_stopped_on_edit(&repo);

    let outcome = core::rebase_continue(repo.path()).unwrap();
    assert_eq!(outcome.status, "ok");
    assert_eq!(core::repo_info(repo.path()).unwrap().state, "clean");
    assert_eq!(subjects(&repo), vec!["third", "second", "first", "base"]);
    assert_eq!(repo.read("b.txt"), "two\n");
}

#[test]
fn rebase_continue_commits_staged_changes_left_at_an_edit_stop() {
    let repo = TempRepo::new();
    rebase_stopped_on_edit(&repo);

    repo.write("extra.txt", "extra\n");
    core::stage_all(repo.path()).unwrap();
    let outcome = core::rebase_continue(repo.path()).unwrap();
    assert_eq!(outcome.status, "ok");
    assert_eq!(core::repo_info(repo.path()).unwrap().state, "clean");
    let s = subjects(&repo);
    assert!(s.contains(&"third".to_string()));
    assert!(s.contains(&"second".to_string()));
    assert!(s.contains(&"first".to_string()));
    assert_eq!(repo.read("extra.txt"), "extra\n");
    assert_eq!(repo.read("c.txt"), "three\n");
}

#[test]
fn rebase_continue_keeps_an_amended_commit_at_an_edit_stop() {
    let repo = TempRepo::new();
    rebase_stopped_on_edit(&repo);

    repo.write("b.txt", "two amended\n");
    git_in(
        &repo,
        &["commit", "-a", "--amend", "-m", "second amended"],
        &[],
    );
    let outcome = core::rebase_continue(repo.path()).unwrap();
    assert_eq!(outcome.status, "ok");
    assert_eq!(core::repo_info(repo.path()).unwrap().state, "clean");
    assert_eq!(
        subjects(&repo),
        vec!["third", "second amended", "first", "base"]
    );
}

#[test]
fn rebase_continue_finishes_a_break_stop() {
    let repo = TempRepo::new();
    repo.write(
        "f.txt", "base
",
    );
    commit_all(&repo, "base");
    repo.write(
        "a.txt", "one
",
    );
    commit_all(&repo, "first");
    repo.write(
        "b.txt", "two
",
    );
    commit_all(&repo, "second");
    // BSD sed needs the insert text on the line after a trailing backslash;
    // GNU sed accepts that form too, unlike the one-line `2i break`.
    git_in(
        &repo,
        &["rebase", "-i", "HEAD~2"],
        &[("GIT_SEQUENCE_EDITOR", "sed -i.bak '2i\\\nbreak'")],
    );
    assert_eq!(core::repo_info(repo.path()).unwrap().state, "rebase");

    let outcome = core::rebase_continue(repo.path()).unwrap();
    assert_eq!(outcome.status, "ok");
    assert_eq!(core::repo_info(repo.path()).unwrap().state, "clean");
    assert_eq!(subjects(&repo), vec!["second", "first", "base"]);
}

fn diverged_pair() -> (TempRepo, TempRepo, PathBuf) {
    let local = TempRepo::new();
    local.write(
        "a.txt", "base
",
    );
    local.write(
        "b.txt", "base
",
    );
    commit_all(&local, "base");
    let origin = bare_origin(&local);
    core::push(local.path(), "origin", None, false, false, true, false).unwrap();
    let other = clone_of(&origin, &local, "other");
    (local, other, origin)
}

#[test]
fn pull_preview_reports_up_to_date_and_fast_forward() {
    let (local, other, origin) = diverged_pair();
    let preview = core::pull_preview(other.path(), "origin", None).unwrap();
    assert_eq!(preview.mode, "up_to_date");

    local.write(
        "a.txt", "two
",
    );
    commit_all(&local, "two");
    core::push(local.path(), "origin", None, false, false, true, false).unwrap();
    other.write(
        "b.txt", "dirty
",
    );
    other.write(
        "a.txt",
        "dirty too
",
    );
    let preview = core::pull_preview(other.path(), "origin", None).unwrap();
    assert_eq!(preview.mode, "fast_forward");
    assert_eq!(preview.behind, 1);
    assert_eq!(preview.dirty_files, vec!["a.txt".to_string()]);
    assert!(preview.conflict_files.is_empty());
    assert_eq!(
        other.read("a.txt"),
        "dirty too
"
    );
    let _ = std::fs::remove_dir_all(&origin);
}

#[test]
fn pull_preview_names_merge_conflicts_without_touching_the_tree() {
    let (local, other, origin) = diverged_pair();
    local.write(
        "a.txt", "theirs
",
    );
    commit_all(&local, "theirs");
    core::push(local.path(), "origin", None, false, false, true, false).unwrap();
    other.write(
        "a.txt", "mine
",
    );
    commit_all(&other, "mine");

    let preview = core::pull_preview(other.path(), "origin", Some("merge")).unwrap();
    assert_eq!(preview.mode, "merge");
    assert_eq!(preview.conflict_files, vec!["a.txt".to_string()]);
    assert_eq!(core::repo_info(other.path()).unwrap().state, "clean");
    assert_eq!(
        other.read("a.txt"),
        "mine
"
    );
    assert_eq!(subjects(&other)[0], "mine");

    let preview = core::pull_preview(other.path(), "origin", Some("rebase")).unwrap();
    assert_eq!(preview.mode, "rebase");
    assert_eq!(preview.conflict_files, vec!["a.txt".to_string()]);
    assert_eq!(core::repo_info(other.path()).unwrap().state, "clean");
    let _ = std::fs::remove_dir_all(&origin);
}

#[test]
fn pull_preview_is_clean_for_independent_changes_and_lists_dirty_files_for_rebase() {
    let (local, other, origin) = diverged_pair();
    local.write(
        "a.txt", "theirs
",
    );
    commit_all(&local, "theirs");
    core::push(local.path(), "origin", None, false, false, true, false).unwrap();
    other.write(
        "b.txt", "mine
",
    );
    commit_all(&other, "mine");
    other.write(
        "b.txt",
        "mine, edited
",
    );

    let preview = core::pull_preview(other.path(), "origin", Some("merge")).unwrap();
    assert!(preview.conflict_files.is_empty());
    assert!(preview.dirty_files.is_empty());

    let preview = core::pull_preview(other.path(), "origin", Some("rebase")).unwrap();
    assert!(preview.conflict_files.is_empty());
    assert_eq!(preview.dirty_files, vec!["b.txt".to_string()]);
    let _ = std::fs::remove_dir_all(&origin);
}

fn git_out(dir: &str, args: &[&str]) -> String {
    let out = Command::new("git")
        .args(["-c", "protocol.file.allow=always"])
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {:?} failed: {}",
        args,
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

struct SubmoduleFixture {
    parent: TempRepo,
    lib: TempRepo,
    sub_dir: String,
    l1: String,
    l2: String,
    p1: String,
    p2: String,
}

fn submodule_fixture() -> SubmoduleFixture {
    let lib = TempRepo::new();
    lib.write("lib.txt", "one\n");
    let l1 = commit_all(&lib, "lib one");
    lib.write("lib.txt", "two\n");
    let l2 = commit_all(&lib, "lib two");
    git_out(lib.path(), &["checkout", "-q", &l1]);

    let parent = TempRepo::new();
    parent.write("p.txt", "p\n");
    commit_all(&parent, "parent base");
    git_out(
        parent.path(),
        &["submodule", "add", "-q", lib.path(), "vendor/lib"],
    );
    let sub_dir = parent.dir.join("vendor/lib").to_str().unwrap().to_string();
    git_out(&sub_dir, &["checkout", "-q", &l1]);
    git_out(parent.path(), &["add", "-A"]);
    let p1 = core::commit(parent.path(), "add submodule at one", false).unwrap();

    git_out(&sub_dir, &["checkout", "-q", &l2]);
    git_out(parent.path(), &["add", "-A"]);
    let p2 = core::commit(parent.path(), "bump submodule to two", false).unwrap();
    SubmoduleFixture {
        parent,
        lib,
        sub_dir,
        l1,
        l2,
        p1,
        p2,
    }
}

fn sub_head(fx: &SubmoduleFixture) -> String {
    git_out(&fx.sub_dir, &["rev-parse", "HEAD"])
}

#[test]
fn submodule_follows_reset_and_checkout() {
    let fx = submodule_fixture();
    assert_eq!(sub_head(&fx), fx.l2);

    core::reset(fx.parent.path(), &fx.p1, "hard").unwrap();
    assert_eq!(sub_head(&fx), fx.l1);

    core::reset(fx.parent.path(), &fx.p2, "hard").unwrap();
    assert_eq!(sub_head(&fx), fx.l2);

    core::branch_create(fx.parent.path(), "old", Some(&fx.p1), false).unwrap();
    core::checkout_branch(fx.parent.path(), "old").unwrap();
    assert_eq!(sub_head(&fx), fx.l1);
}

#[test]
fn soft_and_mixed_reset_leave_submodules_alone() {
    let fx = submodule_fixture();
    assert_eq!(sub_head(&fx), fx.l2);

    core::reset(fx.parent.path(), &fx.p1, "soft").unwrap();
    assert_eq!(sub_head(&fx), fx.l2);

    core::reset(fx.parent.path(), &fx.p2, "hard").unwrap();
    core::reset(fx.parent.path(), &fx.p1, "mixed").unwrap();
    assert_eq!(sub_head(&fx), fx.l2);
}

#[test]
fn submodule_sync_fetches_a_commit_it_does_not_have_yet() {
    let fx = submodule_fixture();
    git_out(fx.lib.path(), &["checkout", "-q", "master"]);
    git_out(fx.lib.path(), &["reset", "-q", "--hard", &fx.l2]);
    fx.lib.write("lib.txt", "three\n");
    let l3 = commit_all(&fx.lib, "lib three");
    git_out(
        fx.parent.path(),
        &[
            "update-index",
            "--add",
            "--cacheinfo",
            &format!("160000,{l3},vendor/lib"),
        ],
    );
    let p3 = core::commit(fx.parent.path(), "bump submodule to three", false).unwrap();
    git_out(fx.parent.path(), &["reset", "-q", "--hard", &fx.p2]);
    assert_eq!(sub_head(&fx), fx.l2);

    core::reset(fx.parent.path(), &p3, "hard").unwrap();
    assert_eq!(sub_head(&fx), l3);
}

#[test]
fn submodule_sync_skips_dirty_and_locally_moved_submodules() {
    let fx = submodule_fixture();
    std::fs::write(
        std::path::Path::new(&fx.sub_dir).join("lib.txt"),
        "local edit\n",
    )
    .unwrap();
    core::reset(fx.parent.path(), &fx.p1, "hard").unwrap();
    assert_eq!(sub_head(&fx), fx.l2);
    assert_eq!(
        std::fs::read_to_string(std::path::Path::new(&fx.sub_dir).join("lib.txt")).unwrap(),
        "local edit\n"
    );

    git_out(&fx.sub_dir, &["checkout", "-q", "--", "lib.txt"]);
    core::reset(fx.parent.path(), &fx.p2, "hard").unwrap();
    assert_eq!(sub_head(&fx), fx.l2);
    git_out(&fx.sub_dir, &["checkout", "-q", &fx.l1]);
    let synced = core::submodule_autosync(fx.parent.path(), Some(fx.p2.as_str())).unwrap();
    assert!(synced.is_empty());
    assert_eq!(sub_head(&fx), fx.l1);
}

struct StatsBase {
    dir: PathBuf,
}

impl StatsBase {
    fn new() -> Self {
        static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "gitmoire-stats-{}-{}",
            std::process::id(),
            SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        Self { dir }
    }
}

impl Drop for StatsBase {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn index_stats(base: &StatsBase, repo: &TempRepo) -> gitmoire_lib::test_api::IndexOutcome {
    let cancel = std::sync::atomic::AtomicBool::new(false);
    core::stats_index(&base.dir, repo.path(), &cancel, &|_| {}).unwrap()
}

fn commit_as(repo: &TempRepo, email: &str, message: &str) -> String {
    core::set_config(Some(repo.path()), "user.email", email, false).unwrap();
    commit_all(repo, message)
}

#[test]
fn stats_index_counts_commits_contributors_and_hotspots() {
    let base = StatsBase::new();
    let repo = TempRepo::new();
    repo.write("a.rs", "fn a() {}\nfn b() {}\n");
    commit_all(&repo, "first");
    repo.write("a.rs", "fn a() {}\nfn b() {}\nfn c() {}\n");
    repo.write("pnpm-lock.yaml", "lock\n");
    commit_as(&repo, "other@gitmoire.dev", "second");
    let outcome = index_stats(&base, &repo);
    assert_eq!(outcome.total_commits, 2);
    assert!(!outcome.up_to_date);
    let stats = core::stats_repo(&base.dir, repo.path(), &Default::default()).unwrap();
    assert_eq!(stats.activity.total, 2);
    assert_eq!(stats.contributors.len(), 2);
    assert!(stats.hotspots.iter().all(|h| h.path != "pnpm-lock.yaml"));
    let hot = stats.hotspots.iter().find(|h| h.path == "a.rs").unwrap();
    assert_eq!(hot.commits, 2);
    assert_eq!(hot.authors, 2);
    assert!(stats.single_author_files.iter().all(|h| h.path != "a.rs"));
    assert_eq!(stats.makeup.languages[0].name, "Rust");
    assert_eq!(stats.makeup.loc, 3);
}

#[test]
fn stats_commit_totals_read_cached_counts_without_indexing() {
    let base = StatsBase::new();
    let repo = TempRepo::new();
    repo.write("a.txt", "1\n");
    commit_all(&repo, "first");
    repo.write("a.txt", "2\n");
    commit_all(&repo, "second");
    let unknown = TempRepo::new();
    let paths = vec![repo.path().to_string(), unknown.path().to_string()];

    let cold = core::stats_commit_totals(&base.dir, &paths).unwrap();
    assert_eq!(cold.len(), 2);
    assert_eq!(cold[0].commits, 0);
    assert!(!cold[0].indexed);
    assert!(!cold[1].indexed);

    index_stats(&base, &repo);
    let warm = core::stats_commit_totals(&base.dir, &paths).unwrap();
    assert_eq!(warm[0].commits, 2);
    assert!(warm[0].indexed);
    assert_eq!(warm[1].commits, 0);
    assert!(!warm[1].indexed);
}

#[test]
fn stats_index_is_incremental_and_cached() {
    let base = StatsBase::new();
    let repo = TempRepo::new();
    repo.write("a.txt", "1\n");
    commit_all(&repo, "first");
    assert_eq!(index_stats(&base, &repo).indexed, 1);
    let again = index_stats(&base, &repo);
    assert!(again.up_to_date);
    assert_eq!(again.indexed, 0);
    repo.write("a.txt", "2\n");
    commit_all(&repo, "second");
    let next = index_stats(&base, &repo);
    assert_eq!(next.indexed, 1);
    assert_eq!(next.total_commits, 2);
    assert!(!next.rebuilt);
}

#[test]
fn stats_index_rebuilds_after_history_is_rewritten() {
    let base = StatsBase::new();
    let repo = TempRepo::new();
    repo.write("a.txt", "1\n");
    let first = commit_all(&repo, "first");
    repo.write("a.txt", "2\n");
    commit_all(&repo, "second");
    index_stats(&base, &repo);
    core::reset(repo.path(), &first, "hard").unwrap();
    repo.write("a.txt", "3\n");
    commit_all(&repo, "replacement");
    let outcome = index_stats(&base, &repo);
    assert!(outcome.rebuilt);
    assert_eq!(outcome.total_commits, 2);
}

#[test]
fn stats_handle_empty_and_single_commit_repos() {
    let base = StatsBase::new();
    let repo = TempRepo::new();
    let empty = index_stats(&base, &repo);
    assert_eq!(empty.total_commits, 0);
    assert!(empty.tip.is_none());
    let stats = core::stats_repo(&base.dir, repo.path(), &Default::default()).unwrap();
    assert_eq!(stats.activity.total, 0);
    assert!(stats.biggest_commit.is_none());
    assert!(stats.top_languages.is_empty());
    assert!(core::stats_history(&base.dir, repo.path())
        .unwrap()
        .is_empty());
    repo.write("a.txt", "1\n");
    commit_all(&repo, "only");
    index_stats(&base, &repo);
    let single = core::stats_repo(&base.dir, repo.path(), &Default::default()).unwrap();
    assert_eq!(single.activity.total, 1);
    let history = core::stats_history(&base.dir, repo.path()).unwrap();
    assert!(history.iter().any(|m| m.kind == "first_commit"));
}

#[test]
fn stats_respect_mailmap_and_linguist_attributes() {
    let base = StatsBase::new();
    let repo = TempRepo::new();
    repo.write(
        ".mailmap",
        "Test User <test@gitmoire.dev> <old@gitmoire.dev>\n",
    );
    repo.write(".gitattributes", "gen/** linguist-generated\n");
    repo.write("gen/out.rs", "fn x() {}\n");
    repo.write("src/lib.rs", "fn y() {}\n");
    commit_all(&repo, "first");
    repo.write("src/lib.rs", "fn y() {}\nfn z() {}\n");
    commit_as(&repo, "old@gitmoire.dev", "second");
    index_stats(&base, &repo);
    let stats = core::stats_repo(&base.dir, repo.path(), &Default::default()).unwrap();
    assert_eq!(stats.contributors.len(), 1);
    assert_eq!(stats.contributors[0].commits, 2);
    assert!(stats.hotspots.iter().all(|h| !h.path.starts_with("gen/")));
    assert_eq!(stats.makeup.files, 1);
}

#[test]
fn stats_date_range_and_merge_filters_apply() {
    let base = StatsBase::new();
    let repo = TempRepo::new();
    repo.write("a.txt", "1\n");
    commit_all(&repo, "first");
    index_stats(&base, &repo);
    let future = StatsQueryHelper::since(i64::MAX / 2);
    let stats = core::stats_repo(&base.dir, repo.path(), &future).unwrap();
    assert_eq!(stats.activity.total, 0);
    assert!(stats.contributors.is_empty());
    assert!(stats.hotspots.is_empty());
}

struct StatsQueryHelper;

impl StatsQueryHelper {
    fn since(since: i64) -> gitmoire_lib::test_api::StatsQuery {
        gitmoire_lib::test_api::StatsQuery {
            since: Some(since),
            until: None,
            exclude_merges: false,
            authors: None,
        }
    }
}

#[test]
fn stats_user_aggregates_across_repos_by_identity_and_aliases() {
    let base = StatsBase::new();
    let first = TempRepo::new();
    first.write("a.rs", "fn a() {}\n");
    commit_all(&first, "one");
    let second = TempRepo::new();
    second.write("b.ts", "const b = 1;\n");
    commit_as(&second, "alias@gitmoire.dev", "two");
    let unindexed = TempRepo::new();
    index_stats(&base, &first);
    index_stats(&base, &second);
    let repos = vec![
        first.path().to_string(),
        second.path().to_string(),
        unindexed.path().to_string(),
    ];
    let only_me = core::stats_user(
        &base.dir,
        &repos,
        &["test@gitmoire.dev".to_string()],
        &Default::default(),
        0,
    )
    .unwrap();
    assert_eq!(only_me.total_commits, 1);
    assert_eq!(only_me.top_files.len(), 1);
    assert_eq!(only_me.top_files[0].path, "a.rs");
    assert_eq!(only_me.biggest_commit.as_ref().unwrap().lines, 1);
    assert_eq!(only_me.missing.len(), 1);
    let with_alias = core::stats_user(
        &base.dir,
        &repos,
        &[
            "test@gitmoire.dev".to_string(),
            "ALIAS@gitmoire.dev".to_string(),
        ],
        &Default::default(),
        0,
    )
    .unwrap();
    assert_eq!(with_alias.total_commits, 2);
    assert_eq!(with_alias.repos_counted, 2);
    assert_eq!(with_alias.top_repos.len(), 2);
    assert_eq!(with_alias.top_files.len(), 2);
    let future = core::stats_user(
        &base.dir,
        &repos,
        &["test@gitmoire.dev".to_string()],
        &gitmoire_lib::test_api::StatsQuery {
            since: Some(i64::MAX - 1),
            until: None,
            exclude_merges: false,
            authors: None,
        },
        0,
    )
    .unwrap();
    assert!(future.biggest_commit.is_none());
    assert!(future.top_files.is_empty());
    assert!(with_alias
        .top_languages
        .iter()
        .any(|l| l.name == "TypeScript"));
}

#[test]
fn stats_index_can_be_cancelled_and_resumed() {
    let base = StatsBase::new();
    let repo = TempRepo::new();
    for n in 0..3 {
        repo.write("a.txt", &format!("{n}\n"));
        commit_all(&repo, "step");
    }
    let cancel = std::sync::atomic::AtomicBool::new(true);
    let cancelled = core::stats_index(&base.dir, repo.path(), &cancel, &|_| {}).unwrap();
    assert!(cancelled.cancelled);
    assert!(cancelled.tip.is_none());
    let resumed = index_stats(&base, &repo);
    assert!(!resumed.cancelled);
    assert_eq!(resumed.total_commits, 3);
}

#[test]
#[ignore]
fn stats_index_benchmark_on_external_repo() {
    let Ok(path) = std::env::var("GITMOIRE_STATS_BENCH_REPO") else {
        return;
    };
    let base = StatsBase::new();
    let cancel = std::sync::atomic::AtomicBool::new(false);
    let first = core::stats_index(&base.dir, &path, &cancel, &|_| {}).unwrap();
    println!(
        "full index: {} commits in {} ms",
        first.total_commits, first.elapsed_ms
    );
    let second = core::stats_index(&base.dir, &path, &cancel, &|_| {}).unwrap();
    println!(
        "cached reopen: up_to_date={} in {} ms",
        second.up_to_date, second.elapsed_ms
    );
    let db = std::fs::read_dir(base.dir.join("stats"))
        .unwrap()
        .filter_map(Result::ok)
        .find(|entry| entry.path().extension().is_some_and(|ext| ext == "sqlite"))
        .unwrap()
        .path();
    let conn = rusqlite::Connection::open(db).unwrap();
    for table in ["commits", "commit_files"] {
        let rows: i64 = conn
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                row.get(0)
            })
            .unwrap();
        println!("rows in {table}: {rows}");
    }
    let started = std::time::Instant::now();
    let stats = core::stats_repo(&base.dir, &path, &Default::default()).unwrap();
    println!(
        "query: {} contributors, {} hotspots in {} ms",
        stats.contributors.len(),
        stats.hotspots.len(),
        started.elapsed().as_millis()
    );
    assert!(second.up_to_date);
    assert_eq!(second.indexed, 0);
}

const LFS_ATTRIBUTES: &str = "*.bin filter=lfs diff=lfs merge=lfs -text\n";
const LFS_POINTER_PREFIX: &[u8] = b"version https://git-lfs.github.com/spec/v1";

fn git_lfs_available() -> bool {
    Command::new("git")
        .args(["lfs", "version"])
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false)
}

fn install_lfs_filter(repo: &TempRepo) {
    let status = Command::new("git")
        .args(["lfs", "install", "--local", "--skip-repo"])
        .current_dir(&repo.dir)
        .output()
        .unwrap()
        .status;
    assert!(status.success());
}

fn error_code<E: serde::Serialize>(error: &E) -> String {
    serde_json::to_value(error).unwrap()["code"]
        .as_str()
        .unwrap()
        .to_string()
}

fn stage_raw(repo: &TempRepo, files: &[&str]) {
    let raw = git2::Repository::open(repo.path()).unwrap();
    let mut index = raw.index().unwrap();
    for file in files {
        index.add_path(std::path::Path::new(file)).unwrap();
    }
    index.write().unwrap();
}

fn index_blob(repo: &TempRepo, file: &str) -> Vec<u8> {
    let raw = git2::Repository::open(repo.path()).unwrap();
    let index = raw.index().unwrap();
    let entry = index.get_path(std::path::Path::new(file), 0).unwrap();
    let blob = raw.find_blob(entry.id).unwrap();
    blob.content().to_vec()
}

#[test]
fn lfs_snapshot_detects_declared_filters_and_changed_paths() {
    let repo = TempRepo::new();
    repo.write("readme.txt", "hello\n");
    let clean = core::lfs_snapshot(repo.path()).unwrap();
    assert!(!clean.detected);
    assert!(clean.paths.is_empty());

    repo.write(".gitattributes", LFS_ATTRIBUTES);
    repo.write("art.bin", "binary-ish\n");
    stage_raw(&repo, &[".gitattributes", "art.bin"]);
    let snapshot = core::lfs_snapshot(repo.path()).unwrap();
    assert!(snapshot.detected);
    assert_eq!(snapshot.available, git_lfs_available());
    assert_eq!(snapshot.version.is_some(), snapshot.available);
    assert_eq!(snapshot.paths, vec!["art.bin".to_string()]);
}

#[test]
fn working_status_reports_changed_files_and_lfs_from_one_snapshot() {
    let repo = TempRepo::new();
    repo.write("readme.txt", "hello\n");
    let plain = core::working_status(repo.path()).unwrap();
    assert_eq!(plain.status.files[0].path, "readme.txt");
    assert!(!plain.lfs.unwrap().detected);

    repo.write(".gitattributes", LFS_ATTRIBUTES);
    repo.write("staged.bin", "binary-ish\n");
    repo.write("unstaged.bin", "not staged\n");
    stage_raw(&repo, &[".gitattributes", "staged.bin"]);
    let working = core::working_status(repo.path()).unwrap();
    assert_eq!(working.status.files.len(), 4);
    let lfs = working.lfs.unwrap();
    assert!(lfs.detected);
    assert_eq!(lfs.paths.len(), 2);
    assert!(lfs.paths.iter().any(|path| path == "staged.bin"));
    assert!(lfs.paths.iter().any(|path| path == "unstaged.bin"));
}

#[test]
fn lfs_commit_of_raw_blobs_needs_confirmation() {
    let repo = TempRepo::new();
    repo.write(".gitattributes", LFS_ATTRIBUTES);
    repo.write("art.bin", "raw payload\n");
    stage_raw(&repo, &[".gitattributes", "art.bin"]);

    assert_eq!(
        core::lfs_unconfirmed(repo.path()).unwrap(),
        vec!["art.bin".to_string()]
    );
    let err = core::commit_checked(repo.path(), "feat: art", false, false).unwrap_err();
    assert_eq!(error_code(&err), "lfs_unconfirmed");
    assert!(err.to_string().contains("1 LFS-tracked file"));
    assert!(err.to_string().contains("art.bin"));

    core::commit_checked(repo.path(), "feat: art", false, true).unwrap();
}

#[test]
fn lfs_amend_of_raw_blobs_needs_confirmation() {
    let repo = TempRepo::new();
    repo.write("readme.txt", "hello\n");
    commit_all(&repo, "feat: initial");
    repo.write(".gitattributes", LFS_ATTRIBUTES);
    repo.write("art.bin", "raw payload\n");
    stage_raw(&repo, &[".gitattributes", "art.bin"]);

    let err = core::amend_checked(repo.path(), None, false, false, false, false).unwrap_err();
    assert_eq!(error_code(&err), "lfs_unconfirmed");
    core::amend_checked(repo.path(), None, false, false, true, false).unwrap();
}

#[test]
fn lfs_staging_writes_pointers_when_git_lfs_is_installed() {
    if !git_lfs_available() {
        eprintln!("skipping: git-lfs is not installed");
        return;
    }
    let repo = TempRepo::new();
    install_lfs_filter(&repo);
    repo.write(".gitattributes", LFS_ATTRIBUTES);
    repo.write("art.bin", "payload one\n");
    repo.write("more.bin", "payload two\n");
    repo.write("plain.txt", "plain\n");

    assert!(core::stage_files(repo.path(), &["art.bin".to_string()])
        .unwrap()
        .is_empty());
    assert!(index_blob(&repo, "art.bin").starts_with(LFS_POINTER_PREFIX));

    core::stage_all(repo.path()).unwrap();
    assert!(index_blob(&repo, "more.bin").starts_with(LFS_POINTER_PREFIX));
    assert_eq!(index_blob(&repo, "plain.txt"), b"plain\n");

    assert!(core::lfs_unconfirmed(repo.path()).unwrap().is_empty());
    core::commit_checked(repo.path(), "feat: lfs", false, false).unwrap();
}

#[test]
fn lfs_smudge_restores_content_over_pointer_text() {
    if !git_lfs_available() {
        eprintln!("skipping: git-lfs is not installed");
        return;
    }
    let repo = TempRepo::new();
    install_lfs_filter(&repo);
    repo.write(".gitattributes", LFS_ATTRIBUTES);
    repo.write("art.bin", "payload one\n");
    core::stage_all(repo.path()).unwrap();
    core::commit_checked(repo.path(), "feat: lfs", false, false).unwrap();

    let pointer = index_blob(&repo, "art.bin");
    std::fs::write(repo.dir.join("art.bin"), pointer).unwrap();
    core::lfs_smudge(repo.path()).unwrap();
    assert_eq!(repo.read("art.bin"), "payload one\n");
}

#[test]
fn lfs_smudge_is_a_no_op_without_lfs_filters() {
    let repo = TempRepo::new();
    repo.write("a.txt", "hello\n");
    commit_all(&repo, "feat: initial");
    core::lfs_smudge(repo.path()).unwrap();
    assert_eq!(repo.read("a.txt"), "hello\n");
}

#[test]
fn lfs_paths_refuse_hunk_and_line_operations() {
    let repo = TempRepo::new();
    repo.write(".gitattributes", LFS_ATTRIBUTES);
    repo.write("art.bin", "one\ntwo\nthree\n");
    stage_raw(&repo, &[".gitattributes", "art.bin"]);
    core::commit_checked(repo.path(), "feat: art", false, true).unwrap();
    repo.write("art.bin", "one\nTWO\nthree\n");

    let err = core::stage_hunk(repo.path(), "art.bin", 0).unwrap_err();
    assert_eq!(error_code(&err), "lfs_unsupported");
    assert!(err.to_string().contains("whole file"));
    let err = core::stage_line(repo.path(), "art.bin", "addition", 2).unwrap_err();
    assert_eq!(error_code(&err), "lfs_unsupported");
    let err = core::discard_hunk(repo.path(), "art.bin", 0).unwrap_err();
    assert_eq!(error_code(&err), "lfs_unsupported");
    let err = core::discard_line(repo.path(), "art.bin", "addition", 2).unwrap_err();
    assert_eq!(error_code(&err), "lfs_unsupported");
}

fn lfs_filter_configured(repo: &TempRepo) -> bool {
    Command::new("git")
        .args(["config", "--get", "filter.lfs.clean"])
        .current_dir(&repo.dir)
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false)
}

/// True when the git CLI stores real LFS pointers in this repo.
fn clean_filter_active(repo: &TempRepo) -> bool {
    git_lfs_available() && lfs_filter_configured(repo)
}

fn lfs_plan(file: &str) -> Vec<core::BatchCommit> {
    vec![core::BatchCommit {
        message: "feat: art".into(),
        units: vec![core::UnitRef {
            file: file.into(),
            id: 0,
        }],
    }]
}

fn repo_with_unstaged_lfs_binary() -> TempRepo {
    let repo = TempRepo::new();
    repo.write("readme.txt", "hello\n");
    commit_all(&repo, "feat: initial");
    repo.write(".gitattributes", LFS_ATTRIBUTES);
    repo.write("art.bin", "raw payload\n");
    repo
}

fn head_blob(repo: &TempRepo, file: &str) -> Vec<u8> {
    let raw = git2::Repository::open(repo.path()).unwrap();
    let tree = raw.head().unwrap().peel_to_tree().unwrap();
    let entry = tree.get_path(std::path::Path::new(file)).unwrap();
    let blob = raw.find_blob(entry.id()).unwrap();
    blob.content().to_vec()
}

fn index_has(repo: &TempRepo, file: &str) -> bool {
    let raw = git2::Repository::open(repo.path()).unwrap();
    let index = raw.index().unwrap();
    index.get_path(std::path::Path::new(file), 0).is_some()
}

#[test]
fn lfs_atomic_commit_of_binary_path_needs_confirmation() {
    let repo = repo_with_unstaged_lfs_binary();
    let active = clean_filter_active(&repo);
    let unconfirmed = core::atomic_commit_batch(repo.path(), lfs_plan("art.bin"), false);

    let confirmed_repo = repo_with_unstaged_lfs_binary();
    let created =
        core::atomic_commit_batch(confirmed_repo.path(), lfs_plan("art.bin"), true).unwrap();
    assert_eq!(created.len(), 1);

    if active {
        unconfirmed.unwrap();
        assert!(head_blob(&repo, "art.bin").starts_with(LFS_POINTER_PREFIX));
        assert!(head_blob(&confirmed_repo, "art.bin").starts_with(LFS_POINTER_PREFIX));
    } else {
        assert_eq!(error_code(&unconfirmed.unwrap_err()), "lfs_unconfirmed");
        assert_eq!(head_blob(&confirmed_repo, "art.bin"), b"raw payload\n");
    }
}

#[test]
fn lfs_atomic_commit_stores_a_pointer_when_git_lfs_is_installed() {
    if !git_lfs_available() {
        eprintln!("skipping: git-lfs is not installed");
        return;
    }
    let repo = repo_with_unstaged_lfs_binary();
    install_lfs_filter(&repo);
    core::atomic_commit_batch(repo.path(), lfs_plan("art.bin"), false).unwrap();
    assert!(head_blob(&repo, "art.bin").starts_with(LFS_POINTER_PREFIX));
}

#[test]
fn lfs_rejected_atomic_plan_leaves_the_index_untouched() {
    let repo = repo_with_unstaged_lfs_binary();
    repo.write("readme.txt", "hello again\n");
    stage_raw(&repo, &["readme.txt"]);
    let staged_before = index_blob(&repo, "readme.txt");
    assert_eq!(staged_before, b"hello again\n");

    let plan = vec![core::BatchCommit {
        message: "feat: art".into(),
        units: vec![core::UnitRef {
            file: "art.bin".into(),
            id: 1,
        }],
    }];
    let err = core::atomic_commit_batch(repo.path(), plan, false).unwrap_err();
    assert_eq!(error_code(&err), "lfs_unsupported");
    assert_eq!(index_blob(&repo, "readme.txt"), staged_before);
    assert!(!index_has(&repo, "art.bin"));
}

#[test]
fn lfs_mixed_atomic_plan_is_rejected_before_any_mutation() {
    let repo = TempRepo::new();
    repo.write("readme.txt", "hello\n");
    commit_all(&repo, "feat: initial");
    repo.write(".gitattributes", LFS_ATTRIBUTES);
    repo.write("art.bin", "raw payload\n");
    repo.write("readme.txt", "hello again\n");
    stage_raw(&repo, &["readme.txt"]);

    let mixed_plan = || {
        vec![core::BatchCommit {
            message: "feat: mixed".into(),
            units: vec![
                core::UnitRef {
                    file: "art.bin".into(),
                    id: 0,
                },
                core::UnitRef {
                    file: "readme.txt".into(),
                    id: 0,
                },
            ],
        }]
    };

    if clean_filter_active(&repo) {
        let created = core::atomic_commit_batch(repo.path(), mixed_plan(), false).unwrap();
        assert_eq!(created.len(), 1);
        assert!(head_blob(&repo, "art.bin").starts_with(LFS_POINTER_PREFIX));
        assert_eq!(head_blob(&repo, "readme.txt"), b"hello again\n".to_vec());
        return;
    }
    let err = core::atomic_commit_batch(repo.path(), mixed_plan(), false).unwrap_err();
    assert_eq!(error_code(&err), "lfs_unconfirmed");
    assert_eq!(index_blob(&repo, "readme.txt"), b"hello again\n");
    assert!(!index_has(&repo, "art.bin"));
    assert_eq!(head_blob(&repo, "readme.txt"), b"hello\n");
}

#[test]
fn lfs_pointer_detection_requires_oid_and_size() {
    let oid = "a".repeat(64);
    let pointer =
        format!("version https://git-lfs.github.com/spec/v1\noid sha256:{oid}\nsize 12\n");
    let header_only = "version https://git-lfs.github.com/spec/v1\n";
    let ordinary = "version https://git-lfs.github.com/spec/v1\nnot a pointer, just a note\n";
    let cases = [
        (pointer.as_str(), false),
        (header_only, true),
        (ordinary, true),
    ];
    for (content, raw_expected) in cases {
        let repo = TempRepo::new();
        repo.write(".gitattributes", LFS_ATTRIBUTES);
        repo.write("art.bin", content);
        stage_raw(&repo, &[".gitattributes", "art.bin"]);
        let raw = core::lfs_unconfirmed(repo.path()).unwrap();
        assert_eq!(!raw.is_empty(), raw_expected, "content: {content:?}");
    }
}

#[test]
fn lfs_discard_and_reset_restore_content() {
    if !git_lfs_available() {
        eprintln!("skipping: git-lfs is not installed");
        return;
    }
    let repo = TempRepo::new();
    install_lfs_filter(&repo);
    repo.write(".gitattributes", LFS_ATTRIBUTES);
    repo.write("art.bin", "payload one\n");
    core::stage_all(repo.path()).unwrap();
    let first = core::commit_checked(repo.path(), "feat: art", false, false).unwrap();

    repo.write("art.bin", "payload two\n");
    core::discard_files(repo.path(), &["art.bin".to_string()]).unwrap();
    assert_eq!(repo.read("art.bin"), "payload one\n");

    repo.write("art.bin", "payload two\n");
    core::stage_all(repo.path()).unwrap();
    core::commit_checked(repo.path(), "feat: art two", false, false).unwrap();
    repo.write("art.bin", "payload three\n");
    core::reset(repo.path(), &first, "hard").unwrap();
    assert_eq!(repo.read("art.bin"), "payload one\n");
}

#[test]
fn lfs_discard_single_file_restores_content() {
    if !git_lfs_available() {
        eprintln!("skipping: git-lfs is not installed");
        return;
    }
    let repo = TempRepo::new();
    install_lfs_filter(&repo);
    repo.write(".gitattributes", LFS_ATTRIBUTES);
    repo.write("art.bin", "payload one\n");
    repo.write("other.bin", "other one\n");
    core::stage_all(repo.path()).unwrap();
    core::commit_checked(repo.path(), "feat: art", false, false).unwrap();

    repo.write("art.bin", "payload two\n");
    repo.write("other.bin", "other two\n");
    assert!(core::discard_file(repo.path(), "art.bin").unwrap());
    assert_eq!(repo.read("art.bin"), "payload one\n");
    assert_eq!(repo.read("other.bin"), "other two\n");
}

#[test]
fn lfs_staging_a_folder_writes_pointers_for_lfs_files_inside() {
    if !git_lfs_available() {
        eprintln!("skipping: git-lfs is not installed");
        return;
    }
    let repo = TempRepo::new();
    install_lfs_filter(&repo);
    repo.write(".gitattributes", LFS_ATTRIBUTES);
    repo.write("assets/art.bin", "payload one\n");
    repo.write("assets/notes.txt", "notes\n");

    let failed = core::stage_files(repo.path(), &["assets".to_string()]).unwrap();
    assert!(failed.is_empty());
    assert!(index_blob(&repo, "assets/art.bin").starts_with(LFS_POINTER_PREFIX));
    assert_eq!(index_blob(&repo, "assets/notes.txt"), b"notes\n");
}

#[test]
fn lfs_stage_file_writes_a_pointer() {
    if !git_lfs_available() {
        eprintln!("skipping: git-lfs is not installed");
        return;
    }
    let repo = TempRepo::new();
    install_lfs_filter(&repo);
    repo.write(".gitattributes", LFS_ATTRIBUTES);
    repo.write("art.bin", "payload one\n");

    core::stage_file(repo.path(), "art.bin").unwrap();
    assert!(index_blob(&repo, "art.bin").starts_with(LFS_POINTER_PREFIX));
}

#[test]
fn lfs_staging_without_a_clean_filter_is_refused_by_the_commit_guard() {
    let repo = TempRepo::new();
    repo.write(".gitattributes", LFS_ATTRIBUTES);
    repo.write("art.bin", "raw payload\n");
    if clean_filter_active(&repo) {
        eprintln!("skipping: a clean filter is configured, so staging stores pointers");
        return;
    }

    let failed = core::stage_files(repo.path(), &["art.bin".to_string()]).unwrap();
    assert!(failed.is_empty());
    if clean_filter_active(&repo) {
        assert!(index_blob(&repo, "art.bin").starts_with(LFS_POINTER_PREFIX));
        core::commit_checked(repo.path(), "feat: art", false, false).unwrap();
        return;
    }
    assert_eq!(index_blob(&repo, "art.bin"), b"raw payload\n");
    let err = core::commit_checked(repo.path(), "feat: art", false, false).unwrap_err();
    assert_eq!(error_code(&err), "lfs_unconfirmed");
}

#[test]
fn omarchy_theme_wallpapers_come_from_the_theme_folder() {
    if !core::omarchy_is_available() {
        return;
    }
    let theme = core::omarchy_read();
    assert!(theme.available);
    assert!(
        theme.wallpapers.len() <= 2,
        "at most two theme wallpapers are picked, got {}",
        theme.wallpapers.len()
    );
    for wallpaper in &theme.wallpapers {
        let path = wallpaper.path.clone().expect("wallpaper path");
        assert!(PathBuf::from(&path).is_file(), "wallpaper {path} exists");
        assert!(wallpaper.bytes > 0);
    }
    let urls = core::omarchy_wallpapers_data_urls();
    assert!(urls.len() <= theme.wallpapers.len());
    for url in &urls {
        assert!(url.starts_with("data:image/"), "wallpaper url is an image");
    }
    if !theme.wallpapers.is_empty() {
        assert!(!urls.is_empty(), "picked wallpapers resolve to data urls");
    }
}

#[test]
fn replay_lists_history_oldest_first_within_a_range() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    let first = commit_all(&repo, "feat: first");
    repo.write("a.txt", "two\n");
    let second = commit_all(&repo, "feat: second");
    repo.write("a.txt", "three\n");
    let third = commit_all(&repo, "feat: third");

    let all = core::history_replay(repo.path(), core::ReplayQuery::default()).unwrap();
    let oids: Vec<&str> = all.iter().map(|c| c.oid.as_str()).collect();
    assert_eq!(oids, vec![first.as_str(), second.as_str(), third.as_str()]);
    assert_eq!(all[1].parents, vec![first.clone()]);
    assert!(all[2]
        .refs
        .iter()
        .any(|r| r.kind == "head" || r.kind == "localBranch"));

    let ranged = core::history_replay(
        repo.path(),
        core::ReplayQuery {
            from: Some(second.clone()),
            to: Some(third.clone()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(ranged.len(), 2);
    assert_eq!(ranged[0].oid, second);

    assert!(core::history_replay(
        repo.path(),
        core::ReplayQuery {
            from: Some(third.clone()),
            to: Some(second.clone()),
            ..Default::default()
        },
    )
    .is_err());

    let capped = core::history_replay(
        repo.path(),
        core::ReplayQuery {
            limit: Some(1),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(capped.len(), 1);
    assert_eq!(capped[0].oid, third);
}

#[test]
fn herdr_layout_registry_resolves_and_removes_installed_files() {
    let base = std::env::temp_dir().join(format!(
        "gitmoire-herdr-it-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let config_dir = base.join("config");
    let repo = base.join("repo");
    let herdr_home = base.join("herdr-home");
    std::fs::create_dir_all(repo.join("layouts")).unwrap();
    std::fs::create_dir_all(repo.join("mods").join("m-one")).unwrap();
    std::fs::write(
        repo.join("layouts").join("Test.json"),
        r#"{"id":"root","type":"row","children":[{"id":"a","type":"block","content":{"mod":"m-one"}}]}"#,
    )
    .unwrap();
    std::fs::write(repo.join("mods").join("m-one").join("main.js"), "mod").unwrap();
    std::fs::create_dir_all(&config_dir).unwrap();

    let infos = core::herdr_discover_layouts(&repo, None).unwrap();
    let plan = core::herdr_plan_install(&infos[0], &herdr_home, "acme-layouts", None).unwrap();
    assert_eq!(plan.installed_layout_name, "Test");
    std::fs::create_dir_all(herdr_home.join("layouts")).unwrap();
    std::fs::create_dir_all(herdr_home.join("mods")).unwrap();
    std::fs::copy(
        repo.join("layouts").join("Test.json"),
        herdr_home.join("layouts").join("Test.json"),
    )
    .unwrap();
    std::fs::create_dir_all(herdr_home.join("mods").join("m-one")).unwrap();
    std::fs::copy(
        repo.join("mods").join("m-one").join("main.js"),
        herdr_home.join("mods").join("m-one").join("main.js"),
    )
    .unwrap();

    let entry = core::HerdrInstalledLayout {
        source: "acme/layouts".to_string(),
        url: Some("https://github.com/acme/layouts.git".to_string()),
        clone_path: repo.to_string_lossy().into_owned(),
        commit: "abc123".to_string(),
        source_layout_name: "Test".to_string(),
        layout_name: "Test".to_string(),
        mods: vec!["m-one".to_string()],
        keys_sections: vec![],
        statusline: None,
        installed_at: 1,
        check_failed: false,
    };
    core::projects_register_herdr_layout(&config_dir, &entry).unwrap();
    let state = core::projects_list(&config_dir).unwrap();
    let resolved = core::herdr_resolve_layout_target(&state.herdr_layouts, Some("test")).unwrap();
    assert_eq!(resolved.layout_name, "Test");

    let remove_plan = core::herdr_plan_remove(&config_dir, &herdr_home, &resolved, false).unwrap();
    assert_eq!(remove_plan.files.len(), 2);
    assert!(remove_plan.kept.is_empty());
    let removed = core::herdr_apply_remove(&config_dir, &remove_plan).unwrap();
    assert_eq!(removed.len(), 2);
    assert!(!herdr_home.join("layouts").join("Test.json").exists());
    assert!(!herdr_home.join("mods").join("m-one").exists());
    assert!(core::projects_list(&config_dir)
        .unwrap()
        .herdr_layouts
        .is_empty());
    assert!(repo.join("layouts").join("Test.json").exists());
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn amend_can_move_tags_to_the_amended_commit() {
    let repo = TempRepo::new();
    repo.write("a.txt", "one\n");
    let original = commit_all(&repo, "feat: original");
    core::tag_create(repo.path(), "v1.0.0", None, Some("release 1.0.0")).unwrap();
    core::tag_create(repo.path(), "light", None, None).unwrap();
    assert_eq!(
        core::head_tags(repo.path()).unwrap(),
        vec!["light", "v1.0.0"]
    );

    let kept = core::with_retag(repo.path(), false, || {
        core::amend_message(repo.path(), "feat: reworded")
    })
    .unwrap();
    assert_ne!(kept, original);
    let tags = core::tag_list(repo.path()).unwrap();
    assert!(
        tags.iter().all(|t| t.target_oid == original),
        "tags stay put without retag"
    );

    core::tag_delete(repo.path(), "v1.0.0").unwrap();
    core::tag_delete(repo.path(), "light").unwrap();
    core::tag_create(repo.path(), "v1.0.0", None, Some("release 1.0.0")).unwrap();
    core::tag_create(repo.path(), "light", None, None).unwrap();
    let moved = core::with_retag(repo.path(), true, || {
        core::amend_message(repo.path(), "feat: reworded again")
    })
    .unwrap();
    assert_ne!(moved, kept);
    let tags = core::tag_list(repo.path()).unwrap();
    assert_eq!(tags.len(), 2);
    assert!(tags.iter().all(|t| t.target_oid == moved));
    let annotated = tags.iter().find(|t| t.name == "v1.0.0").unwrap();
    assert!(annotated.is_annotated);
    assert_eq!(annotated.message.as_deref(), Some("release 1.0.0"));
}

#[test]
fn clone_respects_shallow_depth() {
    let origin = TempRepo::new();
    origin.write("a.txt", "one\n");
    commit_all(&origin, "one");
    origin.write("a.txt", "two\n");
    commit_all(&origin, "two");
    origin.write("a.txt", "three\n");
    commit_all(&origin, "three");
    let bare = bare_origin(&origin);
    git_out(
        origin.path(),
        &["push", "-q", "origin", "master"],
    );
    let dest = origin
        .dir
        .with_file_name(format!("{}-shallow", origin.dir.file_name().unwrap().to_string_lossy()));
    let cloned = core::clone(
        bare.to_str().unwrap(),
        dest.to_str().unwrap(),
        Some("master"),
        Some(1),
        false,
        |_| {},
    )
    .unwrap();
    assert_eq!(
        git_out(&cloned, &["rev-parse", "--is-shallow-repository"]),
        "true"
    );
    let count = git_out(&cloned, &["rev-list", "--count", "HEAD"]);
    assert_eq!(count, "1");
}

#[test]
fn clone_initializes_submodules_when_requested() {
    let fx = submodule_fixture();
    let bare = bare_origin(&fx.parent);
    git_out(
        fx.parent.path(),
        &["push", "-q", "origin", "master"],
    );
    let dest = fx
        .parent
        .dir
        .with_file_name(format!(
            "{}-with-sub",
            fx.parent.dir.file_name().unwrap().to_string_lossy()
        ));
    let cloned = core::clone(
        bare.to_str().unwrap(),
        dest.to_str().unwrap(),
        Some("master"),
        None,
        true,
        |_| {},
    )
    .unwrap();
    assert!(PathBuf::from(&cloned).join("vendor/lib/lib.txt").exists());
}

#[test]
fn submodule_add_init_and_remove_round_trip() {
    let parent = TempRepo::new();
    parent.write("p.txt", "p\n");
    commit_all(&parent, "parent base");
    let lib = TempRepo::new();
    lib.write("lib.txt", "lib\n");
    commit_all(&lib, "lib base");
    core::submodule_add(parent.path(), &format!("file://{}", lib.dir.display()), "vendor/lib")
        .unwrap();
    assert!(parent.dir.join("vendor/lib/lib.txt").exists());
    assert!(parent.dir.join(".gitmodules").exists());
    let modules = core::submodule_list(parent.path()).unwrap();
    assert_eq!(modules.len(), 1);
    assert_eq!(modules[0].name, "vendor/lib");

    git_out(parent.path(), &["submodule", "deinit", "-f", "--", "vendor/lib"]);
    assert!(!parent.dir.join("vendor/lib/.git").exists());
    core::submodule_init(parent.path(), "vendor/lib").unwrap();
    assert!(parent.dir.join("vendor/lib/lib.txt").exists());

    core::submodule_remove(parent.path(), "vendor/lib").unwrap();
    assert!(!parent.dir.join("vendor/lib").exists());
    assert!(!parent.dir.join(".gitmodules").exists());
    assert!(core::submodule_list(parent.path()).unwrap().is_empty());
    assert!(
        git_out(parent.path(), &["ls-files", "--stage"])
            .lines()
            .all(|line| !line.ends_with("vendor/lib"))
    );
    assert!(!parent.dir.join(".git/modules/vendor/lib").exists());
}

#[test]
fn submodule_remove_works_for_uninitialized_submodule() {
    let parent = TempRepo::new();
    parent.write("p.txt", "p\n");
    commit_all(&parent, "parent base");
    let lib = TempRepo::new();
    lib.write("lib.txt", "lib\n");
    commit_all(&lib, "lib base");
    core::submodule_add(parent.path(), &format!("file://{}", lib.dir.display()), "vendor/lib")
        .unwrap();
    git_out(
        parent.path(),
        &["submodule", "deinit", "-f", "--", "vendor/lib"],
    );
    core::submodule_remove(parent.path(), "vendor/lib").unwrap();
    assert!(!parent.dir.join("vendor/lib").exists());
    assert!(!parent.dir.join(".gitmodules").exists());
    assert!(!parent.dir.join(".git/modules/vendor/lib").exists());
}
