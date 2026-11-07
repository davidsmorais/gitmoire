use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

#[cfg(unix)]
use crate::ai_cli::home_dir;
use crate::error::{AppError, AppResult};

const EVENT: &str = "cli-request";
const SHIM_MARK: &str = "gitmoire-cli";
pub const HELP: &str = include_str!("../cli/help.txt");

static PENDING: Mutex<Option<CliRequest>> = Mutex::new(None);

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CliToolStatus {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alias_path: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitOptions {
    #[serde(skip_serializing)]
    pub prefix: Option<String>,
    #[serde(skip_serializing)]
    pub no_prefix: bool,
    #[serde(skip_serializing)]
    pub dry_run: bool,
    #[serde(skip_serializing)]
    pub gui: bool,
}
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YoloOptions {
    #[serde(skip_serializing)]
    pub force: bool,
    #[serde(skip_serializing)]
    pub dry_run: bool,
    #[serde(skip_serializing)]
    pub gui: bool,
}
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscardOptions {
    #[serde(skip_serializing)]
    pub staged_only: bool,
    #[serde(skip_serializing)]
    pub unstaged_only: bool,
    #[serde(skip_serializing)]
    pub dry_run: bool,
    #[serde(skip_serializing)]
    pub force: bool,
    #[serde(skip_serializing)]
    pub gui: bool,
}
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupOptions {
    #[serde(skip_serializing)]
    pub merged_only: bool,
    #[serde(skip_serializing)]
    pub include_remote: bool,
    #[serde(skip_serializing)]
    pub dry_run: bool,
    #[serde(skip_serializing)]
    pub force: bool,
    #[serde(skip_serializing)]
    pub gui: bool,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CliRequest {
    Open {
        path: String,
    },
    Clone {
        url: String,
        into: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        branch: Option<String>,
    },
    Commit {
        path: String,
        #[serde(skip_serializing)]
        options: CommitOptions,
    },
    Yolo {
        path: String,
        #[serde(skip_serializing)]
        options: YoloOptions,
    },
    Discard {
        path: String,
        #[serde(skip_serializing)]
        options: DiscardOptions,
    },
    Cleanup {
        path: String,
        #[serde(skip_serializing)]
        options: CleanupOptions,
    },
    WorktreeList {
        path: String,
    },
    WorktreeAdd {
        path: String,
        branch: String,
    },
    WorktreeRemove {
        path: String,
        name: String,
        force: bool,
    },
    WorktreePrune {
        path: String,
    },
    WorktreeEnter {
        path: String,
        target: String,
        print: bool,
    },
}

pub fn parse_args(args: &[String], cwd: Option<&str>) -> Option<CliRequest> {
    let rest: Vec<&str> = args.iter().skip(1).map(String::as_str).collect();
    if rest.is_empty() {
        return None;
    }
    match rest[0] {
        "-h" | "--help" | "help" => None,
        "--open" => rest.get(1).map(|path| CliRequest::Open {
            path: resolve_path(path, cwd),
        }),
        "--clone" => parse_clone_flags(&rest[1..], cwd),
        "open" => {
            if rest.get(1).is_some_and(|a| *a == "-h" || *a == "--help") {
                return None;
            }
            Some(CliRequest::Open {
                path: resolve_path(rest.get(1).copied().unwrap_or("."), cwd),
            })
        }
        "clone" => parse_clone_flags(&rest[1..], cwd),
        "_wizard" => parse_wizard_inner(&rest[1..], cwd),
        "commit" => parse_commit_flags(&rest[1..], cwd),
        "yolo" => parse_yolo_flags(&rest[1..], cwd),
        "discard" => parse_discard_flags(&rest[1..], cwd),
        "cleanup" => parse_cleanup_wizard(&rest[1..], cwd),
        "worktree" => parse_worktree_flags(&rest[1..], cwd),
        flag if flag.starts_with('-') => None,
        path => Some(CliRequest::Open {
            path: resolve_path(path, cwd),
        }),
    }
}

fn parse_clone_flags(args: &[&str], cwd: Option<&str>) -> Option<CliRequest> {
    let mut url = None;
    let mut branch = None;
    let mut into = None;
    let mut i = 0;
    while i < args.len() {
        match args[i] {
            "-h" | "--help" => return None,
            "-b" | "--branch" => {
                branch = args.get(i + 1).map(|s| (*s).to_string());
                i += 2;
            }
            "--into" => {
                into = args.get(i + 1).map(|s| (*s).to_string());
                i += 2;
            }
            flag if flag.starts_with('-') => i += 1,
            value => {
                url = Some((*value).to_string());
                i += 1;
            }
        }
    }
    let url = resolve_clone_url(&url?);
    let into = resolve_path(into.as_deref().unwrap_or("."), cwd);
    Some(CliRequest::Clone { url, into, branch })
}

fn is_help_flag(arg: &str) -> bool {
    arg == "-h" || arg == "--help"
}

fn visible_positionals<'a>(args: &'a [&'a str]) -> Vec<&'a str> {
    args.iter()
        .copied()
        .filter(|a| *a != "--gui" && !a.starts_with('-'))
        .collect()
}

fn parse_wizard_path(args: &[&str], cwd: Option<&str>) -> String {
    let target = visible_positionals(args).first().copied().unwrap_or(".");
    resolve_path(target, cwd)
}

fn parse_commit_flags(args: &[&str], cwd: Option<&str>) -> Option<CliRequest> {
    let mut options = CommitOptions::default();
    let mut path: Option<&str> = None;
    let mut index = 0;
    while index < args.len() {
        match args[index] {
            "-h" | "--help" => return None,
            "--gui" => {
                options.gui = true;
                index += 1;
            }
            "--prefix" => {
                let value = args.get(index + 1)?;
                options.prefix = Some((*value).to_string());
                index += 2;
            }
            "--no-prefix" => {
                options.no_prefix = true;
                index += 1;
            }
            "--dry-run" => {
                options.dry_run = true;
                index += 1;
            }
            flag if flag.starts_with('-') => return None,
            value => {
                if path.is_some() {
                    return None;
                }
                path = Some(value);
                index += 1;
            }
        }
    }
    if options.prefix.is_some() && options.no_prefix {
        return None;
    }
    Some(CliRequest::Commit {
        path: resolve_path(path.unwrap_or("."), cwd),
        options,
    })
}

fn parse_yolo_flags(args: &[&str], cwd: Option<&str>) -> Option<CliRequest> {
    let mut options = YoloOptions::default();
    let mut path: Option<&str> = None;
    for arg in args {
        match *arg {
            "-h" | "--help" => return None,
            "--gui" => options.gui = true,
            "--force" => options.force = true,
            "--dry-run" => options.dry_run = true,
            flag if flag.starts_with('-') => return None,
            value => {
                if path.is_some() {
                    return None;
                }
                path = Some(value);
            }
        }
    }
    Some(CliRequest::Yolo {
        path: resolve_path(path.unwrap_or("."), cwd),
        options,
    })
}

fn parse_discard_flags(args: &[&str], cwd: Option<&str>) -> Option<CliRequest> {
    let mut options = DiscardOptions::default();
    let mut path: Option<&str> = None;
    for arg in args {
        match *arg {
            "-h" | "--help" => return None,
            "--gui" => options.gui = true,
            "--staged-only" => options.staged_only = true,
            "--unstaged-only" => options.unstaged_only = true,
            "--dry-run" => options.dry_run = true,
            "--force" => options.force = true,
            flag if flag.starts_with('-') => return None,
            value => {
                if path.is_some() {
                    return None;
                }
                path = Some(value);
            }
        }
    }
    if options.staged_only && options.unstaged_only {
        return None;
    }
    Some(CliRequest::Discard {
        path: resolve_path(path.unwrap_or("."), cwd),
        options,
    })
}

fn parse_cleanup_wizard(args: &[&str], cwd: Option<&str>) -> Option<CliRequest> {
    let mut options = CleanupOptions::default();
    let mut path: Option<&str> = None;
    for arg in args {
        match *arg {
            "-h" | "--help" => return None,
            "--gui" => options.gui = true,
            "--merged-only" => options.merged_only = true,
            "--include-remote" => options.include_remote = true,
            "--dry-run" => options.dry_run = true,
            "--force" => options.force = true,
            flag if flag.starts_with('-') => return None,
            value => {
                if path.is_some() {
                    return None;
                }
                path = Some(value);
            }
        }
    }
    Some(CliRequest::Cleanup {
        path: resolve_path(path.unwrap_or("."), cwd),
        options,
    })
}

fn parse_wizard_inner(args: &[&str], cwd: Option<&str>) -> Option<CliRequest> {
    match args.first().copied()? {
        "-h" | "--help" => None,
        "commit" => parse_commit_flags(&args[1..], cwd),
        "yolo" => parse_yolo_flags(&args[1..], cwd),
        "discard" => parse_discard_flags(&args[1..], cwd),
        "cleanup" => parse_cleanup_wizard(&args[1..], cwd),
        "worktree" => parse_worktree_flags(&args[1..], cwd),
        _ => None,
    }
}

fn parse_worktree_flags(args: &[&str], cwd: Option<&str>) -> Option<CliRequest> {
    if args.iter().any(|a| is_help_flag(a)) {
        return None;
    }
    let (sub, tail) = (args.first().copied()?, &args[1..]);
    match sub {
        "list" => Some(CliRequest::WorktreeList {
            path: parse_wizard_path(tail, cwd),
        }),
        "add" => {
            let positionals = visible_positionals(tail);
            Some(CliRequest::WorktreeAdd {
                path: resolve_path(positionals.get(1).copied().unwrap_or("."), cwd),
                branch: (*positionals.first()?).to_string(),
            })
        }
        "remove" => {
            let positionals = visible_positionals(tail);
            Some(CliRequest::WorktreeRemove {
                path: resolve_path(positionals.get(1).copied().unwrap_or("."), cwd),
                name: (*positionals.first()?).to_string(),
                force: tail.contains(&"--force"),
            })
        }
        "prune" => Some(CliRequest::WorktreePrune {
            path: parse_wizard_path(tail, cwd),
        }),
        "enter" => {
            let positionals = visible_positionals(tail);
            Some(CliRequest::WorktreeEnter {
                path: resolve_path(positionals.get(1).copied().unwrap_or("."), cwd),
                target: (*positionals.first()?).to_string(),
                print: tail.contains(&"--print"),
            })
        }
        _ => None,
    }
}

pub fn wizard_verb_and_path(request: &CliRequest) -> Option<(&'static str, String)> {
    match request {
        CliRequest::Commit { path, .. } => Some(("commit", path.clone())),
        CliRequest::Yolo { path, .. } => Some(("yolo", path.clone())),
        CliRequest::Discard { path, .. } => Some(("discard", path.clone())),
        CliRequest::Cleanup { path, .. } => Some(("cleanup", path.clone())),
        CliRequest::WorktreeList { path } => Some(("worktree-list", path.clone())),
        CliRequest::WorktreeAdd { path, .. } => Some(("worktree-add", path.clone())),
        CliRequest::WorktreeRemove { path, .. } => Some(("worktree-remove", path.clone())),
        CliRequest::WorktreePrune { path } => Some(("worktree-prune", path.clone())),
        CliRequest::WorktreeEnter { path, .. } => Some(("worktree-enter", path.clone())),
        CliRequest::Open { .. } | CliRequest::Clone { .. } => None,
    }
}

pub fn is_wizard(request: &CliRequest) -> bool {
    wizard_verb_and_path(request).is_some()
}

pub fn run_wizard(verb: &str, path: &str) -> i32 {
    if verb == "commit" {
        return crate::wizard::run_commit(path, &CommitOptions::default());
    }
    if verb == "yolo" {
        return crate::wizard::run_yolo(path, &YoloOptions::default());
    }
    if verb == "discard" {
        return crate::wizard::run_discard(path, &DiscardOptions::default());
    }
    if verb == "cleanup" {
        return crate::wizard::run_cleanup(path, &CleanupOptions::default());
    }
    eprintln!("gitmoire: '{verb}' wizard is not yet implemented (phase 0 stub): {path}");
    1
}

pub fn run_wizard_request(request: &CliRequest) -> i32 {
    match request {
        CliRequest::Commit { path, options } => crate::wizard::run_commit(path, options),
        CliRequest::Yolo { path, options } => crate::wizard::run_yolo(path, options),
        CliRequest::Discard { path, options } => crate::wizard::run_discard(path, options),
        CliRequest::Cleanup { path, options } => crate::wizard::run_cleanup(path, options),
        other => match wizard_verb_and_path(other) {
            Some((verb, path)) => run_wizard(verb, &path),
            None => {
                eprintln!("gitmoire: not a wizard request");
                2
            }
        },
    }
}

pub fn is_wizard_invocation(argv: &[String]) -> bool {
    matches!(
        argv.get(1).map(String::as_str),
        Some("commit" | "yolo" | "discard" | "cleanup" | "worktree" | "_wizard")
    )
}

pub fn dispatch_headless(argv: &[String]) -> Option<i32> {
    if argv.get(1).map(String::as_str) == Some("_agent") {
        return Some(crate::orchestra::run_cli(&argv[2..]));
    }
    match parse_args(argv, None) {
        Some(CliRequest::Commit { path, options }) if options.gui => {
            queue(CliRequest::Open { path });
            None
        }
        Some(CliRequest::Yolo { path, options }) if options.gui => {
            queue(CliRequest::Open { path });
            None
        }
        Some(CliRequest::Discard { path, options }) if options.gui => {
            queue(CliRequest::Open { path });
            None
        }
        Some(CliRequest::Cleanup { path, options }) if options.gui => {
            queue(CliRequest::Open { path });
            None
        }
        Some(request) => {
            if is_wizard(&request) {
                Some(run_wizard_request(&request))
            } else {
                None
            }
        }
        None => {
            if !is_wizard_invocation(argv) {
                return None;
            }
            if argv.iter().skip(1).any(|arg| is_help_flag(arg)) {
                println!("{HELP}");
                Some(0)
            } else {
                eprintln!("gitmoire: invalid wizard invocation\n{HELP}");
                Some(2)
            }
        }
    }
}

pub fn resolve_clone_url(input: &str) -> String {
    let trimmed = input.trim();
    if trimmed.contains("://") || trimmed.starts_with("git@") {
        return trimmed.to_string();
    }
    let parts: Vec<&str> = trimmed.split('/').filter(|p| !p.is_empty()).collect();
    if parts.len() == 2 && !trimmed.starts_with('.') {
        return format!("https://github.com/{}/{}.git", parts[0], parts[1]);
    }
    trimmed.to_string()
}

pub fn resolve_path(path: &str, cwd: Option<&str>) -> String {
    if path == "." {
        return cwd
            .map(str::to_string)
            .or_else(|| {
                std::env::current_dir()
                    .ok()
                    .map(|d| d.to_string_lossy().into_owned())
            })
            .unwrap_or_else(|| path.to_string());
    }
    let p = Path::new(path);
    if p.is_absolute() {
        return path.to_string();
    }
    match cwd {
        Some(c) => Path::new(c).join(p).to_string_lossy().into_owned(),
        None => std::env::current_dir()
            .map(|d| d.join(p).to_string_lossy().into_owned())
            .unwrap_or_else(|_| path.to_string()),
    }
}

pub fn queue(request: CliRequest) {
    *PENDING.lock().expect("cli pending") = Some(request);
}

pub fn take_pending() -> Option<CliRequest> {
    PENDING.lock().expect("cli pending").take()
}

pub fn request(app: &AppHandle, request: CliRequest) {
    queue(request.clone());
    let _ = app.emit(EVENT, &request);
    focus_main(app);
}

#[cfg(target_os = "macos")]
pub fn request_open(app: &AppHandle, path: String) {
    request(app, CliRequest::Open { path });
}

pub fn focus_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn status() -> Option<CliToolStatus> {
    find_shim().map(|path| status_of(&path))
}

pub fn install() -> AppResult<CliToolStatus> {
    let body = shim_body()?;
    let mut last_err = None;
    for dir in dest_dirs() {
        if let Err(error) = std::fs::create_dir_all(&dir) {
            last_err = Some(error);
            continue;
        }
        let dest = dir.join(shim_name());
        match write_shim(&dest, &body) {
            Ok(()) => {
                let _ = write_alias(&dest, &body);
                #[cfg(windows)]
                let _ = user_path::add(&dir);
                return Ok(status_of(&dest));
            }
            Err(error) => last_err = Some(error),
        }
    }
    Err(last_err.map(AppError::from).unwrap_or_else(|| {
        AppError::other("could not find a writable directory for the command line tool")
    }))
}

pub fn uninstall() -> AppResult<()> {
    if let Some(path) = find_shim() {
        let alias = alias_path_of(&path);
        if is_our_shim(&alias) {
            std::fs::remove_file(&alias)?;
        }
        std::fs::remove_file(&path)?;
        #[cfg(windows)]
        if let Some(dir) = path.parent() {
            let _ = user_path::remove(dir);
        }
    }
    Ok(())
}

#[cfg(windows)]
mod user_path {
    use std::path::Path;

    fn run(script: String) -> std::io::Result<()> {
        crate::proc::hidden("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .map(|_| ())
    }

    fn literal(dir: &Path) -> String {
        dir.to_string_lossy().replace('\'', "''")
    }

    pub fn add(dir: &Path) -> std::io::Result<()> {
        run(format!(
            "$dir = '{}'; $p = [Environment]::GetEnvironmentVariable('Path', 'User'); if (-not (($p -split ';') -contains $dir)) {{ [Environment]::SetEnvironmentVariable('Path', ((@($p, $dir) | Where-Object {{ $_ }}) -join ';'), 'User') }}",
            literal(dir)
        ))
    }

    pub fn remove(dir: &Path) -> std::io::Result<()> {
        run(format!(
            "$dir = '{}'; $p = [Environment]::GetEnvironmentVariable('Path', 'User'); $kept = ($p -split ';') | Where-Object {{ $_ -and $_ -ne $dir }}; [Environment]::SetEnvironmentVariable('Path', ($kept -join ';'), 'User')",
            literal(dir)
        ))
    }
}

pub fn on_second_instance(app: &AppHandle, argv: Vec<String>, cwd: String) {
    if let Some(request) = parse_args(&argv, Some(&cwd)) {
        let request = match request {
            CliRequest::Commit { path, options } if options.gui => CliRequest::Open { path },
            CliRequest::Yolo { path, options } if options.gui => CliRequest::Open { path },
            CliRequest::Discard { path, options } if options.gui => CliRequest::Open { path },
            CliRequest::Cleanup { path, options } if options.gui => CliRequest::Open { path },
            other => other,
        };
        if is_wizard(&request) {
            focus_main(app);
        } else {
            self::request(app, request);
        }
    } else {
        focus_main(app);
    }
}

fn write_shim(dest: &Path, body: &str) -> std::io::Result<()> {
    std::fs::write(dest, body)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = std::fs::metadata(dest)?.permissions();
        perms.set_mode(0o755);
        std::fs::set_permissions(dest, perms)?;
    }
    Ok(())
}

fn status_of(path: &Path) -> CliToolStatus {
    let alias = alias_path_of(path);
    CliToolStatus {
        path: path.to_string_lossy().into_owned(),
        alias_path: is_our_shim(&alias).then(|| alias.to_string_lossy().into_owned()),
    }
}

fn alias_path_of(shim: &Path) -> PathBuf {
    shim.with_file_name(alias_name())
}

fn write_alias(shim: &Path, body: &str) -> std::io::Result<()> {
    let alias = alias_path_of(shim);
    if alias.symlink_metadata().is_ok() {
        std::fs::remove_file(&alias)?;
    }
    #[cfg(unix)]
    {
        let _ = body;
        std::os::unix::fs::symlink(shim_name(), &alias)
    }
    #[cfg(not(unix))]
    {
        write_shim(&alias, body)
    }
}

fn shim_name() -> &'static str {
    if cfg!(windows) {
        "gitmoire.cmd"
    } else {
        "gitmoire"
    }
}

fn alias_name() -> &'static str {
    if cfg!(windows) {
        "gitmo.cmd"
    } else {
        "gitmo"
    }
}

fn dest_dirs() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    #[cfg(unix)]
    {
        candidates.push(PathBuf::from("/usr/local/bin"));
        if let Some(home) = home_dir() {
            candidates.push(home.join(".local").join("bin"));
        }
    }
    #[cfg(windows)]
    {
        if let Some(base) = std::env::var_os("LOCALAPPDATA") {
            candidates.push(PathBuf::from(base).join("gitmoire").join("bin"));
        }
    }
    candidates
}

fn find_shim() -> Option<PathBuf> {
    let mut seen = std::collections::HashSet::new();
    let extra = std::env::var_os("PATH")
        .map(|path| std::env::split_paths(&path).collect::<Vec<_>>())
        .unwrap_or_default();
    for dir in dest_dirs().into_iter().chain(extra) {
        if !seen.insert(dir.clone()) {
            continue;
        }
        let dest = dir.join(shim_name());
        if is_our_shim(&dest) {
            return Some(dest);
        }
    }
    None
}

fn is_our_shim(path: &Path) -> bool {
    std::fs::read_to_string(path)
        .map(|text| text.contains(SHIM_MARK))
        .unwrap_or(false)
}

enum LaunchTarget {
    #[cfg(target_os = "macos")]
    MacApp(PathBuf),
    Binary(PathBuf),
}

fn launch_target() -> AppResult<LaunchTarget> {
    if let Ok(appimage) = std::env::var("APPIMAGE") {
        if !appimage.is_empty() {
            return Ok(LaunchTarget::Binary(PathBuf::from(appimage)));
        }
    }
    let exe = std::env::current_exe()?;
    #[cfg(target_os = "macos")]
    {
        if let Some(bundle) = exe
            .ancestors()
            .find(|p| p.extension().is_some_and(|ext| ext == "app"))
        {
            return Ok(LaunchTarget::MacApp(bundle.to_path_buf()));
        }
    }
    Ok(LaunchTarget::Binary(exe))
}

fn shim_body() -> AppResult<String> {
    let target = launch_target()?;
    Ok(match target {
        #[cfg(target_os = "macos")]
        LaunchTarget::MacApp(app) => unix_shim(&app, "app"),
        LaunchTarget::Binary(exe) => {
            if cfg!(windows) {
                windows_shim(&exe)
            } else {
                unix_shim(&exe, "exe")
            }
        }
    })
}

fn sh_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

fn unix_shim(app: &Path, kind: &str) -> String {
    include_str!("../cli/gitmoire.sh")
        .replace("@APP@", &sh_quote(&app.to_string_lossy()))
        .replace("@KIND@", kind)
        .replace("@HELP@", HELP.trim_end())
}

fn windows_shim(exe: &Path) -> String {
    include_str!("../cli/gitmoire.cmd").replace("@APP@", &exe.to_string_lossy().replace('"', ""))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(parts: &[&str]) -> Vec<String> {
        std::iter::once("gitmoire".to_string())
            .chain(parts.iter().map(|s| (*s).to_string()))
            .collect()
    }

    #[test]
    fn parse_open_forms() {
        assert_eq!(
            parse_args(&args(&["--open", "/tmp/repo"]), Some("/cwd")),
            Some(CliRequest::Open {
                path: "/tmp/repo".into()
            })
        );
        assert_eq!(
            parse_args(&args(&["open", "/tmp/repo"]), Some("/cwd")),
            Some(CliRequest::Open {
                path: "/tmp/repo".into()
            })
        );
        assert_eq!(
            parse_args(&args(&["/tmp/repo"]), Some("/cwd")),
            Some(CliRequest::Open {
                path: "/tmp/repo".into()
            })
        );
        assert_eq!(
            parse_args(&args(&["open"]), Some("/cwd")),
            Some(CliRequest::Open {
                path: "/cwd".into()
            })
        );
        assert_eq!(parse_args(&args(&[]), Some("/cwd")), None);
        assert_eq!(parse_args(&args(&["--help"]), None), None);
        assert_eq!(parse_args(&args(&["help"]), None), None);
    }

    #[test]
    fn parse_clone_url_slug_and_branch() {
        assert_eq!(
            parse_args(&args(&["clone", "torvalds/linux"]), Some("/src")),
            Some(CliRequest::Clone {
                url: "https://github.com/torvalds/linux.git".into(),
                into: "/src".into(),
                branch: None,
            })
        );
        assert_eq!(
            parse_args(
                &args(&["clone", "-b", "dev", "https://gitlab.com/acme/app.git"]),
                Some("/src")
            ),
            Some(CliRequest::Clone {
                url: "https://gitlab.com/acme/app.git".into(),
                into: "/src".into(),
                branch: Some("dev".into()),
            })
        );
        assert_eq!(
            parse_args(
                &args(&[
                    "--clone",
                    "git@github.com:acme/app.git",
                    "--into",
                    "/src",
                    "--branch",
                    "main"
                ]),
                Some("/cwd")
            ),
            Some(CliRequest::Clone {
                url: "git@github.com:acme/app.git".into(),
                into: "/src".into(),
                branch: Some("main".into()),
            })
        );
        assert_eq!(parse_args(&args(&["clone"]), Some("/src")), None);
    }

    #[test]
    fn parse_wizard_verbs_default_to_cwd() {
        assert_eq!(
            parse_args(&args(&["commit"]), Some("/cwd")),
            Some(CliRequest::Commit {
                path: "/cwd".into(),
                options: CommitOptions::default(),
            })
        );
        assert_eq!(
            parse_args(&args(&["yolo"]), Some("/cwd")),
            Some(CliRequest::Yolo {
                path: "/cwd".into(),
                options: YoloOptions::default(),
            })
        );
        assert_eq!(
            parse_args(&args(&["discard"]), Some("/cwd")),
            Some(CliRequest::Discard {
                path: "/cwd".into(),
                options: DiscardOptions::default(),
            })
        );
        assert_eq!(
            parse_args(&args(&["cleanup"]), Some("/cwd")),
            Some(CliRequest::Cleanup {
                path: "/cwd".into(),
                options: CleanupOptions::default(),
            })
        );
    }

    #[test]
    fn parse_wizard_verbs_take_optional_path_and_skip_gui_flag() {
        assert_eq!(
            parse_args(&args(&["commit", "/tmp/repo"]), Some("/cwd")),
            Some(CliRequest::Commit {
                path: "/tmp/repo".into(),
                options: CommitOptions::default(),
            })
        );
        assert_eq!(
            parse_args(&args(&["yolo", "/tmp/repo"]), Some("/cwd")),
            Some(CliRequest::Yolo {
                path: "/tmp/repo".into(),
                options: YoloOptions::default(),
            })
        );
        assert_eq!(
            parse_args(&args(&["discard", "/tmp/repo"]), Some("/cwd")),
            Some(CliRequest::Discard {
                path: "/tmp/repo".into(),
                options: DiscardOptions::default(),
            })
        );
        assert_eq!(
            parse_args(&args(&["cleanup", "/tmp/repo"]), Some("/cwd")),
            Some(CliRequest::Cleanup {
                path: "/tmp/repo".into(),
                options: CleanupOptions::default(),
            })
        );
        assert_eq!(
            parse_args(&args(&["commit", "--gui", "/tmp/repo"]), Some("/cwd")),
            Some(CliRequest::Commit {
                path: "/tmp/repo".into(),
                options: CommitOptions {
                    gui: true,
                    ..CommitOptions::default()
                },
            })
        );
        assert_eq!(
            parse_args(&args(&["commit", "--gui"]), Some("/cwd")),
            Some(CliRequest::Commit {
                path: "/cwd".into(),
                options: CommitOptions {
                    gui: true,
                    ..CommitOptions::default()
                },
            })
        );
    }

    #[test]
    fn parse_hidden_wizard_prefix_matches_bare_verbs() {
        assert_eq!(
            parse_args(&args(&["_wizard", "commit", "/tmp/repo"]), Some("/cwd")),
            Some(CliRequest::Commit {
                path: "/tmp/repo".into(),
                options: CommitOptions::default(),
            })
        );
        assert_eq!(
            parse_args(&args(&["_wizard", "yolo"]), Some("/cwd")),
            Some(CliRequest::Yolo {
                path: "/cwd".into(),
                options: YoloOptions::default(),
            })
        );
        assert_eq!(
            parse_args(&args(&["_wizard", "discard", "/tmp/repo"]), Some("/cwd")),
            Some(CliRequest::Discard {
                path: "/tmp/repo".into(),
                options: DiscardOptions::default(),
            })
        );
        assert_eq!(
            parse_args(&args(&["_wizard", "cleanup"]), Some("/cwd")),
            Some(CliRequest::Cleanup {
                path: "/cwd".into(),
                options: CleanupOptions::default(),
            })
        );
        assert_eq!(
            parse_args(&args(&["_wizard", "worktree", "list"]), Some("/cwd")),
            Some(CliRequest::WorktreeList {
                path: "/cwd".into()
            })
        );
        assert_eq!(parse_args(&args(&["_wizard", "bogus"]), Some("/cwd")), None);
        assert_eq!(parse_args(&args(&["_wizard"]), Some("/cwd")), None);
    }

    #[test]
    fn parse_worktree_subcommands() {
        assert_eq!(
            parse_args(&args(&["worktree", "list"]), Some("/cwd")),
            Some(CliRequest::WorktreeList {
                path: "/cwd".into()
            })
        );
        assert_eq!(
            parse_args(&args(&["worktree", "list", "/tmp/repo"]), Some("/cwd")),
            Some(CliRequest::WorktreeList {
                path: "/tmp/repo".into()
            })
        );
        assert_eq!(
            parse_args(&args(&["worktree", "add", "feature"]), Some("/cwd")),
            Some(CliRequest::WorktreeAdd {
                path: "/cwd".into(),
                branch: "feature".into(),
            })
        );
        assert_eq!(
            parse_args(
                &args(&["worktree", "add", "feature", "/tmp/repo"]),
                Some("/cwd")
            ),
            Some(CliRequest::WorktreeAdd {
                path: "/tmp/repo".into(),
                branch: "feature".into(),
            })
        );
        assert_eq!(
            parse_args(&args(&["worktree", "remove", "feature"]), Some("/cwd")),
            Some(CliRequest::WorktreeRemove {
                path: "/cwd".into(),
                name: "feature".into(),
                force: false,
            })
        );
        assert_eq!(
            parse_args(
                &args(&["worktree", "remove", "feature", "--force"]),
                Some("/cwd")
            ),
            Some(CliRequest::WorktreeRemove {
                path: "/cwd".into(),
                name: "feature".into(),
                force: true,
            })
        );
        assert_eq!(
            parse_args(&args(&["worktree", "prune"]), Some("/cwd")),
            Some(CliRequest::WorktreePrune {
                path: "/cwd".into()
            })
        );
        assert_eq!(
            parse_args(&args(&["worktree", "enter", "feature"]), Some("/cwd")),
            Some(CliRequest::WorktreeEnter {
                path: "/cwd".into(),
                target: "feature".into(),
                print: false,
            })
        );
        assert_eq!(
            parse_args(
                &args(&["worktree", "enter", "feature", "--print"]),
                Some("/cwd")
            ),
            Some(CliRequest::WorktreeEnter {
                path: "/cwd".into(),
                target: "feature".into(),
                print: true,
            })
        );
        assert_eq!(
            parse_args(&args(&["worktree", "bogus"]), Some("/cwd")),
            None
        );
        assert_eq!(parse_args(&args(&["worktree", "add"]), Some("/cwd")), None);
        assert_eq!(
            parse_args(&args(&["worktree", "remove"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["worktree", "enter"]), Some("/cwd")),
            None
        );
        assert_eq!(parse_args(&args(&["worktree"]), Some("/cwd")), None);
    }

    #[test]
    fn wizard_help_returns_none() {
        for verb in ["commit", "yolo", "discard", "cleanup"] {
            assert_eq!(parse_args(&args(&[verb, "--help"]), Some("/cwd")), None);
            assert_eq!(parse_args(&args(&[verb, "-h"]), Some("/cwd")), None);
            assert_eq!(
                parse_args(&args(&["_wizard", verb, "--help"]), Some("/cwd")),
                None
            );
        }
        assert_eq!(
            parse_args(&args(&["worktree", "--help"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["worktree", "list", "--help"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["worktree", "add", "x", "--help"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["_wizard", "--help"]), Some("/cwd")),
            None
        );
    }

    #[test]
    fn unknown_options_and_subverbs_resolve_to_none_while_paths_still_open() {
        assert_eq!(parse_args(&args(&["--bogus"]), Some("/cwd")), None);
        assert_eq!(
            parse_args(&args(&["worktree", "bogus"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["clone", "bogus", "--unknown", "x"]), Some("/cwd")),
            Some(CliRequest::Clone {
                url: "x".into(),
                into: "/cwd".into(),
                branch: None,
            })
        );
        assert_eq!(
            parse_args(&args(&["some-dir"]), Some("/cwd")),
            Some(CliRequest::Open {
                path: Path::new("/cwd")
                    .join("some-dir")
                    .to_string_lossy()
                    .into_owned(),
            })
        );
    }

    #[test]
    fn wizard_verb_and_path_round_trips() {
        assert_eq!(
            wizard_verb_and_path(&CliRequest::Commit {
                path: "/r".into(),
                options: CommitOptions::default(),
            }),
            Some(("commit", "/r".to_string()))
        );
        assert_eq!(
            wizard_verb_and_path(&CliRequest::Yolo {
                path: "/r".into(),
                options: YoloOptions::default(),
            }),
            Some(("yolo", "/r".to_string()))
        );
        assert_eq!(
            wizard_verb_and_path(&CliRequest::Discard {
                path: "/r".into(),
                options: DiscardOptions::default(),
            }),
            Some(("discard", "/r".to_string()))
        );
        assert_eq!(
            wizard_verb_and_path(&CliRequest::Cleanup {
                path: "/r".into(),
                options: CleanupOptions::default(),
            }),
            Some(("cleanup", "/r".to_string()))
        );
        assert_eq!(
            wizard_verb_and_path(&CliRequest::WorktreeList { path: "/r".into() }),
            Some(("worktree-list", "/r".to_string()))
        );
        assert_eq!(
            wizard_verb_and_path(&CliRequest::WorktreePrune { path: "/r".into() }),
            Some(("worktree-prune", "/r".to_string()))
        );
        assert_eq!(
            wizard_verb_and_path(&CliRequest::Open { path: "/r".into() }),
            None
        );
        assert_eq!(
            wizard_verb_and_path(&CliRequest::Clone {
                url: "u".into(),
                into: "i".into(),
                branch: None,
            }),
            None
        );
    }

    #[test]
    fn only_wizards_dispatch_headless() {
        for request in [
            CliRequest::Commit {
                path: "/x".into(),
                options: CommitOptions::default(),
            },
            CliRequest::Yolo {
                path: "/x".into(),
                options: YoloOptions::default(),
            },
            CliRequest::Discard {
                path: "/x".into(),
                options: DiscardOptions::default(),
            },
            CliRequest::Cleanup {
                path: "/x".into(),
                options: CleanupOptions::default(),
            },
            CliRequest::WorktreeList { path: "/x".into() },
            CliRequest::WorktreeAdd {
                path: "/x".into(),
                branch: "b".into(),
            },
            CliRequest::WorktreeRemove {
                path: "/x".into(),
                name: "b".into(),
                force: false,
            },
            CliRequest::WorktreePrune { path: "/x".into() },
            CliRequest::WorktreeEnter {
                path: "/x".into(),
                target: "b".into(),
                print: false,
            },
        ] {
            assert!(is_wizard(&request));
        }
        assert!(!is_wizard(&CliRequest::Open { path: "/x".into() }));
        assert!(!is_wizard(&CliRequest::Clone {
            url: "u".into(),
            into: "i".into(),
            branch: None,
        }));
    }

    #[test]
    fn commit_flag_parsing() {
        assert_eq!(
            parse_args(&args(&["commit", "--prefix", "✨ feat"]), Some("/cwd")),
            Some(CliRequest::Commit {
                path: "/cwd".into(),
                options: CommitOptions {
                    prefix: Some("✨ feat".into()),
                    ..CommitOptions::default()
                },
            })
        );
        assert_eq!(
            parse_args(
                &args(&["commit", "--no-prefix", "--dry-run", "/tmp/repo"]),
                Some("/cwd")
            ),
            Some(CliRequest::Commit {
                path: "/tmp/repo".into(),
                options: CommitOptions {
                    no_prefix: true,
                    dry_run: true,
                    ..CommitOptions::default()
                },
            })
        );
        assert_eq!(
            parse_args(&args(&["_wizard", "commit", "--dry-run"]), Some("/cwd")),
            Some(CliRequest::Commit {
                path: "/cwd".into(),
                options: CommitOptions {
                    dry_run: true,
                    ..CommitOptions::default()
                },
            })
        );
    }

    #[test]
    fn commit_flag_parsing_is_strict() {
        assert_eq!(
            parse_args(&args(&["commit", "--bogus"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["commit", "--prefix"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(
                &args(&["commit", "--prefix", "a", "--no-prefix"]),
                Some("/cwd")
            ),
            None
        );
        assert_eq!(
            parse_args(&args(&["commit", "/a", "/b"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["commit", "--force"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["discard", "--prefix", "x"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["discard", "--no-prefix"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["discard", "--bogus"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(
                &args(&["discard", "--staged-only", "--unstaged-only"]),
                Some("/cwd")
            ),
            None
        );
        assert_eq!(
            parse_args(&args(&["discard", "/a", "/b"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["cleanup", "--prefix", "x"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["cleanup", "--no-prefix"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["cleanup", "--staged-only"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["cleanup", "--unstaged-only"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["cleanup", "--bogus"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["cleanup", "/a", "/b"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["_wizard", "cleanup", "--bogus"]), Some("/cwd")),
            None
        );
        assert_eq!(parse_args(&args(&["yolo", "--bogus"]), Some("/cwd")), None);
        assert_eq!(
            parse_args(&args(&["yolo", "--prefix", "x"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["yolo", "--no-prefix"]), Some("/cwd")),
            None
        );
        assert_eq!(parse_args(&args(&["yolo", "/a", "/b"]), Some("/cwd")), None);
        assert_eq!(
            parse_args(&args(&["_wizard", "commit", "--bogus"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["_wizard", "yolo", "--bogus"]), Some("/cwd")),
            None
        );
    }

    #[test]
    fn yolo_flag_parsing() {
        assert_eq!(
            parse_args(&args(&["yolo", "--force"]), Some("/cwd")),
            Some(CliRequest::Yolo {
                path: "/cwd".into(),
                options: YoloOptions {
                    force: true,
                    ..YoloOptions::default()
                },
            })
        );
        assert_eq!(
            parse_args(&args(&["yolo", "--dry-run", "/tmp/repo"]), Some("/cwd")),
            Some(CliRequest::Yolo {
                path: "/tmp/repo".into(),
                options: YoloOptions {
                    dry_run: true,
                    ..YoloOptions::default()
                },
            })
        );
        assert_eq!(
            parse_args(
                &args(&["yolo", "--force", "--dry-run", "--gui"]),
                Some("/cwd")
            ),
            Some(CliRequest::Yolo {
                path: "/cwd".into(),
                options: YoloOptions {
                    force: true,
                    dry_run: true,
                    gui: true,
                },
            })
        );
        assert_eq!(
            parse_args(&args(&["_wizard", "yolo", "--dry-run"]), Some("/cwd")),
            Some(CliRequest::Yolo {
                path: "/cwd".into(),
                options: YoloOptions {
                    dry_run: true,
                    ..YoloOptions::default()
                },
            })
        );
        assert_eq!(
            parse_args(
                &args(&["_wizard", "yolo", "--force", "/tmp/repo"]),
                Some("/cwd")
            ),
            Some(CliRequest::Yolo {
                path: "/tmp/repo".into(),
                options: YoloOptions {
                    force: true,
                    ..YoloOptions::default()
                },
            })
        );
    }

    #[test]
    fn discard_flag_parsing() {
        assert_eq!(
            parse_args(&args(&["discard", "--staged-only"]), Some("/cwd")),
            Some(CliRequest::Discard {
                path: "/cwd".into(),
                options: DiscardOptions {
                    staged_only: true,
                    ..DiscardOptions::default()
                },
            })
        );
        assert_eq!(
            parse_args(
                &args(&["discard", "--unstaged-only", "/tmp/repo"]),
                Some("/cwd")
            ),
            Some(CliRequest::Discard {
                path: "/tmp/repo".into(),
                options: DiscardOptions {
                    unstaged_only: true,
                    ..DiscardOptions::default()
                },
            })
        );
        assert_eq!(
            parse_args(&args(&["discard", "--dry-run"]), Some("/cwd")),
            Some(CliRequest::Discard {
                path: "/cwd".into(),
                options: DiscardOptions {
                    dry_run: true,
                    ..DiscardOptions::default()
                },
            })
        );
        assert_eq!(
            parse_args(
                &args(&["discard", "--force", "--dry-run", "/tmp/repo"]),
                Some("/cwd")
            ),
            Some(CliRequest::Discard {
                path: "/tmp/repo".into(),
                options: DiscardOptions {
                    force: true,
                    dry_run: true,
                    ..DiscardOptions::default()
                },
            })
        );
        assert_eq!(
            parse_args(&args(&["discard", "--gui", "/tmp/repo"]), Some("/cwd")),
            Some(CliRequest::Discard {
                path: "/tmp/repo".into(),
                options: DiscardOptions {
                    gui: true,
                    ..DiscardOptions::default()
                },
            })
        );
        assert_eq!(
            parse_args(
                &args(&["_wizard", "discard", "--staged-only", "--force"]),
                Some("/cwd")
            ),
            Some(CliRequest::Discard {
                path: "/cwd".into(),
                options: DiscardOptions {
                    staged_only: true,
                    force: true,
                    ..DiscardOptions::default()
                },
            })
        );
    }

    #[test]
    fn discard_flag_parsing_is_strict() {
        assert_eq!(
            parse_args(
                &args(&["discard", "--staged-only", "--unstaged-only"]),
                Some("/cwd")
            ),
            None
        );
        assert_eq!(
            parse_args(&args(&["discard", "--prefix", "x"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["discard", "--no-prefix"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["discard", "--bogus"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["discard", "/a", "/b"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["_wizard", "discard", "--bogus"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(
                &args(&["_wizard", "discard", "--staged-only", "--unstaged-only"]),
                Some("/cwd")
            ),
            None
        );
    }

    #[test]
    fn cleanup_flag_parsing() {
        assert_eq!(
            parse_args(&args(&["cleanup"]), Some("/cwd")),
            Some(CliRequest::Cleanup {
                path: "/cwd".into(),
                options: CleanupOptions::default(),
            })
        );
        assert_eq!(
            parse_args(
                &args(&["cleanup", "--merged-only", "/tmp/repo"]),
                Some("/cwd")
            ),
            Some(CliRequest::Cleanup {
                path: "/tmp/repo".into(),
                options: CleanupOptions {
                    merged_only: true,
                    ..CleanupOptions::default()
                },
            })
        );
        assert_eq!(
            parse_args(
                &args(&["cleanup", "--include-remote", "--dry-run", "--force"]),
                Some("/cwd")
            ),
            Some(CliRequest::Cleanup {
                path: "/cwd".into(),
                options: CleanupOptions {
                    include_remote: true,
                    dry_run: true,
                    force: true,
                    ..CleanupOptions::default()
                },
            })
        );
        assert_eq!(
            parse_args(
                &args(&["_wizard", "cleanup", "--merged-only"]),
                Some("/cwd")
            ),
            Some(CliRequest::Cleanup {
                path: "/cwd".into(),
                options: CleanupOptions {
                    merged_only: true,
                    ..CleanupOptions::default()
                },
            })
        );
    }

    #[test]
    fn cleanup_flag_parsing_is_strict() {
        for extra in [
            "--prefix",
            "--no-prefix",
            "--staged-only",
            "--unstaged-only",
            "--bogus",
            "--branch",
        ] {
            assert_eq!(parse_args(&args(&["cleanup", extra]), Some("/cwd")), None);
            assert_eq!(
                parse_args(&args(&["_wizard", "cleanup", extra]), Some("/cwd")),
                None
            );
        }
        assert_eq!(
            parse_args(
                &args(&["cleanup", "--merged-only", "--merged-only"]),
                Some("/cwd")
            ),
            Some(CliRequest::Cleanup {
                path: "/cwd".into(),
                options: CleanupOptions {
                    merged_only: true,
                    ..CleanupOptions::default()
                },
            })
        );
        assert_eq!(
            parse_args(&args(&["cleanup", "/a", "/b"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["commit", "--merged-only"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["yolo", "--include-remote"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["discard", "--merged-only"]), Some("/cwd")),
            None
        );
    }

    #[test]
    fn dispatch_headless_gates_bad_wizard_invocations() {
        assert_eq!(dispatch_headless(&args(&["commit", "--bogus"])), Some(2));
        assert_eq!(dispatch_headless(&args(&["commit", "--help"])), Some(0));
        assert_eq!(dispatch_headless(&args(&["_wizard", "bogus"])), Some(2));
        assert_eq!(dispatch_headless(&args(&[])), None);
        assert_eq!(dispatch_headless(&args(&["--bogus"])), None);
        assert_eq!(dispatch_headless(&args(&["some-dir"])), None);
    }

    #[test]
    fn commit_gui_flag_queues_an_open_request() {
        queue(CliRequest::Open {
            path: "/stale".into(),
        });
        assert_eq!(
            dispatch_headless(&args(&["commit", "--gui", "/tmp/repo"])),
            None
        );
        assert_eq!(
            take_pending(),
            Some(CliRequest::Open {
                path: "/tmp/repo".into()
            })
        );
    }

    #[test]
    fn yolo_gui_flag_queues_an_open_request() {
        queue(CliRequest::Open {
            path: "/stale".into(),
        });
        assert_eq!(
            dispatch_headless(&args(&["yolo", "--gui", "/tmp/repo"])),
            None
        );
        assert_eq!(
            take_pending(),
            Some(CliRequest::Open {
                path: "/tmp/repo".into()
            })
        );
    }

    #[test]
    fn discard_gui_flag_queues_an_open_request() {
        queue(CliRequest::Open {
            path: "/stale".into(),
        });
        assert_eq!(
            dispatch_headless(&args(&["discard", "--gui", "/tmp/repo"])),
            None
        );
        assert_eq!(
            take_pending(),
            Some(CliRequest::Open {
                path: "/tmp/repo".into()
            })
        );
    }

    #[test]
    fn cleanup_gui_flag_queues_an_open_request() {
        queue(CliRequest::Open {
            path: "/stale".into(),
        });
        assert_eq!(
            dispatch_headless(&args(&["cleanup", "--gui", "/tmp/repo"])),
            None
        );
        assert_eq!(
            take_pending(),
            Some(CliRequest::Open {
                path: "/tmp/repo".into()
            })
        );
    }

    #[test]
    fn run_wizard_stub_exits_non_zero() {
        for verb in [
            "worktree-list",
            "worktree-add",
            "worktree-remove",
            "worktree-prune",
            "worktree-enter",
        ] {
            assert_ne!(run_wizard(verb, "/tmp/repo"), 0);
        }
    }

    #[test]
    fn run_cleanup_wizard_routes_with_default_options() {
        assert_ne!(run_wizard("cleanup", "/tmp/does-not-exist-gizmo"), 0);
        assert_eq!(dispatch_headless(&args(&["cleanup", "--bogus"])), Some(2));
        assert_eq!(dispatch_headless(&args(&["cleanup", "--help"])), Some(0));
    }

    #[test]
    fn run_discard_wizard_routes_with_default_options() {
        assert_ne!(run_wizard("discard", "/tmp/does-not-exist-gizmo"), 0);
        assert_eq!(dispatch_headless(&args(&["discard", "--bogus"])), Some(2));
        assert_eq!(dispatch_headless(&args(&["discard", "--help"])), Some(0));
    }

    #[test]
    fn run_yolo_wizard_routes_with_default_options() {
        assert_ne!(run_wizard("yolo", "/tmp/does-not-exist-gizmo"), 0);
        assert_eq!(dispatch_headless(&args(&["yolo", "--bogus"])), Some(2));
        assert_eq!(dispatch_headless(&args(&["yolo", "--help"])), Some(0));
    }

    #[test]
    fn run_wizard_request_routes_commit_to_the_wizard() {
        let request = CliRequest::Commit {
            path: "/tmp/does-not-exist-gizmo".into(),
            options: CommitOptions::default(),
        };
        assert_ne!(run_wizard_request(&request), 0);
        assert!(!is_wizard(&CliRequest::Open { path: "/x".into() }));
    }

    #[test]
    fn resolve_keeps_absolute_and_joins_relative() {
        assert_eq!(resolve_path("/abs/repo", Some("/cwd")), "/abs/repo");
        assert_eq!(
            resolve_path("repo", Some("/cwd")),
            Path::new("/cwd").join("repo").to_string_lossy()
        );
    }

    #[test]
    fn pending_is_taken_once() {
        queue(CliRequest::Open {
            path: "/once".into(),
        });
        assert_eq!(
            take_pending(),
            Some(CliRequest::Open {
                path: "/once".into()
            })
        );
        assert_eq!(take_pending(), None);
    }

    #[test]
    fn unix_shim_lists_the_github_desktop_commands() {
        let body = unix_shim(Path::new("/Applications/gitmoire.app"), "app");
        assert!(body.contains(SHIM_MARK));
        assert!(body.contains("APP='/Applications/gitmoire.app'"));
        assert!(body.contains("open -a \"$APP\""));
        assert!(body.contains("gitmoire open [path]"));
        assert!(body.contains("gitmoire clone [-b branch] <url>"));
        assert!(body.contains("torvalds/linux"));
        assert!(body.contains("abs=$(resolve \"$2\") || exit 1"));
        assert!(!body.contains("launch_open \"$(resolve"));
        assert_eq!(HELP.lines().next(), Some("Usage:"));
    }

    #[cfg(unix)]
    #[test]
    fn alias_is_a_symlink_next_to_the_shim_and_uninstall_takes_both() {
        let dir = std::env::temp_dir().join(format!("gitmoire-cli-alias-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let shim = dir.join(shim_name());
        let body = unix_shim(Path::new("/Applications/gitmoire.app"), "app");
        write_shim(&shim, &body).unwrap();
        assert_eq!(status_of(&shim).alias_path, None);
        write_alias(&shim, &body).unwrap();
        let alias = dir.join("gitmo");
        assert_eq!(std::fs::read_link(&alias).unwrap(), Path::new("gitmoire"));
        assert!(is_our_shim(&alias));
        assert_eq!(
            status_of(&shim).alias_path.as_deref(),
            Some(alias.to_string_lossy().as_ref())
        );
        write_alias(&shim, &body).unwrap();
        assert!(alias.symlink_metadata().is_ok());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn dest_dirs_are_usr_local_then_home_local() {
        let dirs = dest_dirs();
        assert_eq!(dirs.first(), Some(&PathBuf::from("/usr/local/bin")));
        assert!(!dirs.iter().any(|dir| dir == Path::new("/opt/homebrew/bin")));
    }
}
