use std::collections::{HashMap, HashSet};
use std::io::{BufRead, IsTerminal, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};

use crate::error::{AppError, AppResult};

use super::projects;
use super::types::{HerdrLayoutPreview, InstalledHerdrLayout};

#[derive(Debug, Clone, Default)]
pub struct AddLayoutOptions {
    pub source: String,
    pub layout: Option<String>,
    pub branch: Option<String>,
    pub into: Option<String>,
    pub subdir: Option<PathBuf>,
    pub dry_run: bool,
    pub yes: bool,
    pub no_switch: bool,
    pub force: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ResolvedSource {
    Local {
        path: PathBuf,
    },
    Remote {
        url: String,
        dest: PathBuf,
        slug: String,
        branch_from_url: Option<String>,
        subdir: Option<PathBuf>,
    },
}

impl ResolvedSource {
    pub fn url(&self) -> Option<String> {
        match self {
            ResolvedSource::Local { .. } => None,
            ResolvedSource::Remote { url, .. } => Some(url.clone()),
        }
    }

    pub fn branch(&self, requested: Option<&str>) -> Option<String> {
        if let Some(branch) = requested {
            return Some(branch.to_string());
        }
        match self {
            ResolvedSource::Remote {
                branch_from_url, ..
            } => branch_from_url.clone(),
            ResolvedSource::Local { .. } => None,
        }
    }

    pub fn subdir(&self) -> Option<PathBuf> {
        match self {
            ResolvedSource::Remote { subdir, .. } => subdir.clone(),
            ResolvedSource::Local { .. } => None,
        }
    }

    pub fn rename_suffix(&self) -> String {
        match self {
            ResolvedSource::Local { path } => sanitize_segment(
                &path
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| "layout".to_string()),
            ),
            ResolvedSource::Remote { slug, .. } => slug.clone(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LayoutInfo {
    pub name: String,
    pub path: PathBuf,
    pub root: PathBuf,
    pub mods: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AuditReport {
    pub exec_programs: Vec<String>,
    pub uses_network: bool,
    pub uses_credentials: bool,
    pub writes_outside_home: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlannedMod {
    pub source_name: String,
    pub installed_name: String,
    pub source_dir: PathBuf,
}

#[derive(Debug, Clone)]
pub struct InstallPlan {
    pub layout: LayoutInfo,
    pub installed_layout_name: String,
    pub mods: Vec<PlannedMod>,
    pub renames: HashMap<String, String>,
    pub keys_path: Option<PathBuf>,
}

pub fn managed_root(config_dir: &Path) -> PathBuf {
    config_dir.join("herdr-layouts")
}

pub fn herdr_home_dir() -> AppResult<PathBuf> {
    if let Some(home) = std::env::var_os("HERDR_APP_HOME").filter(|v| !v.is_empty()) {
        return Ok(PathBuf::from(home));
    }
    let home = crate::ai_cli::home_dir()
        .ok_or_else(|| AppError::other("could not determine the home directory"))?;
    if let Some(xdg) = std::env::var_os("XDG_CONFIG_HOME").filter(|v| !v.is_empty()) {
        return Ok(PathBuf::from(xdg).join("herdr-app"));
    }
    Ok(home.join(".config").join("herdr-app"))
}

pub fn resolve_source(
    input: &str,
    cwd: &Path,
    managed: &Path,
    into: Option<&str>,
) -> AppResult<ResolvedSource> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(AppError::other("a layout source is required"));
    }
    if trimmed.contains("herdr.dev/layouts/") && parse_gallery_page(trimmed).is_none() {
        return Err(AppError::other(format!(
            "could not parse gallery page URL {trimmed}; expected herdr.dev/layouts/<owner>/<name>"
        )));
    }
    let candidate = {
        let path = Path::new(trimmed);
        if path.is_absolute() {
            path.to_path_buf()
        } else {
            cwd.join(path)
        }
    };
    if candidate.exists() {
        let full = std::fs::canonicalize(&candidate)?;
        return Ok(ResolvedSource::Local { path: full });
    }
    let (slug, branch_from_url, subdir, url) = remote_parts(trimmed);
    let dest = match into {
        Some(into) => {
            let base = {
                let path = Path::new(into);
                if path.is_absolute() {
                    path.to_path_buf()
                } else {
                    cwd.join(path)
                }
            };
            base.join(&slug)
        }
        None => managed.join(&slug),
    };
    Ok(ResolvedSource::Remote {
        url,
        dest,
        slug,
        branch_from_url,
        subdir,
    })
}

fn parse_gallery_page(input: &str) -> Option<(String, String, Option<PathBuf>)> {
    let marker = "herdr.dev/layouts/";
    let start = input.find(marker)? + marker.len();
    let segments: Vec<&str> = input[start..]
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    if segments.len() < 2 {
        return None;
    }
    let owner = segments[0];
    let page_parts: Vec<&str> = segments[1].split("--").collect();
    let repo = page_parts.first().copied().unwrap_or_default();
    let valid = |value: &str| {
        !value.is_empty()
            && value
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    };
    if !valid(owner) || !valid(repo) {
        return None;
    }
    let subdir = if page_parts.len() > 1 {
        Some(PathBuf::from(page_parts[1..].join("/")))
    } else {
        None
    };
    Some((owner.to_string(), repo.to_string(), subdir))
}

fn remote_parts(input: &str) -> (String, Option<String>, Option<PathBuf>, String) {
    if let Some((owner, repo, subdir)) = parse_gallery_page(input) {
        let slug = format!("{}-{}", sanitize_segment(&owner), sanitize_segment(&repo));
        return (
            slug,
            None,
            subdir,
            format!("https://github.com/{}/{}.git", owner, repo),
        );
    }
    if let Some((owner, repo, branch, subdir)) = parse_github_tree(input) {
        let slug = format!("{}-{}", sanitize_segment(&owner), sanitize_segment(&repo));
        return (
            slug,
            branch,
            subdir,
            format!("https://github.com/{}/{}.git", owner, repo),
        );
    }
    let url = crate::cli::resolve_clone_url(input);
    let slug = slug_from_url(&url);
    (slug, None, None, url)
}

fn parse_github_tree(input: &str) -> Option<(String, String, Option<String>, Option<PathBuf>)> {
    let marker = "github.com/";
    let start = input.find(marker)? + marker.len();
    let rest = &input[start..];
    let segments: Vec<&str> = rest
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    if segments.len() < 3 || segments[2] != "tree" {
        return None;
    }
    let owner = segments[0].to_string();
    let repo = segments[1].trim_end_matches(".git").to_string();
    let branch = segments.get(3).map(|s| (*s).to_string());
    let subdir = if segments.len() > 4 {
        Some(PathBuf::from(segments[4..].join("/")))
    } else {
        None
    };
    Some((owner, repo, branch, subdir))
}

fn slug_from_url(url: &str) -> String {
    let cleaned = url
        .trim_end_matches('/')
        .trim_end_matches(".git")
        .replace(['\\', ':'], "/");
    let segments: Vec<&str> = cleaned.split('/').filter(|s| !s.is_empty()).collect();
    match (
        segments.get(segments.len().wrapping_sub(2)),
        segments.last(),
    ) {
        (Some(owner), Some(repo)) if segments.len() >= 2 => {
            format!(
                "{}-{}",
                sanitize_segment(owner),
                sanitize_segment(repo.trim_end_matches(".git"))
            )
        }
        _ => sanitize_segment(segments.last().copied().unwrap_or("layout")),
    }
}

fn sanitize_segment(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(|c| c == '-' || c == '.');
    if trimmed.is_empty() {
        "layout".to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn head_sha(path: &Path) -> Option<String> {
    let repo = git2::Repository::open(path).ok()?;
    let head = repo.head().ok()?;
    head.peel_to_commit().ok().map(|c| c.id().to_string())
}

fn repo_is_dirty(path: &Path) -> AppResult<bool> {
    let repo = git2::Repository::open(path)?;
    let mut options = git2::StatusOptions::new();
    options.include_untracked(true);
    let statuses = repo.statuses(Some(&mut options))?;
    Ok(statuses.iter().any(|entry| !entry.status().is_empty()))
}

fn fetch_fast_forward(path: &Path, branch: Option<&str>) -> AppResult<String> {
    let repo = git2::Repository::open(path)?;
    let mut remote = repo.find_remote("origin")?;
    let (refspec, target_ref) = match branch {
        Some(branch) => (
            format!("+refs/heads/{branch}:refs/remotes/origin/{branch}"),
            format!("refs/remotes/origin/{branch}"),
        ),
        None => {
            let shorthand = repo
                .head()
                .ok()
                .and_then(|head| head.shorthand().map(str::to_string))
                .unwrap_or_else(|| "HEAD".to_string());
            (
                "+refs/heads/*:refs/remotes/origin/*".to_string(),
                format!("refs/remotes/origin/{shorthand}"),
            )
        }
    };
    remote
        .fetch(&[refspec.as_str()], None, None)
        .map_err(|e| AppError::other(format!("fetch failed for {}: {e}", path.display())))?;
    let target = repo
        .revparse_single(&target_ref)
        .map_err(|e| AppError::other(format!("could not resolve {target_ref} after fetch: {e}")))?
        .peel_to_commit()
        .map_err(AppError::from)?;
    let head = repo
        .head()
        .and_then(|h| h.peel_to_commit())
        .map_err(AppError::from)?;
    if head.id() == target.id() {
        return Ok(target.id().to_string());
    }
    if !repo.graph_descendant_of(target.id(), head.id())? {
        return Err(AppError::other(format!(
            "{} is not a fast-forward of the current HEAD; refusing to move it",
            path.display()
        )));
    }
    let object = target.clone().into_object();
    repo.reset(&object, git2::ResetType::Hard, None)?;
    Ok(target.id().to_string())
}

pub fn ensure_clone(source: &ResolvedSource, branch: Option<&str>) -> AppResult<(PathBuf, String)> {
    match source {
        ResolvedSource::Local { path } => Ok((path.clone(), head_sha(path).unwrap_or_default())),
        ResolvedSource::Remote { url, dest, .. } => {
            if !dest.exists() {
                if let Some(parent) = dest.parent() {
                    std::fs::create_dir_all(parent)?;
                }
                let cloned = super::remote::clone(url, &dest.to_string_lossy(), branch, |_| {})?;
                let path = PathBuf::from(cloned);
                return Ok((path.clone(), head_sha(&path).unwrap_or_default()));
            }
            if !dest.join(".git").exists() {
                return Err(AppError::other(format!(
                    "{} already exists and is not a git repository",
                    dest.display()
                )));
            }
            if repo_is_dirty(dest)? {
                return Err(AppError::other(format!(
                    "{} has uncommitted changes; refusing to update the layout clone",
                    dest.display()
                )));
            }
            let sha = fetch_fast_forward(dest, branch)?;
            Ok((dest.clone(), sha))
        }
    }
}

pub fn discover_layouts(repo: &Path, subdir: Option<&Path>) -> AppResult<Vec<LayoutInfo>> {
    let root = match subdir {
        Some(sub) => repo.join(sub),
        None => repo.to_path_buf(),
    };
    let layouts_dir = root.join("layouts");
    if !layouts_dir.is_dir() {
        return Err(AppError::other(format!(
            "no layouts/ folder in {} — expected a Herdr gallery layout repository",
            root.display()
        )));
    }
    let mut paths: Vec<PathBuf> = std::fs::read_dir(&layouts_dir)?
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "json") && path.is_file())
        .collect();
    paths.sort();
    if paths.is_empty() {
        return Err(AppError::other(format!(
            "no layout JSON files in {}",
            layouts_dir.display()
        )));
    }
    let mut infos = Vec::new();
    for path in paths {
        let name = path
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default();
        let text = std::fs::read_to_string(&path)?;
        let value: Value = serde_json::from_str(&text)
            .map_err(|e| AppError::other(format!("{}: {e}", path.display())))?;
        let mut mods = Vec::new();
        collect_mod_refs(&value, &mut mods);
        mods = expand_mod_refs(&root, &mods);
        infos.push(LayoutInfo {
            name,
            path,
            root: root.clone(),
            mods,
        });
    }
    Ok(infos)
}

fn expand_mod_refs(root: &Path, initial: &[String]) -> Vec<String> {
    let mods_dir = root.join("mods");
    let candidates: Vec<String> = std::fs::read_dir(&mods_dir)
        .map(|entries| {
            entries
                .flatten()
                .filter(|entry| entry.path().is_dir())
                .map(|entry| entry.file_name().to_string_lossy().into_owned())
                .collect()
        })
        .unwrap_or_default();
    let mut included: Vec<String> = initial.to_vec();
    let mut queue: Vec<String> = initial.to_vec();
    while let Some(current) = queue.pop() {
        let mut files = Vec::new();
        collect_files(&mods_dir.join(&current), "js", &mut files);
        collect_files(&mods_dir.join(&current), "json", &mut files);
        let mut texts = Vec::new();
        for file in files {
            if let Ok(text) = std::fs::read_to_string(&file) {
                texts.push(text);
            }
        }
        for candidate in &candidates {
            if included.contains(candidate) {
                continue;
            }
            if texts.iter().any(|text| text.contains(candidate.as_str())) {
                included.push(candidate.clone());
                queue.push(candidate.clone());
            }
        }
    }
    included
}

fn collect_mod_refs(value: &Value, out: &mut Vec<String>) {
    match value {
        Value::Object(map) => {
            if let Some(Value::String(reference)) = map.get("mod") {
                if !out.iter().any(|existing| existing == reference) {
                    out.push(reference.clone());
                }
            }
            for child in map.values() {
                collect_mod_refs(child, out);
            }
        }
        Value::Array(items) => {
            for item in items {
                collect_mod_refs(item, out);
            }
        }
        _ => {}
    }
}

pub fn pick_layout(infos: &[LayoutInfo], requested: Option<&str>) -> AppResult<LayoutInfo> {
    match requested {
        Some(name) => infos
            .iter()
            .find(|info| info.name == name)
            .cloned()
            .ok_or_else(|| {
                AppError::other(format!(
                    "no layout named {name}; available: {}",
                    infos
                        .iter()
                        .map(|i| i.name.as_str())
                        .collect::<Vec<_>>()
                        .join(", ")
                ))
            }),
        None => {
            if infos.len() == 1 {
                Ok(infos[0].clone())
            } else {
                Err(AppError::other(format!(
                    "repository has several layouts ({}); pass --layout <name>",
                    infos
                        .iter()
                        .map(|i| i.name.as_str())
                        .collect::<Vec<_>>()
                        .join(", ")
                )))
            }
        }
    }
}

pub fn audit_mod_dirs(dirs: &[PathBuf]) -> AuditReport {
    let mut programs: HashSet<String> = HashSet::new();
    let mut report = AuditReport::default();
    for dir in dirs {
        let mut files = Vec::new();
        collect_files(dir, "js", &mut files);
        for file in files {
            let Ok(text) = std::fs::read_to_string(&file) else {
                continue;
            };
            if text.len() > 2 * 1024 * 1024 {
                continue;
            }
            for program in exec_programs(&text) {
                programs.insert(program);
            }
            if text.contains("fetch(") {
                report.uses_network = true;
            }
            if text.contains("credential") {
                report.uses_credentials = true;
            }
            if text.contains("writeTextFile(") || text.contains("writeFile(") {
                report.writes_outside_home = true;
            }
        }
    }
    report.exec_programs = programs.into_iter().collect();
    report.exec_programs.sort();
    report
}

fn exec_programs(text: &str) -> Vec<String> {
    let mut found = Vec::new();
    let mut scanning = text;
    while let Some(at) = scanning.find("exec(") {
        let tail = &scanning[at + "exec(".len()..];
        let trimmed = tail.trim_start_matches([' ', '\t']);
        if let Some(stripped) = trimmed
            .strip_prefix('"')
            .or_else(|| trimmed.strip_prefix('\''))
        {
            if let Some(end) = stripped.find(['"', '\'']) {
                let program = stripped[..end].to_string();
                if !found.contains(&program) {
                    found.push(program);
                }
            }
        }
        scanning = &scanning[at + "exec(".len()..];
    }
    found
}

fn collect_files(dir: &Path, extension: &str, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if entry.file_name().to_string_lossy() != ".git" {
                collect_files(&path, extension, out);
            }
        } else if path.extension().is_some_and(|ext| ext == extension) {
            out.push(path);
        }
    }
}

pub fn free_name(desired: &str, suffix: &str, is_taken: &dyn Fn(&str) -> bool) -> String {
    if !is_taken(desired) {
        return desired.to_string();
    }
    let renamed = format!("{desired}-{suffix}");
    if !is_taken(&renamed) {
        return renamed;
    }
    let mut counter = 2;
    loop {
        let candidate = format!("{renamed}-{counter}");
        if !is_taken(&candidate) {
            return candidate;
        }
        counter += 1;
    }
}

fn layout_content_equal(existing: &Path, source: &Path) -> bool {
    let (Ok(a), Ok(b)) = (std::fs::read(existing), std::fs::read(source)) else {
        return false;
    };
    if a == b {
        return true;
    }
    let parse = |bytes: &[u8]| serde_json::from_slice::<Value>(bytes);
    matches!((parse(&a), parse(&b)), (Ok(x), Ok(y)) if x == y)
}

fn dirs_equal(a: &Path, b: &Path) -> bool {
    if !a.is_dir() || !b.is_dir() {
        return false;
    }
    let mut left = Vec::new();
    let mut right = Vec::new();
    collect_all_files(a, &mut left);
    collect_all_files(b, &mut right);
    let relative_map = |base: &Path, files: &[PathBuf]| {
        files
            .iter()
            .map(|path| {
                (
                    path.strip_prefix(base).unwrap_or(path).to_path_buf(),
                    path.clone(),
                )
            })
            .collect::<HashMap<_, _>>()
    };
    let left_map = relative_map(a, &left);
    let right_map = relative_map(b, &right);
    for (rel, source_path) in &right_map {
        let Some(dest_path) = left_map.get(rel) else {
            return false;
        };
        let (Ok(x), Ok(y)) = (std::fs::read(dest_path), std::fs::read(source_path)) else {
            return false;
        };
        if x != y {
            return false;
        }
    }
    left_map
        .keys()
        .all(|rel| right_map.contains_key(rel) || is_app_generated(rel))
}

fn is_app_generated(rel: &Path) -> bool {
    let name = rel
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    name == "jsconfig.json"
        || name.ends_with(".d.ts")
        || name.starts_with('.')
        || rel.components().any(|c| c.as_os_str() == "node_modules")
}

fn collect_all_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if entry.file_name().to_string_lossy() != ".git" {
                collect_all_files(&path, out);
            }
        } else {
            out.push(path);
        }
    }
}

pub fn plan_install(
    layout: &LayoutInfo,
    herdr_home: &Path,
    suffix: &str,
    previous: Option<&InstalledHerdrLayout>,
) -> AppResult<InstallPlan> {
    let layouts_dir = herdr_home.join("layouts");
    let mods_dir = herdr_home.join("mods");
    let layout_identical = layout_content_equal(
        &layouts_dir.join(format!("{}.json", layout.name)),
        &layout.path,
    );
    let all_mods_identical = layout.mods.iter().all(|reference| {
        let source_dir = layout.root.join("mods").join(reference);
        if source_dir.is_dir() {
            dirs_equal(&mods_dir.join(reference), &source_dir)
        } else {
            mods_dir.join(reference).is_dir()
        }
    });
    let adopt_existing = layout_identical && all_mods_identical;
    let installed_layout_name = free_name(&layout.name, suffix, &|candidate| {
        layouts_dir.join(format!("{candidate}.json")).exists()
            && !adopt_existing
            && !previous.is_some_and(|entry| {
                entry.layout_name == candidate && entry.source_layout_name == layout.name
            })
    });
    let mut renames: HashMap<String, String> = HashMap::new();
    if installed_layout_name != layout.name {
        renames.insert(layout.name.clone(), installed_layout_name.clone());
    }
    let mut mods = Vec::new();
    for reference in &layout.mods {
        let source_dir = layout.root.join("mods").join(reference);
        if !source_dir.is_dir() {
            if mods_dir.join(reference).is_dir() {
                continue;
            }
            return Err(AppError::other(format!(
                "layout {} references mod {reference} but it is in neither {} nor the Herdr app home",
                layout.name,
                layout.root.join("mods").display()
            )));
        }
        let installed_name = free_name(reference, suffix, &|candidate| {
            mods_dir.join(candidate).exists()
                && !adopt_existing
                && !dirs_equal(&mods_dir.join(candidate), &source_dir)
                && !previous.is_some_and(|entry| {
                    entry.layout_name == installed_layout_name
                        && entry.mods.iter().any(|installed| installed == candidate)
                })
        });
        if installed_name != *reference {
            renames.insert(reference.clone(), installed_name.clone());
        }
        mods.push(PlannedMod {
            source_name: reference.clone(),
            installed_name,
            source_dir: layout.root.join("mods").join(reference),
        });
    }
    let keys_path = {
        let candidate = layout.root.join("keys.json");
        candidate.is_file().then_some(candidate)
    };
    Ok(InstallPlan {
        layout: layout.clone(),
        installed_layout_name,
        mods,
        renames,
        keys_path,
    })
}

pub fn apply_install(plan: &InstallPlan, herdr_home: &Path) -> AppResult<Vec<String>> {
    let result = apply_install_inner(plan, herdr_home);
    match result {
        Ok(names) => Ok(names),
        Err(error) => {
            for planned in &plan.mods {
                let _ =
                    std::fs::remove_dir_all(herdr_home.join("mods").join(&planned.installed_name));
            }
            let _ = std::fs::remove_file(
                herdr_home
                    .join("layouts")
                    .join(format!("{}.json", plan.installed_layout_name)),
            );
            Err(error)
        }
    }
}

fn apply_install_inner(plan: &InstallPlan, herdr_home: &Path) -> AppResult<Vec<String>> {
    let layouts_dir = herdr_home.join("layouts");
    let mods_dir = herdr_home.join("mods");
    std::fs::create_dir_all(&layouts_dir)?;
    std::fs::create_dir_all(&mods_dir)?;
    let mut installed = Vec::new();
    for planned in &plan.mods {
        let dest = mods_dir.join(&planned.installed_name);
        let stage = mods_dir.join(format!(
            ".gitmoire-staging-{}-{}",
            planned.installed_name,
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&stage);
        copy_dir_recursive(&planned.source_dir, &stage)?;
        rewrite_asset_paths(&stage, &plan.renames)?;
        if dest.exists() {
            std::fs::remove_dir_all(&dest)?;
        }
        std::fs::rename(&stage, &dest)?;
        installed.push(planned.installed_name.clone());
    }
    let text = std::fs::read_to_string(&plan.layout.path)?;
    let mut value: Value =
        serde_json::from_str(&text).map_err(|e| AppError::other(e.to_string()))?;
    rewrite_mod_refs(&mut value, &plan.renames);
    let stage_file = layouts_dir.join(format!(
        ".gitmoire-staging-{}-{}.json",
        plan.installed_layout_name,
        std::process::id()
    ));
    super::store_file::write_atomic(
        &stage_file,
        serde_json::to_string_pretty(&value)
            .map_err(|e| AppError::other(e.to_string()))?
            .as_bytes(),
    )?;
    let dest = layouts_dir.join(format!("{}.json", plan.installed_layout_name));
    std::fs::rename(&stage_file, &dest)?;
    Ok(installed)
}

fn copy_dir_recursive(source: &Path, dest: &Path) -> AppResult<()> {
    std::fs::create_dir_all(dest)?;
    for entry in std::fs::read_dir(source)? {
        let entry = entry?;
        let name = entry.file_name();
        if name.to_string_lossy() == ".git" {
            continue;
        }
        let from = entry.path();
        let to = dest.join(&name);
        if from.is_dir() {
            copy_dir_recursive(&from, &to)?;
        } else {
            std::fs::copy(&from, &to)?;
        }
    }
    Ok(())
}

fn rewrite_asset_paths(dir: &Path, renames: &HashMap<String, String>) -> AppResult<()> {
    if renames.is_empty() {
        return Ok(());
    }
    let mut files = Vec::new();
    collect_files(dir, "js", &mut files);
    collect_files(dir, "json", &mut files);
    collect_files(dir, "svg", &mut files);
    for file in files {
        let Ok(text) = std::fs::read_to_string(&file) else {
            continue;
        };
        let mut updated = text.clone();
        for (old, new) in renames {
            updated = updated.replace(&format!("mods/{old}/"), &format!("mods/{new}/"));
            updated = updated.replace(&format!("\"{old}\""), &format!("\"{new}\""));
            updated = updated.replace(&format!("'{old}'"), &format!("'{new}'"));
        }
        if updated != text {
            std::fs::write(&file, updated)?;
        }
    }
    Ok(())
}

fn rewrite_mod_refs(value: &mut Value, renames: &HashMap<String, String>) {
    match value {
        Value::Object(map) => {
            if let Some(Value::String(reference)) = map.get_mut("mod") {
                if let Some(renamed) = renames.get(reference.as_str()) {
                    *reference = renamed.clone();
                }
            }
            for child in map.values_mut() {
                rewrite_mod_refs(child, renames);
            }
        }
        Value::Array(items) => {
            for item in items {
                rewrite_mod_refs(item, renames);
            }
        }
        _ => {}
    }
}

pub fn merge_keys(
    person_path: &Path,
    source_path: Option<&Path>,
    source_layout_name: &str,
    installed_layout_name: &str,
    force: bool,
) -> AppResult<(Vec<String>, Vec<String>)> {
    let Some(source_path) = source_path else {
        return Ok((Vec::new(), Vec::new()));
    };
    if !source_path.is_file() {
        return Ok((Vec::new(), Vec::new()));
    }
    let source_text = std::fs::read_to_string(source_path)?;
    let source_value: Value = serde_json::from_str(&source_text)
        .map_err(|e| AppError::other(format!("{}: {e}", source_path.display())))?;
    let source_object = match &source_value {
        Value::Object(map) => map.clone(),
        _ => return Err(AppError::other("source keys.json is not a JSON object")),
    };
    let mut person: Value = if person_path.is_file() {
        let text = std::fs::read_to_string(person_path)?;
        serde_json::from_str(&text)
            .map_err(|e| AppError::other(format!("{}: {e}", person_path.display())))?
    } else {
        json!({})
    };
    if !person.is_object() {
        return Err(AppError::other("existing keys.json is not a JSON object"));
    }
    let mut merged_sections = Vec::new();
    let mut collisions = Vec::new();
    for (section, value) in &source_object {
        let target = if section == &format!("layout:{source_layout_name}") {
            format!("layout:{installed_layout_name}")
        } else {
            section.clone()
        };
        let person_object = person.as_object_mut().expect("checked object");
        let entry = person_object
            .entry(target.clone())
            .or_insert_with(|| json!({}));
        match (entry.as_object_mut(), value.as_object()) {
            (Some(dest), Some(src)) => {
                for (key, incoming) in src {
                    match dest.get(key) {
                        Some(existing) if existing != incoming => {
                            if force {
                                dest.insert(key.clone(), incoming.clone());
                            } else {
                                collisions.push(format!("{target}.{key}"));
                            }
                        }
                        _ => {
                            dest.insert(key.clone(), incoming.clone());
                        }
                    }
                }
            }
            _ => {
                if *entry != *value {
                    if force {
                        *entry = value.clone();
                    } else {
                        collisions.push(target.clone());
                        continue;
                    }
                }
            }
        }
        if !merged_sections.contains(&target) {
            merged_sections.push(target);
        }
    }
    super::store_file::write_atomic(
        person_path,
        serde_json::to_string_pretty(&person)
            .map_err(|e| AppError::other(e.to_string()))?
            .as_bytes(),
    )?;
    Ok((merged_sections, collisions))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StatuslineOutcome {
    Applied { backup: Option<PathBuf> },
    AlreadyApplied,
    Skipped(String),
    Manual(Vec<String>),
}

impl StatuslineOutcome {
    pub fn label(&self) -> String {
        match self {
            StatuslineOutcome::Applied { .. } => "applied".to_string(),
            StatuslineOutcome::AlreadyApplied => "already-installed".to_string(),
            StatuslineOutcome::Skipped(reason) => format!("skipped ({reason})"),
            StatuslineOutcome::Manual(_) => "manual steps printed".to_string(),
        }
    }
}

pub fn on_path(program: &str) -> bool {
    find_on_path(program).is_some()
}

pub fn find_on_path(program: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    let extensions: &[&str] = if cfg!(windows) {
        &[".exe", ".cmd", ".bat", ""]
    } else {
        &[""]
    };
    for dir in std::env::split_paths(&path_var) {
        for extension in extensions {
            let candidate = dir.join(format!("{program}{extension}"));
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

pub fn statusline_wrapper(root: &Path) -> Option<PathBuf> {
    let dir = root.join("extras").join("claude-code");
    let sh = dir.join("herdr-statusline.sh");
    let ps1 = dir.join("herdr-statusline.ps1");
    if cfg!(windows) && !on_path("jq") && ps1.is_file() {
        return Some(ps1);
    }
    if sh.is_file() {
        return Some(sh);
    }
    ps1.is_file().then_some(ps1)
}

pub fn apply_statusline(
    wrapper: &Path,
    home: Option<&Path>,
    confirmed: bool,
) -> AppResult<StatuslineOutcome> {
    let home = match home {
        Some(path) => path.to_path_buf(),
        None => crate::ai_cli::home_dir()
            .ok_or_else(|| AppError::other("could not determine the home directory"))?,
    };
    let claude_dir = home.join(".claude");
    let settings_path = claude_dir.join("settings.json");
    let mut settings: Value = if settings_path.is_file() {
        let text = std::fs::read_to_string(&settings_path)?;
        match serde_json::from_str(&text) {
            Ok(value) => value,
            Err(_) => {
                return Ok(StatuslineOutcome::Manual(vec![
                    format!("copy {} to {}", wrapper.display(), claude_dir.display()),
                    format!(
                        "set statusLine.command in {} to wrap your existing command",
                        settings_path.display()
                    ),
                ]));
            }
        }
    } else {
        json!({})
    };
    if !settings.is_object() {
        return Ok(StatuslineOutcome::Manual(vec![
            format!("copy {} to {}", wrapper.display(), claude_dir.display()),
            format!(
                "set statusLine.command in {} to wrap your existing command",
                settings_path.display()
            ),
        ]));
    }
    let existing_command = settings
        .get("statusLine")
        .and_then(|value| value.get("command"))
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    if existing_command.contains("herdr-statusline") {
        return Ok(StatuslineOutcome::AlreadyApplied);
    }
    if !confirmed {
        return Ok(StatuslineOutcome::Skipped("not confirmed".to_string()));
    }
    std::fs::create_dir_all(&claude_dir)?;
    let file_name = wrapper
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "herdr-statusline.sh".to_string());
    let dest = claude_dir.join(&file_name);
    std::fs::copy(wrapper, &dest)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut permissions = std::fs::metadata(&dest)?.permissions();
        permissions.set_mode(0o755);
        std::fs::set_permissions(&dest, permissions)?;
    }
    let backup = if settings_path.is_file() {
        let backup = claude_dir.join(format!("settings.json.bak-{}", now_secs()));
        std::fs::copy(&settings_path, &backup)?;
        Some(backup)
    } else {
        None
    };
    let mut command = if dest.extension().is_some_and(|ext| ext == "ps1") {
        format!(
            "powershell -NoProfile -ExecutionPolicy Bypass -File {}",
            dest.to_string_lossy().replace('\\', "/")
        )
    } else {
        format!("~/.claude/{file_name}")
    };
    if !existing_command.trim().is_empty() {
        command = format!("{command} {existing_command}");
    }
    let refresh = settings
        .get("statusLine")
        .and_then(|value| value.get("refreshInterval"))
        .cloned()
        .unwrap_or_else(|| json!(5));
    settings["statusLine"] = json!({
        "type": "command",
        "command": command,
        "refreshInterval": refresh,
    });
    super::store_file::write_atomic(
        &settings_path,
        serde_json::to_string_pretty(&settings)
            .map_err(|e| AppError::other(e.to_string()))?
            .as_bytes(),
    )?;
    Ok(StatuslineOutcome::Applied { backup })
}

pub fn find_herdr_app() -> Option<PathBuf> {
    if let Some(found) = find_on_path("herdr-app") {
        return Some(found);
    }
    let home = crate::ai_cli::home_dir()?;
    let mut dirs = vec![home.join(".local").join("bin")];
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(PathBuf::from(&local).join("Programs").join("herdr-app"));
        dirs.push(PathBuf::from(local).join("Programs").join("herdr-core"));
    }
    if cfg!(unix) {
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
    }
    for dir in dirs {
        let extensions: &[&str] = if cfg!(windows) {
            &[".exe", ".cmd", ""]
        } else {
            &[""]
        };
        for extension in extensions {
            let candidate = dir.join(format!("herdr-app{extension}"));
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn run_program(program: &Path, args: &[&str]) -> (bool, String) {
    match crate::proc::hidden(program).args(args).output() {
        Ok(output) => {
            let mut text = String::from_utf8_lossy(&output.stdout).into_owned();
            text.push_str(&String::from_utf8_lossy(&output.stderr));
            (output.status.success(), text)
        }
        Err(error) => (false, error.to_string()),
    }
}

pub fn herdr_app_running(binary: &Path) -> bool {
    let (success, _) = run_program(binary, &["status"]);
    success
}

pub fn check_mods(binary: &Path, mod_paths: &[PathBuf]) -> Vec<String> {
    let mut errors = Vec::new();
    for path in mod_paths {
        let (success, output) = run_program(binary, &["check", &path.to_string_lossy()]);
        if !success {
            errors.push(format!(
                "herdr-app check {} failed:\n{}",
                path.display(),
                output.trim()
            ));
        }
    }
    errors
}

pub fn switch_layout(binary: &Path, name: &str) -> (bool, String) {
    let payload = json!({ "name": name }).to_string();
    run_program(binary, &["do", "layout.switch", &payload])
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn prompt_yes(question: &str, out: &mut dyn Write) -> bool {
    let _ = write!(out, "{question} [y/N] ");
    let _ = out.flush();
    let mut line = String::new();
    if std::io::stdin().lock().read_line(&mut line).is_err() {
        return false;
    }
    let answer = line.trim().to_ascii_lowercase();
    answer == "y" || answer == "yes"
}

fn confirm_install(yes: bool, out: &mut dyn Write) -> bool {
    if yes || !std::io::stdin().is_terminal() {
        return true;
    }
    prompt_yes("Install this layout into the Herdr app home?", out)
}

pub fn run_add_layout(
    opts: &AddLayoutOptions,
    config_dir: &Path,
    herdr_home: &Path,
    out: &mut dyn Write,
) -> i32 {
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let source = match resolve_source(
        &opts.source,
        &cwd,
        &managed_root(config_dir),
        opts.into.as_deref(),
    ) {
        Ok(source) => source,
        Err(error) => {
            let _ = writeln!(out, "gitmoire add layout: {error}");
            return 1;
        }
    };
    let branch = source.branch(opts.branch.as_deref());
    let (repo_path, commit) = match &source {
        ResolvedSource::Local { .. } => match ensure_clone(&source, branch.as_deref()) {
            Ok(pair) => pair,
            Err(error) => {
                let _ = writeln!(out, "gitmoire add layout: {error}");
                return 1;
            }
        },
        ResolvedSource::Remote { dest, .. } => {
            if opts.dry_run && !dest.exists() {
                let _ = writeln!(out, "source: {}", opts.source);
                let _ = writeln!(out, "would clone to: {}", dest.display());
                let _ = writeln!(out, "dry run: clone first (without --dry-run), then the audit and install plan will be printed");
                return 0;
            }
            if opts.dry_run {
                (dest.clone(), head_sha(dest).unwrap_or_default())
            } else {
                match ensure_clone(&source, branch.as_deref()) {
                    Ok(pair) => pair,
                    Err(error) => {
                        let _ = writeln!(out, "gitmoire add layout: {error}");
                        return 1;
                    }
                }
            }
        }
    };
    let subdir = source.subdir();
    let layouts = match discover_layouts(&repo_path, subdir.as_deref()) {
        Ok(layouts) => layouts,
        Err(error) => {
            let _ = writeln!(out, "gitmoire add layout: {error}");
            return 1;
        }
    };
    let layout = match pick_layout(&layouts, opts.layout.as_deref()) {
        Ok(layout) => layout,
        Err(error) => {
            let _ = writeln!(out, "gitmoire add layout: {error}");
            return 1;
        }
    };
    let mod_dirs: Vec<PathBuf> = layout
        .mods
        .iter()
        .map(|reference| layout.root.join("mods").join(reference))
        .collect();
    let audit = audit_mod_dirs(&mod_dirs);
    let _ = writeln!(out, "layout: {} ({})", layout.name, layout.path.display());
    let _ = writeln!(out, "repository: {}", repo_path.display());
    if !commit.is_empty() {
        let _ = writeln!(out, "commit: {commit}");
    }
    let _ = writeln!(out, "audit:");
    let _ = writeln!(
        out,
        "  runs programs: {}",
        if audit.exec_programs.is_empty() {
            "none detected".to_string()
        } else {
            audit.exec_programs.join(", ")
        }
    );
    let _ = writeln!(
        out,
        "  network: {}",
        if audit.uses_network {
            "yes (fetch)"
        } else {
            "none detected"
        }
    );
    let _ = writeln!(
        out,
        "  credentials: {}",
        if audit.uses_credentials {
            "yes"
        } else {
            "none detected"
        }
    );
    let _ = writeln!(
        out,
        "  writes outside Herdr home: {}",
        if audit.writes_outside_home {
            "yes"
        } else {
            "none detected"
        }
    );

    let previous =
        projects::herdr_layout_for_clone(config_dir, &repo_path.to_string_lossy()).unwrap_or(None);
    if !opts.dry_run && !opts.force {
        if let Some(entry) = &previous {
            let layout_exists = herdr_home
                .join("layouts")
                .join(format!("{}.json", entry.layout_name))
                .is_file();
            let mods_exist = entry
                .mods
                .iter()
                .all(|name| herdr_home.join("mods").join(name).is_dir());
            if entry.commit == commit && layout_exists && mods_exist {
                let _ = writeln!(
                    out,
                    "already installed at {commit} as layout {}",
                    entry.layout_name
                );
                return 0;
            }
        }
    }
    let plan = match plan_install(
        &layout,
        herdr_home,
        &source.rename_suffix(),
        previous.as_ref(),
    ) {
        Ok(plan) => plan,
        Err(error) => {
            let _ = writeln!(out, "gitmoire add layout: {error}");
            return 1;
        }
    };
    let _ = writeln!(out, "install plan:");
    let _ = writeln!(
        out,
        "  layout {} -> layouts/{}.json",
        layout.name, plan.installed_layout_name
    );
    for planned in &plan.mods {
        let note = if planned.installed_name == planned.source_name {
            ""
        } else {
            " (renamed)"
        };
        let _ = writeln!(
            out,
            "  mod {} -> mods/{}{note}",
            planned.source_name, planned.installed_name
        );
    }
    if let Some(keys) = &plan.keys_path {
        let _ = writeln!(out, "  keys: merge {} into keys.json", keys.display());
    }
    if opts.dry_run {
        let _ = writeln!(out, "dry run: nothing was changed");
        return 0;
    }
    if !confirm_install(opts.yes, out) {
        let _ = writeln!(out, "aborted");
        return 1;
    }
    match projects::add_directory(config_dir, &repo_path.to_string_lossy()) {
        Ok(_) => {
            let _ = writeln!(
                out,
                "registered in gitmoire projects: {}",
                repo_path.display()
            );
        }
        Err(error) => {
            let _ = writeln!(
                out,
                "warning: could not register the project directory: {error}"
            );
        }
    }
    let installed_mods = match apply_install(&plan, herdr_home) {
        Ok(names) => names,
        Err(error) => {
            let _ = writeln!(out, "gitmoire add layout: install failed: {error}");
            return 1;
        }
    };
    let (keys_sections, collisions) = match merge_keys(
        &herdr_home.join("keys.json"),
        plan.keys_path.as_deref(),
        &layout.name,
        &plan.installed_layout_name,
        opts.force,
    ) {
        Ok(pair) => pair,
        Err(error) => {
            let _ = writeln!(out, "warning: keys merge failed: {error}");
            (Vec::new(), Vec::new())
        }
    };
    for collision in &collisions {
        let _ = writeln!(
            out,
            "warning: kept your existing binding for {collision} (pass --force to replace)"
        );
    }
    let mut statusline_label: Option<String> = None;
    if let Some(wrapper) = statusline_wrapper(&layout.root) {
        let confirmed = if opts.yes {
            true
        } else if std::io::stdin().is_terminal() {
            prompt_yes(
                "Wrap your Claude Code statusLine with the Herdr statusline wrapper?",
                out,
            )
        } else {
            false
        };
        match apply_statusline(&wrapper, None, confirmed) {
            Ok(outcome) => {
                match &outcome {
                    StatuslineOutcome::Manual(steps) => {
                        for step in steps {
                            let _ = writeln!(out, "statusline: {step}");
                        }
                    }
                    StatuslineOutcome::Applied { backup } => {
                        let _ = writeln!(out, "statusline wrapper installed");
                        if let Some(backup) = backup {
                            let _ = writeln!(
                                out,
                                "  previous settings backed up to {}",
                                backup.display()
                            );
                        }
                    }
                    StatuslineOutcome::AlreadyApplied => {
                        let _ = writeln!(out, "statusline wrapper already installed");
                    }
                    StatuslineOutcome::Skipped(reason) => {
                        let _ = writeln!(out, "statusline wrapper skipped ({reason})");
                    }
                }
                statusline_label = Some(outcome.label());
            }
            Err(error) => {
                let _ = writeln!(out, "warning: statusline wrapper failed: {error}");
                statusline_label = Some("manual steps printed".to_string());
            }
        }
    }
    let binary = find_herdr_app();
    let mut check_failed = false;
    match &binary {
        Some(binary) => {
            let mod_paths: Vec<PathBuf> = installed_mods
                .iter()
                .map(|name| herdr_home.join("mods").join(name))
                .collect();
            let errors = check_mods(binary, &mod_paths);
            if errors.is_empty() {
                let _ = writeln!(out, "herdr-app check passed for {} mod(s)", mod_paths.len());
            } else {
                check_failed = true;
                for error in errors {
                    let _ = writeln!(out, "{error}");
                }
            }
        }
        None => {
            let _ = writeln!(out, "warning: herdr-app not found on PATH; run `herdr-app check` on the installed mods, then switch manually");
        }
    }
    for error_name in ["layout.error", "keys.error"] {
        let error_path = herdr_home.join(error_name);
        if error_path.is_file() {
            if let Ok(text) = std::fs::read_to_string(&error_path) {
                let first = text.lines().next().unwrap_or_default();
                let _ = writeln!(out, "warning: {error_name}: {first}");
            }
        }
    }
    let entry = InstalledHerdrLayout {
        source: opts.source.clone(),
        url: source.url(),
        clone_path: repo_path.to_string_lossy().into_owned(),
        commit: commit.clone(),
        source_layout_name: layout.name.clone(),
        layout_name: plan.installed_layout_name.clone(),
        mods: installed_mods.clone(),
        keys_sections,
        statusline: statusline_label,
        installed_at: now_secs(),
        check_failed,
    };
    if let Err(error) = projects::register_herdr_layout(config_dir, &entry) {
        let _ = writeln!(
            out,
            "warning: could not record the layout registry entry: {error}"
        );
    }
    if check_failed {
        let _ = writeln!(out, "installed but not switched: herdr-app check failed");
        return 1;
    }
    if opts.no_switch {
        let _ = writeln!(
            out,
            "installed as layout {}; switch with: herdr-app do layout.switch '{{\"name\":\"{}\"}}'",
            plan.installed_layout_name, plan.installed_layout_name
        );
        return 0;
    }
    match &binary {
        Some(binary) if herdr_app_running(binary) => {
            let (success, output) = switch_layout(binary, &plan.installed_layout_name);
            if success {
                let _ = writeln!(
                    out,
                    "switched Herdr to layout {}",
                    plan.installed_layout_name
                );
                0
            } else {
                let _ = writeln!(out, "switch failed: {}", output.trim());
                let _ = writeln!(
                    out,
                    "switch manually with: herdr-app do layout.switch '{{\"name\":\"{}\"}}'",
                    plan.installed_layout_name
                );
                1
            }
        }
        _ => {
            let _ = writeln!(out, "installed as layout {}; switch with: herdr-app do layout.switch '{{\"name\":\"{}\"}}'", plan.installed_layout_name, plan.installed_layout_name);
            0
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "gitmoire-herdr-layout-{tag}-{}-{}",
            std::process::id(),
            now_secs()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn resolves_slug_url_and_managed_dest() {
        let cwd = temp_dir("cwd");
        let managed = temp_dir("managed");
        let resolved =
            resolve_source("mortalius/herdr-of-the-storm", &cwd, &managed, None).unwrap();
        match resolved {
            ResolvedSource::Remote {
                url, dest, slug, ..
            } => {
                assert_eq!(url, "https://github.com/mortalius/herdr-of-the-storm.git");
                assert_eq!(slug, "mortalius-herdr-of-the-storm");
                assert_eq!(dest, managed.join("mortalius-herdr-of-the-storm"));
            }
            other => panic!("expected remote, got {other:?}"),
        }
        let _ = std::fs::remove_dir_all(&cwd);
        let _ = std::fs::remove_dir_all(&managed);
    }

    #[test]
    fn parses_github_tree_url_branch_and_subdir() {
        let cwd = temp_dir("cwd2");
        let managed = temp_dir("managed2");
        let resolved = resolve_source(
            "https://github.com/acme/layouts/tree/dev/packed/storm",
            &cwd,
            &managed,
            None,
        )
        .unwrap();
        match resolved {
            ResolvedSource::Remote {
                branch_from_url,
                subdir,
                url,
                ..
            } => {
                assert_eq!(branch_from_url.as_deref(), Some("dev"));
                assert_eq!(subdir, Some(PathBuf::from("packed/storm")));
                assert_eq!(url, "https://github.com/acme/layouts.git");
            }
            other => panic!("expected remote, got {other:?}"),
        }
        let _ = std::fs::remove_dir_all(&cwd);
        let _ = std::fs::remove_dir_all(&managed);
    }

    #[test]
    fn rejects_gallery_page_urls() {
        let cwd = temp_dir("cwd3");
        let managed = temp_dir("managed3");
        let error = resolve_source("https://herdr.dev/layouts/acme/storm", &cwd, &managed, None)
            .unwrap_err();
        assert!(error.to_string().contains("GitHub repository"));
        let _ = std::fs::remove_dir_all(&cwd);
        let _ = std::fs::remove_dir_all(&managed);
    }

    fn fixture_repo(root: &Path) {
        std::fs::create_dir_all(root.join("layouts")).unwrap();
        std::fs::create_dir_all(root.join("mods").join("m-one")).unwrap();
        std::fs::create_dir_all(root.join("mods").join("m-two")).unwrap();
        std::fs::create_dir_all(root.join("mods").join("m-three")).unwrap();
        std::fs::write(
            root.join("mods").join("m-three").join("main.js"),
            "export default class T {}",
        )
        .unwrap();
        std::fs::write(
            root.join("layouts").join("Test.json"),
            r#"{"id":"root","type":"row","children":[{"id":"a","type":"block","content":{"mod":"m-one"}},{"id":"b","type":"block","content":{"mod":"m-two"}},{"id":"c","type":"block","content":{"mod":"changes"}}]}"#,
        )
        .unwrap();
        std::fs::write(
            root.join("mods").join("m-one").join("main.js"),
            "export default class M { init(c) { c.exec(\"git\", []); fetch(\"https://example.com\"); git credential fill; } } openOverlay({mod: \"m-three\"})",
        )
        .unwrap();
        std::fs::write(
            root.join("mods").join("m-two").join("main.js"),
            "import x from \"./x.js\"; // mods/m-one/icon.svg",
        )
        .unwrap();
        std::fs::write(
            root.join("keys.json"),
            r#"{"layout:Test":{"ctrl-shift-t":"tab.new","ctrl-shift-n":"tab.new"}}"#,
        )
        .unwrap();
    }

    #[test]
    fn discover_audit_plan_apply_and_keys_merge() {
        let base = temp_dir("fixture");
        let repo = base.join("repo");
        let herdr_home = base.join("herdr-home");
        fixture_repo(&repo);
        std::fs::create_dir_all(herdr_home.join("layouts")).unwrap();
        std::fs::create_dir_all(herdr_home.join("mods").join("m-one")).unwrap();
        std::fs::create_dir_all(herdr_home.join("mods").join("changes")).unwrap();
        std::fs::write(herdr_home.join("layouts").join("Test.json"), "{}").unwrap();
        std::fs::write(
            herdr_home.join("mods").join("m-one").join("keep.txt"),
            "mine",
        )
        .unwrap();
        std::fs::write(
            herdr_home.join("keys.json"),
            r#"{"layout:Test-acme-layouts":{"ctrl-shift-t":"my.action"}}"#,
        )
        .unwrap();

        let infos = discover_layouts(&repo, None).unwrap();
        assert_eq!(infos.len(), 1);
        let layout = pick_layout(&infos, None).unwrap();
        assert_eq!(
            layout.mods,
            vec![
                "m-one".to_string(),
                "m-two".to_string(),
                "changes".to_string(),
                "m-three".to_string()
            ]
        );

        let audit = audit_mod_dirs(&[
            layout.root.join("mods").join("m-one"),
            layout.root.join("mods").join("m-two"),
        ]);
        assert_eq!(audit.exec_programs, vec!["git".to_string()]);
        assert!(audit.uses_network);
        assert!(audit.uses_credentials);

        let plan = plan_install(&layout, &herdr_home, "acme-layouts", None).unwrap();
        assert_eq!(plan.installed_layout_name, "Test-acme-layouts");
        assert_eq!(plan.mods.len(), 3);
        assert_eq!(plan.mods[0].installed_name, "m-one-acme-layouts");
        assert_eq!(plan.mods[1].installed_name, "m-two");
        assert_eq!(plan.mods[2].installed_name, "m-three");

        let installed = apply_install(&plan, &herdr_home).unwrap();
        assert_eq!(
            installed,
            vec![
                "m-one-acme-layouts".to_string(),
                "m-two".to_string(),
                "m-three".to_string()
            ]
        );
        assert_eq!(
            std::fs::read_to_string(herdr_home.join("mods").join("m-one").join("keep.txt"))
                .unwrap(),
            "mine"
        );
        let installed_layout: Value = serde_json::from_str(
            &std::fs::read_to_string(herdr_home.join("layouts").join("Test-acme-layouts.json"))
                .unwrap(),
        )
        .unwrap();
        let text = installed_layout.to_string();
        assert!(text.contains("m-one-acme-layouts"));
        assert!(text.contains("\"m-two\""));
        let rewritten =
            std::fs::read_to_string(herdr_home.join("mods").join("m-two").join("main.js")).unwrap();
        assert!(rewritten.contains("mods/m-one-acme-layouts/icon.svg"));

        let (sections, collisions) = merge_keys(
            &herdr_home.join("keys.json"),
            plan.keys_path.as_deref(),
            &layout.name,
            &plan.installed_layout_name,
            false,
        )
        .unwrap();
        assert_eq!(
            collisions,
            vec!["layout:Test-acme-layouts.ctrl-shift-t".to_string()]
        );
        let keys: Value =
            serde_json::from_str(&std::fs::read_to_string(herdr_home.join("keys.json")).unwrap())
                .unwrap();
        assert_eq!(
            keys["layout:Test-acme-layouts"]["ctrl-shift-t"],
            json!("my.action")
        );
        assert_eq!(
            keys["layout:Test-acme-layouts"]["ctrl-shift-n"],
            json!("tab.new")
        );
        assert!(sections.contains(&"layout:Test-acme-layouts".to_string()));
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn plan_adopts_identical_existing_install_without_renames() {
        let base = temp_dir("adopt");
        let repo = base.join("repo");
        let herdr_home = base.join("herdr-home");
        fixture_repo(&repo);
        std::fs::create_dir_all(herdr_home.join("layouts")).unwrap();
        std::fs::copy(
            repo.join("layouts").join("Test.json"),
            herdr_home.join("layouts").join("Test.json"),
        )
        .unwrap();
        std::fs::create_dir_all(herdr_home.join("mods").join("changes")).unwrap();
        for name in ["m-one", "m-two", "m-three"] {
            std::fs::create_dir_all(herdr_home.join("mods").join(name)).unwrap();
            for entry in std::fs::read_dir(repo.join("mods").join(name))
                .unwrap()
                .flatten()
            {
                std::fs::copy(
                    entry.path(),
                    herdr_home.join("mods").join(name).join(entry.file_name()),
                )
                .unwrap();
            }
        }
        std::fs::write(
            herdr_home.join("mods").join("m-one").join("jsconfig.json"),
            "{}",
        )
        .unwrap();
        let infos = discover_layouts(&repo, None).unwrap();
        let layout = pick_layout(&infos, None).unwrap();
        let plan = plan_install(&layout, &herdr_home, "acme-layouts", None).unwrap();
        assert_eq!(plan.installed_layout_name, "Test");
        assert!(plan.renames.is_empty());
        assert!(plan.mods.iter().all(|m| m.installed_name == m.source_name));
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn statusline_wraps_existing_command_and_backs_up() {
        let base = temp_dir("statusline");
        let home = base.join("home");
        let claude_dir = home.join(".claude");
        std::fs::create_dir_all(&claude_dir).unwrap();
        std::fs::write(
            claude_dir.join("settings.json"),
            r#"{"statusLine":{"type":"command","command":"sh mine.sh"},"model":"x"}"#,
        )
        .unwrap();
        let wrapper = base.join("herdr-statusline.sh");
        std::fs::write(&wrapper, "#!/bin/sh\n").unwrap();
        let outcome = apply_statusline(&wrapper, Some(&home), true).unwrap();
        assert!(matches!(outcome, StatuslineOutcome::Applied { .. }));
        let settings: Value = serde_json::from_str(
            &std::fs::read_to_string(claude_dir.join("settings.json")).unwrap(),
        )
        .unwrap();
        let command = settings["statusLine"]["command"].as_str().unwrap();
        assert!(command.contains("herdr-statusline.sh"), "{command}");
        assert!(command.contains("sh mine.sh"), "{command}");
        assert_eq!(settings["model"], json!("x"));
        let backups: Vec<_> = std::fs::read_dir(&claude_dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|name| name.starts_with("settings.json.bak-"))
            .collect();
        assert_eq!(backups.len(), 1);
        let again = apply_statusline(&wrapper, Some(&home), true).unwrap();
        assert_eq!(again, StatuslineOutcome::AlreadyApplied);
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn statusline_malformed_settings_are_left_alone() {
        let base = temp_dir("statusline-bad");
        let home = base.join("home");
        let claude_dir = home.join(".claude");
        std::fs::create_dir_all(&claude_dir).unwrap();
        std::fs::write(claude_dir.join("settings.json"), "{not json").unwrap();
        let wrapper = base.join("herdr-statusline.sh");
        std::fs::write(&wrapper, "#!/bin/sh\n").unwrap();
        let outcome = apply_statusline(&wrapper, Some(&home), true).unwrap();
        assert!(matches!(outcome, StatuslineOutcome::Manual(_)));
        assert_eq!(
            std::fs::read_to_string(claude_dir.join("settings.json")).unwrap(),
            "{not json"
        );
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn registry_round_trips_and_reads_old_projects_file() {
        let base = temp_dir("registry");
        std::fs::write(
            base.join("projects.json"),
            r#"{"directories":[],"logos":[]}"#,
        )
        .unwrap();
        let mut state = projects::list(&base).unwrap();
        assert!(state.herdr_layouts.is_empty());
        let entry = InstalledHerdrLayout {
            source: "acme/layouts".to_string(),
            url: Some("https://github.com/acme/layouts.git".to_string()),
            clone_path: base.join("clone").to_string_lossy().into_owned(),
            commit: "abc123".to_string(),
            source_layout_name: "Test".to_string(),
            layout_name: "Test".to_string(),
            mods: vec!["m-one".to_string()],
            keys_sections: vec!["layout:Test".to_string()],
            statusline: None,
            installed_at: 1,
            check_failed: false,
        };
        state = projects::register_herdr_layout(&base, &entry).unwrap();
        assert_eq!(state.herdr_layouts.len(), 1);
        let found = projects::herdr_layout_for_clone(&base, &entry.clone_path)
            .unwrap()
            .unwrap();
        assert_eq!(found.commit, "abc123");
        let _ = std::fs::remove_dir_all(&base);
    }
}
