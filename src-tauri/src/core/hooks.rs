use std::path::{Path, PathBuf};

use git2::Repository;
use serde::Serialize;

use crate::error::{AppError, AppResult};

const HOOK_NAMES: &[&str] = &[
    "applypatch-msg",
    "pre-applypatch",
    "post-applypatch",
    "pre-commit",
    "pre-merge-commit",
    "prepare-commit-msg",
    "commit-msg",
    "post-commit",
    "pre-rebase",
    "post-checkout",
    "post-merge",
    "pre-push",
    "pre-receive",
    "update",
    "proc-receive",
    "post-receive",
    "post-update",
    "reference-transaction",
    "push-to-checkout",
    "pre-auto-gc",
    "post-rewrite",
    "sendemail-validate",
    "fsmonitor-watchman",
    "post-index-change",
];

const MAX_HOOK_BYTES: usize = 256 * 1024;

const DISABLED_SUFFIX: &str = ".disabled";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HookInfo {
    pub name: String,
    pub path: String,
    pub exists: bool,
    pub enabled: bool,
    pub executable: bool,
    pub source: String,
    pub size: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HookSource {
    pub path: String,
    pub source: String,
}

fn expand_home(value: &str) -> String {
    if let Some(rest) = value.strip_prefix("~/") {
        if let Some(home) = std::env::var_os("HOME") {
            return Path::new(&home).join(rest).to_string_lossy().to_string();
        }
    }
    value.to_string()
}

fn hooks_dir(repo: &Repository) -> AppResult<HookSource> {
    let config = repo.config()?;
    let custom = config
        .get_string("core.hookspath")
        .ok()
        .map(|value| expand_home(value.trim()))
        .filter(|value| !value.is_empty());
    match custom {
        Some(value) => {
            let path = if Path::new(&value).is_absolute() {
                PathBuf::from(value)
            } else {
                let base = repo
                    .workdir()
                    .map(Path::to_path_buf)
                    .unwrap_or_else(|| repo.path().to_path_buf());
                base.join(value)
            };
            Ok(HookSource {
                path: path.to_string_lossy().to_string(),
                source: "hooksPath".to_string(),
            })
        }
        None => Ok(HookSource {
            path: repo.path().join("hooks").to_string_lossy().to_string(),
            source: "gitdir".to_string(),
        }),
    }
}

fn validate_name(name: &str) -> AppResult<()> {
    if HOOK_NAMES.contains(&name) {
        Ok(())
    } else {
        Err(AppError::other(format!("unknown git hook '{name}'")))
    }
}

fn is_executable(meta: &std::fs::Metadata) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        let _ = meta;
        true
    }
}

fn read_hook_file(path: &Path) -> AppResult<String> {
    let bytes = std::fs::read(path)?;
    let slice = if bytes.len() > MAX_HOOK_BYTES {
        &bytes[..MAX_HOOK_BYTES]
    } else {
        &bytes[..]
    };
    Ok(String::from_utf8_lossy(slice).to_string())
}

pub fn hooks_list(path: &str) -> AppResult<Vec<HookInfo>> {
    let repo = super::repo::open(path)?;
    let dir = hooks_dir(&repo)?;
    let dir_path = Path::new(&dir.path);
    let mut result = Vec::with_capacity(HOOK_NAMES.len());
    for name in HOOK_NAMES {
        let enabled_path = dir_path.join(name);
        let disabled_path = dir_path.join(format!("{name}{DISABLED_SUFFIX}"));
        let enabled_meta = std::fs::metadata(&enabled_path).ok();
        let disabled_meta = std::fs::metadata(&disabled_path).ok();
        let (active, meta, enabled) = match (enabled_meta, disabled_meta) {
            (Some(meta), _) => (enabled_path, Some(meta), true),
            (None, Some(meta)) => (disabled_path, Some(meta), false),
            (None, None) => (enabled_path, None, false),
        };
        result.push(HookInfo {
            name: name.to_string(),
            path: active.to_string_lossy().to_string(),
            exists: meta.is_some(),
            enabled,
            executable: meta.as_ref().map(is_executable).unwrap_or(false),
            source: dir.source.clone(),
            size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
        });
    }
    Ok(result)
}

pub fn hook_read(path: &str, name: &str) -> AppResult<String> {
    validate_name(name)?;
    let repo = super::repo::open(path)?;
    let dir = hooks_dir(&repo)?;
    let dir_path = Path::new(&dir.path);
    let enabled_path = dir_path.join(name);
    let disabled_path = dir_path.join(format!("{name}{DISABLED_SUFFIX}"));
    if enabled_path.exists() {
        return read_hook_file(&enabled_path);
    }
    if disabled_path.exists() {
        return read_hook_file(&disabled_path);
    }
    Err(AppError::other(format!("hook '{name}' is not present")))
}

pub fn hook_set_enabled(path: &str, name: &str, enabled: bool) -> AppResult<()> {
    validate_name(name)?;
    let repo = super::repo::open(path)?;
    let dir = hooks_dir(&repo)?;
    let dir_path = Path::new(&dir.path);
    let enabled_path = dir_path.join(name);
    let disabled_path = dir_path.join(format!("{name}{DISABLED_SUFFIX}"));
    let (from, to) = if enabled {
        (&disabled_path, &enabled_path)
    } else {
        (&enabled_path, &disabled_path)
    };
    if !from.exists() {
        if to.exists() {
            return Ok(());
        }
        return Err(AppError::other(format!("hook '{name}' is not present")));
    }
    std::fs::rename(from, to)?;
    if enabled {
        set_executable(to);
    }
    Ok(())
}

#[cfg(unix)]
fn set_executable(target: &Path) {
    use std::os::unix::fs::PermissionsExt;
    if let Ok(meta) = std::fs::metadata(target) {
        let mut perms = meta.permissions();
        perms.set_mode(perms.mode() | 0o111);
        let _ = std::fs::set_permissions(target, perms);
    }
}

#[cfg(not(unix))]
fn set_executable(_target: &Path) {}
