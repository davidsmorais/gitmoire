use git2::{Oid, Repository};

use crate::error::{AppError, AppResult};

use super::types::{ReflogEntry, ReflogRestoreResult, SignatureInfo};

const DEFAULT_LIMIT: usize = 100;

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
            super::branch::reset(path, &canonical, "hard")?;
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
