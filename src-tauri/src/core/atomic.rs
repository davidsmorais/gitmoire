use std::collections::{HashMap, HashSet};
use std::path::Path;

use git2::{Delta, Diff, DiffOptions, Patch, Repository};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

const MAX_PREVIEW: usize = 6000;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WorkUnit {
    pub file: String,
    pub id: u32,
    pub kind: String,
    pub header: Option<String>,
    pub preview: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WorkUnitFile {
    pub path: String,
    pub status: String,
    pub splittable: bool,
    pub units: Vec<WorkUnit>,
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UnitRef {
    pub file: String,
    pub id: u32,
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BatchCommit {
    pub message: String,
    pub units: Vec<UnitRef>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CreatedCommit {
    pub oid: String,
    pub message: String,
    pub files: Vec<String>,
}

fn workdir_diff(repo: &Repository) -> AppResult<Diff<'_>> {
    let head_tree = repo.head().ok().and_then(|h| h.peel_to_tree().ok());
    let mut opts = DiffOptions::new();
    opts.include_untracked(true)
        .show_untracked_content(true)
        .recurse_untracked_dirs(true)
        .context_lines(3);
    Ok(repo.diff_tree_to_workdir_with_index(head_tree.as_ref(), Some(&mut opts))?)
}

fn clip_preview(text: &str) -> String {
    if text.len() <= MAX_PREVIEW {
        return text.to_string();
    }
    let mut end = MAX_PREVIEW;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}…(truncated)", &text[..end])
}

fn status_name(delta: &git2::DiffDelta) -> &'static str {
    match delta.status() {
        Delta::Added | Delta::Untracked => "added",
        Delta::Deleted => "deleted",
        Delta::Typechange => "typechange",
        Delta::Renamed => "renamed",
        Delta::Copied => "copied",
        _ => "modified",
    }
}

fn whole_preview(repo: &Repository, path: &str, status: &str) -> String {
    match status {
        "added" => repo
            .workdir()
            .and_then(|w| std::fs::read_to_string(w.join(path)).ok())
            .map(|content| clip_preview(&content))
            .unwrap_or_default(),
        "deleted" => "(file deleted)".to_string(),
        _ => String::new(),
    }
}

fn hunk_preview(patch: &Patch<'_>, hunk_index: usize) -> AppResult<(String, String)> {
    let (hunk, line_count) = patch.hunk(hunk_index)?;
    let header = String::from_utf8_lossy(hunk.header())
        .trim_end()
        .to_string();
    let mut preview = String::new();
    for line in 0..line_count {
        let item = patch.line_in_hunk(hunk_index, line)?;
        if !matches!(item.origin(), '+' | '-') {
            continue;
        }
        preview.push(item.origin());
        preview.push_str(String::from_utf8_lossy(item.content()).trim_end_matches('\n'));
        preview.push('\n');
    }
    Ok((header, clip_preview(&preview)))
}

fn inventory(repo: &Repository) -> AppResult<Vec<WorkUnitFile>> {
    let diff = workdir_diff(repo)?;
    let mut files: Vec<WorkUnitFile> = Vec::new();
    for index in 0..diff.deltas().len() {
        let Some(delta) = diff.get_delta(index) else {
            continue;
        };
        let Some(path) = delta.new_file().path().or_else(|| delta.old_file().path()) else {
            continue;
        };
        let path = path.to_string_lossy().to_string();
        let status = status_name(&delta);
        let binary = delta.flags().is_binary();
        // LFS paths are whole-file units: hunks of a pointer file are meaningless.
        let lfs = super::lfs::is_tracked(repo, &path);
        let splittable = !binary && !lfs && status == "modified";
        let mut units: Vec<WorkUnit> = Vec::new();
        if splittable {
            if let Some(patch) = Patch::from_diff(&diff, index)? {
                for hunk_index in 0..patch.num_hunks() {
                    let (header, preview) = hunk_preview(&patch, hunk_index)?;
                    units.push(WorkUnit {
                        file: path.clone(),
                        id: hunk_index as u32,
                        kind: "hunk".to_string(),
                        header: Some(header),
                        preview,
                    });
                }
            }
        }
        if units.is_empty() {
            units.push(WorkUnit {
                file: path.clone(),
                id: 0,
                kind: "whole".to_string(),
                header: None,
                preview: if binary {
                    "(binary file)".to_string()
                } else {
                    whole_preview(repo, &path, status)
                },
            });
        }
        files.push(WorkUnitFile {
            path,
            status: status.to_string(),
            splittable,
            units,
        });
    }
    Ok(files)
}

pub fn workdir_units(path: &str) -> AppResult<Vec<WorkUnitFile>> {
    let repo = super::repo::open(path)?;
    inventory(&repo)
}

fn reset_index_to_head(repo: &Repository) -> AppResult<()> {
    match repo.head() {
        Ok(head) => {
            let obj = head.peel(git2::ObjectType::Commit)?;
            repo.reset_default(Some(&obj), ["*"])?;
        }
        Err(_) => {
            let mut index = repo.index()?;
            index.clear()?;
            index.write()?;
        }
    }
    Ok(())
}

fn stage_whole(repo: &Repository, file: &str) -> AppResult<()> {
    let mut index = repo.index()?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("bare repository"))?;
    if workdir.join(file).symlink_metadata().is_ok() {
        index.add_path(Path::new(file))?;
    } else {
        index.remove_path(Path::new(file))?;
    }
    index.write()?;
    Ok(())
}

/// Stages a whole LFS file. With git-lfs usable the git CLI runs the clean
/// filter, so the index gets a pointer; otherwise it falls back to `stage_whole`
/// and the commit guard decides. Deletions always go through `stage_whole`.
fn stage_lfs_whole(repo: &Repository, cli_workdir: Option<&str>, file: &str) -> AppResult<()> {
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("bare repository"))?;
    let exists = workdir.join(file).symlink_metadata().is_ok();
    match cli_workdir {
        Some(cli) if exists => {
            if let Some((_, reason)) = super::lfs::add_paths(cli, &[file.to_string()]).first() {
                return Err(AppError::other(format!("could not stage {file}: {reason}")));
            }
            // git wrote the index on disk; reload so the in-process handle sees it.
            let mut index = repo.index()?;
            index.read(true)?;
            Ok(())
        }
        _ => stage_whole(repo, file),
    }
}

pub fn commit_batch(
    path: &str,
    commits: Vec<BatchCommit>,
    confirm_lfs: bool,
) -> AppResult<Vec<CreatedCommit>> {
    if commits.is_empty() {
        return Err(AppError::other("the commit plan is empty"));
    }
    let repo = super::repo::open(path)?;
    if repo.state() != git2::RepositoryState::Clean {
        return Err(AppError::other(
            "atomic commits need a clean repository — finish or abort the in-progress merge, rebase or cherry-pick first",
        ));
    }

    // Everything that can reject the plan runs before the index is touched, so a
    // rejected plan leaves the user's staged state exactly as it was.
    let files = inventory(&repo)?;
    let mut splittable: HashMap<String, bool> = HashMap::new();
    let mut valid: HashMap<String, HashSet<u32>> = HashMap::new();
    let mut lfs_paths: HashSet<String> = HashSet::new();
    let mut deleted: HashSet<String> = HashSet::new();
    for file in &files {
        splittable.insert(file.path.clone(), file.splittable);
        valid.insert(file.path.clone(), file.units.iter().map(|u| u.id).collect());
        if super::lfs::is_tracked(&repo, &file.path) {
            lfs_paths.insert(file.path.clone());
        }
        if file.status == "deleted" {
            deleted.insert(file.path.clone());
        }
    }

    let mut claimed: HashSet<String> = HashSet::new();
    let mut planned_lfs: Vec<String> = Vec::new();
    for commit in &commits {
        for unit in &commit.units {
            if lfs_paths.contains(&unit.file) {
                if unit.id != 0 {
                    return Err(AppError::coded(
                        "lfs_unsupported",
                        format!(
                            "{} is tracked by Git LFS, so only the whole file can be committed. Include the file as a whole instead of one of its changes.",
                            unit.file
                        ),
                    ));
                }
                if !planned_lfs.contains(&unit.file) {
                    planned_lfs.push(unit.file.clone());
                }
            }
            let ids = valid.get(&unit.file).ok_or_else(|| {
                AppError::other(format!("unknown file in the plan: {}", unit.file))
            })?;
            if !ids.contains(&unit.id) {
                return Err(AppError::other(format!(
                    "unknown change {} in {}",
                    unit.id, unit.file
                )));
            }
            if !claimed.insert(format!("{}\n{}", unit.file, unit.id)) {
                return Err(AppError::other(format!(
                    "change {} in {} appears in more than one commit",
                    unit.id, unit.file
                )));
            }
        }
    }

    // Without a usable git-lfs the planned LFS files would be stored as raw blobs.
    // Refuse before touching the index unless the user confirmed that.
    let lfs_cli = if planned_lfs.is_empty() {
        None
    } else {
        super::lfs::pointer_cli_workdir(&repo)
    };
    if lfs_cli.is_none() && !confirm_lfs {
        let raw: Vec<String> = planned_lfs
            .iter()
            .filter(|file| !deleted.contains(*file))
            .cloned()
            .collect();
        super::lfs::raw_blob_error(&raw)?;
    }

    let signature = super::commit::default_signature(&repo)?;
    reset_index_to_head(&repo)?;

    let mut staged: HashMap<String, Vec<u32>> = HashMap::new();
    let mut parent = repo.head().ok().and_then(|h| h.peel_to_commit().ok());
    let mut created: Vec<CreatedCommit> = Vec::new();

    for commit in &commits {
        let message = commit.message.trim();
        if message.is_empty() {
            return Err(AppError::other("an atomic commit has an empty message"));
        }
        let mut touched: Vec<String> = Vec::new();
        let mut touched_lfs: Vec<String> = Vec::new();
        for unit in &commit.units {
            if lfs_paths.contains(&unit.file) {
                stage_lfs_whole(&repo, lfs_cli.as_deref(), &unit.file)?;
                touched_lfs.push(unit.file.clone());
            } else if *splittable.get(&unit.file).unwrap_or(&false) {
                let done = staged.entry(unit.file.clone()).or_default();
                let live = unit.id - done.iter().filter(|id| **id < unit.id).count() as u32;
                super::stage::stage_hunk_in_repo(&repo, &unit.file, live as usize)?;
                done.push(unit.id);
            } else {
                stage_whole(&repo, &unit.file)?;
            }
            if !touched.contains(&unit.file) {
                touched.push(unit.file.clone());
            }
        }

        // Check the staged blobs too: a misconfigured filter can still store raw blobs.
        if !confirm_lfs {
            let index = repo.index()?;
            let raw: Vec<String> = touched_lfs
                .iter()
                .filter(|file| super::lfs::raw_in_index(&repo, &index, file))
                .cloned()
                .collect();
            super::lfs::raw_blob_error(&raw)?;
        }

        let tree_oid = {
            let mut index = repo.index()?;
            index.write()?;
            index.write_tree()?
        };
        let tree = repo.find_tree(tree_oid)?;
        let parents: Vec<&git2::Commit> = parent.iter().collect();
        let oid = super::sign::create_commit(
            &repo,
            Some("HEAD"),
            &signature,
            &signature,
            message,
            &tree,
            &parents,
        )?;
        parent = repo.find_commit(oid).ok();
        created.push(CreatedCommit {
            oid: oid.to_string(),
            message: message.to_string(),
            files: touched,
        });
    }

    Ok(created)
}
