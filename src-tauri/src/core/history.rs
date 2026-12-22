use std::collections::hash_map::DefaultHasher;
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::sync::{Arc, Mutex, OnceLock, PoisonError};

use git2::{DiffFormat, Oid, Repository, Sort};
use regex::Regex;

use crate::error::{AppError, AppResult};

use super::types::{
    CommitInfo, HistoryPage, HistoryPosition, HistoryQuery, HistorySearch, HistorySearchQuery,
    RefInfo, ReplayCommit, ReplayQuery, SignatureInfo,
};

pub const SEARCH_MATCH_CAP: usize = 1000;

const SEARCH_CANCEL_CHECK_EVERY: usize = 32;
const PICKAXE_PATCH_LINE_CAP: usize = 50_000;

const ORDER_CACHE_CAP: usize = 4;
const DECORATION_CACHE_CAP: usize = 4;
const FILE_PROGRESS_CACHE_CAP: usize = 16;

#[derive(Clone, PartialEq, Eq, Hash)]
enum OrderKind {
    All,
    Branch(String),
    Head,
}

struct HistoryOrder {
    oids: Vec<Oid>,
    stash_commits: HashSet<Oid>,
}

struct OrderEntry {
    fingerprint: u64,
    used: u64,
    order: Arc<HistoryOrder>,
}

struct DecorationEntry {
    fingerprint: u64,
    used: u64,
    map: Arc<HashMap<Oid, Vec<RefInfo>>>,
}

#[derive(Clone)]
struct FileProgress {
    fingerprint: u64,
    used: u64,
    walked: usize,
    matched: Vec<Oid>,
    done: bool,
}

#[derive(Default)]
struct HistoryCaches {
    tick: u64,
    orders: HashMap<(String, OrderKind), OrderEntry>,
    decorations: HashMap<String, DecorationEntry>,
    files: HashMap<(String, String), FileProgress>,
}

fn hidden_registry() -> &'static Mutex<HashMap<String, Vec<String>>> {
    static HIDDEN: OnceLock<Mutex<HashMap<String, Vec<String>>>> = OnceLock::new();
    HIDDEN.get_or_init(|| Mutex::new(HashMap::new()))
}

fn registry_key(repo: &Repository) -> String {
    repo.path().to_string_lossy().to_string()
}

fn hidden_refs(repo: &Repository) -> Vec<String> {
    hidden_registry()
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .get(&registry_key(repo))
        .cloned()
        .unwrap_or_default()
}

pub fn set_hidden_refs(path: &str, refs: Vec<String>) -> AppResult<()> {
    let repo = super::repo::open(path)?;
    let mut cleaned: Vec<String> = refs.into_iter().filter(|r| !r.trim().is_empty()).collect();
    cleaned.sort();
    cleaned.dedup();
    let mut guard = hidden_registry()
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    if cleaned.is_empty() {
        guard.remove(&registry_key(&repo));
    } else {
        guard.insert(registry_key(&repo), cleaned);
    }
    Ok(())
}

fn caches() -> &'static Mutex<HistoryCaches> {
    static CACHES: OnceLock<Mutex<HistoryCaches>> = OnceLock::new();
    CACHES.get_or_init(|| Mutex::new(HistoryCaches::default()))
}

fn search_generations() -> &'static Mutex<HashMap<String, u64>> {
    static GENERATIONS: OnceLock<Mutex<HashMap<String, u64>>> = OnceLock::new();
    GENERATIONS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn register_search_generation(path: &str, seq: u64) {
    if seq == 0 {
        return;
    }
    let mut guard = search_generations()
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    let entry = guard.entry(path.to_string()).or_insert(0);
    *entry = (*entry).max(seq);
}

fn search_generation_stale(path: &str, seq: u64) -> bool {
    if seq == 0 {
        return false;
    }
    search_generations()
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .get(path)
        .is_some_and(|current| *current > seq)
}

fn history_fingerprint(repo: &Repository) -> u64 {
    let mut hasher = DefaultHasher::new();
    match repo.head() {
        Ok(head) => {
            head.name().unwrap_or("").hash(&mut hasher);
            head.target().map(|o| o.to_string()).hash(&mut hasher);
        }
        Err(_) => "unborn".hash(&mut hasher),
    }
    let mut refs: Vec<(String, String)> = Vec::new();
    if let Ok(references) = repo.references() {
        for reference in references.flatten() {
            let name = reference.name().unwrap_or("").to_string();
            let target = reference
                .target()
                .map(|o| o.to_string())
                .or_else(|| reference.symbolic_target().map(String::from))
                .unwrap_or_default();
            refs.push((name, target));
        }
    }
    refs.sort();
    refs.hash(&mut hasher);
    hidden_refs(repo).hash(&mut hasher);
    for entry in stash_entries(repo) {
        entry.oid.to_string().hash(&mut hasher);
    }
    hasher.finish()
}

fn build_order(repo: &Repository, kind: &OrderKind) -> AppResult<HistoryOrder> {
    match kind {
        OrderKind::Head => {
            let mut walk = repo.revwalk()?;
            walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)?;
            walk.push_head()?;
            Ok(HistoryOrder {
                oids: walk.flatten().collect(),
                stash_commits: HashSet::new(),
            })
        }
        OrderKind::All | OrderKind::Branch(_) => {
            let branch = match kind {
                OrderKind::Branch(name) => Some(name.as_str()),
                _ => None,
            };
            let (walk, stashes) = open_walk(repo, branch)?;
            let mut oids: Vec<Oid> = walk
                .flatten()
                .filter(|oid| !stashes.skipped.contains(oid))
                .collect();
            if matches!(kind, OrderKind::All) {
                prioritize_head(repo, &mut oids);
            }
            Ok(HistoryOrder {
                oids,
                stash_commits: stashes.commits,
            })
        }
    }
}

fn history_order(
    repo: &Repository,
    path: &str,
    kind: OrderKind,
    fingerprint: u64,
) -> AppResult<Arc<HistoryOrder>> {
    let key = (path.to_string(), kind);
    {
        let mut guard = caches().lock().unwrap_or_else(PoisonError::into_inner);
        guard.tick += 1;
        let tick = guard.tick;
        if let Some(entry) = guard.orders.get_mut(&key) {
            if entry.fingerprint == fingerprint {
                entry.used = tick;
                return Ok(Arc::clone(&entry.order));
            }
        }
    }
    let order = Arc::new(build_order(repo, &key.1)?);
    let mut guard = caches().lock().unwrap_or_else(PoisonError::into_inner);
    guard.tick += 1;
    let tick = guard.tick;
    guard
        .orders
        .retain(|(p, _), entry| p != path || entry.fingerprint == fingerprint);
    while guard.orders.len() >= ORDER_CACHE_CAP && !guard.orders.contains_key(&key) {
        let oldest = guard
            .orders
            .iter()
            .min_by_key(|(_, entry)| entry.used)
            .map(|(k, _)| k.clone());
        match oldest {
            Some(k) => {
                guard.orders.remove(&k);
            }
            None => break,
        }
    }
    guard.orders.insert(
        key,
        OrderEntry {
            fingerprint,
            used: tick,
            order: Arc::clone(&order),
        },
    );
    Ok(order)
}

fn order_kind_for(branch: Option<&str>) -> OrderKind {
    match branch {
        Some(name) => OrderKind::Branch(name.to_string()),
        None => OrderKind::All,
    }
}

fn signature_info(sig: &git2::Signature) -> SignatureInfo {
    SignatureInfo {
        name: sig.name().unwrap_or("").to_string(),
        email: sig.email().unwrap_or("").to_string(),
        time: sig.when().seconds(),
    }
}

struct StashEntry {
    oid: Oid,
    index: usize,
    message: String,
}

fn stash_entries(repo: &Repository) -> Vec<StashEntry> {
    let Ok(reflog) = repo.reflog("refs/stash") else {
        return Vec::new();
    };
    reflog
        .iter()
        .enumerate()
        .map(|(index, entry)| StashEntry {
            oid: entry.id_new(),
            index,
            message: entry.message().unwrap_or("").to_string(),
        })
        .collect()
}

struct StashWalk {
    commits: HashSet<Oid>,
    skipped: HashSet<Oid>,
}

fn push_stashes(repo: &Repository, walk: &mut git2::Revwalk) -> StashWalk {
    let mut commits = HashSet::new();
    let mut skipped = HashSet::new();
    for entry in stash_entries(repo) {
        let Ok(commit) = repo.find_commit(entry.oid) else {
            continue;
        };
        if walk.push(entry.oid).is_err() {
            continue;
        }
        commits.insert(entry.oid);
        skipped.extend(commit.parent_ids().skip(1));
    }
    StashWalk { commits, skipped }
}

fn prioritize_head(repo: &Repository, oids: &mut Vec<Oid>) {
    let head_oid = match repo.head().ok().and_then(|h| h.target()) {
        Some(oid) => oid,
        None => return,
    };
    let pos = match oids.iter().position(|oid| *oid == head_oid) {
        Some(pos) => pos,
        None => return,
    };
    if pos == 0 {
        return;
    }
    let mut insert_at = 0;
    for (index, oid) in oids.iter().enumerate().take(pos) {
        let descends = repo
            .merge_base(head_oid, *oid)
            .map(|base| base == head_oid)
            .unwrap_or(false);
        if descends {
            insert_at = index + 1;
        }
    }
    if insert_at >= pos {
        return;
    }
    let oid = oids.remove(pos);
    oids.insert(insert_at, oid);
}

fn ref_decorations(repo: &Repository) -> HashMap<Oid, Vec<RefInfo>> {
    let mut map: HashMap<Oid, Vec<RefInfo>> = HashMap::new();
    for entry in stash_entries(repo) {
        map.entry(entry.oid).or_default().push(RefInfo {
            kind: "stash".to_string(),
            name: format!("stash@{{{}}}", entry.index),
            shorthand: entry.message,
        });
    }
    if let Ok(refs) = repo.references() {
        for reference in refs.flatten() {
            let name = reference.name().unwrap_or("").to_string();
            let shorthand = reference.shorthand().unwrap_or("").to_string();
            let kind = if name.starts_with("refs/heads/") {
                "localBranch"
            } else if name.starts_with("refs/remotes/") {
                "remoteBranch"
            } else if name.starts_with("refs/tags/") {
                "tag"
            } else {
                continue;
            };
            let target = reference
                .peel_to_commit()
                .ok()
                .map(|c| c.id())
                .or_else(|| reference.target());
            if let Some(oid) = target {
                map.entry(oid).or_default().push(RefInfo {
                    kind: kind.to_string(),
                    name,
                    shorthand,
                });
            }
        }
    }
    map
}

fn decorations_for(
    repo: &Repository,
    path: &str,
    fingerprint: u64,
) -> Arc<HashMap<Oid, Vec<RefInfo>>> {
    {
        let mut guard = caches().lock().unwrap_or_else(PoisonError::into_inner);
        guard.tick += 1;
        let tick = guard.tick;
        if let Some(entry) = guard.decorations.get_mut(path) {
            if entry.fingerprint == fingerprint {
                entry.used = tick;
                return Arc::clone(&entry.map);
            }
        }
    }
    let map = Arc::new(ref_decorations(repo));
    let mut guard = caches().lock().unwrap_or_else(PoisonError::into_inner);
    guard.tick += 1;
    let tick = guard.tick;
    guard
        .decorations
        .retain(|p, entry| p != path || entry.fingerprint == fingerprint);
    while guard.decorations.len() >= DECORATION_CACHE_CAP && !guard.decorations.contains_key(path) {
        let oldest = guard
            .decorations
            .iter()
            .min_by_key(|(_, entry)| entry.used)
            .map(|(key, _)| key.clone());
        match oldest {
            Some(key) => {
                guard.decorations.remove(&key);
            }
            None => break,
        }
    }
    guard.decorations.insert(
        path.to_string(),
        DecorationEntry {
            fingerprint,
            used: tick,
            map: Arc::clone(&map),
        },
    );
    map
}

fn remote_tips(repo: &Repository) -> AppResult<Vec<Oid>> {
    let mut tips: Vec<Oid> = Vec::new();
    let references = repo.references_glob("refs/remotes/*")?;
    for reference in references.flatten() {
        let target = reference
            .peel_to_commit()
            .ok()
            .map(|c| c.id())
            .or_else(|| reference.target());
        if let Some(oid) = target {
            if !tips.contains(&oid) {
                tips.push(oid);
            }
        }
    }
    Ok(tips)
}

fn unpublished_among(
    repo: &Repository,
    page: &HashSet<Oid>,
    remote_tips: &[Oid],
) -> AppResult<HashSet<Oid>> {
    let mut walk = repo.revwalk()?;
    for oid in page {
        walk.push(*oid)?;
    }
    for tip in remote_tips {
        walk.hide(*tip)?;
    }
    let mut unpublished: HashSet<Oid> = HashSet::new();
    for item in walk {
        let oid = item?;
        if page.contains(&oid) {
            unpublished.insert(oid);
            if unpublished.len() == page.len() {
                break;
            }
        }
    }
    Ok(unpublished)
}

pub(crate) fn on_remote_oids(repo: &Repository, page: &[Oid]) -> HashSet<Oid> {
    let pending: HashSet<Oid> = page.iter().copied().collect();
    if pending.is_empty() {
        return pending;
    }
    let Ok(tips) = remote_tips(repo) else {
        return pending;
    };
    if tips.is_empty() {
        return HashSet::new();
    }
    match unpublished_among(repo, &pending, &tips) {
        Ok(unpublished) => pending.difference(&unpublished).copied().collect(),
        Err(_) => pending,
    }
}

pub fn commit_info(
    commit: &git2::Commit,
    decorations: &HashMap<Oid, Vec<RefInfo>>,
    head_oid: Option<Oid>,
    on_remote: &HashSet<Oid>,
) -> CommitInfo {
    let oid = commit.id();
    let refs = decorations.get(&oid).cloned().unwrap_or_default();
    let on_remote = refs.iter().any(|r| r.kind == "remoteBranch") || on_remote.contains(&oid);
    CommitInfo {
        oid: oid.to_string(),
        short_oid: oid.to_string()[..8.min(oid.to_string().len())].to_string(),
        summary: commit.summary().unwrap_or("").to_string(),
        body: commit.body().unwrap_or("").to_string(),
        author: signature_info(&commit.author()),
        committer: signature_info(&commit.committer()),
        parents: commit.parent_ids().map(|p| p.to_string()).collect(),
        refs,
        is_head: head_oid == Some(oid),
        on_remote,
        has_signature: super::sign::commit_has_signature(commit),
    }
}

fn push_visible_refs(repo: &Repository, walk: &mut git2::Revwalk, hidden: &[String]) {
    let hidden: HashSet<&str> = hidden.iter().map(String::as_str).collect();
    let Ok(references) = repo.references() else {
        return;
    };
    for reference in references.flatten() {
        let Some(name) = reference.name() else {
            continue;
        };
        let tracked = name.starts_with("refs/heads/")
            || name.starts_with("refs/remotes/")
            || name.starts_with("refs/tags/");
        if !tracked {
            continue;
        }
        let shorthand = reference.shorthand().unwrap_or(name);
        if hidden.contains(shorthand) {
            continue;
        }
        if let Ok(commit) = reference.peel_to_commit() {
            let _ = walk.push(commit.id());
        }
    }
    if repo.head_detached().unwrap_or(false) {
        let _ = walk.push_head();
    }
}

fn open_walk<'r>(
    repo: &'r Repository,
    branch: Option<&str>,
) -> AppResult<(git2::Revwalk<'r>, StashWalk)> {
    let mut walk = repo.revwalk()?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)?;
    match branch {
        Some(branch) => {
            let reference = match super::branch::resolve_branch_ref(repo, branch) {
                Ok(r) => r,
                Err(_) => repo.find_reference(branch)?,
            };
            if let Some(oid) = reference.peel_to_commit().ok().map(|c| c.id()) {
                walk.push(oid)?;
            }
            Ok((
                walk,
                StashWalk {
                    commits: HashSet::new(),
                    skipped: HashSet::new(),
                },
            ))
        }
        None => {
            let hidden = hidden_refs(repo);
            if hidden.is_empty() {
                let _ = walk.push_glob("refs/heads/*");
                let _ = walk.push_glob("refs/remotes/*");
                let _ = walk.push_glob("refs/tags/*");
                let _ = walk.push_head();
            } else {
                push_visible_refs(repo, &mut walk, &hidden);
            }
            let stashes = push_stashes(repo, &mut walk);
            Ok((walk, stashes))
        }
    }
}

fn text_matches(commit: &git2::Commit, oid: Oid, needle: &str) -> bool {
    let hay = format!(
        "{} {} {}",
        commit.summary().unwrap_or(""),
        commit.body().unwrap_or(""),
        oid
    )
    .to_lowercase();
    hay.contains(needle)
}

fn author_matches(commit: &git2::Commit, needle: &str) -> bool {
    let sig = commit.author();
    let hay = format!("{} {}", sig.name().unwrap_or(""), sig.email().unwrap_or("")).to_lowercase();
    hay.contains(needle)
}

fn non_empty_lowercase(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_lowercase)
}

fn non_empty_trimmed(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string)
}

fn search_query_active(query: &HistorySearchQuery) -> bool {
    non_empty_lowercase(Some(query.search.as_str())).is_some()
        || non_empty_lowercase(query.author.as_deref()).is_some()
        || non_empty_trimmed(query.path.as_deref()).is_some()
        || non_empty_trimmed(query.content.as_deref()).is_some()
        || query.since.is_some()
        || query.until.is_some()
}

fn date_in_range(commit: &git2::Commit, since: Option<i64>, until: Option<i64>) -> bool {
    let time = commit.time().seconds();
    if since.is_some_and(|s| time < s) {
        return false;
    }
    if until.is_some_and(|u| time > u) {
        return false;
    }
    true
}

fn commit_diff_paths<'a>(
    repo: &'a Repository,
    commit: &'a git2::Commit<'a>,
) -> AppResult<Option<git2::Diff<'a>>> {
    let tree = commit.tree().ok();
    let parent_tree = commit.parent(0).ok().and_then(|parent| parent.tree().ok());
    Ok(repo.diff_tree_to_tree(parent_tree.as_ref(), tree.as_ref(), None).ok())
}

fn path_matches_diff(diff: &git2::Diff, needle: &str) -> bool {
    let needle = needle.to_lowercase();
    for index in 0..diff.deltas().len() {
        let Some(delta) = diff.get_delta(index) else {
            continue;
        };
        for file in [delta.old_file(), delta.new_file()] {
            let Some(path) = file.path() else {
                continue;
            };
            if path.to_string_lossy().to_lowercase().contains(&needle) {
                return true;
            }
        }
    }
    false
}

fn content_matches_diff(
    diff: &git2::Diff,
    needle: &str,
    regex: bool,
    pattern: Option<&Regex>,
    line_budget: &mut usize,
) -> bool {
    let lowered = if regex { None } else { Some(needle.to_lowercase()) };
    let mut matched = false;
    let _ = diff.print(DiffFormat::Patch, |_delta, _hunk, line| {
        if matched || *line_budget == 0 {
            return false;
        }
        if !matches!(line.origin(), '+' | '-') {
            return true;
        }
        *line_budget -= 1;
        let text = std::str::from_utf8(line.content()).unwrap_or("");
        let hit = if let Some(pattern) = pattern {
            pattern.is_match(text)
        } else if let Some(lowered) = lowered.as_ref() {
            text.to_lowercase().contains(lowered.as_str())
        } else {
            false
        };
        if hit {
            matched = true;
            return false;
        }
        true
    });
    matched
}

fn commit_matches_path_and_content(
    repo: &Repository,
    commit: &git2::Commit,
    path_needle: Option<&str>,
    content_needle: Option<&str>,
    content_regex: bool,
    content_pattern: Option<&Regex>,
) -> AppResult<bool> {
    let need_diff = path_needle.is_some() || content_needle.is_some();
    if !need_diff {
        return Ok(true);
    }
    let Some(diff) = commit_diff_paths(repo, commit)?. else {
        return Ok(false);
    };
    if let Some(path_q) = path_needle {
        if !path_matches_diff(&diff, path_q) {
            return Ok(false);
        }
    }
    if let Some(content_q) = content_needle {
        let mut line_budget = PICKAXE_PATCH_LINE_CAP;
        if !content_matches_diff(&diff, content_q, content_regex, content_pattern, &mut line_budget)
        {
            return Ok(false);
        }
    }
    Ok(true)
}

pub fn list(path: &str, query: HistoryQuery) -> AppResult<HistoryPage> {
    let repo = super::repo::open(path)?;
    let fingerprint = history_fingerprint(&repo);
    let order = history_order(
        &repo,
        path,
        order_kind_for(query.branch.as_deref()),
        fingerprint,
    )?;

    let decorations = decorations_for(&repo, path, fingerprint);
    let head_oid = repo.head().ok().and_then(|h| h.target());

    let search = non_empty_lowercase(query.search.as_deref());
    let author = non_empty_lowercase(query.author.as_deref());
    let filtered = search.is_some() || author.is_some();

    let begin = if filtered {
        0
    } else {
        query.skip.min(order.oids.len())
    };
    let mut page: Vec<git2::Commit> = Vec::with_capacity(query.limit.min(order.oids.len()));
    let mut matched = begin;
    let mut has_more = false;

    for &oid in &order.oids[begin..] {
        let commit = match repo.find_commit(oid) {
            Ok(c) => c,
            Err(_) => continue,
        };

        if filtered {
            if let Some(q) = &search {
                if !text_matches(&commit, oid, q) {
                    continue;
                }
            }
            if let Some(a) = &author {
                if !author_matches(&commit, a) {
                    continue;
                }
            }
        }

        matched += 1;
        if matched <= query.skip {
            continue;
        }
        if page.len() >= query.limit {
            has_more = true;
            break;
        }
        page.push(commit);
    }

    let oids: Vec<Oid> = page.iter().map(|commit| commit.id()).collect();
    let on_remote = on_remote_oids(&repo, &oids);
    let commits = page
        .iter()
        .map(|commit| {
            let mut info = commit_info(commit, &decorations, head_oid, &on_remote);
            if order.stash_commits.contains(&commit.id()) {
                info.parents.truncate(1);
            }
            info
        })
        .collect();

    Ok(HistoryPage {
        commits,
        has_more,
        total: None,
    })
}

pub fn position(path: &str, rev: &str) -> AppResult<Option<HistoryPosition>> {
    let repo = super::repo::open(path)?;
    let Ok(object) = repo.revparse_single(rev) else {
        return Ok(None);
    };
    let Ok(commit) = object.peel_to_commit() else {
        return Ok(None);
    };
    let target = commit.id();

    let fingerprint = history_fingerprint(&repo);
    let order = history_order(&repo, path, OrderKind::All, fingerprint)?;

    Ok(order
        .oids
        .iter()
        .position(|oid| *oid == target)
        .map(|index| HistoryPosition {
            index,
            oid: target.to_string(),
        }))
}

pub fn search(path: &str, query: HistorySearchQuery) -> AppResult<HistorySearch> {
    let repo = super::repo::open(path)?;
    let mut matches = Vec::new();
    let mut truncated = false;
    if !search_query_active(&query) {
        return Ok(HistorySearch { matches, truncated });
    }
    register_search_generation(path, query.seq);
    let needle = non_empty_lowercase(Some(query.search.as_str()));
    let author = non_empty_lowercase(query.author.as_deref());
    let path_needle = non_empty_lowercase(query.path.as_deref());
    let content_needle = non_empty_trimmed(query.content.as_deref());
    let content_regex = query.content_regex.unwrap_or(false);
    let expensive_filters = path_needle.is_some() || content_needle.is_some();
    let content_pattern = if content_regex {
        let Some(content_q) = content_needle.as_deref() else {
            None
        };
        content_q.map(|pattern| {
            Regex::new(pattern).map_err(|error| {
                AppError::other(format!("Invalid content regex: {error}"))
            })
        }).transpose()?
    } else {
        None
    };
    let since = query.since;
    let until = query.until;
    let fingerprint = history_fingerprint(&repo);
    let order = history_order(
        &repo,
        path,
        order_kind_for(query.branch.as_deref()),
        fingerprint,
    )?;

    for (index, &oid) in order.oids.iter().enumerate() {
        if query.seq != 0
            && (expensive_filters
                || (index > 0 && index % SEARCH_CANCEL_CHECK_EVERY == 0))
            && search_generation_stale(path, query.seq)
        {
            break;
        }
        let Ok(commit) = repo.find_commit(oid) else {
            continue;
        };
        if !date_in_range(&commit, since, until) {
            continue;
        }
        let text_ok = match &needle {
            Some(q) => text_matches(&commit, oid, q),
            None => true,
        };
        if !text_ok {
            continue;
        }
        let author_ok = match &author {
            Some(a) => author_matches(&commit, a),
            None => true,
        };
        if !author_ok {
            continue;
        }
        if !commit_matches_path_and_content(
            &repo,
            &commit,
            path_needle.as_deref(),
            content_needle.as_deref(),
            content_regex,
            content_pattern.as_ref(),
        )? {
            continue;
        }
        if matches.len() >= SEARCH_MATCH_CAP {
            truncated = true;
            break;
        }
        matches.push(HistoryPosition {
            index,
            oid: oid.to_string(),
        });
    }
    Ok(HistorySearch { matches, truncated })
}

fn file_progress(
    repo: &Repository,
    path: &str,
    file: &str,
    fingerprint: u64,
    order: &HistoryOrder,
    need: usize,
) -> FileProgress {
    let key = (path.to_string(), file.to_string());
    let mut progress = {
        let mut guard = caches().lock().unwrap_or_else(PoisonError::into_inner);
        guard.tick += 1;
        let tick = guard.tick;
        match guard.files.get_mut(&key) {
            Some(entry) if entry.fingerprint == fingerprint => {
                entry.used = tick;
                entry.clone()
            }
            _ => FileProgress {
                fingerprint,
                used: tick,
                walked: 0,
                matched: Vec::new(),
                done: false,
            },
        }
    };
    if progress.done || progress.matched.len() >= need {
        return progress;
    }

    let file_path = std::path::Path::new(file);
    let blob_of = |commit: &git2::Commit| -> Option<Oid> {
        commit
            .tree()
            .ok()?
            .get_path(file_path)
            .ok()
            .map(|entry| entry.id())
    };

    let mut index = progress.walked;
    while index < order.oids.len() && progress.matched.len() < need {
        let oid = order.oids[index];
        index += 1;
        let Ok(commit) = repo.find_commit(oid) else {
            continue;
        };
        let current = blob_of(&commit);
        let parent_commit = commit.parent(0).ok();
        let parent = parent_commit.as_ref().and_then(&blob_of);
        let changed = match (current, parent) {
            (Some(c), Some(p)) => c != p,
            (Some(_), None) => true,
            (None, Some(_)) => true,
            (None, None) => false,
        };
        if changed {
            progress.matched.push(oid);
        }
    }
    progress.walked = index;
    progress.done = index >= order.oids.len();

    let mut guard = caches().lock().unwrap_or_else(PoisonError::into_inner);
    guard.tick += 1;
    progress.used = guard.tick;
    guard
        .files
        .retain(|(p, _), entry| p != path || entry.fingerprint == fingerprint);
    while guard.files.len() >= FILE_PROGRESS_CACHE_CAP && !guard.files.contains_key(&key) {
        let oldest = guard
            .files
            .iter()
            .min_by_key(|(_, entry)| entry.used)
            .map(|(k, _)| k.clone());
        match oldest {
            Some(k) => {
                guard.files.remove(&k);
            }
            None => break,
        }
    }
    guard.files.insert(key, progress.clone());
    progress
}

pub fn file_history(path: &str, file: &str, limit: usize, skip: usize) -> AppResult<HistoryPage> {
    let repo = super::repo::open(path)?;
    let fingerprint = history_fingerprint(&repo);
    let order = history_order(&repo, path, OrderKind::Head, fingerprint)?;

    let decorations = decorations_for(&repo, path, fingerprint);
    let head_oid = repo.head().ok().and_then(|h| h.target());

    let need = skip.saturating_add(limit).saturating_add(1);
    let progress = file_progress(&repo, path, file, fingerprint, &order, need);

    let start = skip.min(progress.matched.len());
    let has_more = progress.matched.len() > skip.saturating_add(limit);
    let end = start.saturating_add(limit).min(progress.matched.len());
    let page: Vec<git2::Commit> = progress.matched[start..end]
        .iter()
        .filter_map(|oid| repo.find_commit(*oid).ok())
        .collect();

    let oids: Vec<Oid> = page.iter().map(|commit| commit.id()).collect();
    let on_remote = on_remote_oids(&repo, &oids);
    let commits = page
        .iter()
        .map(|commit| commit_info(commit, &decorations, head_oid, &on_remote))
        .collect();

    Ok(HistoryPage {
        commits,
        has_more,
        total: None,
    })
}

pub fn single(path: &str, oid: &str) -> AppResult<CommitInfo> {
    let repo = super::repo::open(path)?;
    let commit = repo.find_commit(git2::Oid::from_str(oid)?)?;
    let fingerprint = history_fingerprint(&repo);
    let decorations = decorations_for(&repo, path, fingerprint);
    let head_oid = repo.head().ok().and_then(|h| h.target());
    let on_remote = on_remote_oids(&repo, &[commit.id()]);
    let mut info = commit_info(&commit, &decorations, head_oid, &on_remote);
    if info.refs.iter().any(|r| r.kind == "stash") {
        info.parents.truncate(1);
    }
    Ok(info)
}

const REPLAY_LIMIT: usize = 50_000;

fn replay_commit_id(repo: &Repository, rev: &str) -> AppResult<Oid> {
    Ok(repo.revparse_single(rev)?.peel_to_commit()?.id())
}

pub fn replay(path: &str, query: ReplayQuery) -> AppResult<Vec<ReplayCommit>> {
    let repo = super::repo::open(path)?;
    let decorations = ref_decorations(&repo);
    let mut walk = repo.revwalk()?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME | Sort::REVERSE)?;
    let to = query
        .to
        .as_deref()
        .map(str::trim)
        .filter(|rev| !rev.is_empty())
        .map(|rev| replay_commit_id(&repo, rev))
        .transpose()?;
    match to {
        Some(to) => walk.push(to)?,
        None => {
            walk.push_glob("refs/heads")?;
            walk.push_glob("refs/tags")?;
            walk.push_glob("refs/remotes")?;
            if let Some(head) = repo.head().ok().and_then(|head| head.target()) {
                walk.push(head)?;
            }
        }
    }
    if let Some(rev) = query
        .from
        .as_deref()
        .map(str::trim)
        .filter(|rev| !rev.is_empty())
    {
        let from = repo.find_commit(replay_commit_id(&repo, rev)?)?;
        if let Some(to) = to {
            if to != from.id() && !repo.graph_descendant_of(to, from.id())? {
                return Err(AppError::other(
                    "the start commit is not an ancestor of the end commit",
                ));
            }
        }
        for parent in from.parent_ids() {
            walk.hide(parent)?;
        }
    }
    let mut commits = Vec::new();
    for oid in walk {
        let oid = oid?;
        let commit = repo.find_commit(oid)?;
        let time = commit.time().seconds();
        if query.since.is_some_and(|since| time < since)
            || query.until.is_some_and(|until| time > until)
        {
            continue;
        }
        commits.push(ReplayCommit {
            oid: oid.to_string(),
            summary: commit.summary().unwrap_or("").to_string(),
            author: commit.author().name().unwrap_or("").to_string(),
            time,
            parents: commit.parent_ids().map(|p| p.to_string()).collect(),
            refs: decorations.get(&oid).cloned().unwrap_or_default(),
        });
    }
    let limit = query.limit.unwrap_or(REPLAY_LIMIT).clamp(1, REPLAY_LIMIT);
    if commits.len() > limit {
        commits.drain(..commits.len() - limit);
    }
    Ok(commits)
}
