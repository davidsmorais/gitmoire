use std::collections::HashSet;
use std::path::Path;

use git2::{ApplyLocation, DiffFormat, DiffOptions, Repository};

use crate::error::{AppError, AppResult};

fn worktree_needs_git_autocrlf_sync(repo: &Repository) -> bool {
    repo.config()
        .ok()
        .and_then(|cfg| cfg.get_string("core.autocrlf").ok())
        .is_some_and(|value| value != "false")
}

fn index_worktree_sync_paths(index: &git2::Index) -> Vec<String> {
    let mut paths = Vec::new();
    let mut seen = HashSet::new();
    for entry in index.iter() {
        let path = String::from_utf8_lossy(&entry.path).into_owned();
        if index.conflict_get(Path::new(&path)).is_ok() {
            continue;
        }
        if index.get_path(Path::new(&path), 0).is_none() {
            continue;
        }
        if seen.insert(path.clone()) {
            paths.push(path);
        }
    }
    paths
}

fn sync_worktree_after_libgit2_checkout(repo: &Repository) {
    if !worktree_needs_git_autocrlf_sync(repo) {
        return;
    }
    let Some(workdir) = repo.workdir() else {
        return;
    };
    let git_root = workdir.to_string_lossy().into_owned();
    let Ok(index) = repo.index() else {
        return;
    };
    if index.is_empty() {
        return;
    }
    let paths = index_worktree_sync_paths(&index);
    if paths.is_empty() {
        return;
    }
    let index_has_unmerged = index.has_conflicts();
    if index_has_unmerged {
        for path in paths {
            let _ = super::patch::run_git(
                &git_root,
                &["checkout", "HEAD", "--", &path],
                None,
            );
        }
    } else {
        let _ = super::patch::run_git(&git_root, &["restore", "--worktree", "--", "."], None);
    }
}

pub fn stage_file(path: &str, file: &str) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    if super::lfs::is_tracked(&repo, file) {
        if let Some(cli_workdir) = super::lfs::cli_workdir(&repo) {
            return match super::lfs::add_paths(&cli_workdir, &[file.to_string()]).first() {
                None => Ok(()),
                Some((_, reason)) => {
                    Err(AppError::other(format!("could not stage {file}: {reason}")))
                }
            };
        }
    }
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

pub fn stage_files(path: &str, files: &[String]) -> AppResult<Vec<String>> {
    let repo = super::repo::open(path)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("bare repository"))?
        .to_path_buf();
    let mut index = repo.index()?;
    let mut failed: Vec<String> = Vec::new();
    let mut cli_files: Vec<String> = Vec::new();
    let dirs_need_cli =
        files.iter().any(|f| is_real_dir(&workdir.join(f))) && super::lfs::detected(&repo);
    let file_needs_cli = files.iter().any(|f| super::lfs::is_tracked(&repo, f));
    let cli_workdir = if dirs_need_cli || file_needs_cli {
        super::lfs::cli_workdir(&repo)
    } else {
        None
    };
    for file in files {
        let rel = Path::new(file);
        let full = workdir.join(rel);
        let is_dir = is_real_dir(&full);
        let via_cli = cli_workdir.is_some()
            && if is_dir {
                dirs_need_cli
            } else {
                super::lfs::is_tracked(&repo, file)
            };
        if via_cli {
            if is_dir || full.symlink_metadata().is_ok() || index.get_path(rel, 0).is_some() {
                cli_files.push(file.clone());
            }
            continue;
        }
        let staged = if is_dir {
            index.add_all([file].iter(), git2::IndexAddOption::DEFAULT, None)
        } else if full.symlink_metadata().is_ok() {
            index.add_path(rel)
        } else if index.get_path(rel, 0).is_some() {
            index.remove_path(rel)
        } else {
            continue;
        };
        if staged.is_err() {
            failed.push(file.clone());
        }
    }
    index.write()?;
    drop(index);
    if let Some(cli_workdir) = cli_workdir {
        if !cli_files.is_empty() {
            failed.extend(
                super::lfs::add_paths(&cli_workdir, &cli_files)
                    .into_iter()
                    .map(|(file, _)| file),
            );
        }
    }
    Ok(failed)
}

pub fn unstage_file(path: &str, file: &str) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    match repo.head() {
        Ok(head) => {
            let obj = head.peel(git2::ObjectType::Commit)?;
            repo.reset_default(Some(&obj), [file])?;
        }
        Err(_) => {
            let mut index = repo.index()?;
            index.remove_path(Path::new(file))?;
            index.write()?;
        }
    }
    Ok(())
}

pub fn unstage_files(path: &str, files: &[String]) -> AppResult<Vec<String>> {
    let repo = super::repo::open(path)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("bare repository"))?
        .to_path_buf();
    let targets = expand_dir_entries(&repo, &workdir, files)?;
    let head_obj = match repo.head() {
        Ok(head) => Some(head.peel(git2::ObjectType::Commit)?),
        Err(_) => None,
    };
    match head_obj {
        Some(obj) => {
            if repo.reset_default(Some(&obj), targets.iter()).is_err() {
                let mut failed: Vec<String> = Vec::new();
                for file in &targets {
                    if repo.reset_default(Some(&obj), [file].iter()).is_err() {
                        failed.push(file.clone());
                    }
                }
                Ok(failed)
            } else {
                Ok(Vec::new())
            }
        }
        None => {
            let mut index = repo.index()?;
            for file in &targets {
                let _ = index.remove_path(Path::new(file));
            }
            index.write()?;
            Ok(Vec::new())
        }
    }
}

pub fn stage_all(path: &str) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    if super::lfs::detected(&repo) {
        if let Some(cli_workdir) = super::lfs::cli_workdir(&repo) {
            return super::lfs::add_all(&cli_workdir);
        }
    }
    let mut index = repo.index()?;
    index.add_all(["*"].iter(), git2::IndexAddOption::DEFAULT, None)?;
    index.update_all(["*"].iter(), None)?;
    index.write()?;
    Ok(())
}

pub fn unstage_all(path: &str) -> AppResult<()> {
    let repo = super::repo::open(path)?;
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

fn unstaged_paths(repo: &git2::Repository) -> AppResult<Vec<String>> {
    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(true).recurse_untracked_dirs(true);
    let statuses = repo.statuses(Some(&mut opts))?;
    Ok(statuses
        .iter()
        .filter(|e| {
            let s = e.status();
            s.is_wt_new()
                || s.is_wt_modified()
                || s.is_wt_deleted()
                || s.is_wt_renamed()
                || s.is_wt_typechange()
        })
        .filter_map(|e| e.path().map(String::from))
        .collect())
}

pub fn discard_file(path: &str, file: &str) -> AppResult<bool> {
    let repo = super::repo::open(path)?;
    super::discard::record(&repo, &[file], false, || discard_file_in_repo(&repo, file))
}

fn discard_file_in_repo(repo: &Repository, file: &str) -> AppResult<bool> {
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("bare repository"))?;
    let index = repo.index()?;
    let is_tracked = index.get_path(Path::new(file), 0).is_some();
    if !is_tracked {
        let full = workdir.join(file);
        if full.is_file() || full.is_symlink() {
            std::fs::remove_file(full)?;
        }
    } else {
        let mut builder = git2::build::CheckoutBuilder::new();
        builder
            .path(file)
            .disable_pathspec_match(true)
            .force()
            .update_index(false);
        repo.checkout_index(None, Some(&mut builder))?;
    }
    let _ = super::lfs::smudge_path(repo, file);
    // libgit2 cannot run the LFS filter, so after smudging it can still see the
    // restored content as modified (racy stat on fast filesystems). Ask the git
    // CLI, which applies the filter, whether the file is clean.
    if super::lfs::is_tracked(repo, file) {
        if let Some(cli_workdir) = super::lfs::cli_workdir(repo) {
            if let Ok(out) = super::patch::run_git(
                &cli_workdir,
                &["--literal-pathspecs", "status", "--porcelain", "--", file],
                None,
            ) {
                return Ok(!out
                    .lines()
                    .any(|line| line.get(1..2).is_some_and(|c| c != " ")));
            }
        }
    }
    Ok(!unstaged_paths(repo)?.iter().any(|p| p == file))
}

pub fn discard_all(path: &str) -> AppResult<Vec<String>> {
    let repo = super::repo::open(path)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("bare repository"))?;

    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(true).recurse_untracked_dirs(true);
    let statuses = repo.statuses(Some(&mut opts))?;
    let targets: Vec<_> = statuses
        .iter()
        .filter_map(|entry| entry.index_to_workdir())
        .flat_map(|delta| [delta.old_file().path(), delta.new_file().path()])
        .flatten()
        .map(|path| {
            path.to_str()
                .ok_or_else(|| AppError::other("cannot preserve a discard path that is not UTF-8"))
        })
        .collect::<AppResult<_>>()?;
    super::discard::record(&repo, &targets, false, || {
        for entry in statuses.iter() {
            if entry.status().is_wt_new() {
                if let Some(rel) = entry.path() {
                    let full = workdir.join(rel);
                    if full.is_file() || full.is_symlink() {
                        let _ = std::fs::remove_file(full);
                    }
                }
            }
        }
        let mut builder = git2::build::CheckoutBuilder::new();
        builder.force().update_index(false);
        repo.checkout_index(None, Some(&mut builder))?;
        sync_worktree_after_libgit2_checkout(&repo);

        let _ = super::lfs::smudge_repo(&repo);
        unstaged_paths(&repo)
    })
}

pub fn discard_staged_file(path: &str, file: &str) -> AppResult<bool> {
    let repo = super::repo::open(path)?;
    super::discard::record(&repo, &[file], true, || {
        discard_to_head(&repo, file)?;
        let _ = super::lfs::smudge_path(&repo, file);
        Ok(!touched_paths(&repo)?.iter().any(|p| p == file))
    })
}

pub fn discard_staged_all(path: &str) -> AppResult<Vec<String>> {
    let repo = super::repo::open(path)?;
    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(false);
    let statuses = repo.statuses(Some(&mut opts))?;
    let staged: Vec<String> = statuses
        .iter()
        .filter(|e| {
            e.status().intersects(
                git2::Status::INDEX_NEW
                    | git2::Status::INDEX_MODIFIED
                    | git2::Status::INDEX_DELETED
                    | git2::Status::INDEX_RENAMED
                    | git2::Status::INDEX_TYPECHANGE,
            )
        })
        .filter_map(|e| {
            e.head_to_index()
                .and_then(|d| d.old_file().path().map(|p| p.to_string_lossy().to_string()))
                .or_else(|| e.path().map(String::from))
        })
        .collect();
    let renamed_targets: Vec<String> = statuses
        .iter()
        .filter(|e| e.status().contains(git2::Status::INDEX_RENAMED))
        .filter_map(|e| {
            e.head_to_index()
                .and_then(|d| d.new_file().path().map(|p| p.to_string_lossy().to_string()))
        })
        .collect();
    drop(statuses);
    let targets: Vec<_> = staged
        .iter()
        .chain(&renamed_targets)
        .map(String::as_str)
        .collect();
    super::discard::record(&repo, &targets, true, || {
        for file in staged.iter().chain(renamed_targets.iter()) {
            discard_to_head(&repo, file)?;
        }
        let _ = super::lfs::smudge_repo(&repo);
        let remaining = touched_paths(&repo)?;
        Ok(staged
            .iter()
            .filter(|p| remaining.contains(p))
            .cloned()
            .collect())
    })
}

fn is_real_dir(full: &Path) -> bool {
    full.symlink_metadata()
        .map(|m| m.file_type().is_dir())
        .unwrap_or(false)
}

fn expand_dir_entries(
    repo: &Repository,
    workdir: &Path,
    files: &[String],
) -> AppResult<Vec<String>> {
    if !files
        .iter()
        .any(|f| is_real_dir(&workdir.join(Path::new(f))))
    {
        return Ok(files.to_vec());
    }
    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(true).recurse_untracked_dirs(true);
    let statuses = repo.statuses(Some(&mut opts))?;
    let mut pool: Vec<String> = statuses
        .iter()
        .filter_map(|e| e.path().map(String::from))
        .collect();
    for entry in statuses.iter() {
        if let Some(old) = entry
            .head_to_index()
            .and_then(|d| d.old_file().path())
            .map(|p| p.to_string_lossy().to_string())
        {
            if !pool.contains(&old) {
                pool.push(old);
            }
        }
    }
    let mut out: Vec<String> = Vec::new();
    for file in files {
        if is_real_dir(&workdir.join(Path::new(file))) {
            let prefix = format!("{file}/");
            out.extend(pool.iter().filter(|p| p.starts_with(&prefix)).cloned());
        } else {
            out.push(file.clone());
        }
    }
    Ok(out)
}

fn index_is_conflicted(index: &git2::Index, file: &str) -> bool {
    index.conflict_get(Path::new(file)).is_ok()
}

fn prune_empty_dirs(workdir: &Path, files: &[String]) {
    use std::collections::BTreeSet;
    let mut dirs: BTreeSet<std::path::PathBuf> = BTreeSet::new();
    for file in files {
        if let Some(parent) = workdir.join(Path::new(file)).parent() {
            dirs.insert(parent.to_path_buf());
        }
    }
    let mut ordered: Vec<std::path::PathBuf> = dirs.into_iter().collect();
    ordered.sort_by_key(|p| std::cmp::Reverse(p.components().count()));
    for dir in ordered {
        let mut current = dir.as_path();
        while current != workdir && current.starts_with(workdir) {
            match std::fs::remove_dir(current) {
                Ok(()) => match current.parent() {
                    Some(parent) => current = parent,
                    None => break,
                },
                Err(_) => break,
            }
        }
    }
}

pub fn discard_files(path: &str, files: &[String]) -> AppResult<Vec<String>> {
    let repo = super::repo::open(path)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("bare repository"))?
        .to_path_buf();
    let targets = expand_dir_entries(&repo, &workdir, files)?;
    let paths: Vec<_> = targets.iter().map(String::as_str).collect();
    super::discard::record(&repo, &paths, false, || {
        discard_files_in_repo(&repo, &workdir, &targets)
    })
}

fn discard_files_in_repo(
    repo: &Repository,
    workdir: &Path,
    targets: &[String],
) -> AppResult<Vec<String>> {
    let index = repo.index()?;
    let mut untracked: Vec<&String> = Vec::new();
    let mut tracked: Vec<&String> = Vec::new();
    let mut failed: Vec<String> = Vec::new();
    for file in targets {
        if index_is_conflicted(&index, file) {
            failed.push(file.clone());
        } else if index.get_path(Path::new(file), 0).is_some() {
            tracked.push(file);
        } else {
            untracked.push(file);
        }
    }
    drop(index);
    let untracked_owned: Vec<String> = untracked.iter().map(|s| (*s).clone()).collect();
    for file in &untracked {
        let full = workdir.join(Path::new(file));
        if full.is_file() || full.is_symlink() {
            let _ = std::fs::remove_file(&full);
        }
    }
    prune_empty_dirs(workdir, &untracked_owned);
    if !tracked.is_empty() {
        let mut builder = git2::build::CheckoutBuilder::new();
        builder
            .disable_pathspec_match(true)
            .force()
            .update_index(false);
        for file in &tracked {
            builder.path(file);
        }
        repo.checkout_index(None, Some(&mut builder))?;
    }
    let _ = super::lfs::smudge_repo(repo);
    let remaining = unstaged_paths(repo)?;
    for leftover in targets.iter().filter(|p| remaining.contains(p)) {
        if !failed.contains(leftover) {
            failed.push(leftover.clone());
        }
    }
    Ok(failed)
}

pub fn discard_staged_files(path: &str, files: &[String]) -> AppResult<Vec<String>> {
    let repo = super::repo::open(path)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("bare repository"))?
        .to_path_buf();
    let targets = expand_dir_entries(&repo, &workdir, files)?;
    let paths: Vec<_> = targets.iter().map(String::as_str).collect();
    super::discard::record(&repo, &paths, true, || {
        let mut failed: Vec<String> = Vec::new();
        for file in &targets {
            if discard_to_head(&repo, file).is_err() {
                failed.push(file.clone());
            }
        }
        let _ = super::lfs::smudge_repo(&repo);
        let remaining = touched_paths(&repo)?;
        for leftover in targets.iter().filter(|p| remaining.contains(p)) {
            if !failed.contains(leftover) {
                failed.push(leftover.clone());
            }
        }
        Ok(failed)
    })
}

pub fn checkout_file(path: &str, file: &str, rev: &str) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("bare repository"))?
        .to_path_buf();
    let commit = repo
        .revparse_single(rev)
        .map_err(|_| AppError::other(format!("invalid revision {rev}")))?
        .peel_to_commit()?;
    let tree = commit.tree()?;
    let rel = Path::new(file);
    let target = workdir.join(rel);
    match tree.get_path(rel) {
        Ok(entry) if entry.kind() == Some(git2::ObjectType::Blob) => {
            let blob = repo.find_blob(entry.id())?;
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent)?;
            }
            std::fs::write(&target, blob.content())?;
            set_executable(&target, entry.filemode() == 0o100755);
        }
        Ok(_) => {
            return Err(AppError::other(format!("{file} is not a file at {rev}")));
        }
        Err(_) => {
            if target.is_file() || target.is_symlink() {
                std::fs::remove_file(&target)?;
            }
        }
    }
    let _ = super::lfs::smudge_path(&repo, file);
    super::hooks::post_checkout(&repo, &super::hooks::head(&repo), false);
    Ok(())
}

#[cfg(unix)]
pub(super) fn set_executable(target: &Path, executable: bool) {
    use std::os::unix::fs::PermissionsExt;
    if let Ok(meta) = std::fs::metadata(target) {
        let mut perms = meta.permissions();
        let mode = perms.mode();
        perms.set_mode(if executable {
            mode | 0o111
        } else {
            mode & !0o111
        });
        let _ = std::fs::set_permissions(target, perms);
    }
}

#[cfg(not(unix))]
pub(super) fn set_executable(_target: &Path, _executable: bool) {}

fn discard_to_head(repo: &git2::Repository, file: &str) -> AppResult<()> {
    let workdir = repo
        .workdir()
        .ok_or_else(|| AppError::other("bare repository"))?
        .to_path_buf();
    let head_tree = repo.head().ok().and_then(|h| h.peel_to_tree().ok());
    let in_head = head_tree
        .as_ref()
        .map(|t| t.get_path(Path::new(file)).is_ok())
        .unwrap_or(false);
    if in_head {
        let tree = head_tree.as_ref().expect("checked above");
        let mut builder = git2::build::CheckoutBuilder::new();
        builder.path(file).disable_pathspec_match(true).force();
        repo.checkout_tree(tree.as_object(), Some(&mut builder))?;
    } else {
        let mut index = repo.index()?;
        let _ = index.remove_path(Path::new(file));
        index.write()?;
        let full = workdir.join(file);
        if full.is_file() || full.is_symlink() {
            std::fs::remove_file(full)?;
        }
    }
    Ok(())
}

fn touched_paths(repo: &git2::Repository) -> AppResult<Vec<String>> {
    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(true).recurse_untracked_dirs(true);
    let statuses = repo.statuses(Some(&mut opts))?;
    Ok(statuses
        .iter()
        .filter_map(|e| e.path().map(String::from))
        .collect())
}

fn split_patch(diff: &git2::Diff) -> AppResult<(String, Vec<String>)> {
    let mut file_header = String::new();
    let mut hunks: Vec<String> = Vec::new();
    diff.print(DiffFormat::Patch, |_delta, _hunk, line| {
        let content = std::str::from_utf8(line.content()).unwrap_or("");
        match line.origin() {
            'F' => file_header.push_str(content),
            'H' => hunks.push(content.to_string()),
            '+' | '-' | ' ' => {
                if let Some(last) = hunks.last_mut() {
                    last.push(line.origin());
                    last.push_str(content);
                }
            }
            '<' | '>' | '=' => {
                if let Some(last) = hunks.last_mut() {
                    if !last.ends_with('\n') {
                        last.push('\n');
                    }
                    last.push_str("\\ No newline at end of file\n");
                }
            }
            _ => {}
        }
        true
    })?;
    Ok((file_header, hunks))
}

fn file_diff_workdir_to_index<'a>(repo: &'a Repository, file: &str) -> AppResult<git2::Diff<'a>> {
    let mut opts = DiffOptions::new();
    opts.pathspec(file)
        .include_untracked(true)
        .show_untracked_content(true)
        .recurse_untracked_dirs(true)
        .context_lines(3);
    Ok(repo.diff_index_to_workdir(None, Some(&mut opts))?)
}

fn single_line_patch(
    diff: &git2::Diff,
    hunk_index: usize,
    selected: &[usize],
    reverse: bool,
) -> AppResult<String> {
    let (file_header, _) = split_patch(diff)?;
    let patch = git2::Patch::from_diff(diff, 0)?
        .ok_or_else(|| AppError::other("no textual diff for this file"))?;
    if hunk_index >= patch.num_hunks() {
        return Err(AppError::other(format!("hunk {hunk_index} not found")));
    }
    let (hunk, line_count) = patch.hunk(hunk_index)?;

    let mut selected: Vec<usize> = selected.to_vec();
    if !reverse {
        let noeol_del = (0..line_count).find(|&j| {
            patch
                .line_in_hunk(hunk_index, j)
                .map(|l| l.origin() == '-' && !l.content().ends_with(b"\n"))
                .unwrap_or(false)
        });
        if let Some(d) = noeol_del {
            let adds_below = selected.iter().any(|&j| {
                j > d
                    && patch
                        .line_in_hunk(hunk_index, j)
                        .map(|l| l.origin() == '+')
                        .unwrap_or(false)
            });
            if adds_below && !selected.contains(&d) {
                selected.push(d);
                if let Some(p) = pair_partner(&patch, hunk_index, line_count, d)? {
                    if !selected.contains(&p) {
                        selected.push(p);
                    }
                }
            }
        }
    }

    let mut emitted: Vec<(char, String)> = Vec::new();
    let mut old_count = 0u32;
    let mut new_count = 0u32;
    let mut selected_found = false;

    for j in 0..line_count {
        let line = patch.line_in_hunk(hunk_index, j)?;
        let content = String::from_utf8_lossy(line.content()).to_string();
        let is_selected = selected.contains(&j);
        match line.origin() {
            ' ' => {
                emitted.push((' ', content));
                old_count += 1;
                new_count += 1;
            }
            '+' => {
                if is_selected {
                    selected_found = true;
                    emitted.push((if reverse { '-' } else { '+' }, content));
                    if reverse {
                        old_count += 1;
                    } else {
                        new_count += 1;
                    }
                } else if reverse {
                    emitted.push((' ', content));
                    old_count += 1;
                    new_count += 1;
                }
            }
            '-' => {
                if is_selected {
                    selected_found = true;
                    emitted.push((if reverse { '+' } else { '-' }, content));
                    if reverse {
                        new_count += 1;
                    } else {
                        old_count += 1;
                    }
                } else if !reverse {
                    emitted.push((' ', content));
                    old_count += 1;
                    new_count += 1;
                }
            }
            _ => {} // eof-newline markers: re-derived from content below
        }
    }

    if !selected_found {
        return Err(AppError::other(
            "the selected line is not an added or removed line",
        ));
    }

    let mut body = String::new();
    for (i, (sign, content)) in emitted.iter().enumerate() {
        body.push(*sign);
        body.push_str(content);
        if !content.ends_with('\n') {
            body.push('\n');
            let last_of_side = match sign {
                '-' => emitted[i + 1..].iter().all(|(s, _)| *s == '+'),
                _ => i + 1 == emitted.len(),
            };
            if last_of_side {
                body.push_str("\\ No newline at end of file\n");
            }
        }
    }
    let start = if reverse {
        hunk.new_start()
    } else {
        hunk.old_start()
    };
    Ok(format!(
        "{file_header}@@ -{start},{old_count} +{start},{new_count} @@\n{body}"
    ))
}

fn pair_partner(
    patch: &git2::Patch,
    hunk_index: usize,
    line_count: usize,
    selected: usize,
) -> AppResult<Option<usize>> {
    let mut minus: Vec<usize> = Vec::new();
    let mut plus: Vec<usize> = Vec::new();
    let mut partner = None;
    let mut resolve = |minus: &mut Vec<usize>, plus: &mut Vec<usize>| {
        if let Some(k) = minus.iter().position(|&j| j == selected) {
            partner = plus.get(k).copied();
        } else if let Some(k) = plus.iter().position(|&j| j == selected) {
            partner = minus.get(k).copied();
        }
        minus.clear();
        plus.clear();
    };
    for j in 0..line_count {
        match patch.line_in_hunk(hunk_index, j)?.origin() {
            '-' => minus.push(j),
            '+' => plus.push(j),
            ' ' => resolve(&mut minus, &mut plus),
            _ => {} // eof-newline markers sit inside a block — don't split it
        }
    }
    resolve(&mut minus, &mut plus);
    Ok(partner)
}

fn locate_line(diff: &git2::Diff, kind: &str, line_no: u32) -> AppResult<(usize, usize)> {
    let patch = git2::Patch::from_diff(diff, 0)?
        .ok_or_else(|| AppError::other("no textual diff for this file"))?;
    let want_origin = match kind {
        "addition" => '+',
        "deletion" => '-',
        _ => {
            return Err(AppError::other(
                "only added or removed lines can be selected",
            ))
        }
    };
    for h in 0..patch.num_hunks() {
        let (_, line_count) = patch.hunk(h)?;
        for j in 0..line_count {
            let line = patch.line_in_hunk(h, j)?;
            if line.origin() != want_origin {
                continue;
            }
            let matches = match want_origin {
                '+' => line.new_lineno() == Some(line_no),
                _ => line.old_lineno() == Some(line_no),
            };
            if matches {
                return Ok((h, j));
            }
        }
    }
    Err(AppError::other(
        "that line is no longer part of the current changes — refresh and try again",
    ))
}

pub fn stage_line(path: &str, file: &str, kind: &str, line_no: u32) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    super::lfs::refuse_partial_staging(&repo, file)?;
    let diff = file_diff_workdir_to_index(&repo, file)?;
    let (hunk_index, line_index) = locate_line(&diff, kind, line_no)?;
    let patch_text = single_line_patch(&diff, hunk_index, &[line_index], false)?;
    let patch = git2::Diff::from_buffer(patch_text.as_bytes())?;
    repo.apply(&patch, ApplyLocation::Index, None)?;
    Ok(())
}

pub fn unstage_line(path: &str, file: &str, kind: &str, line_no: u32) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    let head_tree = repo.head().ok().and_then(|h| h.peel_to_tree().ok());
    let mut opts = DiffOptions::new();
    opts.pathspec(file).context_lines(3);
    let diff = repo.diff_tree_to_index(head_tree.as_ref(), None, Some(&mut opts))?;
    let (hunk_index, line_index) = locate_line(&diff, kind, line_no)?;
    let patch_text = single_line_patch(&diff, hunk_index, &[line_index], true)?;
    let patch = git2::Diff::from_buffer(patch_text.as_bytes())?;
    repo.apply(&patch, ApplyLocation::Index, None)?;
    Ok(())
}

pub fn discard_line(path: &str, file: &str, kind: &str, line_no: u32) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    super::lfs::refuse_partial_staging(&repo, file)?;
    let diff = file_diff_workdir_to_index(&repo, file)?;
    let (hunk_index, line_index) = locate_line(&diff, kind, line_no)?;
    let patch = git2::Patch::from_diff(&diff, 0)?
        .ok_or_else(|| AppError::other("no textual diff for this file"))?;
    let (_, line_count) = patch.hunk(hunk_index)?;
    let mut selected = vec![line_index];
    if let Some(partner) = pair_partner(&patch, hunk_index, line_count, line_index)? {
        selected.push(partner);
    }
    let patch_text = single_line_patch(&diff, hunk_index, &selected, true)?;
    let patch = git2::Diff::from_buffer(patch_text.as_bytes())?;
    super::discard::record(&repo, &[file], false, || {
        Ok(repo.apply(&patch, ApplyLocation::WorkDir, None)?)
    })
}

fn isolated_hunk_patch(diff: &git2::Diff, hunk_index: usize) -> AppResult<String> {
    let (header, hunks) = split_patch(diff)?;
    let hunk_text = hunks
        .get(hunk_index)
        .ok_or_else(|| AppError::other(format!("hunk {hunk_index} not found")))?;
    let patch = git2::Patch::from_diff(diff, 0)?
        .ok_or_else(|| AppError::other("no textual diff for this file"))?;
    let (hunk, _) = patch.hunk(hunk_index)?;
    let body = hunk_text
        .split_once('\n')
        .map(|(_, body)| body)
        .unwrap_or("");
    let new_start = if hunk.old_lines() == 0 {
        hunk.new_start()
    } else {
        hunk.old_start()
    };
    Ok(format!(
        "{header}@@ -{},{} +{new_start},{} @@\n{body}",
        hunk.old_start(),
        hunk.old_lines(),
        hunk.new_lines()
    ))
}

pub(crate) fn stage_hunk_in_repo(
    repo: &Repository,
    file: &str,
    hunk_index: usize,
) -> AppResult<()> {
    super::lfs::refuse_partial_staging(repo, file)?;
    let diff = file_diff_workdir_to_index(repo, file)?;
    let patch_text = isolated_hunk_patch(&diff, hunk_index)?;
    let patch = git2::Diff::from_buffer(patch_text.as_bytes())?;
    repo.apply(&patch, ApplyLocation::Index, None)?;
    Ok(())
}

pub fn stage_hunk(path: &str, file: &str, hunk_index: usize) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    stage_hunk_in_repo(&repo, file, hunk_index)
}

pub fn unstage_hunk(path: &str, file: &str, hunk_index: usize) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    let head_tree = repo.head().ok().and_then(|h| h.peel_to_tree().ok());
    let mut opts = DiffOptions::new();
    opts.pathspec(file).context_lines(3).reverse(true);
    let diff = repo.diff_tree_to_index(head_tree.as_ref(), None, Some(&mut opts))?;
    let patch_text = isolated_hunk_patch(&diff, hunk_index)?;
    let patch = git2::Diff::from_buffer(patch_text.as_bytes())?;
    repo.apply(&patch, ApplyLocation::Index, None)?;
    Ok(())
}

pub fn discard_hunk(path: &str, file: &str, hunk_index: usize) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    super::lfs::refuse_partial_staging(&repo, file)?;
    let diff = file_diff_workdir_to_index(&repo, file)?;
    let patch = git2::Patch::from_diff(&diff, 0)?
        .ok_or_else(|| AppError::other("no textual diff for this file"))?;
    let (_, line_count) = patch
        .hunk(hunk_index)
        .map_err(|_| AppError::other(format!("hunk {hunk_index} not found")))?;
    let mut selected = Vec::new();
    for j in 0..line_count {
        if matches!(patch.line_in_hunk(hunk_index, j)?.origin(), '+' | '-') {
            selected.push(j);
        }
    }
    if selected.is_empty() {
        return Err(AppError::other("that hunk has no changes to discard"));
    }
    let patch_text = single_line_patch(&diff, hunk_index, &selected, true)?;
    let patch = git2::Diff::from_buffer(patch_text.as_bytes())?;
    super::discard::record(&repo, &[file], false, || {
        Ok(repo.apply(&patch, ApplyLocation::WorkDir, None)?)
    })
}
