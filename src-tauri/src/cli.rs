use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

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
    pub outdated: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OrchestraCli {
    pub dir: String,
    pub exe: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ShimFile {
    name: &'static str,
    body: String,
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
    AddLayout {
        source: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        layout: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        branch: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        into: Option<String>,
        dry_run: bool,
        yes: bool,
        no_switch: bool,
        force: bool,
    },
    LayoutList {
        json: bool,
    },
    LayoutSwitch {
        target: String,
    },
    LayoutUpdate {
        target: Option<String>,
        dry_run: bool,
        yes: bool,
        no_switch: bool,
        force: bool,
    },
    LayoutRemove {
        target: String,
        yes: bool,
        force: bool,
        purge_clone: bool,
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
        "add" => match rest.get(1).copied() {
            Some("layout") => parse_add_layout_flags(&rest[2..]),
            _ => None,
        },
        "layout" => parse_layout_flags(&rest[1..]),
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

fn parse_add_layout_flags(args: &[&str]) -> Option<CliRequest> {
    let mut source: Option<String> = None;
    let mut layout: Option<String> = None;
    let mut branch: Option<String> = None;
    let mut into: Option<String> = None;
    let mut dry_run = false;
    let mut yes = false;
    let mut no_switch = false;
    let mut force = false;
    let mut index = 0;
    while index < args.len() {
        match args[index] {
            "-h" | "--help" => return None,
            "--layout" => {
                layout = Some((*args.get(index + 1)?).to_string());
                index += 2;
            }
            "-b" | "--branch" => {
                branch = Some((*args.get(index + 1)?).to_string());
                index += 2;
            }
            "--into" => {
                into = Some((*args.get(index + 1)?).to_string());
                index += 2;
            }
            "--dry-run" => {
                dry_run = true;
                index += 1;
            }
            "--yes" => {
                yes = true;
                index += 1;
            }
            "--no-switch" => {
                no_switch = true;
                index += 1;
            }
            "--force" => {
                force = true;
                index += 1;
            }
            flag if flag.starts_with('-') => return None,
            value => {
                if source.is_some() {
                    return None;
                }
                source = Some((*value).to_string());
                index += 1;
            }
        }
    }
    Some(CliRequest::AddLayout {
        source: source?,
        layout,
        branch,
        into,
        dry_run,
        yes,
        no_switch,
        force,
    })
}

fn parse_layout_flags(args: &[&str]) -> Option<CliRequest> {
    let verb = *args.first()?;
    let rest = &args[1..];
    let mut target: Option<String> = None;
    let mut json = false;
    let mut dry_run = false;
    let mut yes = false;
    let mut no_switch = false;
    let mut force = false;
    let mut purge_clone = false;
    let mut index = 0;
    while index < rest.len() {
        match rest[index] {
            "-h" | "--help" => return None,
            "--json" if verb == "list" => {
                json = true;
                index += 1;
            }
            "--dry-run" if verb == "update" => {
                dry_run = true;
                index += 1;
            }
            "--yes" if matches!(verb, "update" | "remove") => {
                yes = true;
                index += 1;
            }
            "--no-switch" if verb == "update" => {
                no_switch = true;
                index += 1;
            }
            "--force" if matches!(verb, "update" | "remove") => {
                force = true;
                index += 1;
            }
            "--purge-clone" if verb == "remove" => {
                purge_clone = true;
                index += 1;
            }
            flag if flag.starts_with('-') => return None,
            value => {
                if target.is_some() {
                    return None;
                }
                target = Some((*value).to_string());
                index += 1;
            }
        }
    }
    match verb {
        "list" if target.is_none() => Some(CliRequest::LayoutList { json }),
        "switch" => Some(CliRequest::LayoutSwitch { target: target? }),
        "update" => Some(CliRequest::LayoutUpdate {
            target,
            dry_run,
            yes,
            no_switch,
            force,
        }),
        "remove" => Some(CliRequest::LayoutRemove {
            target: target?,
            yes,
            force,
            purge_clone,
        }),
        _ => None,
    }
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
        CliRequest::Open { .. }
        | CliRequest::Clone { .. }
        | CliRequest::AddLayout { .. }
        | CliRequest::LayoutList { .. }
        | CliRequest::LayoutSwitch { .. }
        | CliRequest::LayoutUpdate { .. }
        | CliRequest::LayoutRemove { .. } => None,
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
        Some("commit" | "yolo" | "discard" | "cleanup" | "worktree" | "_wizard" | "add" | "layout")
    )
}

fn run_add_layout_request(request: &CliRequest) -> i32 {
    let CliRequest::AddLayout {
        source,
        layout,
        branch,
        into,
        dry_run,
        yes,
        no_switch,
        force,
    } = request
    else {
        return 2;
    };
    let options = crate::core::herdr_layout::AddLayoutOptions {
        source: source.clone(),
        layout: layout.clone(),
        branch: branch.clone(),
        into: into.clone(),
        subdir: None,
        dry_run: *dry_run,
        yes: *yes,
        no_switch: *no_switch,
        force: *force,
    };
    let Some(config_dir) = crate::wizard::default_config_dir() else {
        eprintln!("gitmoire: could not determine the gitmoire config directory");
        return 1;
    };
    let herdr_home = match crate::core::herdr_layout::herdr_home_dir() {
        Ok(home) => home,
        Err(error) => {
            eprintln!("gitmoire add layout: {error}");
            return 1;
        }
    };
    console::attach_parent();
    use std::io::Write;
    let mut out = std::io::stdout().lock();
    let code =
        crate::core::herdr_layout::run_add_layout(&options, &config_dir, &herdr_home, &mut out);
    let _ = out.flush();
    console::flush();
    code
}

fn run_layout_request(request: &CliRequest) -> i32 {
    let Some(config_dir) = crate::wizard::default_config_dir() else {
        eprintln!("gitmoire: could not determine the gitmoire config directory");
        return 1;
    };
    use std::io::Write;
    console::attach_parent();
    let mut out = std::io::stdout().lock();
    let code = match request {
        CliRequest::LayoutList { json } => {
            crate::core::herdr_layout::run_list_layouts(&config_dir, *json, &mut out)
        }
        other => {
            let herdr_home = match crate::core::herdr_layout::herdr_home_dir() {
                Ok(home) => home,
                Err(error) => {
                    let _ = writeln!(out, "gitmoire layout: {error}");
                    console::flush();
                    return 1;
                }
            };
            match other {
                CliRequest::LayoutSwitch { target } => {
                    crate::core::herdr_layout::run_switch_layout(
                        &config_dir,
                        &herdr_home,
                        target,
                        &mut out,
                    )
                }
                CliRequest::LayoutUpdate {
                    target,
                    dry_run,
                    yes,
                    no_switch,
                    force,
                } => crate::core::herdr_layout::run_update_layout(
                    &crate::core::herdr_layout::UpdateLayoutOptions {
                        target: target.clone(),
                        dry_run: *dry_run,
                        yes: *yes,
                        no_switch: *no_switch,
                        force: *force,
                    },
                    &config_dir,
                    &herdr_home,
                    &mut out,
                ),
                CliRequest::LayoutRemove {
                    target,
                    yes,
                    force,
                    purge_clone,
                } => crate::core::herdr_layout::run_remove_layout(
                    &crate::core::herdr_layout::RemoveLayoutOptions {
                        yes: *yes,
                        force: *force,
                        purge_clone: *purge_clone,
                    },
                    &config_dir,
                    &herdr_home,
                    target,
                    &mut out,
                ),
                _ => 2,
            }
        }
    };
    let _ = out.flush();
    console::flush();
    code
}

pub fn dispatch_headless(argv: &[String]) -> Option<i32> {
    if argv.get(1).map(String::as_str) == Some("_agent") {
        console::attach_parent();
        let code = crate::orchestra::run_cli(&argv[2..]);
        console::flush();
        return Some(code);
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
        Some(request @ CliRequest::AddLayout { .. }) => Some(run_add_layout_request(&request)),
        Some(
            request @ (CliRequest::LayoutList { .. }
            | CliRequest::LayoutSwitch { .. }
            | CliRequest::LayoutUpdate { .. }
            | CliRequest::LayoutRemove { .. }),
        ) => Some(run_layout_request(&request)),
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
    *PENDING.lock().unwrap_or_else(PoisonError::into_inner) = Some(request);
}

pub fn take_pending() -> Option<CliRequest> {
    PENDING
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .take()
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
    let path = find_shim()?;
    let mut status = status_of(&path);
    if auto_refresh_enabled() {
        status.outdated = refresh_installed(&path).is_err();
    }
    Some(status)
}

pub fn refresh_on_startup() {
    if let Some(path) = find_shim() {
        let _ = refresh_installed(&path);
    }
}

fn auto_refresh_enabled() -> bool {
    !cfg!(debug_assertions)
}

fn refresh_installed(shim: &Path) -> std::io::Result<bool> {
    let Some(dir) = shim.parent() else {
        return Ok(false);
    };
    let files = shim_files().map_err(|e| std::io::Error::other(e.to_string()))?;
    sync_files(dir, &files)
}

pub fn install() -> AppResult<CliToolStatus> {
    let files = shim_files()?;
    let mut last_err = None;
    for dir in dest_dirs() {
        if let Err(error) = std::fs::create_dir_all(&dir) {
            last_err = Some(error);
            continue;
        }
        let dest = dir.join(shim_name());
        match write_files(&dir, &files) {
            Ok(()) => {
                #[cfg(unix)]
                let _ = write_alias(&dest);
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
        #[cfg(windows)]
        if let Some(dir) = path.parent() {
            for name in ["gitmoire", "gitmo"] {
                let extra = dir.join(name);
                if is_our_shim(&extra) {
                    std::fs::remove_file(&extra)?;
                }
            }
        }
        std::fs::remove_file(&path)?;
        #[cfg(windows)]
        if let Some(dir) = path.parent() {
            let _ = user_path::remove(dir);
        }
    }
    Ok(())
}

pub fn orchestra_cli() -> AppResult<OrchestraCli> {
    let exe = cli_exe()?;
    if auto_refresh_enabled() {
        if let Some(dir) = find_shim().and_then(|p| p.parent().map(Path::to_path_buf)) {
            if shim_files().is_ok_and(|files| sync_files(&dir, &files).is_ok()) {
                return Ok(cli_env(&dir, &exe));
            }
        }
    }
    let dir = crate::orchestra::private_bin_dir().map_err(AppError::other)?;
    std::fs::create_dir_all(&dir)?;
    sync_files(&dir, &private_files(&exe, cfg!(windows)))?;
    Ok(cli_env(&dir, &exe))
}

fn cli_env(dir: &Path, exe: &Path) -> OrchestraCli {
    OrchestraCli {
        dir: dir.to_string_lossy().into_owned(),
        exe: exe.to_string_lossy().into_owned(),
    }
}

fn cli_exe() -> AppResult<PathBuf> {
    if let Ok(appimage) = std::env::var("APPIMAGE") {
        if !appimage.is_empty() {
            return Ok(PathBuf::from(appimage));
        }
    }
    Ok(std::env::current_exe()?)
}

fn private_files(exe: &Path, windows: bool) -> Vec<ShimFile> {
    if windows {
        vec![
            ShimFile {
                name: "gitmoire.cmd",
                body: windows_shim(exe),
            },
            ShimFile {
                name: "gitmoire",
                body: windows_sh_shim(exe),
            },
        ]
    } else {
        vec![ShimFile {
            name: "gitmoire",
            body: unix_shim(exe, "exe"),
        }]
    }
}

fn windows_files(exe: &Path) -> Vec<ShimFile> {
    let cmd = windows_shim(exe);
    let sh = windows_sh_shim(exe);
    vec![
        ShimFile {
            name: "gitmoire.cmd",
            body: cmd.clone(),
        },
        ShimFile {
            name: "gitmo.cmd",
            body: cmd,
        },
        ShimFile {
            name: "gitmoire",
            body: sh.clone(),
        },
        ShimFile {
            name: "gitmo",
            body: sh,
        },
    ]
}

fn shim_files() -> AppResult<Vec<ShimFile>> {
    Ok(match launch_target()? {
        #[cfg(target_os = "macos")]
        LaunchTarget::MacApp(app) => vec![ShimFile {
            name: "gitmoire",
            body: unix_shim(&app, "app"),
        }],
        LaunchTarget::Binary(exe) => {
            if cfg!(windows) {
                windows_files(&exe)
            } else {
                vec![ShimFile {
                    name: "gitmoire",
                    body: unix_shim(&exe, "exe"),
                }]
            }
        }
    })
}

fn write_files(dir: &Path, files: &[ShimFile]) -> std::io::Result<()> {
    for file in files {
        write_shim(&dir.join(file.name), &file.body)?;
    }
    Ok(())
}

fn sync_files(dir: &Path, files: &[ShimFile]) -> std::io::Result<bool> {
    let mut changed = false;
    for file in files {
        let path = dir.join(file.name);
        match std::fs::read_to_string(&path) {
            Ok(text) => {
                if !text.contains(SHIM_MARK) || text == file.body {
                    continue;
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error),
        }
        write_shim(&path, &file.body)?;
        changed = true;
    }
    Ok(changed)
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
        outdated: false,
    }
}

fn alias_path_of(shim: &Path) -> PathBuf {
    shim.with_file_name(alias_name())
}

#[cfg(unix)]
fn write_alias(shim: &Path) -> std::io::Result<()> {
    let alias = alias_path_of(shim);
    if alias.symlink_metadata().is_ok() {
        std::fs::remove_file(&alias)?;
    }
    std::os::unix::fs::symlink(shim_name(), &alias)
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

fn sh_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

fn shell_lf(text: &str) -> String {
    text.replace("\r\n", "\n").replace('\r', "\n")
}

fn shell_crlf(text: &str) -> String {
    let mut out = shell_lf(text);
    if !out.is_empty() && !out.ends_with('\n') {
        out.push('\n');
    }
    out.replace('\n', "\r\n")
}

fn ensure_trailing_lf(text: &str) -> String {
    let mut out = shell_lf(text);
    if !out.ends_with('\n') {
        out.push('\n');
    }
    out
}

fn unix_shim(app: &Path, kind: &str) -> String {
    ensure_trailing_lf(
        &include_str!("../cli/gitmoire.sh")
            .replace("@APP@", &sh_quote(&app.to_string_lossy()))
            .replace("@KIND@", kind)
            .replace("@HELP@", &shell_lf(HELP.trim_end())),
    )
}

fn windows_sh_shim(exe: &Path) -> String {
    unix_shim(Path::new(&exe.to_string_lossy().replace('\\', "/")), "exe")
}

mod console {
    use std::io::Write;

    pub fn flush() {
        let _ = std::io::stdout().flush();
        let _ = std::io::stderr().flush();
    }

    #[cfg(windows)]
    pub fn attach_parent() {
        use std::os::windows::io::IntoRawHandle;

        type Handle = *mut core::ffi::c_void;
        #[link(name = "kernel32")]
        extern "system" {
            fn AttachConsole(process_id: u32) -> i32;
            fn GetStdHandle(which: u32) -> Handle;
            fn SetStdHandle(which: u32, handle: Handle) -> i32;
        }
        const ATTACH_PARENT_PROCESS: u32 = 0xFFFF_FFFF;
        const STD_INPUT: u32 = 0xFFFF_FFF6;
        const STD_OUTPUT: u32 = 0xFFFF_FFF5;
        const STD_ERROR: u32 = 0xFFFF_FFF4;
        let usable = |handle: Handle| !handle.is_null() && handle as isize != -1;
        unsafe {
            if AttachConsole(ATTACH_PARENT_PROCESS) == 0 {
                return;
            }
            for (which, device, write) in [
                (STD_INPUT, "CONIN$", false),
                (STD_OUTPUT, "CONOUT$", true),
                (STD_ERROR, "CONOUT$", true),
            ] {
                if usable(GetStdHandle(which)) {
                    continue;
                }
                let opened = std::fs::OpenOptions::new()
                    .read(!write)
                    .write(write)
                    .open(device);
                if let Ok(file) = opened {
                    SetStdHandle(which, file.into_raw_handle());
                }
            }
        }
    }

    #[cfg(not(windows))]
    pub fn attach_parent() {}
}

fn windows_shim(exe: &Path) -> String {
    shell_crlf(
        &include_str!("../cli/gitmoire.cmd").replace("@APP@", &exe.to_string_lossy().replace('"', "")),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(parts: &[&str]) -> Vec<String> {
        std::iter::once("gitmoire".to_string())
            .chain(parts.iter().map(|s| (*s).to_string()))
            .collect()
    }

    fn gui_open_path(fixture: &str) -> String {
        resolve_path(fixture, None)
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
    fn parse_add_layout_forms() {
        assert_eq!(
            parse_args(
                &args(&["add", "layout", "mortalius/herdr-of-the-storm"]),
                Some("/cwd")
            ),
            Some(CliRequest::AddLayout {
                source: "mortalius/herdr-of-the-storm".into(),
                layout: None,
                branch: None,
                into: None,
                dry_run: false,
                yes: false,
                no_switch: false,
                force: false,
            })
        );
        assert_eq!(
            parse_args(
                &args(&[
                    "add",
                    "layout",
                    "https://github.com/acme/layouts.git",
                    "--layout",
                    "Storm",
                    "-b",
                    "dev",
                    "--into",
                    "/tmp/layouts",
                    "--dry-run",
                    "--yes",
                    "--no-switch",
                    "--force",
                ]),
                Some("/cwd")
            ),
            Some(CliRequest::AddLayout {
                source: "https://github.com/acme/layouts.git".into(),
                layout: Some("Storm".into()),
                branch: Some("dev".into()),
                into: Some("/tmp/layouts".into()),
                dry_run: true,
                yes: true,
                no_switch: true,
                force: true,
            })
        );
        assert_eq!(parse_args(&args(&["add", "layout"]), Some("/cwd")), None);
        assert_eq!(
            parse_args(&args(&["add", "layout", "a/b", "c/d"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["add", "layout", "a/b", "--bogus"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["add", "layout", "--layout"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["add", "bogus", "a/b"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["add", "layout", "a/b", "--help"]), Some("/cwd")),
            None
        );
        assert_eq!(parse_args(&args(&["add"]), Some("/cwd")), None);
    }

    #[test]
    fn parse_layout_verbs() {
        assert_eq!(
            parse_args(&args(&["layout", "list"]), Some("/cwd")),
            Some(CliRequest::LayoutList { json: false })
        );
        assert_eq!(
            parse_args(&args(&["layout", "list", "--json"]), Some("/cwd")),
            Some(CliRequest::LayoutList { json: true })
        );
        assert_eq!(
            parse_args(&args(&["layout", "switch", "Storm"]), Some("/cwd")),
            Some(CliRequest::LayoutSwitch {
                target: "Storm".into(),
            })
        );
        assert_eq!(
            parse_args(
                &args(&["layout", "update", "--dry-run", "--yes", "--force"]),
                Some("/cwd")
            ),
            Some(CliRequest::LayoutUpdate {
                target: None,
                dry_run: true,
                yes: true,
                no_switch: false,
                force: true,
            })
        );
        assert_eq!(
            parse_args(
                &args(&["layout", "update", "Storm", "--no-switch"]),
                Some("/cwd")
            ),
            Some(CliRequest::LayoutUpdate {
                target: Some("Storm".into()),
                dry_run: false,
                yes: false,
                no_switch: true,
                force: false,
            })
        );
        assert_eq!(
            parse_args(
                &args(&["layout", "remove", "Storm", "--yes", "--purge-clone"]),
                Some("/cwd")
            ),
            Some(CliRequest::LayoutRemove {
                target: "Storm".into(),
                yes: true,
                force: false,
                purge_clone: true,
            })
        );
        assert_eq!(parse_args(&args(&["layout"]), Some("/cwd")), None);
        assert_eq!(parse_args(&args(&["layout", "bogus"]), Some("/cwd")), None);
        assert_eq!(parse_args(&args(&["layout", "switch"]), Some("/cwd")), None);
        assert_eq!(parse_args(&args(&["layout", "remove"]), Some("/cwd")), None);
        assert_eq!(
            parse_args(&args(&["layout", "list", "Storm"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["layout", "switch", "Storm", "--yes"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["layout", "remove", "A", "B"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["layout", "update", "--bogus"]), Some("/cwd")),
            None
        );
        assert_eq!(
            parse_args(&args(&["layout", "list", "--help"]), Some("/cwd")),
            None
        );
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
                path: gui_open_path("/tmp/repo")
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
                path: gui_open_path("/tmp/repo")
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
                path: gui_open_path("/tmp/repo")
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
                path: gui_open_path("/tmp/repo")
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
        write_alias(&shim).unwrap();
        let alias = dir.join("gitmo");
        assert_eq!(std::fs::read_link(&alias).unwrap(), Path::new("gitmoire"));
        assert!(is_our_shim(&alias));
        assert_eq!(
            status_of(&shim).alias_path.as_deref(),
            Some(alias.to_string_lossy().as_ref())
        );
        write_alias(&shim).unwrap();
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

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("gitmoire-cli-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    const WIN_EXE: &str = r"C:\Apps\gitmoire.exe";

    #[test]
    fn stale_installed_shim_is_rewritten_and_missing_posix_shims_are_added() {
        let dir = temp_dir("stale");
        let stale = "@echo off\r\nREM gitmoire-cli\r\nset \"EXE=C:\\old.exe\"\r\n";
        std::fs::write(dir.join("gitmoire.cmd"), stale).unwrap();
        std::fs::write(dir.join("gitmo.cmd"), stale).unwrap();
        let files = windows_files(Path::new(WIN_EXE));
        assert!(!std::fs::read_to_string(dir.join("gitmoire.cmd"))
            .unwrap()
            .contains(":agent_cmd"));
        assert!(sync_files(&dir, &files).unwrap());
        let cmd = std::fs::read_to_string(dir.join("gitmoire.cmd")).unwrap();
        assert!(cmd.contains(":agent_cmd"));
        assert!(cmd.contains(WIN_EXE));
        assert_eq!(std::fs::read_to_string(dir.join("gitmo.cmd")).unwrap(), cmd);
        assert!(std::fs::read_to_string(dir.join("gitmoire"))
            .unwrap()
            .contains("_agent"));
        assert!(dir.join("gitmo").exists());
        assert!(!sync_files(&dir, &files).unwrap());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn sync_never_touches_files_that_are_not_ours() {
        let dir = temp_dir("foreign");
        std::fs::write(dir.join("gitmoire"), "#!/bin/sh\necho mine\n").unwrap();
        let files = windows_files(Path::new(WIN_EXE));
        sync_files(&dir, &files).unwrap();
        assert_eq!(
            std::fs::read_to_string(dir.join("gitmoire")).unwrap(),
            "#!/bin/sh\necho mine\n"
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    fn assert_lf_only(body: &str) {
        assert!(!body.is_empty());
        assert!(!body.contains('\r'));
        assert!(body.ends_with('\n'));
        for line in body.split_inclusive('\n') {
            assert!(!line.is_empty());
            assert!(line.ends_with('\n'));
        }
    }

    fn assert_crlf_only(body: &str) {
        assert!(!body.is_empty());
        assert!(body.ends_with("\r\n"));
        for (index, byte) in body.bytes().enumerate() {
            if byte == b'\r' {
                assert!(
                    index + 1 < body.len() && body.as_bytes()[index + 1] == b'\n',
                    "CR without LF at byte {index}"
                );
            } else if byte == b'\n' {
                assert!(
                    index > 0 && body.as_bytes()[index - 1] == b'\r',
                    "LF without CR at byte {index}"
                );
            }
        }
    }

    #[test]
    fn unix_shim_and_help_use_lf_line_endings() {
        let body = unix_shim(Path::new("/Applications/gitmoire.app"), "app");
        assert_lf_only(&body);
        assert_lf_only(&ensure_trailing_lf(HELP.trim_end()));
    }

    #[test]
    fn windows_cmd_shim_uses_crlf_line_endings() {
        assert_crlf_only(&windows_shim(Path::new(WIN_EXE)));
    }

    #[test]
    fn windows_sh_shim_routes_agent_to_the_exe() {
        let body = windows_sh_shim(Path::new(r"C:\Users\me\gitmoire\gitmoire.exe"));
        assert!(body.starts_with("#!/bin/sh"));
        assert_lf_only(&body);
        assert!(body.contains(SHIM_MARK));
        assert!(body.contains("APP='C:/Users/me/gitmoire/gitmoire.exe'"));
        assert!(body.contains("KIND=exe"));
        assert!(body.contains(
            "  agent)\n    shift\n    bin=$(wizard_bin)\n    exec \"$bin\" _agent \"$@\""
        ));
    }

    #[test]
    fn cmd_shim_forwards_agent_arguments_one_by_one() {
        let body = windows_shim(Path::new(WIN_EXE));
        assert!(body.contains(&format!("set \"EXE={WIN_EXE}\"")));
        assert!(body.contains("\"%EXE%\" _agent%AGENT_REST%"));
        assert!(body.contains("set AGENT_REST=%AGENT_REST% %1"));
        assert!(!body.contains("for /f \"tokens=1,*"));
    }

    #[test]
    fn private_shims_cover_cmd_and_sh_on_windows_and_sh_elsewhere() {
        let win: Vec<&str> = private_files(Path::new(WIN_EXE), true)
            .iter()
            .map(|f| f.name)
            .collect();
        assert_eq!(win, ["gitmoire.cmd", "gitmoire"]);
        let other = private_files(Path::new("/opt/gitmoire"), false);
        assert_eq!(other.len(), 1);
        assert_eq!(other[0].name, "gitmoire");
        assert!(other[0].body.contains("APP='/opt/gitmoire'"));
    }

    #[test]
    fn private_shim_dir_is_created_and_kept_current() {
        let dir = temp_dir("private");
        let first = private_files(Path::new(r"C:\One\gitmoire.exe"), true);
        assert!(sync_files(&dir, &first).unwrap());
        let second = private_files(Path::new(r"C:\Two\gitmoire.exe"), true);
        assert!(sync_files(&dir, &second).unwrap());
        assert!(std::fs::read_to_string(dir.join("gitmoire.cmd"))
            .unwrap()
            .contains(r"C:\Two\gitmoire.exe"));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
