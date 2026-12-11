use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use git2::{AttrCheckFlags, DiffOptions, ObjectType, Oid, Repository, Sort, TreeWalkMode};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

const SCHEMA_VERSION: &str = "1";
const BATCH_SIZE: usize = 500;
const MAX_FILES_PER_COMMIT: usize = 5_000;
const MAX_BLOB_BYTES: usize = 1_000_000;
const HOTSPOT_LIMIT: i64 = 50;
const SINGLE_AUTHOR_LIMIT: i64 = 20;
const TAG_LIMIT: usize = 200;
const COUNT_MILESTONES: [i64; 4] = [100, 1_000, 10_000, 100_000];

const EXCLUDED_FILE_NAMES: [&str; 8] = [
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "cargo.lock",
    "composer.lock",
    "gemfile.lock",
    "poetry.lock",
    "bun.lockb",
];
const EXCLUDED_SEGMENTS: [&str; 6] = [
    "node_modules/",
    "vendor/",
    "dist/",
    "build/",
    "target/",
    ".yarn/",
];
const EXCLUDED_SUFFIXES: [&str; 4] = [".min.js", ".min.css", ".map", ".snap"];
const BINARY_EXTENSIONS: [&str; 52] = [
    "png", "jpg", "jpeg", "gif", "webp", "ico", "bmp", "tif", "tiff", "psd", "ai", "icns", "mp3",
    "wav", "ogg", "flac", "m4a", "aac", "mp4", "mov", "webm", "avi", "mkv", "zip", "gz", "tgz",
    "7z", "rar", "tar", "bz2", "xz", "jar", "exe", "dll", "so", "dylib", "bin", "dat", "pdf",
    "ttf", "otf", "woff", "woff2", "eot", "class", "o", "a", "lib", "wasm", "sqlite", "db", "glb",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatsProgress {
    pub phase: String,
    pub done: u64,
    pub total: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexOutcome {
    pub tip: Option<String>,
    pub indexed: u64,
    pub total_commits: u64,
    pub rebuilt: bool,
    pub cancelled: bool,
    pub up_to_date: bool,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatsQuery {
    pub since: Option<i64>,
    pub until: Option<i64>,
    #[serde(default)]
    pub exclude_merges: bool,
    #[serde(default)]
    pub authors: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BigCommit {
    pub oid: String,
    pub summary: String,
    pub author: String,
    pub email: String,
    pub lines: u64,
    pub files: u64,
    pub ts: i64,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BigCommits {
    pub by_lines: Vec<BigCommit>,
    pub by_files: Vec<BigCommit>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordAuthor {
    pub name: String,
    pub email: String,
    pub commits: u32,
    pub lines: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordFirstCommit {
    pub oid: String,
    pub summary: String,
    pub author: String,
    pub email: String,
    pub ts: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordRelease {
    pub tag: String,
    pub previous_tag: Option<String>,
    pub commits: u32,
    pub lines: u64,
    pub from_ts: i64,
    pub to_ts: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordMonth {
    pub month: String,
    pub count: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordFile {
    pub path: String,
    pub commits: u32,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct NetLines {
    pub added: u64,
    pub deleted: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoRecords {
    pub top_by_commits: Option<RecordAuthor>,
    pub top_by_lines: Option<RecordAuthor>,
    pub contributors: u32,
    pub newcomers: u32,
    pub bus_factor: u32,
    pub first_commit: Option<RecordFirstCommit>,
    pub biggest_release: Option<RecordRelease>,
    pub biggest_by_lines: Option<BigCommit>,
    pub biggest_by_files: Option<BigCommit>,
    pub repo_age_days: Option<i64>,
    pub busiest_day: Option<DayCount>,
    pub longest_streak: u32,
    pub longest_gap_days: Option<i64>,
    pub busiest_month: Option<RecordMonth>,
    pub most_touched_file: Option<RecordFile>,
    pub night_share: f64,
    pub weekend_share: f64,
    pub net_lines: NetLines,
    pub median_commit_lines: u64,
    pub solo_files: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayCount {
    pub day: String,
    pub count: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    pub total: u32,
    pub days: Vec<DayCount>,
    pub weekdays: Vec<u32>,
    pub hours: Vec<u32>,
    pub first: Option<i64>,
    pub last: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Contributor {
    pub name: String,
    pub email: String,
    pub commits: u32,
    pub additions: u64,
    pub deletions: u64,
    pub first: i64,
    pub last: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hotspot {
    pub path: String,
    pub commits: u32,
    pub additions: u64,
    pub deletions: u64,
    pub churn: u64,
    pub authors: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LanguageStat {
    pub name: String,
    pub files: u32,
    pub loc: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Makeup {
    pub languages: Vec<LanguageStat>,
    pub files: u32,
    pub loc: u64,
    pub size_bytes: u64,
    pub branches: u32,
    pub tags: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoStats {
    pub tip: Option<String>,
    pub activity: Activity,
    pub contributors: Vec<Contributor>,
    pub hotspots: Vec<Hotspot>,
    pub single_author_files: Vec<Hotspot>,
    pub makeup: Makeup,
    pub biggest_commit: Option<BiggestCommit>,
    pub biggest_commits: BigCommits,
    pub top_languages: Vec<LanguageStat>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BiggestCommit {
    pub oid: String,
    pub lines: u64,
    pub ts: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WrappedFile {
    pub repo: String,
    pub path: String,
    pub commits: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Milestone {
    pub kind: String,
    pub label: String,
    pub ts: i64,
    pub oid: Option<String>,
    pub value: Option<i64>,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoCount {
    pub repo: String,
    pub commits: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserStats {
    pub total_commits: u32,
    pub repos_counted: u32,
    pub missing: Vec<String>,
    pub days: Vec<DayCount>,
    pub hours: Vec<u32>,
    pub weekdays: Vec<u32>,
    pub longest_streak: u32,
    pub current_streak: u32,
    pub top_repos: Vec<RepoCount>,
    pub top_languages: Vec<LanguageStat>,
    pub longest_gap_secs: Option<i64>,
    pub shortest_gap_secs: Option<i64>,
    pub first: Option<i64>,
    pub last: Option<i64>,
    pub biggest_commit: Option<BiggestCommit>,
    pub biggest_commits: Option<BigCommits>,
    pub top_files: Vec<WrappedFile>,
}

fn db_err(error: rusqlite::Error) -> AppError {
    AppError::other(format!("stats index: {error}"))
}

fn repo_key(repo_path: &str) -> String {
    let canonical = std::fs::canonicalize(repo_path)
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| repo_path.to_string());
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in canonical.to_lowercase().replace('\\', "/").bytes() {
        hash ^= byte as u64;
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{hash:016x}")
}

fn db_path(base: &Path, repo_path: &str) -> PathBuf {
    base.join("stats")
        .join(format!("{}.sqlite", repo_key(repo_path)))
}

fn init_schema(conn: &Connection) -> AppResult<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS commits (
            oid TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            email TEXT NOT NULL,
            ts INTEGER NOT NULL,
            tz INTEGER NOT NULL,
            parents INTEGER NOT NULL,
            adds INTEGER NOT NULL,
            dels INTEGER NOT NULL,
            files INTEGER NOT NULL
         );
         CREATE TABLE IF NOT EXISTS commit_files (
            oid TEXT NOT NULL,
            path TEXT NOT NULL,
            adds INTEGER NOT NULL,
            dels INTEGER NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_commits_ts ON commits(ts);
         CREATE INDEX IF NOT EXISTS idx_commits_email ON commits(email);
         CREATE INDEX IF NOT EXISTS idx_files_oid ON commit_files(oid);
         CREATE INDEX IF NOT EXISTS idx_files_path ON commit_files(path);",
    )
    .map_err(db_err)
}

fn meta_get(conn: &Connection, key: &str) -> AppResult<Option<String>> {
    conn.query_row("SELECT value FROM meta WHERE key = ?1", [key], |row| {
        row.get(0)
    })
    .optional()
    .map_err(db_err)
}

fn meta_set(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    conn.execute(
        "INSERT INTO meta (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map_err(db_err)?;
    Ok(())
}

fn wipe(conn: &Connection) -> AppResult<()> {
    conn.execute_batch(
        "DELETE FROM commit_files; DELETE FROM commits; DELETE FROM meta WHERE key != 'schema';",
    )
    .map_err(db_err)
}

fn open_db(base: &Path, repo_path: &str) -> AppResult<Connection> {
    let path = db_path(base, repo_path);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let conn = Connection::open(path).map_err(db_err)?;
    // Large repos hold the write lock for a while; wait instead of failing with
    // "database is locked" (rusqlite's default is only 5s).
    conn.busy_timeout(std::time::Duration::from_secs(60))
        .map_err(db_err)?;
    conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
        .map_err(db_err)?;
    init_schema(&conn)?;
    if meta_get(&conn, "schema")?.as_deref() != Some(SCHEMA_VERSION) {
        wipe(&conn)?;
        meta_set(&conn, "schema", SCHEMA_VERSION)?;
    }
    Ok(conn)
}

fn open_existing_db(base: &Path, repo_path: &str) -> AppResult<Option<Connection>> {
    if !db_path(base, repo_path).exists() {
        return Ok(None);
    }
    Ok(Some(open_db(base, repo_path)?))
}

pub fn language_for(path: &str) -> Option<&'static str> {
    let name = path.rsplit('/').next().unwrap_or(path).to_lowercase();
    match name.as_str() {
        "dockerfile" => return Some("Dockerfile"),
        "makefile" => return Some("Makefile"),
        _ => {}
    }
    let ext = name.rsplit_once('.')?.1;
    Some(match ext {
        "rs" => "Rust",
        "ts" | "mts" | "cts" => "TypeScript",
        "tsx" => "TSX",
        "js" | "mjs" | "cjs" => "JavaScript",
        "jsx" => "JSX",
        "py" => "Python",
        "go" => "Go",
        "rb" => "Ruby",
        "java" => "Java",
        "kt" | "kts" => "Kotlin",
        "swift" => "Swift",
        "c" | "h" => "C",
        "cc" | "cpp" | "cxx" | "hpp" | "hh" => "C++",
        "cs" => "C#",
        "php" => "PHP",
        "scala" => "Scala",
        "lua" => "Lua",
        "dart" => "Dart",
        "ex" | "exs" => "Elixir",
        "hs" => "Haskell",
        "sh" | "bash" | "zsh" => "Shell",
        "ps1" => "PowerShell",
        "css" => "CSS",
        "scss" | "sass" => "SCSS",
        "html" | "htm" => "HTML",
        "vue" => "Vue",
        "svelte" => "Svelte",
        "astro" => "Astro",
        "json" => "JSON",
        "toml" => "TOML",
        "yml" | "yaml" => "YAML",
        "md" | "mdx" => "Markdown",
        "sql" => "SQL",
        "graphql" | "gql" => "GraphQL",
        "xml" => "XML",
        "svg" => "SVG",
        "proto" => "Protobuf",
        _ => return None,
    })
}

fn attribute_is_set(repo: &Repository, path: &str, name: &str) -> bool {
    match repo.get_attr(Path::new(path), name, AttrCheckFlags::FILE_THEN_INDEX) {
        Ok(Some(value)) => value != "false" && value != "[internal]__FALSE__",
        _ => false,
    }
}

fn has_attribute_files(repo: &Repository, head: Oid) -> bool {
    if repo.path().join("info").join("attributes").exists() {
        return true;
    }
    let Ok(tree) = repo.find_commit(head).and_then(|commit| commit.tree()) else {
        return false;
    };
    let mut found = false;
    let _ = tree.walk(TreeWalkMode::PreOrder, |_, entry| {
        if entry.name() == Some(".gitattributes") {
            found = true;
        }
        0
    });
    found
}

fn has_binary_extension(lower_path: &str) -> bool {
    lower_path
        .rsplit_once('.')
        .is_some_and(|(_, ext)| BINARY_EXTENSIONS.contains(&ext))
}

struct Excluder<'a> {
    repo: &'a Repository,
    check_attributes: bool,
    cache: HashMap<String, bool>,
}

impl<'a> Excluder<'a> {
    fn new(repo: &'a Repository, head: Oid) -> Self {
        Self {
            repo,
            check_attributes: has_attribute_files(repo, head),
            cache: HashMap::new(),
        }
    }

    fn excluded(&mut self, path: &str) -> bool {
        if let Some(&known) = self.cache.get(path) {
            return known;
        }
        let lower = path.to_lowercase();
        let file_name = lower.rsplit('/').next().unwrap_or(&lower);
        let by_default = EXCLUDED_FILE_NAMES.contains(&file_name)
            || EXCLUDED_SUFFIXES.iter().any(|s| lower.ends_with(s))
            || has_binary_extension(&lower)
            || EXCLUDED_SEGMENTS
                .iter()
                .any(|s| lower.starts_with(s) || lower.contains(&format!("/{s}")));
        let excluded = by_default
            || (self.check_attributes
                && (attribute_is_set(self.repo, path, "linguist-vendored")
                    || attribute_is_set(self.repo, path, "linguist-generated")));
        self.cache.insert(path.to_string(), excluded);
        excluded
    }
}

fn count_lines(bytes: &[u8]) -> u64 {
    if bytes.is_empty() {
        return 0;
    }
    let newlines = bytes.iter().filter(|b| **b == b'\n').count() as u64;
    if bytes.last() == Some(&b'\n') {
        newlines
    } else {
        newlines + 1
    }
}

fn compute_makeup(repo: &Repository, head: Oid) -> AppResult<Makeup> {
    let tree = repo.find_commit(head)?.tree()?;
    let mut excluder = Excluder::new(repo, head);
    let mut languages: HashMap<&'static str, LanguageStat> = HashMap::new();
    let mut makeup = Makeup::default();
    let mut blobs: Vec<(String, Oid)> = Vec::new();
    tree.walk(TreeWalkMode::PreOrder, |dir, entry| {
        if entry.kind() == Some(ObjectType::Blob) {
            if let Some(name) = entry.name() {
                blobs.push((format!("{dir}{name}"), entry.id()));
            }
        }
        0
    })?;
    for (path, oid) in blobs {
        let Ok(blob) = repo.find_blob(oid) else {
            continue;
        };
        makeup.size_bytes += blob.size() as u64;
        if excluder.excluded(&path) || blob.is_binary() || blob.size() > MAX_BLOB_BYTES {
            continue;
        }
        let Some(language) = language_for(&path) else {
            continue;
        };
        let loc = count_lines(blob.content());
        let entry = languages.entry(language).or_insert_with(|| LanguageStat {
            name: language.to_string(),
            files: 0,
            loc: 0,
        });
        entry.files += 1;
        entry.loc += loc;
        makeup.files += 1;
        makeup.loc += loc;
    }
    let mut list: Vec<LanguageStat> = languages.into_values().collect();
    list.sort_by(|a, b| b.loc.cmp(&a.loc).then_with(|| a.name.cmp(&b.name)));
    makeup.languages = list;
    Ok(makeup)
}

struct CommitRow {
    oid: String,
    name: String,
    email: String,
    ts: i64,
    tz: i64,
    parents: i64,
    adds: u64,
    dels: u64,
    files: Vec<(String, u64, u64)>,
}

fn read_commit(
    repo: &Repository,
    mailmap: Option<&git2::Mailmap>,
    oid: Oid,
    excluder: &mut Excluder,
) -> AppResult<CommitRow> {
    let commit = repo.find_commit(oid)?;
    let author = commit.author();
    let resolved = mailmap.and_then(|map| map.resolve_signature(&author).ok());
    let (name, email) = match &resolved {
        Some(signature) => (
            signature.name().unwrap_or("unknown").to_string(),
            signature.email().unwrap_or("").to_lowercase(),
        ),
        None => (
            author.name().unwrap_or("unknown").to_string(),
            author.email().unwrap_or("").to_lowercase(),
        ),
    };
    let when = author.when();
    let parents = commit.parent_count() as i64;
    let mut row = CommitRow {
        oid: oid.to_string(),
        name,
        email,
        ts: when.seconds(),
        tz: when.offset_minutes() as i64,
        parents,
        adds: 0,
        dels: 0,
        files: Vec::new(),
    };
    if parents > 1 {
        return Ok(row);
    }
    let tree = commit.tree()?;
    let parent_tree = if parents == 1 {
        Some(commit.parent(0)?.tree()?)
    } else {
        None
    };
    let mut options = DiffOptions::new();
    options.context_lines(0).ignore_submodules(true);
    let diff = repo.diff_tree_to_tree(parent_tree.as_ref(), Some(&tree), Some(&mut options))?;
    for index in 0..diff.deltas().len() {
        if row.files.len() >= MAX_FILES_PER_COMMIT {
            break;
        }
        let Some(delta) = diff.get_delta(index) else {
            continue;
        };
        let Some(path) = delta
            .new_file()
            .path()
            .or_else(|| delta.old_file().path())
            .map(|p| p.to_string_lossy().replace('\\', "/"))
        else {
            continue;
        };
        if excluder.excluded(&path) {
            continue;
        }
        let Ok(Some(patch)) = git2::Patch::from_diff(&diff, index) else {
            continue;
        };
        if patch.delta().flags().is_binary() {
            continue;
        }
        let Ok((_, adds, dels)) = patch.line_stats() else {
            continue;
        };
        row.adds += adds as u64;
        row.dels += dels as u64;
        row.files.push((path, adds as u64, dels as u64));
    }
    Ok(row)
}

fn insert_commit(tx: &rusqlite::Transaction, row: &CommitRow) -> AppResult<()> {
    tx.prepare_cached(
        "INSERT OR IGNORE INTO commits (oid, name, email, ts, tz, parents, adds, dels, files)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
    )
    .map_err(db_err)?
    .execute(params![
        row.oid,
        row.name,
        row.email,
        row.ts,
        row.tz,
        row.parents,
        row.adds as i64,
        row.dels as i64,
        row.files.len() as i64
    ])
    .map_err(db_err)?;
    let mut statement = tx
        .prepare_cached("INSERT INTO commit_files (oid, path, adds, dels) VALUES (?1, ?2, ?3, ?4)")
        .map_err(db_err)?;
    for (path, adds, dels) in &row.files {
        statement
            .execute(params![row.oid, path, *adds as i64, *dels as i64])
            .map_err(db_err)?;
    }
    Ok(())
}

fn commit_exists(conn: &Connection, oid: &str) -> AppResult<bool> {
    conn.prepare_cached("SELECT 1 FROM commits WHERE oid = ?1")
        .map_err(db_err)?
        .exists([oid])
        .map_err(db_err)
}

fn count_commits(conn: &Connection) -> AppResult<u64> {
    conn.query_row("SELECT COUNT(*) FROM commits", [], |row| {
        row.get::<_, i64>(0)
    })
    .map(|n| n as u64)
    .map_err(db_err)
}

pub fn index(
    base: &Path,
    repo_path: &str,
    cancel: &AtomicBool,
    progress: &dyn Fn(StatsProgress),
) -> AppResult<IndexOutcome> {
    let started = std::time::Instant::now();
    let repo = Repository::open(repo_path)?;
    let mut conn = open_db(base, repo_path)?;
    let elapsed = |started: std::time::Instant| started.elapsed().as_millis() as u64;
    let head = repo.head().ok().and_then(|reference| reference.target());
    let Some(head) = head else {
        wipe(&conn)?;
        return Ok(IndexOutcome {
            tip: None,
            indexed: 0,
            total_commits: 0,
            rebuilt: false,
            cancelled: false,
            up_to_date: true,
            elapsed_ms: elapsed(started),
        });
    };
    let head_text = head.to_string();
    let stored_tip = meta_get(&conn, "tip")?;
    if stored_tip.as_deref() == Some(head_text.as_str()) && meta_get(&conn, "makeup")?.is_some() {
        return Ok(IndexOutcome {
            tip: Some(head_text),
            indexed: 0,
            total_commits: count_commits(&conn)?,
            rebuilt: false,
            cancelled: false,
            up_to_date: true,
            elapsed_ms: elapsed(started),
        });
    }
    let mut hide: Option<Oid> = None;
    let mut rebuilt = false;
    if let Some(tip_text) = stored_tip.as_deref() {
        let reachable = Oid::from_str(tip_text)
            .ok()
            .filter(|tip| repo.graph_descendant_of(head, *tip).unwrap_or(false) || *tip == head);
        match reachable {
            Some(tip) => hide = Some(tip),
            None => {
                wipe(&conn)?;
                meta_set(&conn, "schema", SCHEMA_VERSION)?;
                rebuilt = true;
            }
        }
    }
    progress(StatsProgress {
        phase: "scanning".into(),
        done: 0,
        total: 0,
    });
    let mut walk = repo.revwalk()?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::REVERSE)?;
    walk.push(head)?;
    if let Some(tip) = hide {
        walk.hide(tip)?;
    }
    let mut pending: Vec<Oid> = Vec::new();
    for oid in walk {
        let oid = oid?;
        if !commit_exists(&conn, &oid.to_string())? {
            pending.push(oid);
        }
    }
    let total = pending.len() as u64;
    let mailmap = repo.mailmap().ok();
    let mut excluder = Excluder::new(&repo, head);
    let mut done: u64 = 0;
    for chunk in pending.chunks(BATCH_SIZE) {
        // Diff commits first (slow) and only hold the SQLite write lock for the inserts.
        let mut rows = Vec::with_capacity(chunk.len());
        let mut cancelled = false;
        for oid in chunk {
            if cancel.load(Ordering::Relaxed) {
                cancelled = true;
                break;
            }
            rows.push(read_commit(&repo, mailmap.as_ref(), *oid, &mut excluder)?);
        }
        let tx = conn.transaction().map_err(db_err)?;
        for row in &rows {
            insert_commit(&tx, row)?;
            done += 1;
        }
        tx.commit().map_err(db_err)?;
        if cancelled {
            return Ok(IndexOutcome {
                tip: stored_tip,
                indexed: done,
                total_commits: count_commits(&conn)?,
                rebuilt,
                cancelled: true,
                up_to_date: false,
                elapsed_ms: elapsed(started),
            });
        }
        progress(StatsProgress {
            phase: "indexing".into(),
            done,
            total,
        });
    }
    progress(StatsProgress {
        phase: "measuring".into(),
        done: total,
        total,
    });
    let makeup = compute_makeup(&repo, head)?;
    let makeup_json =
        serde_json::to_string(&makeup).map_err(|error| AppError::other(error.to_string()))?;
    meta_set(&conn, "makeup", &makeup_json)?;
    meta_set(&conn, "tip", &head_text)?;
    Ok(IndexOutcome {
        tip: Some(head_text),
        indexed: done,
        total_commits: count_commits(&conn)?,
        rebuilt,
        cancelled: false,
        up_to_date: false,
        elapsed_ms: elapsed(started),
    })
}

const FILTER: &str = "c.ts >= ?1 AND c.ts <= ?2 AND (?3 = 0 OR c.parents <= 1) AND (NOT EXISTS (SELECT 1 FROM temp.stats_authors) OR lower(c.email) IN (SELECT email FROM temp.stats_authors))";
const BIG_COMMIT_LIMIT: i64 = 3;
const NIGHT_HOURS: [usize; 7] = [22, 23, 0, 1, 2, 3, 4];

fn apply_authors(conn: &Connection, authors: Option<&[String]>) -> AppResult<()> {
    conn.execute_batch(
        "CREATE TEMP TABLE IF NOT EXISTS stats_authors (email TEXT PRIMARY KEY);
         DELETE FROM temp.stats_authors;",
    )
    .map_err(db_err)?;
    let mut insert = conn
        .prepare("INSERT OR IGNORE INTO temp.stats_authors (email) VALUES (?1)")
        .map_err(db_err)?;
    for email in authors.unwrap_or_default() {
        let email = email.trim().to_lowercase();
        if !email.is_empty() {
            insert.execute([email]).map_err(db_err)?;
        }
    }
    Ok(())
}

fn summary_for(repo: &Repository, oid: &str) -> String {
    Oid::from_str(oid)
        .ok()
        .and_then(|id| repo.find_commit(id).ok())
        .and_then(|commit| commit.summary().map(str::to_string))
        .unwrap_or_default()
}

fn big_commits(
    conn: &Connection,
    repo: &Repository,
    query: &StatsQuery,
    by_files: bool,
    limit: i64,
) -> AppResult<Vec<BigCommit>> {
    let (since, until, merges) = filter_args(query);
    let order = if by_files {
        "c.files DESC, c.adds + c.dels DESC"
    } else {
        "c.adds + c.dels DESC, c.files DESC"
    };
    let having = if by_files {
        "c.files > 0"
    } else {
        "c.adds + c.dels > 0"
    };
    let mut statement = conn
        .prepare(&format!(
            "SELECT c.oid, c.name, c.email, c.adds + c.dels, c.files, c.ts FROM commits c
             WHERE {FILTER} AND {having} ORDER BY {order}, c.ts, c.oid LIMIT ?4"
        ))
        .map_err(db_err)?;
    let rows = statement
        .query_map(params![since, until, merges, limit], |row| {
            Ok(BigCommit {
                oid: row.get(0)?,
                summary: String::new(),
                author: row.get(1)?,
                email: row.get(2)?,
                lines: row.get::<_, i64>(3)? as u64,
                files: row.get::<_, i64>(4)? as u64,
                ts: row.get(5)?,
            })
        })
        .map_err(db_err)?;
    let mut list = rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?;
    for commit in &mut list {
        commit.summary = summary_for(repo, &commit.oid);
    }
    Ok(list)
}

fn filter_args(query: &StatsQuery) -> (i64, i64, i64) {
    (
        query.since.unwrap_or(i64::MIN),
        query.until.unwrap_or(i64::MAX),
        i64::from(query.exclude_merges),
    )
}

fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let year = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (year + i64::from(month <= 2), month, day)
}

fn day_label(days: i64) -> String {
    let (year, month, day) = civil_from_days(days);
    format!("{year:04}-{month:02}-{day:02}")
}

fn local_days(ts: i64, tz_minutes: i64) -> i64 {
    (ts + tz_minutes * 60).div_euclid(86_400)
}

fn local_hour(ts: i64, tz_minutes: i64) -> usize {
    ((ts + tz_minutes * 60).rem_euclid(86_400) / 3_600) as usize
}

fn weekday(days: i64) -> usize {
    (days + 4).rem_euclid(7) as usize
}

fn activity(conn: &Connection, query: &StatsQuery) -> AppResult<Activity> {
    let (since, until, merges) = filter_args(query);
    let mut statement = conn
        .prepare(&format!(
            "SELECT c.ts, c.tz FROM commits c WHERE {FILTER} ORDER BY c.ts"
        ))
        .map_err(db_err)?;
    let rows = statement
        .query_map(params![since, until, merges], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
        })
        .map_err(db_err)?;
    let mut days: BTreeMap<i64, u32> = BTreeMap::new();
    let mut weekdays = vec![0u32; 7];
    let mut hours = vec![0u32; 24];
    let mut total = 0u32;
    let mut first = None;
    let mut last = None;
    for row in rows {
        let (ts, tz) = row.map_err(db_err)?;
        let day = local_days(ts, tz);
        *days.entry(day).or_insert(0) += 1;
        weekdays[weekday(day)] += 1;
        hours[local_hour(ts, tz)] += 1;
        total += 1;
        first.get_or_insert(ts);
        last = Some(ts);
    }
    Ok(Activity {
        total,
        days: days
            .into_iter()
            .map(|(day, count)| DayCount {
                day: day_label(day),
                count,
            })
            .collect(),
        weekdays,
        hours,
        first,
        last,
    })
}

fn contributors(conn: &Connection, query: &StatsQuery) -> AppResult<Vec<Contributor>> {
    let (since, until, merges) = filter_args(query);
    let mut names: HashMap<String, String> = HashMap::new();
    {
        let mut statement = conn
            .prepare(&format!(
                "SELECT c.email, c.name FROM commits c WHERE {FILTER} ORDER BY c.ts ASC"
            ))
            .map_err(db_err)?;
        let rows = statement
            .query_map(params![since, until, merges], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(db_err)?;
        for row in rows {
            let (email, name) = row.map_err(db_err)?;
            names.insert(email, name);
        }
    }
    let mut statement = conn
        .prepare(&format!(
            "SELECT c.email, COUNT(*), SUM(c.adds), SUM(c.dels), MIN(c.ts), MAX(c.ts)
             FROM commits c WHERE {FILTER} GROUP BY c.email ORDER BY COUNT(*) DESC, c.email"
        ))
        .map_err(db_err)?;
    let rows = statement
        .query_map(params![since, until, merges], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, i64>(4)?,
                row.get::<_, i64>(5)?,
            ))
        })
        .map_err(db_err)?;
    let mut list = Vec::new();
    for row in rows {
        let (email, commits, adds, dels, first, last) = row.map_err(db_err)?;
        list.push(Contributor {
            name: names.get(&email).cloned().unwrap_or_else(|| email.clone()),
            email,
            commits: commits as u32,
            additions: adds as u64,
            deletions: dels as u64,
            first,
            last,
        });
    }
    Ok(list)
}

fn hotspot_rows(
    conn: &Connection,
    query: &StatsQuery,
    single_author: bool,
    limit: i64,
) -> AppResult<Vec<Hotspot>> {
    let (since, until, merges) = filter_args(query);
    let having = if single_author {
        "HAVING COUNT(DISTINCT c.email) = 1"
    } else {
        ""
    };
    let mut statement = conn
        .prepare(&format!(
            "SELECT f.path, COUNT(*), SUM(f.adds), SUM(f.dels), COUNT(DISTINCT c.email)
             FROM commit_files f JOIN commits c ON c.oid = f.oid
             WHERE {FILTER} GROUP BY f.path {having}
             ORDER BY COUNT(*) DESC, SUM(f.adds) + SUM(f.dels) DESC, f.path LIMIT ?4"
        ))
        .map_err(db_err)?;
    let rows = statement
        .query_map(params![since, until, merges, limit], |row| {
            let adds: i64 = row.get(2)?;
            let dels: i64 = row.get(3)?;
            Ok(Hotspot {
                path: row.get(0)?,
                commits: row.get::<_, i64>(1)? as u32,
                additions: adds as u64,
                deletions: dels as u64,
                churn: (adds + dels) as u64,
                authors: row.get::<_, i64>(4)? as u32,
            })
        })
        .map_err(db_err)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(db_err)
}

fn ref_counts(repo: &Repository) -> (u32, u32) {
    let branches = repo
        .branches(Some(git2::BranchType::Local))
        .map(|iter| iter.count() as u32)
        .unwrap_or(0);
    let tags = repo
        .tag_names(None)
        .map(|names| names.len() as u32)
        .unwrap_or(0);
    (branches, tags)
}

pub fn repo_stats(base: &Path, repo_path: &str, query: &StatsQuery) -> AppResult<RepoStats> {
    let repo = Repository::open(repo_path)?;
    let conn = open_db(base, repo_path)?;
    apply_authors(&conn, query.authors.as_deref())?;
    let mut makeup: Makeup = meta_get(&conn, "makeup")?
        .and_then(|json| serde_json::from_str(&json).ok())
        .unwrap_or_default();
    let (branches, tags) = ref_counts(&repo);
    makeup.branches = branches;
    makeup.tags = tags;
    let (since, until, merges) = filter_args(query);
    let biggest_commit = conn
        .query_row(
            &format!("SELECT c.oid, c.adds + c.dels, c.ts FROM commits c WHERE {FILTER} ORDER BY c.adds + c.dels DESC, c.ts, c.oid LIMIT 1"),
            params![since, until, merges],
            |row| Ok(BiggestCommit { oid: row.get(0)?, lines: row.get::<_, i64>(1)? as u64, ts: row.get(2)? }),
        )
        .optional()
        .map_err(db_err)?;
    let mut languages: HashMap<String, LanguageStat> = HashMap::new();
    for file in hotspot_rows(&conn, query, false, i64::MAX)? {
        if let Some(language) = language_for(&file.path) {
            let entry = languages
                .entry(language.to_string())
                .or_insert_with(|| LanguageStat {
                    name: language.to_string(),
                    files: 0,
                    loc: 0,
                });
            entry.files += 1;
            entry.loc += file.churn;
        }
    }
    let mut top_languages: Vec<_> = languages.into_values().collect();
    top_languages.sort_by(|a, b| b.loc.cmp(&a.loc).then_with(|| a.name.cmp(&b.name)));
    Ok(RepoStats {
        tip: meta_get(&conn, "tip")?,
        activity: activity(&conn, query)?,
        contributors: contributors(&conn, query)?,
        hotspots: hotspot_rows(&conn, query, false, HOTSPOT_LIMIT)?,
        single_author_files: hotspot_rows(&conn, query, true, SINGLE_AUTHOR_LIMIT)?,
        makeup,
        biggest_commit,
        biggest_commits: BigCommits {
            by_lines: big_commits(&conn, &repo, query, false, BIG_COMMIT_LIMIT)?,
            by_files: big_commits(&conn, &repo, query, true, BIG_COMMIT_LIMIT)?,
        },
        top_languages,
    })
}

fn local_month_label(days: i64) -> String {
    let (year, month, _) = civil_from_days(days);
    format!("{year:04}-{month:02}")
}

fn release_candidates(repo: &Repository) -> Vec<(String, Oid, i64)> {
    let mut tags: Vec<(String, Oid, i64)> = Vec::new();
    let Ok(names) = repo.tag_names(None) else {
        return tags;
    };
    for name in names.iter().flatten() {
        let Ok(object) = repo.revparse_single(&format!("refs/tags/{name}")) else {
            continue;
        };
        let Ok(commit) = object.peel_to_commit() else {
            continue;
        };
        tags.push((name.to_string(), commit.id(), commit.time().seconds()));
    }
    tags.sort_by(|a, b| a.2.cmp(&b.2).then_with(|| a.0.cmp(&b.0)));
    tags
}

fn biggest_release(
    conn: &Connection,
    repo: &Repository,
    query: &StatsQuery,
) -> AppResult<Option<RecordRelease>> {
    let tags = release_candidates(repo);
    if tags.is_empty() {
        return Ok(None);
    }
    let unbounded = StatsQuery {
        since: None,
        until: None,
        exclude_merges: query.exclude_merges,
        authors: query.authors.clone(),
    };
    let restricted = query.exclude_merges || query.authors.as_ref().is_some_and(|a| !a.is_empty());
    let (since, until, merges) = filter_args(&unbounded);
    let mut lines_by_oid: HashMap<String, u64> = HashMap::new();
    {
        let mut statement = conn
            .prepare(&format!(
                "SELECT c.oid, c.adds + c.dels FROM commits c WHERE {FILTER}"
            ))
            .map_err(db_err)?;
        let rows = statement
            .query_map(params![since, until, merges], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)? as u64))
            })
            .map_err(db_err)?;
        for row in rows {
            let (oid, lines) = row.map_err(db_err)?;
            lines_by_oid.insert(oid, lines);
        }
    }
    let first_ts: i64 = conn
        .query_row("SELECT COALESCE(MIN(ts), 0) FROM commits", [], |row| {
            row.get(0)
        })
        .map_err(db_err)?;
    let (range_since, range_until, _) = filter_args(query);
    let mut best: Option<RecordRelease> = None;
    for index in tags.len().saturating_sub(TAG_LIMIT)..tags.len() {
        let (name, oid, ts) = &tags[index];
        if *ts < range_since || *ts > range_until {
            continue;
        }
        let previous = index.checked_sub(1).map(|i| &tags[i]);
        let Ok(mut walk) = repo.revwalk() else {
            continue;
        };
        if walk.push(*oid).is_err() {
            continue;
        }
        if let Some((_, previous_oid, _)) = previous {
            let _ = walk.hide(*previous_oid);
        }
        let mut commits = 0u32;
        let mut lines = 0u64;
        for id in walk.flatten() {
            match lines_by_oid.get(&id.to_string()) {
                Some(size) => {
                    commits += 1;
                    lines += size;
                }
                None if !restricted => commits += 1,
                None => {}
            }
        }
        let better = best
            .as_ref()
            .map_or(true, |current| commits >= current.commits);
        if commits > 0 && better {
            best = Some(RecordRelease {
                tag: name.clone(),
                previous_tag: previous.map(|(previous_name, _, _)| previous_name.clone()),
                commits,
                lines,
                from_ts: previous.map_or(first_ts, |(_, _, previous_ts)| *previous_ts),
                to_ts: *ts,
            });
        }
    }
    Ok(best)
}

fn first_commit_in_range(
    conn: &Connection,
    repo: &Repository,
    query: &StatsQuery,
) -> AppResult<Option<RecordFirstCommit>> {
    let (since, until, merges) = filter_args(query);
    let found = conn
        .query_row(
            &format!(
                "SELECT c.oid, c.name, c.email, c.ts FROM commits c WHERE {FILTER} ORDER BY c.ts, c.oid LIMIT 1"
            ),
            params![since, until, merges],
            |row| {
                Ok(RecordFirstCommit {
                    oid: row.get(0)?,
                    summary: String::new(),
                    author: row.get(1)?,
                    email: row.get(2)?,
                    ts: row.get(3)?,
                })
            },
        )
        .optional()
        .map_err(db_err)?;
    Ok(found.map(|mut commit| {
        commit.summary = summary_for(repo, &commit.oid);
        commit
    }))
}

pub fn repo_records(base: &Path, repo_path: &str, query: &StatsQuery) -> AppResult<RepoRecords> {
    let repo = Repository::open(repo_path)?;
    let conn = open_db(base, repo_path)?;
    apply_authors(&conn, query.authors.as_deref())?;
    let (since, until, merges) = filter_args(query);

    struct Row {
        name: String,
        email: String,
        ts: i64,
        tz: i64,
        lines: u64,
        adds: u64,
        dels: u64,
    }
    let rows: Vec<Row> = {
        let mut statement = conn
            .prepare(&format!(
                "SELECT c.name, c.email, c.ts, c.tz, c.adds, c.dels FROM commits c WHERE {FILTER} ORDER BY c.ts, c.oid"
            ))
            .map_err(db_err)?;
        let mapped = statement
            .query_map(params![since, until, merges], |row| {
                let adds = row.get::<_, i64>(4)? as u64;
                let dels = row.get::<_, i64>(5)? as u64;
                Ok(Row {
                    name: row.get(0)?,
                    email: row.get(1)?,
                    ts: row.get(2)?,
                    tz: row.get(3)?,
                    lines: adds + dels,
                    adds,
                    dels,
                })
            })
            .map_err(db_err)?;
        mapped.collect::<Result<Vec<_>, _>>().map_err(db_err)?
    };

    let mut authors: HashMap<String, RecordAuthor> = HashMap::new();
    let mut days: BTreeMap<i64, u32> = BTreeMap::new();
    let mut night = 0u32;
    let mut weekend = 0u32;
    let mut net = NetLines::default();
    for row in &rows {
        let entry = authors
            .entry(row.email.clone())
            .or_insert_with(|| RecordAuthor {
                name: row.name.clone(),
                email: row.email.clone(),
                commits: 0,
                lines: 0,
            });
        entry.name = row.name.clone();
        entry.commits += 1;
        entry.lines += row.lines;
        let day = local_days(row.ts, row.tz);
        *days.entry(day).or_insert(0) += 1;
        if NIGHT_HOURS.contains(&local_hour(row.ts, row.tz)) {
            night += 1;
        }
        if matches!(weekday(day), 0 | 6) {
            weekend += 1;
        }
        net.added += row.adds;
        net.deleted += row.dels;
    }
    let total = rows.len() as u32;
    let share = |count: u32| {
        if total == 0 {
            0.0
        } else {
            f64::from(count) / f64::from(total)
        }
    };

    let mut ranked: Vec<RecordAuthor> = authors.values().cloned().collect();
    ranked.sort_by(|a, b| {
        b.commits
            .cmp(&a.commits)
            .then_with(|| b.lines.cmp(&a.lines))
            .then_with(|| a.email.cmp(&b.email))
    });
    let top_by_commits = ranked.first().cloned();
    let top_by_lines = ranked
        .iter()
        .max_by(|a, b| {
            a.lines
                .cmp(&b.lines)
                .then_with(|| a.commits.cmp(&b.commits))
                .then_with(|| b.email.cmp(&a.email))
        })
        .cloned();

    let mut cumulative = 0u32;
    let mut bus_factor = 0u32;
    for author in &ranked {
        if total == 0 || cumulative * 2 >= total {
            break;
        }
        cumulative += author.commits;
        bus_factor += 1;
    }

    let mut first_ever: HashMap<String, i64> = HashMap::new();
    {
        let mut statement = conn
            .prepare("SELECT lower(email), MIN(ts) FROM commits GROUP BY lower(email)")
            .map_err(db_err)?;
        let mapped = statement
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
            })
            .map_err(db_err)?;
        for row in mapped {
            let (email, ts) = row.map_err(db_err)?;
            first_ever.insert(email, ts);
        }
    }
    let newcomers = authors
        .keys()
        .filter(|email| {
            first_ever
                .get(&email.to_lowercase())
                .is_some_and(|ts| *ts >= since && *ts <= until)
        })
        .count() as u32;

    let age: (Option<i64>, Option<i64>) = conn
        .query_row("SELECT MIN(ts), MAX(ts) FROM commits", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .map_err(db_err)?;
    let repo_age_days = match age {
        (Some(first), Some(last)) => Some((last - first) / 86_400),
        _ => None,
    };

    let busiest_day = days
        .iter()
        .max_by(|a, b| a.1.cmp(b.1).then_with(|| b.0.cmp(a.0)))
        .map(|(day, count)| DayCount {
            day: day_label(*day),
            count: *count,
        });
    let mut months: BTreeMap<String, u32> = BTreeMap::new();
    for (day, count) in &days {
        *months.entry(local_month_label(*day)).or_insert(0) += count;
    }
    let busiest_month = months
        .iter()
        .max_by(|a, b| a.1.cmp(b.1).then_with(|| b.0.cmp(a.0)))
        .map(|(month, count)| RecordMonth {
            month: month.clone(),
            count: *count,
        });
    let unique_days: Vec<i64> = days.keys().copied().collect();
    let (longest_streak, _) = streaks(&unique_days, 0);
    let longest_gap_days = rows
        .windows(2)
        .map(|pair| pair[1].ts - pair[0].ts)
        .max()
        .map(|gap| gap / 86_400);

    let mut sizes: Vec<u64> = rows.iter().map(|row| row.lines).collect();
    sizes.sort_unstable();
    let median_commit_lines = match sizes.len() {
        0 => 0,
        len if len % 2 == 1 => sizes[len / 2],
        len => (sizes[len / 2 - 1] + sizes[len / 2]) / 2,
    };

    let most_touched_file = conn
        .query_row(
            &format!(
                "SELECT f.path, COUNT(*) FROM commit_files f JOIN commits c ON c.oid = f.oid
                 WHERE {FILTER} GROUP BY f.path ORDER BY COUNT(*) DESC, f.path LIMIT 1"
            ),
            params![since, until, merges],
            |row| {
                Ok(RecordFile {
                    path: row.get(0)?,
                    commits: row.get::<_, i64>(1)? as u32,
                })
            },
        )
        .optional()
        .map_err(db_err)?;
    let solo_files: i64 = conn
        .query_row(
            &format!(
                "SELECT COUNT(*) FROM (SELECT f.path FROM commit_files f JOIN commits c ON c.oid = f.oid
                 WHERE {FILTER} GROUP BY f.path HAVING COUNT(DISTINCT lower(c.email)) = 1)"
            ),
            params![since, until, merges],
            |row| row.get(0),
        )
        .map_err(db_err)?;

    Ok(RepoRecords {
        top_by_commits,
        top_by_lines,
        contributors: authors.len() as u32,
        newcomers,
        bus_factor,
        first_commit: first_commit_in_range(&conn, &repo, query)?,
        biggest_release: biggest_release(&conn, &repo, query)?,
        biggest_by_lines: big_commits(&conn, &repo, query, false, 1)?
            .into_iter()
            .next(),
        biggest_by_files: big_commits(&conn, &repo, query, true, 1)?
            .into_iter()
            .next(),
        repo_age_days,
        busiest_day,
        longest_streak,
        longest_gap_days,
        busiest_month,
        most_touched_file,
        night_share: share(night),
        weekend_share: share(weekend),
        net_lines: net,
        median_commit_lines,
        solo_files: solo_files as u32,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoCommitTotal {
    pub path: String,
    pub commits: u64,
    pub indexed: bool,
}

pub fn commit_totals(base: &Path, repo_paths: &[String]) -> AppResult<Vec<RepoCommitTotal>> {
    let mut totals = Vec::with_capacity(repo_paths.len());
    for path in repo_paths {
        let Some(conn) = open_existing_db(base, path)? else {
            totals.push(RepoCommitTotal {
                path: path.clone(),
                commits: 0,
                indexed: false,
            });
            continue;
        };
        let indexed = meta_get(&conn, "tip")?.is_some();
        totals.push(RepoCommitTotal {
            path: path.clone(),
            commits: if indexed { count_commits(&conn)? } else { 0 },
            indexed,
        });
    }
    Ok(totals)
}

pub fn history(base: &Path, repo_path: &str) -> AppResult<Vec<Milestone>> {
    let repo = Repository::open(repo_path)?;
    let conn = open_db(base, repo_path)?;
    let mut milestones: Vec<Milestone> = Vec::new();
    let mut statement = conn
        .prepare("SELECT oid, ts, adds + dels FROM commits ORDER BY ts ASC, oid ASC")
        .map_err(db_err)?;
    let rows = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
            ))
        })
        .map_err(db_err)?;
    let mut ordered: Vec<(String, i64, i64)> = Vec::new();
    for row in rows {
        ordered.push(row.map_err(db_err)?);
    }
    let Some((first_oid, first_ts, _)) = ordered.first().cloned() else {
        return Ok(milestones);
    };
    let (last_oid, last_ts, _) = ordered.last().cloned().unwrap_or_default();
    milestones.push(Milestone {
        kind: "first_commit".into(),
        label: "First commit".into(),
        ts: first_ts,
        oid: Some(first_oid),
        value: Some(1),
        detail: None,
    });
    for threshold in COUNT_MILESTONES {
        if let Some((oid, ts, _)) = ordered.get(threshold as usize - 1) {
            milestones.push(Milestone {
                kind: format!("commit_{threshold}"),
                label: format!("Commit number {threshold}"),
                ts: *ts,
                oid: Some(oid.clone()),
                value: Some(threshold),
                detail: None,
            });
        }
    }
    if let Some((oid, ts, size)) = ordered.iter().max_by_key(|(_, _, size)| *size) {
        if *size > 0 {
            let subject = Oid::from_str(oid)
                .ok()
                .and_then(|id| repo.find_commit(id).ok())
                .and_then(|commit| commit.summary().map(str::to_string));
            milestones.push(Milestone {
                kind: "biggest_commit".into(),
                label: "Biggest commit".into(),
                ts: *ts,
                oid: Some(oid.clone()),
                value: Some(*size),
                detail: subject,
            });
        }
    }
    let longest_gap = ordered
        .windows(2)
        .map(|pair| (pair[1].1 - pair[0].1, pair[0].1))
        .max_by_key(|(gap, _)| *gap);
    if let Some((gap, start)) = longest_gap {
        if gap > 0 {
            milestones.push(Milestone {
                kind: "longest_gap".into(),
                label: "Longest quiet gap".into(),
                ts: start,
                oid: None,
                value: Some(gap),
                detail: None,
            });
        }
    }
    let mut tags: Vec<Milestone> = Vec::new();
    if let Ok(names) = repo.tag_names(None) {
        for name in names.iter().flatten() {
            let Ok(object) = repo.revparse_single(&format!("refs/tags/{name}")) else {
                continue;
            };
            let Ok(commit) = object.peel_to_commit() else {
                continue;
            };
            tags.push(Milestone {
                kind: "tag".into(),
                label: name.to_string(),
                ts: commit.time().seconds(),
                oid: Some(commit.id().to_string()),
                value: None,
                detail: None,
            });
        }
    }
    tags.sort_by_key(|a| std::cmp::Reverse(a.ts));
    tags.truncate(TAG_LIMIT);
    milestones.extend(tags);
    milestones.push(Milestone {
        kind: "repo_age".into(),
        label: "Repository age".into(),
        ts: last_ts,
        oid: Some(last_oid),
        value: Some((last_ts - first_ts) / 86_400),
        detail: None,
    });
    milestones.sort_by(|a, b| a.ts.cmp(&b.ts).then_with(|| a.kind.cmp(&b.kind)));
    Ok(milestones)
}

fn streaks(days: &[i64], today: i64) -> (u32, u32) {
    let mut longest = 0u32;
    let mut run = 0u32;
    let mut previous: Option<i64> = None;
    for &day in days {
        run = match previous {
            Some(p) if day == p + 1 => run + 1,
            _ => 1,
        };
        longest = longest.max(run);
        previous = Some(day);
    }
    let current = match previous {
        Some(last) if last == today || last == today - 1 => run,
        _ => 0,
    };
    (longest, current)
}

pub fn user_stats(
    base: &Path,
    repo_paths: &[String],
    emails: &[String],
    query: &StatsQuery,
    now_secs: i64,
) -> AppResult<UserStats> {
    let wanted: HashSet<String> = emails.iter().map(|e| e.trim().to_lowercase()).collect();
    let (since, until, merges) = filter_args(query);
    let mut stamps: Vec<(i64, i64)> = Vec::new();
    let mut per_repo: Vec<RepoCount> = Vec::new();
    let mut languages: HashMap<&'static str, LanguageStat> = HashMap::new();
    let mut missing: Vec<String> = Vec::new();
    let mut counted = 0u32;
    let mut biggest_commit: Option<BiggestCommit> = None;
    let mut top_files = Vec::new();
    let mut candidates: Vec<(String, BigCommit)> = Vec::new();
    for repo_path in repo_paths {
        let Some(conn) = open_existing_db(base, repo_path)? else {
            missing.push(repo_path.clone());
            continue;
        };
        if meta_get(&conn, "tip")?.is_none() {
            missing.push(repo_path.clone());
            continue;
        }
        counted += 1;
        apply_authors(&conn, None)?;
        let mut statement = conn
            .prepare(&format!(
                "SELECT c.oid, c.email, c.ts, c.tz, c.adds + c.dels, c.name, c.files FROM commits c WHERE {FILTER} ORDER BY c.ts, c.oid"
            ))
            .map_err(db_err)?;
        let rows = statement
            .query_map(params![since, until, merges], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, i64>(3)?,
                    row.get::<_, i64>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, i64>(6)?,
                ))
            })
            .map_err(db_err)?;
        let mut mine: HashSet<String> = HashSet::new();
        for row in rows {
            let (oid, email, ts, tz, lines, name, files) = row.map_err(db_err)?;
            if wanted.contains(&email) {
                candidates.push((
                    repo_path.clone(),
                    BigCommit {
                        oid: oid.clone(),
                        summary: String::new(),
                        author: name,
                        email: email.clone(),
                        lines: lines as u64,
                        files: files as u64,
                        ts,
                    },
                ));
                if biggest_commit
                    .as_ref()
                    .map_or(true, |biggest| lines as u64 > biggest.lines)
                {
                    biggest_commit = Some(BiggestCommit {
                        oid: oid.clone(),
                        lines: lines as u64,
                        ts,
                    });
                }
                stamps.push((ts, tz));
                mine.insert(oid);
            }
        }
        if mine.is_empty() {
            continue;
        }
        per_repo.push(RepoCount {
            repo: repo_path.clone(),
            commits: mine.len() as u32,
        });
        let mut files = conn
            .prepare("SELECT oid, path, adds + dels FROM commit_files")
            .map_err(db_err)?;
        let file_rows = files
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                ))
            })
            .map_err(db_err)?;
        let mut seen: HashSet<(String, &'static str)> = HashSet::new();
        let mut file_counts: HashMap<String, u32> = HashMap::new();
        for row in file_rows {
            let (oid, path, churn) = row.map_err(db_err)?;
            if !mine.contains(&oid) {
                continue;
            }
            *file_counts.entry(path.clone()).or_default() += 1;
            let Some(language) = language_for(&path) else {
                continue;
            };
            let entry = languages.entry(language).or_insert_with(|| LanguageStat {
                name: language.to_string(),
                files: 0,
                loc: 0,
            });
            entry.loc += churn as u64;
            if seen.insert((path, language)) {
                entry.files += 1;
            }
        }
        top_files.extend(file_counts.into_iter().map(|(path, commits)| WrappedFile {
            repo: repo_path.clone(),
            path,
            commits,
        }));
    }
    stamps.sort();
    let mut day_counts: BTreeMap<i64, u32> = BTreeMap::new();
    let mut hours = vec![0u32; 24];
    let mut weekdays = vec![0u32; 7];
    for &(ts, tz) in &stamps {
        let day = local_days(ts, tz);
        *day_counts.entry(day).or_insert(0) += 1;
        hours[local_hour(ts, tz)] += 1;
        weekdays[weekday(day)] += 1;
    }
    let unique_days: Vec<i64> = day_counts.keys().copied().collect();
    let (longest_streak, current_streak) = streaks(&unique_days, now_secs.div_euclid(86_400));
    let gaps: Vec<i64> = stamps
        .windows(2)
        .map(|pair| pair[1].0 - pair[0].0)
        .collect();
    let positive_gaps = gaps.iter().copied().filter(|gap| *gap > 0);
    per_repo.sort_by(|a, b| b.commits.cmp(&a.commits).then_with(|| a.repo.cmp(&b.repo)));
    let mut top_languages: Vec<LanguageStat> = languages.into_values().collect();
    top_languages.sort_by(|a, b| b.loc.cmp(&a.loc).then_with(|| a.name.cmp(&b.name)));
    top_files.sort_by(|a, b| {
        b.commits
            .cmp(&a.commits)
            .then_with(|| a.repo.cmp(&b.repo))
            .then_with(|| a.path.cmp(&b.path))
    });
    top_files.truncate(5);
    let biggest_commits = if candidates.is_empty() {
        None
    } else {
        let mut by_lines: Vec<&(String, BigCommit)> =
            candidates.iter().filter(|(_, c)| c.lines > 0).collect();
        by_lines.sort_by(|a, b| {
            b.1.lines
                .cmp(&a.1.lines)
                .then_with(|| b.1.files.cmp(&a.1.files))
                .then_with(|| a.1.ts.cmp(&b.1.ts))
                .then_with(|| a.1.oid.cmp(&b.1.oid))
        });
        let mut by_files: Vec<&(String, BigCommit)> =
            candidates.iter().filter(|(_, c)| c.files > 0).collect();
        by_files.sort_by(|a, b| {
            b.1.files
                .cmp(&a.1.files)
                .then_with(|| b.1.lines.cmp(&a.1.lines))
                .then_with(|| a.1.ts.cmp(&b.1.ts))
                .then_with(|| a.1.oid.cmp(&b.1.oid))
        });
        let mut repos: HashMap<String, Option<Repository>> = HashMap::new();
        let mut resolve = |entries: Vec<&(String, BigCommit)>| -> Vec<BigCommit> {
            entries
                .into_iter()
                .take(BIG_COMMIT_LIMIT as usize)
                .map(|(path, commit)| {
                    let repo = repos
                        .entry(path.clone())
                        .or_insert_with(|| Repository::open(path).ok());
                    let mut commit = commit.clone();
                    commit.summary = repo
                        .as_ref()
                        .map(|repo| summary_for(repo, &commit.oid))
                        .unwrap_or_default();
                    commit
                })
                .collect()
        };
        Some(BigCommits {
            by_lines: resolve(by_lines),
            by_files: resolve(by_files),
        })
    };
    Ok(UserStats {
        total_commits: stamps.len() as u32,
        repos_counted: counted,
        missing,
        days: day_counts
            .into_iter()
            .map(|(day, count)| DayCount {
                day: day_label(day),
                count,
            })
            .collect(),
        hours,
        weekdays,
        longest_streak,
        current_streak,
        top_repos: per_repo,
        top_languages,
        longest_gap_secs: gaps.iter().copied().max(),
        shortest_gap_secs: positive_gaps.min(),
        first: stamps.first().map(|s| s.0),
        last: stamps.last().map(|s| s.0),
        biggest_commit,
        biggest_commits,
        top_files,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn civil_dates_round_trip_known_days() {
        assert_eq!(day_label(0), "1970-01-01");
        assert_eq!(day_label(19_723), "2024-01-01");
        assert_eq!(day_label(-1), "1969-12-31");
    }

    #[test]
    fn weekday_zero_is_sunday() {
        assert_eq!(weekday(3), 0);
        assert_eq!(weekday(0), 4);
    }

    #[test]
    fn streaks_count_consecutive_days_and_expire() {
        assert_eq!(streaks(&[1, 2, 3, 7, 8], 8), (3, 2));
        assert_eq!(streaks(&[1, 2, 3], 10), (3, 0));
        assert_eq!(streaks(&[], 5), (0, 0));
    }

    #[test]
    fn line_counts_handle_trailing_newlines() {
        assert_eq!(count_lines(b""), 0);
        assert_eq!(count_lines(b"a\nb\n"), 2);
        assert_eq!(count_lines(b"a\nb"), 2);
    }

    #[test]
    fn languages_map_by_extension() {
        assert_eq!(language_for("src/a.rs"), Some("Rust"));
        assert_eq!(language_for("Dockerfile"), Some("Dockerfile"));
        assert_eq!(language_for("a.unknownext"), None);
    }

    struct Fixture {
        root: PathBuf,
        repo: Repository,
    }

    impl Fixture {
        fn new() -> Self {
            static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
            let root = std::env::temp_dir().join(format!(
                "gitmoire-stats-unit-{}-{}",
                std::process::id(),
                SEQ.fetch_add(1, Ordering::Relaxed)
            ));
            std::fs::create_dir_all(root.join("repo")).unwrap();
            let repo = Repository::init(root.join("repo")).unwrap();
            Self { root, repo }
        }

        fn base(&self) -> PathBuf {
            self.root.join("base")
        }

        fn path(&self) -> String {
            self.root.join("repo").to_string_lossy().to_string()
        }

        fn commit(&self, email: &str, ts: i64, files: &[(&str, &str)]) -> Oid {
            for (name, content) in files {
                std::fs::write(self.root.join("repo").join(name), content).unwrap();
            }
            let mut index = self.repo.index().unwrap();
            for (name, _) in files {
                index.add_path(Path::new(name)).unwrap();
            }
            index.write().unwrap();
            let tree = self.repo.find_tree(index.write_tree().unwrap()).unwrap();
            let signature = git2::Signature::new(email, email, &git2::Time::new(ts, 0)).unwrap();
            let parent = self
                .repo
                .head()
                .ok()
                .and_then(|head| head.peel_to_commit().ok());
            let parents: Vec<&git2::Commit> = parent.iter().collect();
            self.repo
                .commit(
                    Some("HEAD"),
                    &signature,
                    &signature,
                    &format!("commit at {ts}"),
                    &tree,
                    &parents,
                )
                .unwrap()
        }

        fn tag(&self, name: &str, oid: Oid) {
            let object = self.repo.find_object(oid, None).unwrap();
            self.repo.tag_lightweight(name, &object, false).unwrap();
        }

        fn index(&self) {
            let cancel = AtomicBool::new(false);
            index(&self.base(), &self.path(), &cancel, &|_| {}).unwrap();
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }

    const DAY_SECS: i64 = 86_400;

    #[test]
    fn author_filter_limits_every_aggregate() {
        let fx = Fixture::new();
        fx.commit("a@x.dev", DAY_SECS, &[("a.rs", "1\n2\n")]);
        fx.commit("b@x.dev", 2 * DAY_SECS, &[("b.rs", "1\n")]);
        fx.commit("A@x.dev", 3 * DAY_SECS, &[("a.rs", "1\n2\n3\n")]);
        fx.index();
        let all = repo_stats(&fx.base(), &fx.path(), &StatsQuery::default()).unwrap();
        assert_eq!(all.activity.total, 3);
        let query = StatsQuery {
            authors: Some(vec!["A@X.dev".into()]),
            ..Default::default()
        };
        let only = repo_stats(&fx.base(), &fx.path(), &query).unwrap();
        assert_eq!(only.activity.total, 2);
        assert_eq!(only.contributors.len(), 1);
        assert!(only.hotspots.iter().all(|h| h.path == "a.rs"));
        assert!(only
            .biggest_commits
            .by_lines
            .iter()
            .all(|c| c.email == "a@x.dev"));
        let empty = StatsQuery {
            authors: Some(Vec::new()),
            ..Default::default()
        };
        let unfiltered = repo_stats(&fx.base(), &fx.path(), &empty).unwrap();
        assert_eq!(unfiltered.activity.total, 3);
        let hostile = StatsQuery {
            authors: Some(vec!["x' OR '1'='1".into()]),
            ..Default::default()
        };
        let none = repo_stats(&fx.base(), &fx.path(), &hostile).unwrap();
        assert_eq!(none.activity.total, 0);
    }

    #[test]
    fn biggest_commits_by_files_are_ordered_and_capped() {
        let fx = Fixture::new();
        fx.commit("a@x.dev", DAY_SECS, &[("a.rs", "1\n")]);
        fx.commit(
            "a@x.dev",
            2 * DAY_SECS,
            &[("b.rs", "1\n"), ("c.rs", "1\n"), ("d.rs", "1\n")],
        );
        fx.commit("a@x.dev", 3 * DAY_SECS, &[("e.rs", "1\n"), ("f.rs", "1\n")]);
        fx.commit("a@x.dev", 4 * DAY_SECS, &[("g.rs", "1\n"), ("h.rs", "1\n")]);
        fx.commit("a@x.dev", 5 * DAY_SECS, &[("i.rs", "1\n")]);
        fx.index();
        let stats = repo_stats(&fx.base(), &fx.path(), &StatsQuery::default()).unwrap();
        let by_files = &stats.biggest_commits.by_files;
        assert_eq!(by_files.len(), 3);
        assert_eq!(
            by_files.iter().map(|c| c.files).collect::<Vec<_>>(),
            vec![3, 2, 2]
        );
        assert_eq!(by_files[0].summary, format!("commit at {}", 2 * DAY_SECS));
        assert!(by_files[1].ts < by_files[2].ts);
        assert_eq!(stats.biggest_commits.by_lines.len(), 3);
    }

    #[test]
    fn biggest_release_counts_commits_between_tags() {
        let fx = Fixture::new();
        let first = fx.commit("a@x.dev", DAY_SECS, &[("a.rs", "1\n")]);
        fx.tag("v1", first);
        fx.commit("a@x.dev", 2 * DAY_SECS, &[("a.rs", "1\n2\n")]);
        fx.commit("a@x.dev", 3 * DAY_SECS, &[("a.rs", "1\n2\n3\n")]);
        let second = fx.commit("a@x.dev", 4 * DAY_SECS, &[("a.rs", "1\n2\n3\n4\n")]);
        fx.tag("v2", second);
        let third = fx.commit("a@x.dev", 5 * DAY_SECS, &[("a.rs", "1\n2\n3\n4\n5\n")]);
        fx.tag("v3", third);
        fx.index();
        let records = repo_records(&fx.base(), &fx.path(), &StatsQuery::default()).unwrap();
        let release = records.biggest_release.unwrap();
        assert_eq!(release.tag, "v2");
        assert_eq!(release.previous_tag.as_deref(), Some("v1"));
        assert_eq!(release.commits, 3);
        assert_eq!(release.lines, 3);
        assert_eq!(release.from_ts, DAY_SECS);
        assert_eq!(release.to_ts, 4 * DAY_SECS);
        let ranged = StatsQuery {
            since: Some(5 * DAY_SECS),
            ..Default::default()
        };
        let late = repo_records(&fx.base(), &fx.path(), &ranged)
            .unwrap()
            .biggest_release
            .unwrap();
        assert_eq!(late.tag, "v3");
        assert_eq!(late.commits, 1);
    }

    #[test]
    fn bus_factor_counts_authors_covering_half_of_commits() {
        let fx = Fixture::new();
        for n in 0..6 {
            fx.commit(
                "a@x.dev",
                (n + 1) * DAY_SECS,
                &[("a.rs", &format!("{n}\n"))],
            );
        }
        fx.commit("b@x.dev", 7 * DAY_SECS, &[("b.rs", "1\n")]);
        fx.commit("c@x.dev", 8 * DAY_SECS, &[("c.rs", "1\n")]);
        fx.commit("d@x.dev", 9 * DAY_SECS, &[("d.rs", "1\n")]);
        fx.index();
        let records = repo_records(&fx.base(), &fx.path(), &StatsQuery::default()).unwrap();
        assert_eq!(records.contributors, 4);
        assert_eq!(records.newcomers, 4);
        assert_eq!(records.bus_factor, 1);
        assert_eq!(records.top_by_commits.unwrap().email, "a@x.dev");
        assert_eq!(records.solo_files, 4);
        let late = StatsQuery {
            since: Some(7 * DAY_SECS),
            ..Default::default()
        };
        let recent = repo_records(&fx.base(), &fx.path(), &late).unwrap();
        assert_eq!(recent.contributors, 3);
        assert_eq!(recent.newcomers, 3);
        assert_eq!(recent.bus_factor, 2);
    }
}
