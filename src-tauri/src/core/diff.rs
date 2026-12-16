use base64::Engine;
use git2::{Delta, Diff, DiffOptions, Patch, Repository};

use crate::error::{AppError, AppResult};

use super::types::{CommitFileInfo, DiffHunk, DiffLine, FileDiff};

const IMAGE_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svg", "avif",
];

pub fn is_image_path(path: &str) -> bool {
    path.rsplit('.')
        .next()
        .map(|ext| IMAGE_EXTENSIONS.contains(&ext.to_lowercase().as_str()))
        .unwrap_or(false)
}

#[derive(Clone, Copy, PartialEq)]
pub enum DiffTarget {
    Unstaged,
    Staged,
}

fn base_opts(file: Option<&str>, context_lines: u32, ignore_whitespace: bool) -> DiffOptions {
    let mut opts = DiffOptions::new();
    let context_lines = context_lines.min(10_000_000);
    opts.context_lines(context_lines)
        .include_untracked(true)
        .show_untracked_content(true)
        .recurse_untracked_dirs(true);
    if ignore_whitespace {
        opts.ignore_whitespace(true);
    }
    if let Some(f) = file {
        opts.pathspec(f);
    }
    opts
}

fn make_diff<'a>(
    repo: &'a Repository,
    target: DiffTarget,
    file: Option<&str>,
    context_lines: u32,
    ignore_whitespace: bool,
) -> AppResult<Diff<'a>> {
    let mut opts = base_opts(file, context_lines, ignore_whitespace);
    let diff = match target {
        DiffTarget::Unstaged => repo.diff_index_to_workdir(None, Some(&mut opts))?,
        DiffTarget::Staged => {
            let head_tree = repo.head().ok().and_then(|h| h.peel_to_tree().ok());
            repo.diff_tree_to_index(head_tree.as_ref(), None, Some(&mut opts))?
        }
    };
    Ok(diff)
}

pub const DIFF_LINE_CAP: usize = 20_000;

pub(super) fn snapshot_diff(
    repo: &Repository,
    before: Option<&git2::Tree<'_>>,
    after: &git2::Tree<'_>,
) -> AppResult<Vec<FileDiff>> {
    let diff = repo.diff_tree_to_tree(before, Some(after), None)?;
    (0..diff.deltas().len())
        .map(|i| file_diff_from(repo, &diff, i, false, cap_for(false)))
        .collect()
}

struct PatchHunks {
    hunks: Vec<DiffHunk>,
    additions: u32,
    deletions: u32,
    truncated: bool,
}

impl PatchHunks {
    fn empty() -> Self {
        PatchHunks {
            hunks: Vec::new(),
            additions: 0,
            deletions: 0,
            truncated: false,
        }
    }
}

fn hunks_from_patch(patch: &Patch, cap: Option<usize>) -> AppResult<PatchHunks> {
    let mut hunks = Vec::with_capacity(patch.num_hunks());
    let mut additions = 0u32;
    let mut deletions = 0u32;
    let mut emitted = 0usize;
    let mut truncated = false;
    'hunks: for h in 0..patch.num_hunks() {
        let (hunk, line_count) = patch.hunk(h)?;
        let mut lines = Vec::with_capacity(line_count.min(cap.unwrap_or(line_count)));
        for l in 0..line_count {
            if cap.is_some_and(|cap| emitted >= cap) {
                truncated = true;
                if !lines.is_empty() {
                    hunks.push(DiffHunk {
                        header: String::from_utf8_lossy(hunk.header())
                            .trim_end()
                            .to_string(),
                        old_start: hunk.old_start(),
                        old_lines: hunk.old_lines(),
                        new_start: hunk.new_start(),
                        new_lines: hunk.new_lines(),
                        lines,
                    });
                }
                break 'hunks;
            }
            let line = patch.line_in_hunk(h, l)?;
            if matches!(line.origin(), '<' | '>' | '=') {
                continue; // "\ No newline at end of file" markers — not real lines
            }
            let kind = match line.origin() {
                '+' => {
                    additions += 1;
                    "addition"
                }
                '-' => {
                    deletions += 1;
                    "deletion"
                }
                _ => "context",
            };
            emitted += 1;
            lines.push(DiffLine {
                kind: kind.to_string(),
                old_line_no: line.old_lineno(),
                new_line_no: line.new_lineno(),
                content: String::from_utf8_lossy(line.content())
                    .trim_end_matches('\n')
                    .to_string(),
            });
        }
        hunks.push(DiffHunk {
            header: String::from_utf8_lossy(hunk.header())
                .trim_end()
                .to_string(),
            old_start: hunk.old_start(),
            old_lines: hunk.old_lines(),
            new_start: hunk.new_start(),
            new_lines: hunk.new_lines(),
            lines,
        });
    }
    if truncated {
        let (_, adds, dels) = patch.line_stats()?;
        additions = adds as u32;
        deletions = dels as u32;
    }
    Ok(PatchHunks {
        hunks,
        additions,
        deletions,
        truncated,
    })
}

const MAX_IMAGE_BYTES: usize = 10 * 1024 * 1024;

fn blob_base64(repo: &Repository, oid: git2::Oid) -> Option<String> {
    if oid.is_zero() {
        return None;
    }
    let blob = repo.find_blob(oid).ok()?;
    if blob.content().len() > MAX_IMAGE_BYTES {
        return None;
    }
    Some(base64::engine::general_purpose::STANDARD.encode(blob.content()))
}

fn workdir_base64(repo: &Repository, path: &str) -> Option<String> {
    let full = repo.workdir()?.join(path);
    let meta = std::fs::metadata(&full).ok()?;
    if meta.len() > MAX_IMAGE_BYTES as u64 {
        return None;
    }
    std::fs::read(full)
        .ok()
        .map(|bytes| base64::engine::general_purpose::STANDARD.encode(bytes))
}

fn delta_summary(delta: &git2::DiffDelta) -> (String, Option<String>, String) {
    let new_path = delta
        .new_file()
        .path()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    let old_path = delta
        .old_file()
        .path()
        .map(|p| p.to_string_lossy().to_string())
        .filter(|p| *p != new_path && delta.status() == Delta::Renamed);
    let status = match delta.status() {
        Delta::Added | Delta::Copied | Delta::Untracked => "new",
        Delta::Deleted => "deleted",
        Delta::Renamed => "renamed",
        _ => "modified",
    }
    .to_string();
    (new_path, old_path, status)
}

fn file_diff_from(
    repo: &Repository,
    diff: &Diff,
    delta_index: usize,
    workdir_new: bool,
    cap: Option<usize>,
) -> AppResult<FileDiff> {
    let delta = diff
        .get_delta(delta_index)
        .ok_or_else(|| AppError::other("delta out of range"))?;
    let (new_path, old_path, status) = delta_summary(&delta);

    let is_binary = delta.flags().is_binary();
    let is_image = is_image_path(&new_path);

    let PatchHunks {
        hunks,
        additions,
        deletions,
        truncated,
    } = if is_binary || is_image {
        PatchHunks::empty()
    } else {
        match Patch::from_diff(diff, delta_index)? {
            Some(patch) => hunks_from_patch(&patch, cap)?,
            None => PatchHunks::empty(),
        }
    };

    let (old_image, new_image) = if is_image {
        let old = blob_base64(repo, delta.old_file().id());
        let new = if workdir_new {
            workdir_base64(repo, &new_path)
        } else {
            blob_base64(repo, delta.new_file().id())
        };
        (old, new)
    } else {
        (None, None)
    };

    Ok(FileDiff {
        path: new_path,
        old_path,
        status,
        hunks,
        is_binary,
        is_image,
        old_image,
        new_image,
        additions,
        deletions,
        truncated,
    })
}

fn cap_for(uncapped: bool) -> Option<usize> {
    if uncapped {
        None
    } else {
        Some(DIFF_LINE_CAP)
    }
}

pub fn file_diff(path: &str, file: &str, staged: bool, context_lines: u32) -> AppResult<FileDiff> {
    file_diff_opts(path, file, staged, context_lines, false, false)
}

pub fn file_diff_opts(
    path: &str,
    file: &str,
    staged: bool,
    context_lines: u32,
    uncapped: bool,
    ignore_whitespace: bool,
) -> AppResult<FileDiff> {
    let repo = super::repo::open(path)?;
    let target = if staged {
        DiffTarget::Staged
    } else {
        DiffTarget::Unstaged
    };
    let diff = make_diff(&repo, target, Some(file), context_lines, ignore_whitespace)?;
    if diff.deltas().len() == 0 {
        return Ok(FileDiff {
            path: file.to_string(),
            old_path: None,
            status: "modified".into(),
            hunks: Vec::new(),
            is_binary: false,
            is_image: is_image_path(file),
            old_image: None,
            new_image: None,
            additions: 0,
            deletions: 0,
            truncated: false,
        });
    }
    file_diff_from(&repo, &diff, 0, !staged, cap_for(uncapped))
}

fn commit_tree_diff<'a>(
    repo: &'a Repository,
    oid: &str,
    file: Option<&str>,
    old_path: Option<&str>,
    context_lines: u32,
    ignore_whitespace: bool,
) -> AppResult<Diff<'a>> {
    let commit = repo.find_commit(git2::Oid::from_str(oid)?)?;
    let tree = commit.tree()?;
    let parent_tree = commit.parent(0).ok().map(|p| p.tree()).transpose()?;

    let mut opts = base_opts(file, context_lines, ignore_whitespace);
    if let Some(old) = old_path {
        opts.pathspec(old);
    }
    let mut diff = repo.diff_tree_to_tree(parent_tree.as_ref(), Some(&tree), Some(&mut opts))?;
    let mut find_opts = git2::DiffFindOptions::new();
    find_opts.renames(true);
    diff.find_similar(Some(&mut find_opts))?;
    Ok(diff)
}

pub fn commit_diff(path: &str, oid: &str, context_lines: u32) -> AppResult<Vec<FileDiff>> {
    commit_diff_opts(path, oid, context_lines, false)
}

pub fn commit_diff_opts(
    path: &str,
    oid: &str,
    context_lines: u32,
    ignore_whitespace: bool,
) -> AppResult<Vec<FileDiff>> {
    let repo = super::repo::open(path)?;
    let diff = commit_tree_diff(&repo, oid, None, None, context_lines, ignore_whitespace)?;
    let count = diff.deltas().len();
    let mut result = Vec::with_capacity(count);
    for i in 0..count {
        result.push(file_diff_from(&repo, &diff, i, false, cap_for(false))?);
    }
    Ok(result)
}

pub fn commit_files(path: &str, oid: &str) -> AppResult<Vec<CommitFileInfo>> {
    let repo = super::repo::open(path)?;
    files_of_commit(&repo, oid)
}

pub fn files_of_commit(repo: &Repository, oid: &str) -> AppResult<Vec<CommitFileInfo>> {
    let diff = commit_tree_diff(repo, oid, None, None, 0, false)?;
    files_of_diff(&diff)
}

fn range_tree_diff<'a>(
    repo: &'a Repository,
    base_oid: &str,
    head_oid: &str,
    file: Option<&str>,
    old_path: Option<&str>,
    context_lines: u32,
) -> AppResult<Diff<'a>> {
    let base_tree = repo.find_commit(git2::Oid::from_str(base_oid)?)?.tree()?;
    let head_tree = repo.find_commit(git2::Oid::from_str(head_oid)?)?.tree()?;
    let mut opts = base_opts(file, context_lines, false);
    if let Some(old) = old_path {
        opts.pathspec(old);
    }
    let mut diff = repo.diff_tree_to_tree(Some(&base_tree), Some(&head_tree), Some(&mut opts))?;
    let mut find_opts = git2::DiffFindOptions::new();
    find_opts.renames(true);
    diff.find_similar(Some(&mut find_opts))?;
    Ok(diff)
}

pub fn range_files(
    repo: &Repository,
    base_oid: &str,
    head_oid: &str,
) -> AppResult<Vec<CommitFileInfo>> {
    let diff = range_tree_diff(repo, base_oid, head_oid, None, None, 0)?;
    files_of_diff(&diff)
}

pub fn range_file_diff(
    path: &str,
    base_oid: &str,
    head_oid: &str,
    file: &str,
    old_path: Option<&str>,
    context_lines: u32,
) -> AppResult<FileDiff> {
    let repo = super::repo::open(path)?;
    let diff = range_tree_diff(
        &repo,
        base_oid,
        head_oid,
        Some(file),
        old_path,
        context_lines,
    )?;
    for i in 0..diff.deltas().len() {
        let delta = diff
            .get_delta(i)
            .ok_or_else(|| AppError::other("delta out of range"))?;
        let matches_file = delta
            .new_file()
            .path()
            .map(|p| p.to_string_lossy() == file)
            .unwrap_or(false);
        if matches_file {
            return file_diff_from(&repo, &diff, i, false, cap_for(false));
        }
    }
    Err(AppError::other(format!(
        "{file} has no changes in this comparison"
    )))
}

fn files_of_diff(diff: &Diff) -> AppResult<Vec<CommitFileInfo>> {
    let count = diff.deltas().len();
    let mut result = Vec::with_capacity(count);
    for i in 0..count {
        let delta = diff
            .get_delta(i)
            .ok_or_else(|| AppError::other("delta out of range"))?;
        let (new_path, old_path, status) = delta_summary(&delta);
        let is_binary = delta.flags().is_binary();
        let is_image = is_image_path(&new_path);
        let (additions, deletions) = if is_binary || is_image {
            (0, 0)
        } else {
            match Patch::from_diff(diff, i)? {
                Some(patch) => {
                    let (_, adds, dels) = patch.line_stats()?;
                    (adds as u32, dels as u32)
                }
                None => (0, 0),
            }
        };
        result.push(CommitFileInfo {
            path: new_path,
            old_path,
            status,
            is_binary,
            is_image,
            additions,
            deletions,
            source_oid: None,
        });
    }
    Ok(result)
}

pub fn commit_file_diff(
    path: &str,
    oid: &str,
    file: &str,
    old_path: Option<&str>,
    context_lines: u32,
) -> AppResult<FileDiff> {
    commit_file_diff_opts(path, oid, file, old_path, context_lines, false, false)
}

pub fn commit_file_diff_opts(
    path: &str,
    oid: &str,
    file: &str,
    old_path: Option<&str>,
    context_lines: u32,
    uncapped: bool,
    ignore_whitespace: bool,
) -> AppResult<FileDiff> {
    let repo = super::repo::open(path)?;
    let diff = commit_tree_diff(
        &repo,
        oid,
        Some(file),
        old_path,
        context_lines,
        ignore_whitespace,
    )?;
    let count = diff.deltas().len();
    for i in 0..count {
        let delta = diff
            .get_delta(i)
            .ok_or_else(|| AppError::other("delta out of range"))?;
        let matches_file = delta
            .new_file()
            .path()
            .map(|p| p.to_string_lossy() == file)
            .unwrap_or(false);
        if matches_file {
            return file_diff_from(&repo, &diff, i, false, cap_for(uncapped));
        }
    }
    Ok(FileDiff {
        path: file.to_string(),
        old_path: None,
        status: "modified".into(),
        hunks: Vec::new(),
        is_binary: false,
        is_image: is_image_path(file),
        old_image: None,
        new_image: None,
        additions: 0,
        deletions: 0,
        truncated: false,
    })
}

pub fn staged_patch_text(path: &str) -> AppResult<String> {
    let repo = super::repo::open(path)?;
    let diff = make_diff(&repo, DiffTarget::Staged, None, 3, false)?;
    let mut text = String::new();
    diff.print(git2::DiffFormat::Patch, |_d, _h, line| {
        match line.origin() {
            '+' | '-' | ' ' => text.push(line.origin()),
            _ => {}
        }
        text.push_str(&String::from_utf8_lossy(line.content()));
        true
    })?;
    Ok(text)
}
