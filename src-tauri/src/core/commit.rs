use git2::Repository;

use crate::error::{AppError, AppResult};

use super::types::OpOutcome;

pub(crate) fn default_signature(repo: &Repository) -> AppResult<git2::Signature<'static>> {
    repo.signature().map_err(|_| {
        AppError::other("Git identity is not configured. Set user.name and user.email in Settings.")
    })
}

fn git_commit_via_cli(path: &str, amend: bool, message: Option<&str>) -> AppResult<String> {
    let workdir = {
        let repo = super::repo::open(path)?;
        repo.workdir()
            .ok_or_else(|| AppError::other("cannot commit in a bare repository"))?
            .to_path_buf()
    };
    let mut command = crate::proc::hidden("git");
    command
        .current_dir(&workdir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("NO_COLOR", "1")
        .env("CLICOLOR", "0")
        .env("TERM", "dumb")
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .arg("commit");
    if amend {
        command.arg("--amend");
    }
    match message {
        Some(_) => {
            command.args(["--file", "-"]);
        }
        None => {
            command.arg("--no-edit");
        }
    }
    let mut child = command
        .spawn()
        .map_err(|e| AppError::other(format!("could not run git commit: {e}")))?;
    if let Some(text) = message {
        if let Some(mut stdin) = child.stdin.take() {
            use std::io::Write;
            let _ = stdin.write_all(text.as_bytes());
        }
    }
    let output = child.wait_with_output()?;
    if !output.status.success() {
        let mut combined = String::from_utf8_lossy(&output.stdout).to_string();
        combined.push_str(&String::from_utf8_lossy(&output.stderr));
        let trimmed = combined.trim().to_string();
        return Err(AppError::HookFailed(if trimmed.is_empty() {
            "A git hook rejected the commit.".to_string()
        } else {
            trimmed
        }));
    }
    let repo = super::repo::open(path)?;
    let oid = repo.head()?.peel_to_commit()?.id().to_string();
    Ok(oid)
}

pub fn commit_checked(
    path: &str,
    message: &str,
    run_hooks: bool,
    confirm_lfs: bool,
) -> AppResult<String> {
    super::lfs::ensure_confirmed(path, confirm_lfs)?;
    commit(path, message, run_hooks)
}

pub fn amend_checked(
    path: &str,
    message: Option<&str>,
    no_verify: bool,
    run_hooks: bool,
    confirm_lfs: bool,
) -> AppResult<String> {
    super::lfs::ensure_confirmed(path, confirm_lfs)?;
    amend(path, message, no_verify, run_hooks)
}

pub fn commit(path: &str, message: &str, run_hooks: bool) -> AppResult<String> {
    if run_hooks {
        return git_commit_via_cli(path, false, Some(message));
    }
    let mut repo = super::repo::open(path)?;
    let sig = default_signature(&repo)?;

    let is_merge = repo.state() == git2::RepositoryState::Merge;
    let mut merge_oids: Vec<git2::Oid> = Vec::new();
    if is_merge {
        repo.mergehead_foreach(|oid| {
            merge_oids.push(*oid);
            true
        })?;
    }

    let mut index = repo.index()?;
    let tree_oid = index.write_tree()?;
    if !is_merge {
        let head_tree = repo
            .head()
            .ok()
            .and_then(|head| head.peel_to_tree().ok())
            .map(|tree| tree.id());
        if head_tree == Some(tree_oid) {
            return Err(AppError::other(
                "Nothing staged — stage changes before committing",
            ));
        }
    }
    drop(index);

    let oid = {
        let tree = repo.find_tree(tree_oid)?;
        let mut parents: Vec<git2::Commit> = repo
            .head()
            .ok()
            .and_then(|h| h.peel_to_commit().ok())
            .into_iter()
            .collect();
        for merge_oid in merge_oids {
            if let Ok(commit) = repo.find_commit(merge_oid) {
                parents.push(commit);
            }
        }
        let parent_refs: Vec<&git2::Commit> = parents.iter().collect();
        super::sign::create_commit(
            &repo,
            Some("HEAD"),
            &sig,
            &sig,
            message,
            &tree,
            &parent_refs,
        )?
    };

    if is_merge {
        repo.cleanup_state()?;
    }
    Ok(oid.to_string())
}

pub fn merge_message(path: &str) -> AppResult<Option<String>> {
    let repo = super::repo::open(path)?;
    if repo.state() != git2::RepositoryState::Merge {
        return Ok(None);
    }
    let Ok(raw) = std::fs::read_to_string(repo.path().join("MERGE_MSG")) else {
        return Ok(None);
    };
    let message = raw
        .lines()
        .filter(|line| !line.starts_with('#'))
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string();
    Ok((!message.is_empty()).then_some(message))
}

pub fn revert(path: &str, oid: &str) -> AppResult<OpOutcome> {
    super::misc::with_submodule_sync(path, || revert_impl(path, oid))
}

fn revert_impl(path: &str, oid: &str) -> AppResult<OpOutcome> {
    let repo = super::repo::open(path)?;
    let sig = default_signature(&repo)?;
    let commit = repo.find_commit(git2::Oid::from_str(oid)?)?;

    let mut opts = git2::RevertOptions::new();
    if commit.parent_count() > 1 {
        opts.mainline(1);
    }
    repo.revert(&commit, Some(&mut opts))?;

    if repo.index()?.has_conflicts() {
        return Ok(OpOutcome {
            status: "conflicts".into(),
            message: "Revert has conflicts to resolve".into(),
        });
    }

    let mut index = repo.index()?;
    let tree = repo.find_tree(index.write_tree()?)?;
    let head = repo.head()?.peel_to_commit()?;
    let summary = commit.summary().unwrap_or("").to_string();
    let full_oid = commit.id().to_string();
    super::sign::create_commit(
        &repo,
        Some("HEAD"),
        &sig,
        &sig,
        &format!("Revert \"{summary}\"\n\nThis reverts commit {full_oid}."),
        &tree,
        &[&head],
    )?;
    repo.cleanup_state()?;
    Ok(OpOutcome {
        status: "ok".into(),
        message: format!("Reverted {}", &oid[..8.min(oid.len())]),
    })
}

pub fn amend(
    path: &str,
    message: Option<&str>,
    no_verify: bool,
    run_hooks: bool,
) -> AppResult<String> {
    if run_hooks && !no_verify {
        return git_commit_via_cli(path, true, message);
    }
    let _ = no_verify;
    let repo = super::repo::open(path)?;
    let head = repo
        .head()
        .map_err(|_| AppError::other("nothing to amend: repository has no commits"))?;
    let commit = head.peel_to_commit()?;
    let mut index = repo.index()?;
    let tree_oid = index.write_tree()?;
    let tree = repo.find_tree(tree_oid)?;
    if super::sign::signing_config(&repo)?.is_none() {
        let oid = commit.amend(Some("HEAD"), None, None, None, message, Some(&tree))?;
        return Ok(oid.to_string());
    }
    let message = message
        .map(str::to_string)
        .unwrap_or_else(|| String::from_utf8_lossy(commit.message_bytes()).into_owned());
    let author = commit.author();
    let committer = commit.committer();
    let parents: Vec<git2::Commit> = commit.parents().collect();
    let parent_refs: Vec<&git2::Commit> = parents.iter().collect();
    let oid = super::sign::create_commit(
        &repo,
        Some("HEAD"),
        &author,
        &committer,
        &message,
        &tree,
        &parent_refs,
    )?;
    Ok(oid.to_string())
}

pub fn amend_message(path: &str, message: &str) -> AppResult<String> {
    let repo = super::repo::open(path)?;
    let head = repo
        .head()
        .map_err(|_| AppError::other("nothing to amend: repository has no commits"))?;
    let commit = head.peel_to_commit()?;
    let tree = commit.tree()?;
    let author = commit.author();
    let committer = commit.committer();
    if super::sign::signing_config(&repo)?.is_none() {
        let oid = commit.amend(
            Some("HEAD"),
            Some(&author),
            Some(&committer),
            None,
            Some(message),
            Some(&tree),
        )?;
        return Ok(oid.to_string());
    }
    let parents: Vec<git2::Commit> = commit.parents().collect();
    let parent_refs: Vec<&git2::Commit> = parents.iter().collect();
    let oid = super::sign::create_commit(
        &repo,
        Some("HEAD"),
        &author,
        &committer,
        message,
        &tree,
        &parent_refs,
    )?;
    Ok(oid.to_string())
}
