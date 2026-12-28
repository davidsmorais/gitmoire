use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock, PoisonError, RwLock};

use git2::{
    build::CheckoutBuilder, AutotagOption, Cred, CredentialType, Direction, FetchOptions,
    PushOptions, RemoteCallbacks, Repository,
};

use crate::error::{AppError, AppResult};

use super::types::{GeneratedKey, OpOutcome, PullPreview, RemoteInfo};

static CREDENTIAL_PREFS: OnceLock<RwLock<CredentialPrefs>> = OnceLock::new();

const DEFAULT_SSH_KEYS: [&str; 2] = ["id_ed25519", "id_rsa"];

#[derive(Clone)]
pub struct CredentialPrefs {
    pub ssh_key_path: Option<String>,
    pub use_agent: bool,
    pub use_credential_helper: bool,
}

impl Default for CredentialPrefs {
    fn default() -> Self {
        Self {
            ssh_key_path: None,
            use_agent: true,
            use_credential_helper: true,
        }
    }
}

fn credential_prefs() -> &'static RwLock<CredentialPrefs> {
    CREDENTIAL_PREFS.get_or_init(|| RwLock::new(CredentialPrefs::default()))
}

pub fn set_credential_prefs(
    ssh_key_path: Option<String>,
    use_agent: bool,
    use_credential_helper: bool,
) {
    let cleaned = ssh_key_path
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    if let Ok(mut slot) = credential_prefs().write() {
        *slot = CredentialPrefs {
            ssh_key_path: cleaned,
            use_agent,
            use_credential_helper,
        };
    }
}

fn prefs_snapshot() -> CredentialPrefs {
    credential_prefs()
        .read()
        .map(|prefs| prefs.clone())
        .unwrap_or_default()
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

pub(crate) fn expand_home(path: &str, home: Option<&Path>) -> PathBuf {
    let trimmed = path.trim();
    if let Some(rest) = trimmed.strip_prefix("~/") {
        if let Some(home) = home {
            return home.join(rest);
        }
    }
    PathBuf::from(trimmed)
}

const MAX_SSH_KEYS: usize = 5;

pub(crate) fn ssh_key_candidates(
    configured: Option<&str>,
    home: Option<&Path>,
    discovered: &[PathBuf],
) -> Vec<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    let push = |path: PathBuf, candidates: &mut Vec<PathBuf>| {
        if !candidates.contains(&path) && candidates.len() < MAX_SSH_KEYS {
            candidates.push(path);
        }
    };
    if let Some(configured) = configured.map(str::trim).filter(|value| !value.is_empty()) {
        push(expand_home(configured, home), &mut candidates);
    }
    if let Some(home) = home {
        for name in DEFAULT_SSH_KEYS {
            push(home.join(".ssh").join(name), &mut candidates);
        }
    }
    for path in discovered {
        push(path.clone(), &mut candidates);
    }
    candidates
}

fn discover_ssh_keys(home: Option<&Path>) -> Vec<PathBuf> {
    let Some(dir) = home.map(|home| home.join(".ssh")) else {
        return Vec::new();
    };
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut found: Vec<PathBuf> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "pub"))
        .map(|path| PathBuf::from(path.display().to_string().trim_end_matches(".pub")))
        .filter(|path| path.is_file())
        .collect();
    found.sort();
    found
}

fn resolved_key_path(path: &str) -> AppResult<PathBuf> {
    let resolved = expand_home(path, home_dir().as_deref());
    if resolved.as_os_str().is_empty() {
        return Err(AppError::other("choose a path for the key"));
    }
    Ok(resolved)
}

pub fn ssh_public_key(path: &str) -> AppResult<String> {
    let private = resolved_key_path(path)?;
    let public = PathBuf::from(format!("{}.pub", private.display()));
    if !public.exists() {
        return Err(AppError::other(format!(
            "no public key next to {} — expected {}",
            private.display(),
            public.display()
        )));
    }
    Ok(std::fs::read_to_string(public)?.trim().to_string())
}

pub(crate) fn free_key_path(base: &Path, taken: impl Fn(&Path) -> bool) -> Option<PathBuf> {
    let candidate = base.to_path_buf();
    if !taken(&candidate) {
        return Some(candidate);
    }
    (2..100).find_map(|suffix| {
        let candidate = PathBuf::from(format!("{}_{suffix}", base.display()));
        (!taken(&candidate)).then_some(candidate)
    })
}

fn path_in_use(path: &Path) -> bool {
    path.exists() || PathBuf::from(format!("{}.pub", path.display())).exists()
}

pub fn ssh_key_generate(base: &str, comment: &str) -> AppResult<GeneratedKey> {
    let requested = resolved_key_path(base)?;
    let private = free_key_path(&requested, path_in_use).ok_or_else(|| {
        AppError::other(format!(
            "could not find a free name next to {} — remove some old keys first",
            requested.display()
        ))
    })?;
    if let Some(parent) = private.parent() {
        std::fs::create_dir_all(parent)?;
    }

    let output = crate::proc::hidden("ssh-keygen")
        .args(["-t", "ed25519", "-N", "", "-C", comment, "-f"])
        .arg(&private)
        .output()
        .map_err(|e| AppError::other(format!("could not run ssh-keygen: {e}")))?;
    if !output.status.success() {
        return Err(AppError::other(format!(
            "ssh-keygen failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        )));
    }
    let path = private.to_string_lossy().to_string();
    Ok(GeneratedKey {
        public_key: ssh_public_key(&path)?,
        path,
    })
}

pub fn credential_approve(host: &str, username: &str, password: &str) -> AppResult<()> {
    use std::io::Write;
    use std::process::Stdio;

    let mut child = crate::proc::hidden("git")
        .args(["credential", "approve"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    let input =
        format!("protocol=https\nhost={host}\nusername={username}\npassword={password}\n\n");
    child
        .stdin
        .as_mut()
        .ok_or_else(|| AppError::other("could not write to git credential"))?
        .write_all(input.as_bytes())?;
    let status = child.wait()?;
    if !status.success() {
        return Err(AppError::other(
            "git credential approve failed — is a credential helper configured?",
        ));
    }
    Ok(())
}

fn credentials_from_git_cli(url: &str, username: Option<&str>) -> Option<(String, String)> {
    use std::io::Write;
    use std::process::Stdio;

    let mut input = format!("url={url}\n");
    if let Some(user) = username {
        input.push_str(&format!("username={user}\n"));
    }
    input.push('\n');

    let mut child = crate::proc::hidden("git")
        .args(["credential", "fill"])
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    child.stdin.as_mut()?.write_all(input.as_bytes()).ok()?;
    let output = child.wait_with_output().ok()?;
    if !output.status.success() {
        return None;
    }

    let text = String::from_utf8_lossy(&output.stdout);
    let mut user = None;
    let mut pass = None;
    for line in text.lines() {
        if let Some(v) = line.strip_prefix("username=") {
            user = Some(v.to_string());
        } else if let Some(v) = line.strip_prefix("password=") {
            pass = Some(v.to_string());
        }
    }
    Some((user?, pass?))
}

thread_local! {
    static REPO_ACCOUNT_BINDINGS: RefCell<HashMap<String, String>> =
        RefCell::new(HashMap::new());
}

pub(crate) fn parse_account_bindings(raw: &str) -> HashMap<String, String> {
    raw.split(',')
        .filter_map(|pair| pair.trim().split_once('='))
        .map(|(host, user)| (host.trim().to_lowercase(), user.trim().to_string()))
        .filter(|(host, user)| !host.is_empty() && !user.is_empty())
        .collect()
}

pub(crate) fn read_account_bindings(repo: &Repository) -> HashMap<String, String> {
    repo.config()
        .ok()
        .and_then(|c| c.get_string("gitmoire.accounts").ok())
        .map(|raw| parse_account_bindings(&raw))
        .unwrap_or_default()
}

fn prime_account_bindings(repo: Option<&Repository>) {
    let map = repo.map(read_account_bindings).unwrap_or_default();
    REPO_ACCOUNT_BINDINGS.with(|slot| *slot.borrow_mut() = map);
}

fn bound_account(host: &str) -> Option<String> {
    REPO_ACCOUNT_BINDINGS.with(|slot| slot.borrow().get(host).cloned())
}

fn refused_account_hint(offered: &Mutex<Option<(String, String)>>) -> String {
    let Some((host, username)) = offered.lock().ok().and_then(|guard| guard.clone()) else {
        return String::new();
    };
    let _ = super::accounts::mark_unverified(&host, &username);
    format!(
        " The connected {host} account '{username}' was refused — its token may have expired \
         or been revoked. Reconnect it in Settings → Authentication."
    )
}

pub(crate) fn make_callbacks<'a>() -> RemoteCallbacks<'a> {
    let mut callbacks = RemoteCallbacks::new();
    let attempts = AtomicUsize::new(0);
    let offered_account: Mutex<Option<(String, String)>> = Mutex::new(None);
    let offered_usernames: Mutex<HashSet<String>> = Mutex::new(HashSet::new());
    callbacks.credentials(move |url, username_from_url, allowed| {
        let attempt = attempts.fetch_add(1, Ordering::SeqCst);
        if attempt > 6 {
            return Err(git2::Error::from_str(&format!(
                "authentication rejected for {url} — the server refused the credentials \
                 offered by your SSH agent / git credential helper.{}",
                refused_account_hint(&offered_account)
            )));
        }
        let prefs = prefs_snapshot();
        if allowed.contains(CredentialType::SSH_KEY) {
            let user = username_from_url.unwrap_or("git");
            if attempt == 0 && prefs.use_agent {
                if let Ok(cred) = Cred::ssh_key_from_agent(user) {
                    return Ok(cred);
                }
            }
            let home = home_dir();
            let discovered = discover_ssh_keys(home.as_deref());
            let usable: Vec<PathBuf> =
                ssh_key_candidates(prefs.ssh_key_path.as_deref(), home.as_deref(), &discovered)
                    .into_iter()
                    .filter(|path| path.exists())
                    .collect();
            let index = if prefs.use_agent {
                attempt.saturating_sub(1)
            } else {
                attempt
            };
            if let Some(private) = usable.get(index) {
                let pubkey = PathBuf::from(format!("{}.pub", private.display()));
                let pubkey = if pubkey.exists() { Some(pubkey) } else { None };
                if let Ok(cred) = Cred::ssh_key(user, pubkey.as_deref(), private, None) {
                    return Ok(cred);
                }
            }
        }
        if allowed.contains(CredentialType::USER_PASS_PLAINTEXT) {
            if let Some(host) = super::accounts::host_of_url(url) {
                let preferred = bound_account(&host);
                let candidates = super::accounts::candidates(&host, preferred.as_deref());
                if let Ok(mut offered) = offered_usernames.lock() {
                    if let Some((user, token)) = candidates
                        .into_iter()
                        .find(|(user, _)| !offered.contains(user))
                    {
                        if let Ok(cred) = Cred::userpass_plaintext(&user, &token) {
                            offered.insert(user.clone());
                            if let Ok(mut guard) = offered_account.lock() {
                                *guard = Some((host, user));
                            }
                            return Ok(cred);
                        }
                    }
                }
            }
            if prefs.use_credential_helper {
                if let Some((user, pass)) = credentials_from_git_cli(url, username_from_url) {
                    if let Ok(cred) = Cred::userpass_plaintext(&user, &pass) {
                        return Ok(cred);
                    }
                }
                if let Ok(config) = git2::Config::open_default() {
                    if let Ok(cred) = Cred::credential_helper(&config, url, username_from_url) {
                        return Ok(cred);
                    }
                }
            }
        }
        if allowed.contains(CredentialType::DEFAULT) {
            if let Ok(cred) = Cred::default() {
                return Ok(cred);
            }
        }
        Err(git2::Error::from_str(&format!(
            "no usable authentication for {url} — tried SSH agent, ~/.ssh keys and git \
             credential helpers. Check `git credential fill` works for this remote, or add \
             your key to the SSH agent (ssh-add).{}",
            refused_account_hint(&offered_account)
        )))
    });
    callbacks
}

pub fn list(path: &str) -> AppResult<Vec<RemoteInfo>> {
    let repo = super::repo::open(path)?;
    let names = repo.remotes()?;
    let mut result = Vec::new();
    for name in names.iter().flatten() {
        if let Ok(remote) = repo.find_remote(name) {
            result.push(RemoteInfo {
                name: name.to_string(),
                url: remote.url().unwrap_or("").to_string(),
            });
        }
    }
    Ok(result)
}

fn valid_remote_name(name: &str) -> bool {
    !name.contains('/')
        && name != "."
        && name != ".."
        && git2::Reference::is_valid_name(&format!("refs/remotes/{name}/HEAD"))
}

fn normalize_remote_name(name: &str) -> AppResult<&str> {
    let name = name.trim();
    if name.is_empty() {
        return Err(AppError::other("a remote name is required"));
    }
    if !valid_remote_name(name) {
        return Err(AppError::other(format!(
            "'{name}' is not a valid remote name"
        )));
    }
    Ok(name)
}

fn valid_remote_url(url: &str) -> bool {
    const SCHEMES: [&str; 5] = ["https", "http", "ssh", "git", "file"];
    if let Some((scheme, _)) = url.split_once("://") {
        return SCHEMES.contains(&scheme);
    }
    match url.split_once(':') {
        Some((host, path)) => {
            let user = host.split_once('@').map(|(user, _)| user);
            !path.is_empty() && user.is_some_and(|user| !user.is_empty())
        }
        None => false,
    }
}

fn normalize_remote_url(url: &str) -> AppResult<&str> {
    let url = url.trim();
    if url.is_empty() {
        return Err(AppError::other("remote name and URL are both required"));
    }
    if !valid_remote_url(url) {
        return Err(AppError::other(format!(
            "'{url}' does not look like a git remote URL"
        )));
    }
    Ok(url)
}

pub fn add(path: &str, name: &str, url: &str) -> AppResult<()> {
    let name = normalize_remote_name(name)?;
    let url = normalize_remote_url(url)?;
    let repo = super::repo::open(path)?;
    repo.remote(name, url)?;
    Ok(())
}

pub fn edit(path: &str, name: &str, new_name: &str, url: &str) -> AppResult<()> {
    let new_name = normalize_remote_name(new_name)?;
    let url = normalize_remote_url(url)?;
    let repo = super::repo::open(path)?;
    let mut current = name.to_string();
    if new_name != name {
        let _ = repo.remote_rename(name, new_name)?;
        current = new_name.to_string();
    }
    repo.remote_set_url(&current, url)?;
    Ok(())
}

pub fn remove(path: &str, name: &str) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    repo.remote_delete(name)?;
    Ok(())
}

pub fn fetch(path: &str, remote_name: &str, tags: bool, prune: bool) -> AppResult<OpOutcome> {
    let repo = super::repo::open(path)?;
    prime_account_bindings(Some(&repo));
    let mut remote = repo.find_remote(remote_name)?;
    let mut opts = FetchOptions::new();
    opts.remote_callbacks(make_callbacks());
    if tags {
        opts.download_tags(AutotagOption::All);
    }
    if prune {
        opts.prune(git2::FetchPrune::On);
    }
    remote.fetch(&[] as &[&str], Some(&mut opts), None)?;
    Ok(OpOutcome {
        status: "ok".into(),
        message: format!("Fetched {remote_name}"),
        undo_token: None,
    })
}

pub fn pull(path: &str, remote_name: &str, mode: Option<&str>) -> AppResult<OpOutcome> {
    pull_with(path, remote_name, mode, false)
}

pub fn pull_with(
    path: &str,
    remote_name: &str,
    mode: Option<&str>,
    skip_fetch: bool,
) -> AppResult<OpOutcome> {
    if !skip_fetch {
        fetch(path, remote_name, false, false)?;
    }

    let repo = super::repo::open(path)?;
    let head = repo.head()?;
    let branch_name = head
        .shorthand()
        .ok_or_else(|| AppError::other("HEAD is detached; cannot pull"))?
        .to_string();
    let branch = repo.find_branch(&branch_name, git2::BranchType::Local)?;
    let upstream = branch
        .upstream()
        .map_err(|_| AppError::other(format!("branch {branch_name} has no upstream")))?;
    let upstream_name = upstream
        .name()?
        .ok_or_else(|| AppError::other("invalid upstream name"))?
        .to_string();
    let local_oid = branch
        .get()
        .target()
        .ok_or_else(|| AppError::other("branch has no target"))?;
    let upstream_oid = upstream
        .get()
        .target()
        .ok_or_else(|| AppError::other("upstream has no target"))?;
    let (ahead, behind) = repo.graph_ahead_behind(local_oid, upstream_oid)?;
    let rebase = match mode {
        Some("rebase") => true,
        Some(_) => false,
        None => pull_rebase_configured(&repo),
    };
    drop(upstream);
    drop(branch);
    drop(head);
    drop(repo);

    let outcome = if rebase && ahead > 0 && behind > 0 {
        super::branch::rebase(path, &upstream_name)
    } else {
        super::branch::merge(path, &upstream_name, false, false)
    };
    if outcome.is_ok() {
        let _ = super::lfs::smudge_after_checkout(path);
    }
    outcome
}

fn tree_paths_between(
    repo: &Repository,
    from: &git2::Tree,
    to: &git2::Tree,
) -> AppResult<std::collections::HashSet<String>> {
    let diff = repo.diff_tree_to_tree(Some(from), Some(to), None)?;
    let mut paths = std::collections::HashSet::new();
    for delta in diff.deltas() {
        for file in [delta.old_file(), delta.new_file()] {
            if let Some(p) = file.path() {
                paths.insert(p.to_string_lossy().replace('\\', "/"));
            }
        }
    }
    Ok(paths)
}

fn conflict_paths(index: &git2::Index) -> AppResult<Vec<String>> {
    let mut paths = std::collections::BTreeSet::new();
    for conflict in index.conflicts()? {
        let conflict = conflict?;
        let entry = conflict.our.or(conflict.their).or(conflict.ancestor);
        if let Some(entry) = entry {
            paths.insert(String::from_utf8_lossy(&entry.path).into_owned());
        }
    }
    Ok(paths.into_iter().collect())
}

fn dry_run_rebase_conflicts(
    repo: &Repository,
    local: git2::Oid,
    upstream: git2::Oid,
) -> AppResult<Vec<String>> {
    let mut walk = repo.revwalk()?;
    walk.push(local)?;
    walk.hide(upstream)?;
    walk.set_sorting(git2::Sort::TOPOLOGICAL | git2::Sort::REVERSE)?;
    let mut onto = repo.find_commit(upstream)?.tree()?;
    for oid in walk {
        let commit = repo.find_commit(oid?)?;
        if commit.parent_count() != 1 {
            continue;
        }
        let base = commit.parent(0)?.tree()?;
        let theirs = commit.tree()?;
        let mut index = repo.merge_trees(&base, &onto, &theirs, None)?;
        if index.has_conflicts() {
            return conflict_paths(&index);
        }
        onto = repo.find_tree(index.write_tree_to(repo)?)?;
    }
    Ok(Vec::new())
}

fn dirty_tracked_paths(repo: &Repository) -> AppResult<Vec<String>> {
    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(false).include_ignored(false);
    let statuses = repo.statuses(Some(&mut opts))?;
    let mut paths: Vec<String> = statuses
        .iter()
        .filter(|entry| !entry.status().is_conflicted())
        .filter_map(|entry| entry.path().map(String::from))
        .collect();
    paths.sort();
    Ok(paths)
}

pub fn pull_preview(path: &str, remote_name: &str, mode: Option<&str>) -> AppResult<PullPreview> {
    fetch(path, remote_name, false, false)?;
    let repo = super::repo::open(path)?;
    let head = repo.head()?;
    let branch_name = head
        .shorthand()
        .ok_or_else(|| AppError::other("HEAD is detached; cannot pull"))?
        .to_string();
    let branch = repo.find_branch(&branch_name, git2::BranchType::Local)?;
    let upstream = branch
        .upstream()
        .map_err(|_| AppError::other(format!("branch {branch_name} has no upstream")))?;
    let upstream_name = upstream
        .name()?
        .ok_or_else(|| AppError::other("invalid upstream name"))?
        .to_string();
    let local_oid = branch
        .get()
        .target()
        .ok_or_else(|| AppError::other("branch has no target"))?;
    let upstream_oid = upstream
        .get()
        .target()
        .ok_or_else(|| AppError::other("upstream has no target"))?;
    let (ahead, behind) = repo.graph_ahead_behind(local_oid, upstream_oid)?;
    let wants_rebase = match mode {
        Some("rebase") => true,
        Some(_) => false,
        None => pull_rebase_configured(&repo),
    };

    let mut preview = PullPreview {
        branch: branch_name,
        upstream: upstream_name,
        ahead,
        behind,
        mode: "up_to_date".into(),
        conflict_files: Vec::new(),
        dirty_files: Vec::new(),
    };
    if behind == 0 {
        return Ok(preview);
    }

    let dirty = dirty_tracked_paths(&repo)?;
    let local_commit = repo.find_commit(local_oid)?;
    let upstream_commit = repo.find_commit(upstream_oid)?;
    if ahead == 0 {
        preview.mode = "fast_forward".into();
        let incoming = tree_paths_between(&repo, &local_commit.tree()?, &upstream_commit.tree()?)?;
        preview.dirty_files = dirty.into_iter().filter(|p| incoming.contains(p)).collect();
        return Ok(preview);
    }

    let base_oid = repo.merge_base(local_oid, upstream_oid)?;
    if wants_rebase {
        preview.mode = "rebase".into();
        preview.conflict_files = dry_run_rebase_conflicts(&repo, local_oid, upstream_oid)?;
        preview.dirty_files = dirty;
    } else {
        preview.mode = "merge".into();
        let index = repo.merge_commits(&local_commit, &upstream_commit, None)?;
        if index.has_conflicts() {
            preview.conflict_files = conflict_paths(&index)?;
        }
        let base_tree = repo.find_commit(base_oid)?.tree()?;
        let incoming = tree_paths_between(&repo, &base_tree, &upstream_commit.tree()?)?;
        preview.dirty_files = dirty.into_iter().filter(|p| incoming.contains(p)).collect();
    }
    Ok(preview)
}

fn pull_rebase_configured(repo: &Repository) -> bool {
    repo.config()
        .ok()
        .and_then(|config| config.get_string("pull.rebase").ok())
        .map(|value| {
            let value = value.trim().to_ascii_lowercase();
            !(value.is_empty() || matches!(value.as_str(), "false" | "no" | "off" | "0"))
        })
        .unwrap_or(false)
}

pub(crate) fn push_refspecs(branch: &str, force: bool, with_tags: bool) -> Vec<String> {
    let prefix = if force { "+" } else { "" };
    let mut refspecs = vec![format!("{prefix}refs/heads/{branch}:refs/heads/{branch}")];
    if with_tags {
        refspecs.push("refs/tags/*:refs/tags/*".to_string());
    }
    refspecs
}

#[derive(Clone)]
struct ForcePushLease {
    branch_name: String,
    tracked: Option<git2::Oid>,
}

fn negotiate_force_push_lease_update(
    check: &ForcePushLease,
    dst_refname: &str,
    current_remote: git2::Oid,
) -> Result<(), git2::Error> {
    let wanted = format!("refs/heads/{}", check.branch_name);
    if dst_refname != wanted {
        return Ok(());
    }
    if current_remote.is_zero() {
        return Ok(());
    }
    if check.tracked.is_none() {
        return Err(git2::Error::from_str(
            "force push refused during push negotiation — the remote branch exists but you have no tracking ref; fetch first",
        ));
    }
    if check.tracked != Some(current_remote) {
        return Err(git2::Error::from_str(
            "force push refused during push negotiation — the remote branch moved",
        ));
    }
    Ok(())
}

fn negotiate_force_push_lease(
    check: &ForcePushLease,
    updates: &[git2::PushUpdate],
) -> Result<(), git2::Error> {
    for update in updates {
        negotiate_force_push_lease_update(
            check,
            update.dst_refname().unwrap_or(""),
            update.src(),
        )?;
    }
    Ok(())
}

fn push_with_hooks(
    repo: &Repository,
    remote: &mut git2::Remote<'_>,
    specs: &[&str],
    force_lease: Option<ForcePushLease>,
    configure: impl FnOnce(&mut RemoteCallbacks<'_>),
) -> AppResult<()> {
    let remote_name = remote.name().unwrap_or("").to_string();
    let url = remote
        .pushurl()
        .or_else(|| remote.url())
        .unwrap_or("")
        .to_string();
    let hook_error: std::sync::Arc<Mutex<Option<AppError>>> = Default::default();
    let result = {
        let mut callbacks = make_callbacks();
        configure(&mut callbacks);
        let lease = force_lease.clone();
        let hook_slot = std::sync::Arc::clone(&hook_error);
        callbacks.push_negotiation(move |updates| {
            if let Some(check) = lease.as_ref() {
                negotiate_force_push_lease(check, updates)?;
            }
            let mut input = String::new();
            for update in updates {
                if update.src() == update.dst() {
                    continue;
                }
                input.push_str(&format!(
                    "{} {} {} {}\n",
                    if update.dst().is_zero() {
                        "(delete)"
                    } else {
                        update.src_refname().unwrap_or("")
                    },
                    update.dst(),
                    update.dst_refname().unwrap_or(""),
                    update.src(),
                ));
            }
            if let Err(error) = super::hooks::run(repo, "pre-push", &[&remote_name, &url], &input) {
                *hook_slot.lock().unwrap_or_else(PoisonError::into_inner) = Some(error);
                return Err(git2::Error::from_str("pre-push hook failed"));
            }
            Ok(())
        });
        let mut opts = PushOptions::new();
        opts.remote_callbacks(callbacks);
        remote.push(specs, Some(&mut opts))
    };
    if let Some(error) = hook_error
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .take()
    {
        return Err(error);
    }
    result?;
    Ok(())
}

fn remote_branch_oid(
    repo: &Repository,
    remote_name: &str,
    branch_name: &str,
) -> AppResult<Option<git2::Oid>> {
    prime_account_bindings(Some(repo));
    let remote = repo.find_remote(remote_name)?;
    let url = remote
        .pushurl()
        .or_else(|| remote.url())
        .ok_or_else(|| AppError::other(format!("remote {remote_name} has no URL")))?;
    let mut probe = repo.remote_anonymous(url)?;
    let callbacks = make_callbacks();
    probe.connect_auth(Direction::Fetch, Some(callbacks), None)?;
    let wanted = format!("refs/heads/{branch_name}");
    let oid = probe
        .list()?
        .iter()
        .find(|head| head.name() == wanted)
        .map(|head| head.oid());
    probe.disconnect()?;
    Ok(oid)
}

fn tracking_branch_oid(
    repo: &Repository,
    remote_name: &str,
    branch_name: &str,
) -> Option<git2::Oid> {
    repo.find_reference(&format!("refs/remotes/{remote_name}/{branch_name}"))
        .ok()
        .and_then(|reference| reference.target())
}

pub(crate) fn assert_force_push_lease(
    repo: &Repository,
    remote_name: &str,
    branch_name: &str,
) -> AppResult<()> {
    let remote_tip = remote_branch_oid(repo, remote_name, branch_name)?;
    let tracking = tracking_branch_oid(repo, remote_name, branch_name);
    match (remote_tip, tracking) {
        (None, _) => Ok(()),
        (Some(remote_oid), Some(tracked)) if remote_oid == tracked => Ok(()),
        (Some(remote_oid), Some(tracked)) => Err(AppError::other(format!(
            "force push refused: {remote_name}/{branch_name} is at {} but your last fetch has {} — fetch, then try again, or use force anyway",
            &remote_oid.to_string()[..8.min(remote_oid.to_string().len())],
            &tracked.to_string()[..8.min(tracked.to_string().len())],
        ))),
        (Some(_), None) => Err(AppError::other(format!(
            "force push refused: {remote_name}/{branch_name} exists on the remote but you have no tracking ref — fetch, then try again, or use force anyway",
        ))),
    }
}

pub fn push(
    path: &str,
    remote_name: &str,
    branch: Option<&str>,
    force: bool,
    with_tags: bool,
    set_upstream: bool,
    force_anyway: bool,
) -> AppResult<OpOutcome> {
    let repo = super::repo::open(path)?;
    let branch_name = match branch {
        Some(name) => name.to_string(),
        None => repo
            .head()?
            .shorthand()
            .ok_or_else(|| AppError::other("HEAD is detached; cannot push"))?
            .to_string(),
    };

    let mut refspecs = push_refspecs(&branch_name, force, false);
    if with_tags {
        for tag in repo.tag_names(None)?.iter().flatten() {
            refspecs.push(format!("refs/tags/{tag}:refs/tags/{tag}"));
        }
    }

    let track_upstream = |repo: &Repository| -> AppResult<()> {
        if set_upstream {
            let mut branch = repo.find_branch(&branch_name, git2::BranchType::Local)?;
            branch.set_upstream(Some(&format!("{remote_name}/{branch_name}")))?;
        }
        Ok(())
    };
    if !force && !with_tags && tracking_ref_matches(&repo, remote_name, &branch_name) {
        let remote = repo.find_remote(remote_name)?;
        let url = remote.pushurl().or_else(|| remote.url()).unwrap_or("");
        super::hooks::run(&repo, "pre-push", &[remote_name, url], "")?;
        track_upstream(&repo)?;
        return Ok(OpOutcome {
            status: "up_to_date".into(),
            message: format!("{branch_name} is already up to date on {remote_name}"),
            undo_token: None,
        });
    }

    let force_lease = if force && !force_anyway {
        assert_force_push_lease(&repo, remote_name, &branch_name)?;
        Some(ForcePushLease {
            branch_name: branch_name.clone(),
            tracked: tracking_branch_oid(&repo, remote_name, &branch_name),
        })
    } else {
        None
    };

    prime_account_bindings(Some(&repo));
    let mut remote = repo.find_remote(remote_name)?;
    let rejected: std::sync::Arc<Mutex<Vec<(String, String)>>> = Default::default();
    let configure = |callbacks: &mut RemoteCallbacks<'_>| {
        let rejected = std::sync::Arc::clone(&rejected);
        callbacks.push_update_reference(move |refname, status| {
            if let Some(reason) = status {
                rejected
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .push((refname.to_string(), reason.to_string()));
            }
            Ok(())
        });
    };
    let specs: Vec<&str> = refspecs.iter().map(String::as_str).collect();
    push_with_hooks(&repo, &mut remote, &specs, force_lease, configure)?;
    let rejected = std::mem::take(&mut *rejected.lock().unwrap_or_else(PoisonError::into_inner));
    if !rejected.is_empty() {
        return Err(rejection_error(remote_name, &rejected));
    }
    track_upstream(&repo)?;

    Ok(OpOutcome {
        status: "ok".into(),
        message: format!(
            "Pushed {branch_name} to {remote_name}{}",
            if force { " (forced)" } else { "" }
        ),
        undo_token: None,
    })
}

#[cfg(test)]
pub(crate) fn rejection_message(remote_name: &str, rejected: &[(String, String)]) -> String {
    rejection_error(remote_name, rejected).to_string()
}

pub(crate) fn rejection_error(
    remote_name: &str,
    rejected: &[(String, String)],
) -> crate::error::AppError {
    let describe = |(refname, reason): &(String, String)| {
        let (kind, name) = if let Some(tag) = refname.strip_prefix("refs/tags/") {
            ("tag", tag)
        } else if let Some(branch) = refname.strip_prefix("refs/heads/") {
            ("branch", branch)
        } else {
            ("ref", refname.as_str())
        };
        format!("{kind} {name} ({reason})")
    };
    let detail = rejected.iter().map(describe).collect::<Vec<_>>().join("\n");
    crate::error::AppError::detailed(format!("{remote_name} rejected your push"), detail)
}

fn tracking_ref_matches(repo: &Repository, remote_name: &str, branch_name: &str) -> bool {
    let tip = |name: String| repo.find_reference(&name).ok().and_then(|r| r.target());
    let local = tip(format!("refs/heads/{branch_name}"));
    local.is_some() && local == tip(format!("refs/remotes/{remote_name}/{branch_name}"))
}

pub fn pull_branch(path: &str, branch_name: &str) -> AppResult<OpOutcome> {
    let (upstream_name, remote_name) = {
        let repo = super::repo::open(path)?;
        let branch = repo.find_branch(branch_name, git2::BranchType::Local)?;
        let upstream = branch.upstream().map_err(|_| {
            AppError::other(format!("branch {branch_name} has no upstream to pull from"))
        })?;
        let upstream_name = upstream
            .name()?
            .ok_or_else(|| AppError::other("invalid upstream name"))?
            .to_string();
        let remote_name = upstream_name
            .split('/')
            .next()
            .unwrap_or("origin")
            .to_string();
        (upstream_name, remote_name)
    };

    fetch(path, &remote_name, false, false)?;

    let repo = super::repo::open(path)?;
    let is_head = repo
        .head()
        .ok()
        .and_then(|h| h.shorthand().map(String::from))
        .as_deref()
        == Some(branch_name);
    if is_head {
        return super::branch::merge(path, &upstream_name, false, false);
    }

    let branch = repo.find_branch(branch_name, git2::BranchType::Local)?;
    let upstream = branch.upstream()?;
    let local_oid = branch
        .get()
        .target()
        .ok_or_else(|| AppError::other("branch has no target"))?;
    let upstream_oid = upstream
        .get()
        .target()
        .ok_or_else(|| AppError::other("upstream has no target"))?;

    if local_oid == upstream_oid {
        return Ok(OpOutcome {
            status: "up_to_date".into(),
            message: format!("{branch_name} is already up to date"),
            undo_token: None,
        });
    }
    let (ahead, behind) = repo.graph_ahead_behind(local_oid, upstream_oid)?;
    if behind == 0 {
        return Ok(OpOutcome {
            status: "up_to_date".into(),
            message: format!("{branch_name} is ahead of {upstream_name} — nothing to pull"),
            undo_token: None,
        });
    }
    if ahead > 0 {
        return Err(AppError::other(format!(
            "{branch_name} has diverged from {upstream_name} — check it out to merge"
        )));
    }
    let mut reference = repo.find_reference(&format!("refs/heads/{branch_name}"))?;
    reference.set_target(
        upstream_oid,
        &format!("pull: fast-forward to {upstream_name}"),
    )?;
    Ok(OpOutcome {
        status: "fast_forward".into(),
        message: format!("Fast-forwarded {branch_name} to {upstream_name}"),
        undo_token: None,
    })
}

const PR_HEAD_TMP_REF: &str = "refs/gitmoire/pr-head";

fn fetch_pr_target(
    repo: &Repository,
    remote_name: &str,
    source_ref: &str,
    local_branch: &str,
    track: bool,
) -> AppResult<git2::Oid> {
    if !source_ref.starts_with("refs/") {
        return Err(AppError::other(
            "the source ref must be fully qualified (refs/…)",
        ));
    }
    let branch_ref = format!("refs/heads/{local_branch}");
    if !git2::Reference::is_valid_name(&branch_ref) {
        return Err(AppError::other(format!(
            "'{local_branch}' is not a valid branch name"
        )));
    }
    prime_account_bindings(Some(repo));

    if track {
        let refspec = format!("+{source_ref}:refs/remotes/{remote_name}/{local_branch}");
        let mut remote = repo.find_remote(remote_name)?;
        let mut opts = FetchOptions::new();
        opts.remote_callbacks(make_callbacks());
        remote.fetch(&[refspec.as_str()], Some(&mut opts), None)?;
        drop(remote);
        return Ok(repo
            .find_reference(&format!("refs/remotes/{remote_name}/{local_branch}"))?
            .peel_to_commit()?
            .id());
    }

    {
        let refspec = format!("+{source_ref}:{PR_HEAD_TMP_REF}");
        let mut remote = repo.find_remote(remote_name)?;
        let mut opts = FetchOptions::new();
        opts.remote_callbacks(make_callbacks());
        remote.fetch(&[refspec.as_str()], Some(&mut opts), None)?;
    }
    let target = repo.find_reference(PR_HEAD_TMP_REF)?.peel_to_commit()?.id();
    if let Ok(mut tmp) = repo.find_reference(PR_HEAD_TMP_REF) {
        let _ = tmp.delete();
    }
    Ok(target)
}

fn guard_branch_move(repo: &Repository, local_branch: &str, target: git2::Oid) -> AppResult<()> {
    let branch_ref = format!("refs/heads/{local_branch}");
    if let Some(current) = repo
        .find_reference(&branch_ref)
        .ok()
        .and_then(|reference| reference.target())
    {
        if current != target && !repo.graph_descendant_of(target, current)? {
            return Err(AppError::other(format!(
                "local branch {local_branch} has commits that are not on the pull request —                  delete or rename it first"
            )));
        }
    }
    Ok(())
}

pub fn checkout_remote_ref(
    path: &str,
    remote_name: &str,
    source_ref: &str,
    local_branch: &str,
    track: bool,
) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    let target = fetch_pr_target(&repo, remote_name, source_ref, local_branch, track)?;
    point_branch_and_checkout(&repo, local_branch, target)?;
    if track {
        let mut branch = repo.find_branch(local_branch, git2::BranchType::Local)?;
        branch.set_upstream(Some(&format!("{remote_name}/{local_branch}")))?;
    }
    Ok(())
}

pub fn fetch_remote_ref_branch(
    path: &str,
    remote_name: &str,
    source_ref: &str,
    local_branch: &str,
    track: bool,
) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    let target = fetch_pr_target(&repo, remote_name, source_ref, local_branch, track)?;
    guard_branch_move(&repo, local_branch, target)?;
    repo.reference(
        &format!("refs/heads/{local_branch}"),
        target,
        true,
        "pull request fetch",
    )?;
    if track {
        let mut branch = repo.find_branch(local_branch, git2::BranchType::Local)?;
        branch.set_upstream(Some(&format!("{remote_name}/{local_branch}")))?;
    }
    Ok(())
}

fn point_branch_and_checkout(
    repo: &Repository,
    local_branch: &str,
    target: git2::Oid,
) -> AppResult<()> {
    let previous = super::hooks::head(repo);
    let branch_ref = format!("refs/heads/{local_branch}");
    guard_branch_move(repo, local_branch, target)?;
    let commit = repo.find_commit(target)?;
    let mut builder = CheckoutBuilder::new();
    builder.safe();
    repo.checkout_tree(commit.as_object(), Some(&mut builder))?;
    repo.reference(&branch_ref, target, true, "pull request checkout")?;
    repo.set_head(&branch_ref)?;
    let _ = super::lfs::smudge_repo(repo);
    super::hooks::post_checkout(repo, &previous, true);
    Ok(())
}

pub fn delete_branch(path: &str, remote_name: &str, branch_name: &str) -> AppResult<OpOutcome> {
    let short = branch_name
        .split_once('/')
        .map(|(_, rest)| rest)
        .unwrap_or(branch_name);
    if short.is_empty() || short.contains("..") || short.starts_with('/') {
        return Err(crate::error::AppError::other(format!(
            "'{branch_name}' is not a deletable remote branch"
        )));
    }
    let repo = super::repo::open(path)?;
    prime_account_bindings(Some(&repo));
    let mut remote = repo.find_remote(remote_name)?;
    let rejected: std::sync::Arc<Mutex<Vec<(String, String)>>> = Default::default();
    let configure = |callbacks: &mut RemoteCallbacks<'_>| {
        let rejected = std::sync::Arc::clone(&rejected);
        callbacks.push_update_reference(move |refname, status| {
            if let Some(reason) = status {
                rejected
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .push((refname.to_string(), reason.to_string()));
            }
            Ok(())
        });
    };
    let spec = format!(":refs/heads/{short}");
    push_with_hooks(&repo, &mut remote, &[spec.as_str()], None, configure)?;
    let rejected = std::mem::take(&mut *rejected.lock().unwrap_or_else(PoisonError::into_inner));
    if !rejected.is_empty() {
        return Err(rejection_error(remote_name, &rejected));
    }
    let tracking = format!("refs/remotes/{remote_name}/{short}");
    if let Ok(mut reference) = repo.find_reference(&tracking) {
        let _ = reference.delete();
    }
    Ok(OpOutcome {
        status: "ok".into(),
        message: format!("Deleted {short} from {remote_name}"),
        undo_token: None,
    })
}

pub fn delete_tag(path: &str, remote_name: &str, tag: &str) -> AppResult<OpOutcome> {
    if tag.is_empty() || !git2::Reference::is_valid_name(&format!("refs/tags/{tag}")) {
        return Err(crate::error::AppError::other(format!(
            "'{tag}' is not a deletable remote tag"
        )));
    }
    let repo = super::repo::open(path)?;
    prime_account_bindings(Some(&repo));
    let mut remote = repo.find_remote(remote_name)?;
    let rejected: std::sync::Arc<Mutex<Vec<(String, String)>>> = Default::default();
    let configure = |callbacks: &mut RemoteCallbacks<'_>| {
        let rejected = std::sync::Arc::clone(&rejected);
        callbacks.push_update_reference(move |refname, status| {
            if let Some(reason) = status {
                rejected
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .push((refname.to_string(), reason.to_string()));
            }
            Ok(())
        });
    };
    let spec = format!(":refs/tags/{tag}");
    push_with_hooks(&repo, &mut remote, &[spec.as_str()], None, configure)?;
    let rejected = std::mem::take(&mut *rejected.lock().unwrap_or_else(PoisonError::into_inner));
    if !rejected.is_empty() {
        return Err(rejection_error(remote_name, &rejected));
    }
    Ok(OpOutcome {
        status: "ok".into(),
        message: format!("Deleted tag {tag} from {remote_name}"),
        undo_token: None,
    })
}

pub fn push_tag(path: &str, remote_name: &str, tag: &str, force: bool) -> AppResult<OpOutcome> {
    let repo = super::repo::open(path)?;
    prime_account_bindings(Some(&repo));
    let mut remote = repo.find_remote(remote_name)?;
    let prefix = if force { "+" } else { "" };
    push_with_hooks(
        &repo,
        &mut remote,
        &[&format!("{prefix}refs/tags/{tag}:refs/tags/{tag}")],
        None,
        |_| {},
    )?;
    Ok(OpOutcome {
        status: "ok".into(),
        message: format!("Pushed tag {tag} to {remote_name}"),
        undo_token: None,
    })
}

fn local_path_to_file_url(path: &std::path::Path) -> String {
    let mut raw = path.display().to_string();
    if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
        raw = format!(r"\\{rest}");
    } else if let Some(rest) = raw.strip_prefix(r"\\?\") {
        raw = rest.to_string();
    }
    let normalized = raw.replace('\\', "/");
    if normalized.len() >= 2 {
        let bytes = normalized.as_bytes();
        if bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            return format!("file:///{}", normalized);
        }
    }
    if normalized.starts_with("//") {
        let authority = normalized.trim_start_matches('/');
        return format!("file://{}", authority);
    }
    if normalized.starts_with('/') {
        return format!("file://{}", normalized);
    }
    format!("file:///{}", normalized)
}

fn looks_local_clone_url(url: &str) -> bool {
    let trimmed = url.trim();
    trimmed.starts_with("file://")
        || trimmed.starts_with('/')
        || trimmed.starts_with("./")
        || trimmed.starts_with("../")
        || (!trimmed.contains("://") && std::path::Path::new(trimmed).exists())
}

fn clone_url_allows_file_protocol(url: &str) -> bool {
    looks_local_clone_url(url)
}

fn clone_via_git_cli(
    url: &str,
    into: &str,
    branch: Option<&str>,
    depth: u32,
    init_submodules: bool,
    on_progress: &(dyn Fn(u32) + Send),
) -> AppResult<()> {
    on_progress(0);
    let depth_string = depth.to_string();
    let mut args: Vec<&str> = vec!["clone", "--depth"];
    args.push(&depth_string);
    if let Some(branch) = branch {
        args.push("-b");
        args.push(branch);
    }
    if init_submodules {
        args.push("--recurse-submodules");
    }
    args.push("--");
    args.push(url);
    args.push(into);
    let mut command = crate::proc::hidden("git");
    if clone_url_allows_file_protocol(url) {
        command.arg("-c").arg("protocol.file.allow=always");
    }
    let output = command
        .args(&args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()?;
    if !output.status.success() {
        let mut message = String::from_utf8_lossy(&output.stderr).trim().to_string();
        if message.is_empty() {
            message = String::from_utf8_lossy(&output.stdout).trim().to_string();
        }
        if message.is_empty() {
            message = "git clone failed".into();
        }
        if message.chars().count() > 600 {
            message = message.chars().take(600).collect();
        }
        return Err(crate::error::AppError::other(message));
    }
    on_progress(100);
    Ok(())
}

fn clone_submodule_git(repo_path: &str, depth: Option<u32>, allow_file_protocol: bool) -> AppResult<()> {
    let depth_string;
    let mut args = vec!["submodule", "update", "--init", "--recursive"];
    if let Some(depth) = depth.filter(|value| *value > 0) {
        depth_string = depth.to_string();
        args.push("--depth");
        args.push(&depth_string);
    }
    let mut command = crate::proc::hidden("git");
    command.arg("-C").arg(repo_path);
    if allow_file_protocol {
        command.arg("-c").arg("protocol.file.allow=always");
    }
    let output = command
        .args(&args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()?;
    if output.status.success() {
        return Ok(());
    }
    let mut message = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if message.is_empty() {
        message = String::from_utf8_lossy(&output.stdout).trim().to_string();
    }
    if message.is_empty() {
        message = "submodule update failed".into();
    }
    if message.chars().count() > 600 {
        message = message.chars().take(600).collect();
    }
    Err(crate::error::AppError::other(message))
}

pub fn clone(
    url: &str,
    into: &str,
    branch: Option<&str>,
    depth: Option<u32>,
    init_submodules: bool,
    on_progress: impl Fn(u32) + Send,
) -> AppResult<String> {
    if depth == Some(0) {
        return Err(crate::error::AppError::other(
            "clone depth must be a positive integer",
        ));
    }
    prime_account_bindings(None);
    let depth_value = depth.filter(|value| *value > 0);
    if let Some(depth) = depth_value {
        if looks_local_clone_url(url) {
            let local_url = if url.contains("://") {
                url.to_string()
            } else {
                let canonical = std::path::Path::new(url)
                    .canonicalize()
                    .map_err(|error| crate::error::AppError::from(error))?;
                local_path_to_file_url(&canonical)
            };
            clone_via_git_cli(&local_url, into, branch, depth, init_submodules, &on_progress)?;
            let repo = git2::Repository::open(into)?;
            let root = repo
                .workdir()
                .unwrap_or_else(|| repo.path())
                .to_string_lossy()
                .trim_end_matches('/')
                .to_string();
            return Ok(root);
        }
    }
    let mut callbacks = make_callbacks();
    let mut last_pct: Option<u32> = None;
    callbacks.transfer_progress(move |stats| {
        let total = stats.total_objects().max(1);
        let pct = (stats.received_objects() * 100 / total) as u32;
        if last_pct != Some(pct) {
            last_pct = Some(pct);
            on_progress(pct);
        }
        true
    });
    let mut opts = FetchOptions::new();
    opts.remote_callbacks(callbacks);
    if let Some(depth) = depth.filter(|value| *value > 0) {
        let depth = i32::try_from(depth)
            .map_err(|_| crate::error::AppError::other("clone depth is out of range"))?;
        opts.depth(depth);
    }
    let mut builder = git2::build::RepoBuilder::new();
    builder.fetch_options(opts);
    if let Some(branch) = branch {
        builder.branch(branch);
    }

    let repo = builder.clone(url, std::path::Path::new(into))?;
    if !repo.is_empty()? {
        super::hooks::post_checkout(&repo, &git2::Oid::zero().to_string(), true);
    }
    let root = repo
        .workdir()
        .unwrap_or_else(|| repo.path())
        .to_string_lossy()
        .trim_end_matches('/')
        .to_string();
    if init_submodules {
        clone_submodule_git(&root, depth, clone_url_allows_file_protocol(url))?;
    }
    Ok(root)
}

#[allow(dead_code)]
pub fn checkout_head_force(repo: &Repository) -> AppResult<()> {
    let mut builder = CheckoutBuilder::new();
    builder.force();
    repo.checkout_head(Some(&mut builder))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn local_path_to_file_url_strips_windows_verbatim_drive_prefix() {
        let url = super::local_path_to_file_url(std::path::Path::new(
            r"\\?\C:\Users\runneradmin\AppData\Local\Temp\origin.git",
        ));
        assert_eq!(
            url,
            "file:///C:/Users/runneradmin/AppData/Local/Temp/origin.git"
        );
    }

    #[test]
    fn local_path_to_file_url_strips_windows_verbatim_unc_prefix() {
        let url = super::local_path_to_file_url(std::path::Path::new(
            r"\\?\UNC\server\share\repo.git",
        ));
        assert_eq!(url, "file://server/share/repo.git");
    }

    #[test]
    fn local_path_to_file_url_formats_posix_absolute_paths() {
        let url =
            super::local_path_to_file_url(std::path::Path::new("/tmp/origin.git"));
        assert_eq!(url, "file:///tmp/origin.git");
    }

    #[test]
    fn negotiate_force_push_lease_allows_missing_remote_without_tracking() {
        let lease = ForcePushLease {
            branch_name: "fresh".into(),
            tracked: None,
        };
        assert!(negotiate_force_push_lease_update(
            &lease,
            "refs/heads/fresh",
            git2::Oid::zero(),
        )
        .is_ok());
    }

    #[test]
    fn negotiate_force_push_lease_refuses_existing_remote_without_tracking() {
        let lease = ForcePushLease {
            branch_name: "fresh".into(),
            tracked: None,
        };
        let appeared =
            git2::Oid::from_str("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa").expect("valid oid");
        let err = negotiate_force_push_lease_update(&lease, "refs/heads/fresh", appeared)
            .unwrap_err();
        assert!(err.message().contains("no tracking ref"));
    }

    #[test]
    fn rejection_message_names_each_ref_like_git_does() {
        let message = super::rejection_message(
            "origin",
            &[
                ("refs/tags/v1.0".to_string(), "already exists".to_string()),
                (
                    "refs/heads/main".to_string(),
                    "non-fast-forward".to_string(),
                ),
            ],
        );
        assert_eq!(message, "origin rejected your push");
        let error = super::rejection_error(
            "origin",
            &[
                ("refs/tags/v1.0".to_string(), "already exists".to_string()),
                (
                    "refs/heads/main".to_string(),
                    "non-fast-forward".to_string(),
                ),
            ],
        );
        assert_eq!(
            error.detail(),
            Some("tag v1.0 (already exists)\nbranch main (non-fast-forward)".to_string())
        );
    }

    use super::*;

    fn home() -> PathBuf {
        PathBuf::from("/Users/tester")
    }

    #[test]
    fn parses_account_bindings_from_repo_config() {
        let map = parse_account_bindings("github.com=dara-work, gitlab.com=dara");
        assert_eq!(map.get("github.com"), Some(&"dara-work".to_string()));
        assert_eq!(map.get("gitlab.com"), Some(&"dara".to_string()));
    }

    #[test]
    fn ignores_malformed_account_bindings() {
        let map = parse_account_bindings("nonsense,=user,host=, GitHub.com=Dara ");
        assert_eq!(map.len(), 1);
        assert_eq!(map.get("github.com"), Some(&"Dara".to_string()));
    }

    #[test]
    fn generation_uses_the_base_name_when_it_is_free() {
        let base = PathBuf::from("/Users/tester/.ssh/gitmoire_rsa");
        assert_eq!(free_key_path(&base, |_| false), Some(base.clone()));
    }

    #[test]
    fn generation_never_targets_an_existing_key() {
        let base = PathBuf::from("/Users/tester/.ssh/gitmoire_rsa");
        let taken = |p: &Path| p == base || p.ends_with("gitmoire_rsa_2");
        assert_eq!(
            free_key_path(&base, taken),
            Some(PathBuf::from("/Users/tester/.ssh/gitmoire_rsa_3"))
        );
    }

    #[test]
    fn expands_a_leading_tilde() {
        assert_eq!(
            expand_home("~/.ssh/work_key", Some(&home())),
            PathBuf::from("/Users/tester/.ssh/work_key")
        );
    }

    #[test]
    fn leaves_absolute_paths_alone() {
        assert_eq!(
            expand_home("/etc/keys/deploy", Some(&home())),
            PathBuf::from("/etc/keys/deploy")
        );
    }

    #[test]
    fn configured_key_is_tried_before_the_defaults() {
        let candidates = ssh_key_candidates(Some("~/.ssh/id_ed25519_work"), Some(&home()), &[]);
        assert_eq!(
            candidates[0],
            PathBuf::from("/Users/tester/.ssh/id_ed25519_work")
        );
        assert_eq!(candidates.len(), 3);
    }

    #[test]
    fn defaults_are_used_when_nothing_is_configured() {
        let candidates = ssh_key_candidates(None, Some(&home()), &[]);
        assert_eq!(
            candidates,
            vec![
                PathBuf::from("/Users/tester/.ssh/id_ed25519"),
                PathBuf::from("/Users/tester/.ssh/id_rsa"),
            ]
        );
    }

    #[test]
    fn a_configured_default_is_not_offered_twice() {
        let candidates = ssh_key_candidates(Some("~/.ssh/id_rsa"), Some(&home()), &[]);
        assert_eq!(candidates.len(), 2);
        assert_eq!(candidates[0], PathBuf::from("/Users/tester/.ssh/id_rsa"));
        assert_eq!(
            candidates[1],
            PathBuf::from("/Users/tester/.ssh/id_ed25519")
        );
    }

    #[test]
    fn other_keys_in_dot_ssh_are_tried_after_the_defaults() {
        let discovered = vec![
            PathBuf::from("/Users/tester/.ssh/id_ed25519"),
            PathBuf::from("/Users/tester/.ssh/work_gitlab"),
        ];
        let candidates = ssh_key_candidates(None, Some(&home()), &discovered);
        assert_eq!(
            candidates,
            vec![
                PathBuf::from("/Users/tester/.ssh/id_ed25519"),
                PathBuf::from("/Users/tester/.ssh/id_rsa"),
                PathBuf::from("/Users/tester/.ssh/work_gitlab"),
            ]
        );
    }

    #[test]
    fn the_candidate_list_is_capped() {
        let discovered: Vec<PathBuf> = (0..10)
            .map(|n| PathBuf::from(format!("/Users/tester/.ssh/key_{n}")))
            .collect();
        assert_eq!(
            ssh_key_candidates(Some("~/.ssh/chosen"), Some(&home()), &discovered).len(),
            5
        );
    }

    #[test]
    fn blank_configuration_is_ignored() {
        assert_eq!(ssh_key_candidates(Some("   "), Some(&home()), &[]).len(), 2);
    }

    #[test]
    fn accepts_ordinary_remote_names() {
        assert!(valid_remote_name("origin"));
        assert!(valid_remote_name("upstream-2"));
        assert!(valid_remote_name("my_remote"));
    }

    #[test]
    fn rejects_remote_names_that_are_not_valid_ref_components() {
        assert!(!valid_remote_name(""));
        assert!(!valid_remote_name("."));
        assert!(!valid_remote_name(".."));
        assert!(!valid_remote_name("a/b"));
        assert!(!valid_remote_name("bad name"));
        assert!(!valid_remote_name("tilde~name"));
        assert!(!valid_remote_name("colon:name"));
    }

    #[test]
    fn plain_push_refspecs_have_no_force_prefix() {
        assert_eq!(
            push_refspecs("main", false, true),
            vec![
                "refs/heads/main:refs/heads/main".to_string(),
                "refs/tags/*:refs/tags/*".to_string(),
            ]
        );
    }

    #[test]
    fn force_push_forces_only_the_branch_refspec() {
        assert_eq!(
            push_refspecs("main", true, true),
            vec![
                "+refs/heads/main:refs/heads/main".to_string(),
                "refs/tags/*:refs/tags/*".to_string(),
            ]
        );
    }

    #[test]
    fn push_without_tags_sends_only_the_branch() {
        assert_eq!(
            push_refspecs("feature/x", true, false),
            vec!["+refs/heads/feature/x:refs/heads/feature/x".to_string()]
        );
    }
}
