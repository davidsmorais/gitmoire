use std::collections::{HashMap, HashSet};

use git2::{Oid, Repository};
use serde::Serialize;

use crate::error::{AppError, AppResult};

use super::types::{ReflogEntry, ReflogRestoreResult, SignatureInfo};

const DEFAULT_LIMIT: usize = 100;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub commits: Vec<super::types::CommitInfo>,
    pub diffs: Vec<super::types::FileDiff>,
    pub gained: Option<usize>,
    pub lost: Option<usize>,
}

pub fn preview(path: &str, old_oid: &str, new_oid: &str) -> AppResult<Preview> {
    let repo = super::repo::open(path)?;
    let old = Oid::from_str(old_oid)?;
    let new = Oid::from_str(new_oid)?;
    let commit = repo.find_commit(new)?;
    let after = commit.tree()?;
    let (before, counts) = if old.is_zero() {
        (None, Some((1, 0)))
    } else if let Ok(previous) = repo.find_commit(old) {
        (
            Some(previous.tree()?),
            Some(repo.graph_ahead_behind(new, old)?),
        )
    } else {
        (Some(after.clone()), None)
    };
    let mut walk = repo.revwalk()?;
    walk.set_sorting(git2::Sort::TOPOLOGICAL | git2::Sort::TIME)?;
    walk.push(new)?;
    let commits = walk
        .take(18)
        .map(|oid| {
            let commit = repo.find_commit(oid?)?;
            Ok(super::history::commit_info(
                &commit,
                &HashMap::new(),
                Some(new),
                &HashSet::new(),
            ))
        })
        .collect::<AppResult<_>>()?;
    Ok(Preview {
        commits,
        diffs: super::diff::snapshot_diff(&repo, before.as_ref(), &after)?,
        gained: counts.map(|p| p.0),
        lost: counts.map(|p| p.1),
    })
}

fn resolve_refname(repo: &Repository, refname: Option<&str>) -> String {
    match refname {
        None => "HEAD".to_string(),
        Some(name) if name.is_empty() || name == "HEAD" => "HEAD".to_string(),
        Some(name) if name.starts_with("refs/") => name.to_string(),
        Some(name) => {
            let local = format!("refs/heads/{name}");
            if repo.find_reference(&local).is_ok() {
                local
            } else {
                name.to_string()
            }
        }
    }
}

fn branch_tips(repo: &Repository) -> Vec<Oid> {
    let mut tips = Vec::new();
    if let Ok(head) = repo.head() {
        if let Some(target) = head.target() {
            if !target.is_zero() {
                tips.push(target);
            }
        }
    }
    let Ok(branches) = repo.branches(None) else {
        return tips;
    };
    for entry in branches.flatten() {
        let Ok(reference) = entry.0.get().resolve() else {
            continue;
        };
        if let Some(target) = reference.target() {
            if !target.is_zero() && !tips.contains(&target) {
                tips.push(target);
            }
        }
    }
    tips
}

fn is_reachable(repo: &Repository, oid: Oid, tips: &[Oid]) -> bool {
    if oid.is_zero() {
        return false;
    }
    for tip in tips {
        if *tip == oid {
            return true;
        }
        if repo.graph_descendant_of(*tip, oid).unwrap_or(false) {
            return true;
        }
    }
    false
}

pub fn list(
    path: &str,
    refname: Option<&str>,
    limit: usize,
    skip: usize,
) -> AppResult<Vec<ReflogEntry>> {
    let repo = super::repo::open(path)?;
    let resolved = resolve_refname(&repo, refname);
    let log = repo.reflog(&resolved)?;
    let tips = branch_tips(&repo);
    let total = log.len();
    let limit = if limit == 0 { DEFAULT_LIMIT } else { limit };
    let mut entries = Vec::new();
    for index in skip..total.min(skip.saturating_add(limit)) {
        let Some(item) = log.get(index) else {
            continue;
        };
        let signature = item.committer();
        entries.push(ReflogEntry {
            index,
            old_oid: item.id_old().to_string(),
            new_oid: item.id_new().to_string(),
            message: item.message().unwrap_or("").to_string(),
            committer: SignatureInfo {
                name: signature.name().unwrap_or("").to_string(),
                email: signature.email().unwrap_or("").to_string(),
                time: signature.when().seconds(),
            },
            time: signature.when().seconds(),
            reachable: is_reachable(&repo, item.id_new(), &tips),
            refname: resolved.clone(),
        });
    }
    Ok(entries)
}

fn unique_branch_name(repo: &Repository, base: &str) -> String {
    if repo.find_branch(base, git2::BranchType::Local).is_err() {
        return base.to_string();
    }
    for n in 2..100 {
        let candidate = format!("{base}-{n}");
        if repo
            .find_branch(&candidate, git2::BranchType::Local)
            .is_err()
        {
            return candidate;
        }
    }
    base.to_string()
}

pub fn restore(
    path: &str,
    oid: &str,
    mode: &str,
    branch_name: Option<&str>,
) -> AppResult<ReflogRestoreResult> {
    let parsed = Oid::from_str(oid)?;
    let canonical = parsed.to_string();
    match mode {
        "branch" => {
            let repo = super::repo::open(path)?;
            let short = canonical.chars().take(7).collect::<String>();
            let base = match branch_name {
                Some(name) if !name.trim().is_empty() => name.trim().to_string(),
                _ => format!("recovered/{short}"),
            };
            let name = unique_branch_name(&repo, &base);
            drop(repo);
            super::branch::create(path, &name, Some(&canonical), false)?;
            Ok(ReflogRestoreResult {
                mode: mode.to_string(),
                oid: canonical,
                branch: Some(name),
            })
        }
        "checkout" => {
            super::branch::checkout_detached(path, &canonical)?;
            Ok(ReflogRestoreResult {
                mode: mode.to_string(),
                oid: canonical,
                branch: None,
            })
        }
        "reset-hard" | "reset" => {
            let repo = super::repo::open(path)?;
            let mut status_opts = git2::StatusOptions::new();
            status_opts
                .include_untracked(true)
                .recurse_untracked_dirs(true);
            if repo.state() != git2::RepositoryState::Clean
                || !repo.statuses(Some(&mut status_opts))?.is_empty()
            {
                return Err(AppError::other(
                    "commit or stash working changes before resetting",
                ));
            }
            let target = repo.find_commit(parsed)?;
            super::misc::with_submodule_sync(path, || {
                let mut checkout = git2::build::CheckoutBuilder::new();
                checkout.safe().overwrite_ignored(false);
                repo.checkout_tree(target.as_object(), Some(&mut checkout))?;
                repo.reset(target.as_object(), git2::ResetType::Soft, None)?;
                let _ = super::lfs::smudge_repo(&repo);
                Ok(())
            })?;
            Ok(ReflogRestoreResult {
                mode: "reset-hard".to_string(),
                oid: canonical,
                branch: None,
            })
        }
        other => Err(AppError::other(format!(
            "unknown reflog restore mode: {other}"
        ))),
    }
}
