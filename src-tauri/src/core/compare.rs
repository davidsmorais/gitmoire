use std::collections::{HashMap, HashSet};

use git2::{Oid, Repository, Sort};
use serde::Serialize;

use crate::error::{AppError, AppResult};

use super::diff::{range_file_diff, range_files};
use super::history::commit_info;
use super::types::{CommitFileInfo, CommitInfo, FileDiff};

const LIST_CAP: usize = 200;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompareResult {
    pub base_oid: String,
    pub head_oid: String,
    pub merge_base: Option<String>,
    pub ahead: Vec<CommitInfo>,
    pub behind: Vec<CommitInfo>,
    pub ahead_count: usize,
    pub behind_count: usize,
    pub files: Vec<CommitFileInfo>,
}

fn resolve(repo: &Repository, name: &str) -> AppResult<Oid> {
    if let Ok(reference) = super::branch::resolve_branch_ref(repo, name) {
        return Ok(reference.peel_to_commit()?.id());
    }
    if let Ok(reference) = repo.find_reference(name) {
        return Ok(reference.peel_to_commit()?.id());
    }
    Ok(repo.revparse_single(name)?.peel_to_commit()?.id())
}

fn exclusive_commits(
    repo: &Repository,
    include: Oid,
    exclude: Oid,
) -> AppResult<(Vec<CommitInfo>, usize)> {
    let mut walk = repo.revwalk()?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)?;
    walk.push(include)?;
    walk.hide(exclude)?;
    let decorations = HashMap::new();
    let on_remote = HashSet::new();
    let mut listed = Vec::new();
    let mut total = 0usize;
    for oid in walk {
        let oid = oid?;
        total += 1;
        if listed.len() < LIST_CAP {
            let commit = repo.find_commit(oid)?;
            listed.push(commit_info(&commit, &decorations, None, &on_remote));
        }
    }
    Ok((listed, total))
}

pub fn compare(path: &str, base: &str, head: &str) -> AppResult<CompareResult> {
    let repo = super::repo::open(path)?;
    let base_oid = resolve(&repo, base)?;
    let head_oid = resolve(&repo, head)?;
    let merge_base = repo.merge_base(base_oid, head_oid).ok();
    let (ahead, ahead_count) = exclusive_commits(&repo, head_oid, base_oid)?;
    let (behind, behind_count) = exclusive_commits(&repo, base_oid, head_oid)?;
    let files = match merge_base {
        Some(mb) => range_files(&repo, &mb.to_string(), &head_oid.to_string())?,
        None => range_files(&repo, &base_oid.to_string(), &head_oid.to_string())?,
    };
    Ok(CompareResult {
        base_oid: base_oid.to_string(),
        head_oid: head_oid.to_string(),
        merge_base: merge_base.map(|o| o.to_string()),
        ahead,
        behind,
        ahead_count,
        behind_count,
        files,
    })
}

pub fn compare_file_diff(
    path: &str,
    base_oid: &str,
    head_oid: &str,
    file: &str,
    old_path: Option<&str>,
    context_lines: u32,
) -> AppResult<FileDiff> {
    if base_oid.is_empty() || head_oid.is_empty() {
        return Err(AppError::other("missing comparison endpoints"));
    }
    range_file_diff(path, base_oid, head_oid, file, old_path, context_lines)
}
