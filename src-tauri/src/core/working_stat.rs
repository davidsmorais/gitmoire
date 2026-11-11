use std::collections::HashMap;

use git2::{Delta, DiffFindOptions, DiffOptions, Patch, Status, StatusOptions};
use serde::Serialize;

use crate::error::AppResult;

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkingStatFile {
    pub path: String,
    pub old_path: Option<String>,
    pub status: String,
    pub staged: bool,
    pub unstaged: bool,
    pub additions: u32,
    pub deletions: u32,
    pub is_binary: bool,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct WorkingStat {
    pub files: Vec<WorkingStatFile>,
    pub additions: u32,
    pub deletions: u32,
}

const STAGED_MASK: Status = Status::from_bits_truncate(
    Status::INDEX_NEW.bits()
        | Status::INDEX_MODIFIED.bits()
        | Status::INDEX_DELETED.bits()
        | Status::INDEX_RENAMED.bits()
        | Status::INDEX_TYPECHANGE.bits(),
);

const UNSTAGED_MASK: Status = Status::from_bits_truncate(
    Status::WT_NEW.bits()
        | Status::WT_MODIFIED.bits()
        | Status::WT_DELETED.bits()
        | Status::WT_RENAMED.bits()
        | Status::WT_TYPECHANGE.bits(),
);

fn kind_of(delta: Delta) -> &'static str {
    match delta {
        Delta::Added | Delta::Untracked => "new",
        Delta::Deleted => "deleted",
        Delta::Renamed | Delta::Copied => "renamed",
        _ => "modified",
    }
}

fn status_flags(repo: &git2::Repository) -> AppResult<HashMap<String, (bool, bool)>> {
    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(true)
        .renames_head_to_index(true);
    let statuses = repo.statuses(Some(&mut opts))?;
    let mut map = HashMap::new();
    for entry in statuses.iter() {
        let s = entry.status();
        let flags = (s.intersects(STAGED_MASK), s.intersects(UNSTAGED_MASK));
        if let Some(p) = entry.path() {
            map.insert(p.to_string(), flags);
        }
        if let Some(p) = entry
            .head_to_index()
            .and_then(|d| d.new_file().path())
            .and_then(|p| p.to_str())
        {
            map.entry(p.to_string()).or_insert(flags);
        }
    }
    Ok(map)
}

const MAX_STAT_BYTES: u64 = 2 * 1024 * 1024;

pub fn working_stat(path: &str) -> AppResult<WorkingStat> {
    let repo = super::repo::open(path)?;
    let head_tree = match repo.head() {
        Ok(head) => Some(head.peel_to_tree()?),
        Err(_) => None,
    };
    let mut opts = DiffOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(true)
        .show_untracked_content(true);
    let mut diff = repo.diff_tree_to_workdir_with_index(head_tree.as_ref(), Some(&mut opts))?;
    let mut find = DiffFindOptions::new();
    find.renames(true);
    diff.find_similar(Some(&mut find))?;

    let flags = status_flags(&repo)?;
    let mut stat = WorkingStat::default();
    for idx in 0..diff.deltas().len() {
        let Some(delta) = diff.get_delta(idx) else {
            continue;
        };
        let new_path = delta.new_file().path().and_then(|p| p.to_str());
        let old_path = delta.old_file().path().and_then(|p| p.to_str());
        let Some(file_path) = new_path.or(old_path) else {
            continue;
        };
        let kind = kind_of(delta.status());
        let oversized = delta.new_file().size().max(delta.old_file().size()) > MAX_STAT_BYTES;
        let mut is_binary = oversized || delta.flags().is_binary();
        let (mut additions, mut deletions) = (0u32, 0u32);
        if !oversized {
            if let Ok(Some(patch)) = Patch::from_diff(&diff, idx) {
                if patch.delta().flags().is_binary() {
                    is_binary = true;
                } else {
                    let (_, a, d) = patch.line_stats()?;
                    additions = a as u32;
                    deletions = d as u32;
                }
            }
        }
        let (staged, unstaged) = flags.get(file_path).copied().unwrap_or((false, true));
        let renamed_from = if kind == "renamed" {
            old_path.map(String::from)
        } else {
            None
        };
        stat.additions += additions;
        stat.deletions += deletions;
        stat.files.push(WorkingStatFile {
            path: file_path.to_string(),
            old_path: renamed_from,
            status: kind.to_string(),
            staged,
            unstaged,
            additions,
            deletions,
            is_binary,
        });
    }
    stat.files.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(stat)
}
