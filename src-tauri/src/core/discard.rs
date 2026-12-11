use std::collections::BTreeSet;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use git2::{Index, IndexEntry, IndexTime, Oid, Repository, Tree};
use serde::Serialize;

use crate::error::{AppError, AppResult};

const KEEP: usize = 100;
static WRITES: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, PartialEq, Eq)]
struct Content {
    oid: Oid,
    mode: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub id: String,
    time: i64,
    files: Vec<String>,
    pub is_restore: bool,
}

fn prefix(repo: &Repository) -> String {
    if repo.is_worktree() {
        let name = repo
            .path()
            .file_name()
            .unwrap_or_default()
            .to_string_lossy();
        let key = git2::Oid::hash_object(git2::ObjectType::Blob, name.as_bytes())
            .expect("hashing worktree name");
        format!("refs/gitmoire/discards/worktree-{key}")
    } else {
        "refs/gitmoire/discards/main".into()
    }
}

fn refs(repo: &Repository) -> AppResult<Vec<String>> {
    let mut names = Vec::new();
    for reference in repo.references_glob(&format!("{}/*", prefix(repo)))? {
        if let Some(name) = reference?.name() {
            names.push(name.to_string());
        }
    }
    names.sort_unstable_by(|a, b| b.cmp(a));
    Ok(names)
}

fn checked_path(repo: &Repository, rel: &str) -> AppResult<PathBuf> {
    let mut path = repo
        .workdir()
        .ok_or_else(|| AppError::other("bare repository"))?
        .to_path_buf();
    let mut parts = Path::new(rel).components().peekable();
    if parts.peek().is_none() {
        return Err(AppError::other("empty snapshot path"));
    }
    while let Some(part) = parts.next() {
        let Component::Normal(name) = part else {
            return Err(AppError::other("invalid snapshot path"));
        };
        if name.to_string_lossy().eq_ignore_ascii_case(".git") {
            return Err(AppError::other("invalid snapshot path"));
        }
        path.push(name);
        if parts.peek().is_some() {
            match path.symlink_metadata() {
                Ok(metadata) if !metadata.is_dir() => {
                    return Err(AppError::other(format!("unsafe snapshot path: {rel}")));
                }
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.into()),
                _ => {}
            }
        }
    }
    Ok(path)
}

fn worktree_file(repo: &Repository, path: &Path, store: bool) -> AppResult<Option<Content>> {
    let metadata = match path.symlink_metadata() {
        Ok(metadata) => metadata,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    let (oid, mode) = if metadata.file_type().is_symlink() {
        let target = std::fs::read_link(path)?;
        let bytes = target.as_os_str().as_encoded_bytes();
        let oid = if store {
            repo.blob(bytes)?
        } else {
            Oid::hash_object(git2::ObjectType::Blob, bytes)?
        };
        (oid, 0o120000)
    } else if metadata.is_file() {
        #[cfg(unix)]
        let executable =
            std::os::unix::fs::PermissionsExt::mode(&metadata.permissions()) & 0o100 != 0;
        #[cfg(not(unix))]
        let executable = false;
        let oid = if store {
            let mut file = std::fs::File::open(path)?;
            let size = usize::try_from(file.metadata()?.len())
                .map_err(|_| AppError::other("file is too large to preserve"))?;
            let odb = repo.odb()?;
            let mut writer = odb.writer(size, git2::ObjectType::Blob)?;
            std::io::copy(&mut file, &mut writer)?;
            writer.finalize()?
        } else {
            Oid::hash_file(git2::ObjectType::Blob, path)?
        };
        (oid, if executable { 0o100755 } else { 0o100644 })
    } else if metadata.is_dir() {
        return Ok(None);
    } else {
        return Err(AppError::other("cannot preserve a special file"));
    };
    Ok(Some(Content { oid, mode }))
}

fn index_file(index: &Index, file: &str) -> Option<Content> {
    index.get_path(Path::new(file), 0).map(|entry| Content {
        oid: entry.id,
        mode: entry.mode,
    })
}

fn index_entry(file: &str, content: Content) -> IndexEntry {
    IndexEntry {
        ctime: IndexTime::new(0, 0),
        mtime: IndexTime::new(0, 0),
        dev: 0,
        ino: 0,
        mode: content.mode,
        uid: 0,
        gid: 0,
        file_size: 0,
        id: content.oid,
        flags: file.len().min(0xfff) as u16,
        flags_extended: 0,
        path: file.as_bytes().to_vec(),
    }
}

fn capture(repo: &Repository, files: &[&str], staged: bool) -> AppResult<(Oid, Oid)> {
    let index = repo.index()?;
    let mut worktree = Index::new()?;
    let mut staging = Index::new()?;
    for file in files.iter().copied().collect::<BTreeSet<_>>() {
        let path = checked_path(repo, file)?;
        if let Some(content) = worktree_file(repo, &path, true)? {
            worktree.add(&index_entry(file, content))?;
        }
        if staged {
            if index.conflict_get(Path::new(file)).is_ok() {
                return Err(AppError::other(format!(
                    "cannot preserve conflicted index entry: {file}"
                )));
            }
            if let Some(content) = index_file(&index, file) {
                staging.add(&index_entry(file, content))?;
            }
        }
    }
    Ok((worktree.write_tree_to(repo)?, staging.write_tree_to(repo)?))
}

fn changed(repo: &Repository, before: &Tree<'_>, after: &Tree<'_>) -> AppResult<Vec<String>> {
    let diff = repo.diff_tree_to_tree(Some(before), Some(after), None)?;
    diff.deltas()
        .map(|d| {
            d.new_file()
                .path()
                .and_then(Path::to_str)
                .map(str::to_owned)
                .ok_or_else(|| AppError::other("snapshot path is not valid UTF-8"))
        })
        .collect()
}

fn save(
    repo: &Repository,
    before: (Oid, Oid),
    after: (Oid, Oid),
    is_restore: bool,
) -> AppResult<()> {
    if before == after {
        return Ok(());
    }
    let mut root = repo.treebuilder(None)?;
    for (name, oid) in [
        ("work-before", before.0),
        ("index-before", before.1),
        ("work-after", after.0),
        ("index-after", after.1),
    ] {
        root.insert(name, oid, 0o040000)?;
    }
    let tree = root.write()?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let kind = if is_restore { "restore" } else { "discard" };
    let name = format!("{}/{:020}-{kind}-{tree}", prefix(repo), now.as_nanos());
    repo.reference(&name, tree, false, "gitmoire: preserve discarded content")?;
    for name in refs(repo)?.into_iter().skip(KEEP) {
        repo.find_reference(&name)?.delete()?;
    }
    Ok(())
}

pub fn record<T>(
    repo: &Repository,
    files: &[&str],
    staged: bool,
    action: impl FnOnce() -> AppResult<T>,
) -> AppResult<T> {
    let _guard = WRITES
        .lock()
        .map_err(|_| AppError::other("discard snapshot lock is unavailable"))?;
    let paths: BTreeSet<_> = files.iter().map(Path::new).collect();
    if paths.iter().any(|path| {
        path.ancestors()
            .skip(1)
            .any(|parent| paths.contains(parent))
    }) {
        return Err(AppError::other(
            "cannot preserve a discard that replaces a file with a directory or vice versa",
        ));
    }
    let before = capture(repo, files, staged)?;
    let mut checkpoint = repo.treebuilder(None)?;
    checkpoint.insert("work-before", before.0, 0o040000)?;
    checkpoint.insert("index-before", before.1, 0o040000)?;
    let checkpoint = checkpoint.write()?;
    let name = format!(
        "{}/checkpoint-{checkpoint}",
        prefix(repo).replace("/discards/", "/checkpoints/")
    );
    let mut reference = repo.reference(
        &name,
        checkpoint,
        true,
        "gitmoire: checkpoint before discard",
    )?;
    let result = action();
    let after = capture(repo, files, staged)?;
    save(repo, before, after, false)?;
    reference.delete()?;
    result
}

struct Trees<'repo> {
    work_before: Tree<'repo>,
    work_after: Tree<'repo>,
    index_before: Tree<'repo>,
    index_after: Tree<'repo>,
}

fn trees<'repo>(repo: &'repo Repository, id: &str) -> AppResult<Trees<'repo>> {
    if !id.starts_with(&format!("{}/", prefix(repo))) || !git2::Reference::is_valid_name(id) {
        return Err(AppError::other("invalid discard snapshot"));
    }
    let root = repo.find_reference(id)?.peel_to_tree()?;
    let get = |name| {
        let entry = root
            .get_name(name)
            .ok_or_else(|| AppError::other("incomplete discard snapshot"))?;
        Ok::<_, AppError>(repo.find_tree(entry.id())?)
    };
    Ok(Trees {
        work_before: get("work-before")?,
        work_after: get("work-after")?,
        index_before: get("index-before")?,
        index_after: get("index-after")?,
    })
}

pub fn list(path: &str) -> AppResult<Vec<Snapshot>> {
    let repo = super::repo::open(path)?;
    refs(&repo)?
        .into_iter()
        .map(|id| {
            let t = trees(&repo, &id)?;
            let mut files = changed(&repo, &t.work_before, &t.work_after)?;
            files.extend(changed(&repo, &t.index_before, &t.index_after)?);
            files.sort_unstable();
            files.dedup();
            let time = id
                .rsplit('/')
                .next()
                .and_then(|name| name.split('-').next())
                .and_then(|nanos| nanos.parse::<u128>().ok())
                .map_or(0, |nanos| (nanos / 1_000_000_000) as i64);
            let is_restore = id.contains("-restore-");
            Ok(Snapshot {
                id,
                time,
                files,
                is_restore,
            })
        })
        .collect()
}

pub fn preview(path: &str, id: &str) -> AppResult<Vec<super::types::FileDiff>> {
    let repo = super::repo::open(path)?;
    let t = trees(&repo, id)?;
    let mut diffs = super::diff::snapshot_diff(&repo, Some(&t.work_after), &t.work_before)?;
    diffs.extend(super::diff::snapshot_diff(
        &repo,
        Some(&t.index_after),
        &t.index_before,
    )?);
    Ok(diffs)
}

fn content(tree: &Tree<'_>, file: &str) -> Option<Content> {
    tree.get_path(Path::new(file)).ok().map(|entry| Content {
        oid: entry.id(),
        mode: entry.filemode() as u32,
    })
}

fn write_worktree(
    repo: &Repository,
    path: &Path,
    previous: Option<Content>,
    next: Option<Content>,
) -> AppResult<()> {
    if previous.is_some_and(|c| c.mode == 0o120000) || (previous.is_some() && next.is_none()) {
        std::fs::remove_file(path)?;
    }
    if let Some(next) = next {
        let blob = repo.find_blob(next.oid)?;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        if next.mode == 0o120000 {
            #[cfg(unix)]
            {
                use std::os::unix::ffi::OsStrExt;
                std::os::unix::fs::symlink(std::ffi::OsStr::from_bytes(blob.content()), path)?;
            }
            #[cfg(windows)]
            std::os::windows::fs::symlink_file(
                String::from_utf8_lossy(blob.content()).as_ref(),
                path,
            )?;
        } else {
            std::fs::write(path, blob.content())?;
            super::stage::set_executable(path, next.mode == 0o100755);
        }
    }
    Ok(())
}

pub fn restore(path: &str, id: &str) -> AppResult<()> {
    let _guard = WRITES
        .lock()
        .map_err(|_| AppError::other("discard snapshot lock is unavailable"))?;
    let repo = super::repo::open(path)?;
    let t = trees(&repo, id)?;
    let work_files = changed(&repo, &t.work_before, &t.work_after)?;
    let index_files = changed(&repo, &t.index_before, &t.index_after)?;
    let mut index = repo.index()?;
    let mut writes = Vec::new();
    for file in &work_files {
        let path = checked_path(&repo, file)?;
        let expected = content(&t.work_after, file);
        let next = content(&t.work_before, file);
        if worktree_file(&repo, &path, false)? != expected
            || path.symlink_metadata().is_ok_and(|m| m.is_dir())
        {
            return Err(AppError::other(format!(
                "{file} changed since the discard; nothing restored"
            )));
        }
        writes.push((path, expected, next));
    }
    for file in &index_files {
        checked_path(&repo, file)?;
        if index.conflict_get(Path::new(file)).is_ok()
            || index_file(&index, file) != content(&t.index_after, file)
        {
            return Err(AppError::other(format!(
                "{file} changed in the index; nothing restored"
            )));
        }
        if let Some(value) = content(&t.index_before, file) {
            index.add(&index_entry(file, value))?;
        } else {
            index.remove_path(Path::new(file))?;
        }
    }
    save(
        &repo,
        (t.work_after.id(), t.index_after.id()),
        (t.work_before.id(), t.index_before.id()),
        true,
    )?;
    for (path, expected, next) in writes {
        if expected.is_some_and(|c| c.mode != 0o120000) && next.is_some_and(|c| c.mode == 0o120000)
        {
            std::fs::remove_file(&path)?;
        }
        write_worktree(&repo, &path, expected, next)?;
    }
    if !index_files.is_empty() {
        index.write()?;
    }
    Ok(())
}
