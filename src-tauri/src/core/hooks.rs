use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;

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

pub(crate) static FAILURE_HANDLER: std::sync::OnceLock<Box<dyn Fn(String) + Send + Sync>> =
    std::sync::OnceLock::new();

pub(crate) fn run(repo: &Repository, name: &str, args: &[&str], input: &str) -> AppResult<()> {
    let hook = PathBuf::from(hooks_dir(repo)?.path).join(name);
    if !std::fs::metadata(&hook)
        .map(|meta| is_executable(&meta))
        .unwrap_or(false)
    {
        return Ok(());
    }
    #[cfg(unix)]
    let mut command = crate::proc::hidden(&hook);
    #[cfg(not(unix))]
    let mut command = {
        let mut command = crate::proc::hidden("sh");
        command.args(["-c", "exec \"$@\"", "git-hook"]).arg(&hook);
        command
    };
    command
        .current_dir(repo.workdir().unwrap_or_else(|| repo.path()))
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_DIR", repo.path())
        .env("NO_COLOR", "1")
        .env("TERM", "dumb")
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let result = (|| -> std::io::Result<_> {
        let mut child = command.spawn()?;
        let mut stdin = child.stdin.take().unwrap();
        let input = input.to_owned();
        let writer = std::thread::spawn(move || stdin.write_all(input.as_bytes()));
        let output = child.wait_with_output()?;
        let _ = writer.join();
        Ok(output)
    })();
    match result {
        Ok(output) if output.status.success() => Ok(()),
        Ok(output) => Err(AppError::HookFailed(format!(
            "{name} failed ({})\n{}{}",
            output.status,
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        ))),
        Err(error) => Err(AppError::HookFailed(format!("{name}: {error}"))),
    }
}

pub(crate) fn post(repo: &Repository, name: &str, args: &[&str]) {
    if let Err(error) = run(repo, name, args, "") {
        if let Some(handler) = FAILURE_HANDLER.get() {
            handler(error.to_string());
        } else {
            eprintln!("{error}");
        }
    }
}

pub(crate) fn head(repo: &Repository) -> String {
    repo.head()
        .ok()
        .and_then(|head| head.target())
        .unwrap_or_else(git2::Oid::zero)
        .to_string()
}

pub(crate) fn post_checkout(repo: &Repository, previous: &str, branch: bool) {
    post(
        repo,
        "post-checkout",
        &[previous, &head(repo), if branch { "1" } else { "0" }],
    );
}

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
            path: repo.commondir().join("hooks").to_string_lossy().to_string(),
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
