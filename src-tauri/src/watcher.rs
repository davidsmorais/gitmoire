use std::collections::HashSet;
use std::ffi::OsString;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use git2::Repository;
use notify_debouncer_mini::{
    new_debouncer,
    notify::{RecommendedWatcher, RecursiveMode},
    DebounceEventResult, Debouncer,
};
use tauri::{AppHandle, Emitter};

use crate::error::{AppError, AppResult};

pub struct WatcherSlot<T = Debouncer<RecommendedWatcher>> {
    epoch: AtomicU64,
    current: Mutex<Option<T>>,
}

impl<T> Default for WatcherSlot<T> {
    fn default() -> Self {
        Self {
            epoch: AtomicU64::new(0),
            current: Mutex::new(None),
        }
    }
}

impl<T> WatcherSlot<T> {
    pub fn begin(&self) -> u64 {
        self.epoch.fetch_add(1, Ordering::SeqCst) + 1
    }

    pub fn install(&self, ticket: u64, value: T) -> bool {
        let mut current = self.current.lock().unwrap_or_else(PoisonError::into_inner);
        if self.epoch.load(Ordering::SeqCst) != ticket {
            return false;
        }
        *current = Some(value);
        true
    }

    pub fn clear(&self) {
        let mut current = self.current.lock().unwrap_or_else(PoisonError::into_inner);
        self.epoch.fetch_add(1, Ordering::SeqCst);
        *current = None;
    }
}

#[derive(Default)]
pub struct WatcherState(Arc<WatcherSlot>);

impl WatcherState {
    pub fn slot(&self) -> Arc<WatcherSlot> {
        Arc::clone(&self.0)
    }
}

fn git_metadata_relevant(rest: &Path) -> bool {
    let rest = rest.to_string_lossy();
    if rest.is_empty() || rest.ends_with(".lock") {
        return false;
    }
    rest == "HEAD"
        || rest == "index"
        || rest.starts_with("refs")
        || rest.ends_with("_HEAD")
        || rest == "packed-refs"
        || (rest.starts_with("worktrees/")
            && (rest.ends_with("/HEAD") || rest.ends_with("/gitdir") || rest.ends_with("/locked")))
}

fn relevant(path: &Path, root: &Path, gitdirs: &[PathBuf], repo: Option<&Repository>) -> bool {
    for gitdir in gitdirs {
        if let Ok(rest) = path.strip_prefix(gitdir) {
            return git_metadata_relevant(rest);
        }
    }
    let rel = match path.strip_prefix(root) {
        Ok(rel) => rel,
        Err(_) => return true,
    };
    let first = rel
        .components()
        .next()
        .and_then(|c| c.as_os_str().to_str())
        .unwrap_or("");
    if first == ".git" {
        let rest: PathBuf = rel.components().skip(1).collect();
        return git_metadata_relevant(&rest);
    }
    match repo {
        Some(repo) => !repo.is_path_ignored(rel).unwrap_or(false),
        None => true,
    }
}

struct WorkdirFilter {
    root: PathBuf,
    gitdirs: Vec<PathBuf>,
    repo: Option<Repository>,
    ignored_roots: HashSet<OsString>,
    tracked_roots: HashSet<OsString>,
}

impl WorkdirFilter {
    fn new(root: PathBuf, gitdirs: Vec<PathBuf>) -> Self {
        let repo = Repository::open(&root).ok();
        Self {
            root,
            gitdirs,
            repo,
            ignored_roots: HashSet::new(),
            tracked_roots: HashSet::new(),
        }
    }

    fn reset(&mut self) {
        self.repo = Repository::open(&self.root).ok();
        self.ignored_roots.clear();
        self.tracked_roots.clear();
    }

    fn changes_ignore_rules(path: &Path) -> bool {
        path.file_name().is_some_and(|name| name == ".gitignore") || path.ends_with("info/exclude")
    }

    fn top_level_ignored(&mut self, path: &Path) -> bool {
        if self.gitdirs.iter().any(|gitdir| path.starts_with(gitdir)) {
            return false;
        }
        let Ok(rel) = path.strip_prefix(&self.root) else {
            return false;
        };
        let mut components = rel.components();
        let Some(Component::Normal(first)) = components.next() else {
            return false;
        };
        if components.next().is_none() || first == ".git" {
            return false;
        }
        if self.ignored_roots.contains(first) {
            return true;
        }
        if self.tracked_roots.contains(first) {
            return false;
        }
        let Some(repo) = self.repo.as_ref() else {
            return false;
        };
        let probe = Path::new(first).join("");
        if repo.is_path_ignored(&probe).unwrap_or(false) {
            self.ignored_roots.insert(first.to_os_string());
            true
        } else {
            self.tracked_roots.insert(first.to_os_string());
            false
        }
    }

    fn any_relevant(&mut self, paths: &[PathBuf]) -> bool {
        if paths.iter().any(|path| Self::changes_ignore_rules(path)) {
            self.reset();
        }
        for path in paths {
            if self.top_level_ignored(path) {
                continue;
            }
            if relevant(path, &self.root, &self.gitdirs, self.repo.as_ref()) {
                return true;
            }
        }
        false
    }
}

fn trim_trailing_separator(path: &Path) -> PathBuf {
    PathBuf::from(path.to_string_lossy().trim_end_matches('/'))
}

fn git_directories(root: &Path) -> Vec<PathBuf> {
    let Ok(repo) = Repository::open(root) else {
        return vec![root.join(".git")];
    };
    let mut dirs = vec![trim_trailing_separator(repo.path())];
    if repo.is_worktree() {
        dirs.push(trim_trailing_separator(repo.commondir()));
    }
    dirs
}

fn extra_watch_roots(root: &Path, gitdirs: &[PathBuf]) -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = Vec::new();
    for dir in gitdirs {
        if dir.starts_with(root) {
            continue;
        }
        if roots.iter().any(|r| dir.starts_with(r)) {
            continue;
        }
        roots.retain(|r| !r.starts_with(dir));
        roots.push(dir.clone());
    }
    roots
}

pub fn watch(app: &AppHandle, slot: &WatcherSlot, ticket: u64, path: &str) -> AppResult<()> {
    let root = PathBuf::from(path);
    let emitter = app.clone();
    let gitdirs = git_directories(&root);
    let mut filter = WorkdirFilter::new(root.clone(), gitdirs.clone());

    let mut debouncer = new_debouncer(
        Duration::from_millis(400),
        move |result: DebounceEventResult| {
            if let Ok(events) = result {
                let paths: Vec<PathBuf> = events.into_iter().map(|e| e.path).collect();
                if filter.any_relevant(&paths) {
                    let _ = emitter.emit("repo-changed", ());
                }
            }
        },
    )
    .map_err(|e| AppError::other(format!("could not create watcher: {e}")))?;

    debouncer
        .watcher()
        .watch(&root, RecursiveMode::Recursive)
        .map_err(|e| AppError::other(format!("could not watch {path}: {e}")))?;
    for extra in extra_watch_roots(&root, &gitdirs) {
        let _ = debouncer.watcher().watch(&extra, RecursiveMode::Recursive);
    }

    slot.install(ticket, debouncer);
    Ok(())
}

pub fn stop(slot: &WatcherSlot) {
    slot.clear();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn late_setup_for_a_superseded_tab_is_discarded() {
        let slot: WatcherSlot<&str> = WatcherSlot::default();
        let first = slot.begin();
        let second = slot.begin();
        assert!(slot.install(second, "b"));
        assert!(!slot.install(first, "a"));
        assert_eq!(*slot.current.lock().unwrap(), Some("b"));
    }

    #[test]
    fn setup_finishing_after_stop_is_discarded() {
        let slot: WatcherSlot<&str> = WatcherSlot::default();
        let ticket = slot.begin();
        slot.clear();
        assert!(!slot.install(ticket, "a"));
        assert_eq!(*slot.current.lock().unwrap(), None);
    }

    #[test]
    fn main_repo_metadata_filter_matches_previous_behaviour() {
        let root = Path::new("/repo");
        let gitdirs = vec![PathBuf::from("/repo/.git")];
        assert!(relevant(Path::new("/repo/.git/HEAD"), root, &gitdirs, None));
        assert!(relevant(
            Path::new("/repo/.git/refs/heads/main"),
            root,
            &gitdirs,
            None
        ));
        assert!(relevant(
            Path::new("/repo/.git/packed-refs"),
            root,
            &gitdirs,
            None
        ));
        assert!(!relevant(
            Path::new("/repo/.git/index.lock"),
            root,
            &gitdirs,
            None
        ));
        assert!(!relevant(
            Path::new("/repo/.git/objects/ab/cd"),
            root,
            &gitdirs,
            None
        ));
        assert!(relevant(
            Path::new("/repo/src/main.rs"),
            root,
            &gitdirs,
            None
        ));
    }

    #[test]
    fn linked_worktree_heads_and_registrations_are_relevant_to_the_main_repo() {
        let root = Path::new("/repo");
        let gitdirs = vec![PathBuf::from("/repo/.git")];
        assert!(relevant(
            Path::new("/repo/.git/worktrees/x/HEAD"),
            root,
            &gitdirs,
            None
        ));
        assert!(relevant(
            Path::new("/repo/.git/worktrees/x/gitdir"),
            root,
            &gitdirs,
            None
        ));
        assert!(!relevant(
            Path::new("/repo/.git/worktrees/x/index"),
            root,
            &gitdirs,
            None
        ));
    }

    #[test]
    fn worktree_watches_its_own_gitdir_and_the_shared_refs() {
        let root = Path::new("/wt");
        let gitdirs = vec![
            PathBuf::from("/repo/.git/worktrees/wt"),
            PathBuf::from("/repo/.git"),
        ];
        assert!(relevant(
            Path::new("/repo/.git/worktrees/wt/index"),
            root,
            &gitdirs,
            None
        ));
        assert!(relevant(
            Path::new("/repo/.git/worktrees/wt/HEAD"),
            root,
            &gitdirs,
            None
        ));
        assert!(relevant(
            Path::new("/repo/.git/refs/heads/main"),
            root,
            &gitdirs,
            None
        ));
        assert!(!relevant(
            Path::new("/repo/.git/objects/ab/cd"),
            root,
            &gitdirs,
            None
        ));
        assert!(relevant(Path::new("/wt/src/lib.rs"), root, &gitdirs, None));
        assert_eq!(
            extra_watch_roots(root, &gitdirs),
            vec![PathBuf::from("/repo/.git")]
        );
    }

    fn temp_repo(tag: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("gitmoire-watcher-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Repository::init(&dir).unwrap();
        dir
    }

    #[test]
    fn ignored_top_level_directories_are_filtered_and_cached() {
        let root = temp_repo("ignored");
        std::fs::write(root.join(".gitignore"), "target/\n").unwrap();
        let gitdirs = git_directories(&root);
        let mut filter = WorkdirFilter::new(root.clone(), gitdirs);
        let noisy = vec![
            root.join("target/debug/a.o"),
            root.join("target/debug/b.o"),
            root.join(".git/objects/ab/cd"),
        ];
        assert!(!filter.any_relevant(&noisy));
        assert!(filter
            .ignored_roots
            .contains(OsString::from("target").as_os_str()));
        assert!(filter.any_relevant(&[root.join("src/main.rs")]));
        assert!(filter
            .tracked_roots
            .contains(OsString::from("src").as_os_str()));
        assert!(filter.any_relevant(&[root.join("target/debug/a.o"), root.join(".git/HEAD")]));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn editing_gitignore_resets_the_cached_ignore_decisions() {
        let root = temp_repo("reset");
        std::fs::write(root.join(".gitignore"), "build/\n").unwrap();
        let gitdirs = git_directories(&root);
        let mut filter = WorkdirFilter::new(root.clone(), gitdirs);
        assert!(!filter.any_relevant(&[root.join("build/out.js")]));
        std::fs::write(root.join(".gitignore"), "").unwrap();
        assert!(filter.any_relevant(&[root.join(".gitignore")]));
        assert!(filter.any_relevant(&[root.join("build/out.js")]));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn main_repo_needs_no_extra_watch_roots() {
        let root = Path::new("/repo");
        let gitdirs = vec![PathBuf::from("/repo/.git")];
        assert!(extra_watch_roots(root, &gitdirs).is_empty());
    }
}
