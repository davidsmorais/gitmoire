use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::error::{AppError, AppResult};

const AGENTS: &[(&str, &str, &[&str])] = &[
    ("claude", "Claude Code", &["claude"]),
    ("codex", "Codex CLI", &["codex"]),
    ("gemini", "Gemini CLI", &["gemini"]),
    ("opencode", "OpenCode", &["opencode"]),
    ("antigravity", "Antigravity CLI", &["agy"]),
    ("cursor", "Cursor CLI", &["cursor-agent", "agent"]),
    ("vibe", "Vibe CLI", &["vibe"]),
];

const OUTPUT_FILE_PLACEHOLDER: &str = "{OUTPUT_FILE}";
const VERSION_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CliAgentInfo {
    pub id: String,
    pub label: String,
    pub path: String,
    pub version: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliRunRequest {
    pub program: String,
    pub args: Vec<String>,
    #[serde(default)]
    pub stdin: String,
    #[serde(default)]
    pub timeout_secs: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliRunResult {
    pub status: i32,
    pub stdout: String,
    pub stderr: String,
    pub output: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewRunRequest {
    pub program: String,
    pub args: Vec<String>,
    #[serde(default)]
    pub stdin: String,
    pub cwd: String,
    #[serde(default)]
    pub timeout_secs: Option<u64>,
    #[serde(default)]
    pub run_id: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReviewLineEvent {
    run_id: String,
    stream: String,
    line: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReviewDoneEvent {
    run_id: String,
    status: i32,
    cancelled: bool,
    timed_out: bool,
    output: String,
    stderr: String,
}

struct ReviewHandle {
    cancelled: Arc<AtomicBool>,
    child: Arc<Mutex<Option<Child>>>,
}

#[derive(Default)]
pub struct ReviewRuns {
    inner: Mutex<HashMap<String, ReviewHandle>>,
}

pub(crate) struct Captured {
    pub(crate) status: i32,
    pub(crate) stdout: String,
    pub(crate) stderr: String,
}

pub(crate) fn home_dir() -> Option<PathBuf> {
    let var = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    std::env::var_os(var).map(PathBuf::from)
}

pub(crate) fn search_path(extra: Option<&Path>) -> std::ffi::OsString {
    let mut dirs: Vec<PathBuf> = Vec::new();
    let push = |dirs: &mut Vec<PathBuf>, p: PathBuf| {
        if !p.as_os_str().is_empty() && !dirs.contains(&p) {
            dirs.push(p);
        }
    };
    if let Some(dir) = extra {
        push(&mut dirs, dir.to_path_buf());
    }
    let appdir = crate::proc::appimage_runtime_dir();
    if let Some(current) = std::env::var_os("PATH") {
        for p in std::env::split_paths(&current) {
            // AppRun prepends the AppImage mount; children must not resolve into it.
            if appdir.as_deref().is_some_and(|dir| p.starts_with(dir)) {
                continue;
            }
            push(&mut dirs, p);
        }
    }
    if cfg!(unix) {
        for fixed in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"] {
            push(&mut dirs, PathBuf::from(fixed));
        }
    }
    if let Some(home) = home_dir() {
        for rel in [
            ".local/bin",
            ".claude/local",
            ".bun/bin",
            ".cargo/bin",
            ".volta/bin",
            ".asdf/shims",
            ".npm-global/bin",
            ".opencode/bin",
            "Library/pnpm",
            ".local/share/pnpm",
            ".local/share/mise/shims",
            "bin",
        ] {
            push(&mut dirs, home.join(rel));
        }
        if let Ok(entries) = std::fs::read_dir(home.join(".nvm/versions/node")) {
            for entry in entries.flatten() {
                push(&mut dirs, entry.path().join("bin"));
            }
        }
    }
    if cfg!(windows) {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            push(&mut dirs, PathBuf::from(appdata).join("npm"));
        }
        if let Some(local_appdata) = std::env::var_os("LOCALAPPDATA") {
            let local_appdata = PathBuf::from(local_appdata);
            push(&mut dirs, local_appdata.join("Microsoft/WinGet/Links"));
            push(&mut dirs, local_appdata.join("cursor-agent"));
        }
    }
    std::env::join_paths(dirs).unwrap_or_default()
}

fn is_supported(program: &str) -> bool {
    let stem = Path::new(program)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    AGENTS
        .iter()
        .any(|(_, _, bins)| bins.contains(&stem.as_str()))
}

#[cfg(windows)]
fn cursor_node_launch(path: &Path) -> Option<(PathBuf, Vec<String>)> {
    let stem = path.file_stem()?.to_str()?.to_lowercase();
    if stem != "agent" && stem != "cursor-agent" {
        return None;
    }
    let dir = path.parent()?;
    let node = dir.join("node.exe");
    let index = dir.join("index.js");
    if node.is_file() && index.is_file() {
        return Some((node, vec![index.to_string_lossy().into_owned()]));
    }
    None
}

fn launch_command(program: &str, args: &[String]) -> (PathBuf, Vec<String>) {
    let path = PathBuf::from(program);
    #[cfg(windows)]
    if let Some((node, prefix)) = cursor_node_launch(&path) {
        let mut merged = prefix;
        merged.extend(args.iter().cloned());
        return (node, merged);
    }
    (path, args.to_vec())
}

pub(crate) fn capture(mut command: Command, stdin: &str, timeout: Duration) -> AppResult<Captured> {
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command
        .spawn()
        .map_err(|e| AppError::other(format!("failed to launch: {e}")))?;

    let stdin_data = stdin.as_bytes().to_vec();
    let mut stdin_pipe = child.stdin.take();
    let stdin_thread = std::thread::spawn(move || {
        if let Some(mut pipe) = stdin_pipe.take() {
            let _ = pipe.write_all(&stdin_data);
        }
    });
    let mut stdout_pipe = child.stdout.take();
    let stdout_thread = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(pipe) = stdout_pipe.as_mut() {
            let _ = pipe.read_to_end(&mut buf);
        }
        buf
    });
    let mut stderr_pipe = child.stderr.take();
    let stderr_thread = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(pipe) = stderr_pipe.as_mut() {
            let _ = pipe.read_to_end(&mut buf);
        }
        buf
    });

    let status = match wait_with_timeout(&mut child, timeout) {
        Some(status) => status,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            drop(stdin_thread);
            drop(stdout_thread);
            drop(stderr_thread);
            return Err(AppError::other(format!(
                "timed out after {}s",
                timeout.as_secs()
            )));
        }
    };
    let _ = stdin_thread.join();
    let stdout = stdout_thread.join().unwrap_or_default();
    let stderr = stderr_thread.join().unwrap_or_default();
    Ok(Captured {
        status,
        stdout: String::from_utf8_lossy(&stdout).into_owned(),
        stderr: String::from_utf8_lossy(&stderr).into_owned(),
    })
}

fn wait_with_timeout(child: &mut Child, timeout: Duration) -> Option<i32> {
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return Some(status.code().unwrap_or(-1)),
            Ok(None) => {
                if Instant::now() >= deadline {
                    return None;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(_) => return Some(-1),
        }
    }
}

#[cfg(unix)]
fn shell_lookup(missing: &[&str]) -> Vec<(String, PathBuf)> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string());
    let script = missing
        .iter()
        .map(|name| format!("command -v {name} || true"))
        .collect::<Vec<_>>()
        .join("; ");
    let mut command = crate::proc::hidden(shell);
    command.args(["-lc", &script]);
    let Ok(captured) = capture(command, "", VERSION_TIMEOUT) else {
        return Vec::new();
    };
    captured
        .stdout
        .lines()
        .filter_map(|line| {
            let path = PathBuf::from(line.trim());
            let stem = path.file_stem().and_then(|s| s.to_str())?.to_lowercase();
            if missing.contains(&stem.as_str()) && path.is_file() {
                Some((stem, path))
            } else {
                None
            }
        })
        .collect()
}

fn agent_version(path: &Path) -> String {
    let mut command = crate::proc::hidden(path);
    command
        .arg("--version")
        .current_dir(std::env::temp_dir())
        .env("PATH", search_path(path.parent()))
        .env("NO_COLOR", "1")
        .env("TERM", "dumb");
    match capture(command, "", VERSION_TIMEOUT) {
        Ok(captured) if captured.status == 0 => captured
            .stdout
            .lines()
            .next()
            .unwrap_or("")
            .trim()
            .to_string(),
        _ => String::new(),
    }
}

pub fn detect() -> Vec<CliAgentInfo> {
    let path_env = search_path(None);
    let cwd = std::env::current_dir().unwrap_or_else(|_| std::env::temp_dir());
    let mut located: Vec<(usize, PathBuf)> = Vec::new();
    for (index, (_, _, bins)) in AGENTS.iter().enumerate() {
        let found = bins
            .iter()
            .find_map(|bin| which::which_in(bin, Some(&path_env), &cwd).ok());
        if let Some(path) = found {
            located.push((index, path));
        }
    }
    #[cfg(unix)]
    {
        let missing: Vec<&str> = AGENTS
            .iter()
            .enumerate()
            .filter(|(index, _)| !located.iter().any(|(i, _)| i == index))
            .flat_map(|(_, (_, _, bins))| bins.iter().copied())
            .collect();
        if !missing.is_empty() {
            for (stem, path) in shell_lookup(&missing) {
                let agent = AGENTS
                    .iter()
                    .position(|(_, _, bins)| bins.contains(&stem.as_str()))
                    .filter(|index| !located.iter().any(|(i, _)| i == index));
                if let Some(index) = agent {
                    located.push((index, path));
                }
            }
        }
    }
    located.sort_by_key(|(index, _)| *index);
    located
        .into_iter()
        .map(|(index, path)| {
            let (id, label, _) = AGENTS[index];
            CliAgentInfo {
                id: id.to_string(),
                label: label.to_string(),
                version: agent_version(&path),
                path: path.to_string_lossy().into_owned(),
            }
        })
        .collect()
}

fn temp_output_path() -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    std::env::temp_dir().join(format!("gitmoire-ai-{}-{nanos}.txt", std::process::id()))
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CliModel {
    pub id: String,
    pub label: String,
}

const MODELS_TIMEOUT: Duration = Duration::from_secs(25);

fn models_args(agent_id: &str) -> Option<&'static [&'static str]> {
    match agent_id {
        "opencode" | "antigravity" => Some(&["models"]),
        "cursor" => Some(&["--list-models"]),
        "codex" => Some(&["debug", "models"]),
        _ => None,
    }
}

fn strip_ansi(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for next in chars.by_ref() {
                    if next.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
            continue;
        }
        if !matches!(c, '\u{200b}' | '\u{200c}' | '\u{200d}' | '\u{feff}') {
            out.push(c);
        }
    }
    out
}

fn is_model_id(token: &str) -> bool {
    let mut chars = token.chars();
    chars.next().is_some_and(|c| c.is_ascii_alphanumeric())
        && token.len() <= 100
        && token
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._:/@-[]".contains(c))
}

pub fn parse_models(agent_id: &str, text: &str) -> Vec<CliModel> {
    let clean = strip_ansi(text);
    let mut seen = std::collections::HashSet::new();
    let mut models = Vec::new();
    let mut push = |id: &str, label: &str| {
        let id = id.trim();
        if is_model_id(id) && seen.insert(id.to_string()) {
            let label = label.trim();
            models.push(CliModel {
                id: id.to_string(),
                label: if label.is_empty() {
                    id.to_string()
                } else {
                    label.to_string()
                },
            });
        }
    };
    for raw in clean.lines() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        match agent_id {
            "opencode" => {
                if line.contains('/') && !line.contains(char::is_whitespace) {
                    push(line, line);
                }
            }
            "antigravity" => {
                if let Some((id, label)) = line.split_once('\t') {
                    push(id, label);
                }
            }
            "cursor" => {
                if let Some((id, label)) = line.split_once(" - ") {
                    if !id.contains(char::is_whitespace) {
                        push(id, label);
                    }
                } else if !line.contains(char::is_whitespace) {
                    push(line, line);
                }
            }
            _ => {}
        }
    }
    if agent_id == "codex" {
        return parse_codex_cache(&clean);
    }
    models
}

fn parse_codex_cache(json: &str) -> Vec<CliModel> {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(json) else {
        return Vec::new();
    };
    let entries = value
        .get("models")
        .and_then(|m| m.as_array())
        .cloned()
        .or_else(|| value.as_array().cloned())
        .unwrap_or_default();
    let mut seen = std::collections::HashSet::new();
    let mut models = Vec::new();
    for entry in entries {
        let hidden = entry
            .get("visibility")
            .and_then(|v| v.as_str())
            .is_some_and(|v| v != "list");
        let id = ["slug", "id", "model"]
            .iter()
            .find_map(|k| entry.get(*k).and_then(|v| v.as_str()))
            .unwrap_or("");
        if hidden || !is_model_id(id) || !seen.insert(id.to_string()) {
            continue;
        }
        let label = entry
            .get("display_name")
            .and_then(|v| v.as_str())
            .unwrap_or(id);
        models.push(CliModel {
            id: id.to_string(),
            label: label.to_string(),
        });
    }
    models
}

fn codex_cache_fallback(agent_id: &str) -> Option<Vec<CliModel>> {
    if agent_id != "codex" {
        return None;
    }
    let path = home_dir()?.join(".codex").join("models_cache.json");
    let models = parse_codex_cache(&std::fs::read_to_string(path).ok()?);
    (!models.is_empty()).then_some(models)
}

pub fn list_models(agent_id: &str, program: &str) -> AppResult<Vec<CliModel>> {
    match list_models_once(agent_id, program) {
        Err(_) => list_models_once(agent_id, program),
        ok => ok,
    }
}

fn list_models_once(agent_id: &str, program: &str) -> AppResult<Vec<CliModel>> {
    let Some(args) = models_args(agent_id) else {
        return Ok(Vec::new());
    };
    if !is_supported(program) {
        return Err(AppError::other(format!(
            "{program} is not a supported AI CLI"
        )));
    }
    let owned: Vec<String> = args.iter().map(|a| (*a).to_string()).collect();
    let (path, launch_args) = launch_command(program, &owned);
    let program_dir = path.parent().map(Path::to_path_buf);
    let mut command = crate::proc::hidden(&path);
    command
        .args(&launch_args)
        .current_dir(std::env::temp_dir())
        .env("PATH", search_path(program_dir.as_deref()))
        .env("NO_COLOR", "1")
        .env("CLICOLOR", "0")
        .env("TERM", "dumb");
    let captured = match capture(command, "", MODELS_TIMEOUT) {
        Ok(captured) => captured,
        Err(error) => return codex_cache_fallback(agent_id).ok_or(error),
    };
    if captured.status != 0 && captured.stdout.trim().is_empty() {
        if let Some(models) = codex_cache_fallback(agent_id) {
            return Ok(models);
        }
    }
    if captured.status != 0 && captured.stdout.trim().is_empty() {
        let reason = captured.stderr.trim();
        return Err(AppError::other(if reason.is_empty() {
            "the CLI could not list its models".to_string()
        } else {
            reason.chars().take(200).collect::<String>()
        }));
    }
    Ok(parse_models(agent_id, &captured.stdout))
}

pub fn run(request: CliRunRequest) -> AppResult<CliRunResult> {
    if !is_supported(&request.program) {
        return Err(AppError::other(format!(
            "{} is not a supported AI CLI",
            request.program
        )));
    }
    let timeout = Duration::from_secs(request.timeout_secs.unwrap_or(240).clamp(1, 600));

    let mut output_file: Option<PathBuf> = None;
    let args: Vec<String> = request
        .args
        .iter()
        .map(|arg| {
            if arg == OUTPUT_FILE_PLACEHOLDER {
                let file = output_file.get_or_insert_with(temp_output_path).clone();
                file.to_string_lossy().into_owned()
            } else {
                arg.clone()
            }
        })
        .collect();

    let (program, launch_args) = launch_command(&request.program, &args);
    let program_dir = program.parent().map(Path::to_path_buf);
    let mut command = crate::proc::hidden(&program);
    command
        .args(&launch_args)
        .current_dir(std::env::temp_dir())
        .env("PATH", search_path(program_dir.as_deref()))
        .env("NO_COLOR", "1")
        .env("CLICOLOR", "0")
        .env("TERM", "dumb");

    let result = capture(command, &request.stdin, timeout);
    let output = output_file.as_ref().and_then(|file| {
        let content = std::fs::read_to_string(file).ok();
        let _ = std::fs::remove_file(file);
        content.filter(|c| !c.trim().is_empty())
    });
    let captured = result.map_err(|e| {
        let name = Path::new(&request.program)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("AI CLI")
            .to_string();
        AppError::other(format!("{name} {}", e))
    })?;
    Ok(CliRunResult {
        status: captured.status,
        stdout: captured.stdout,
        stderr: captured.stderr,
        output,
    })
}

fn read_review_stream<R: Read>(reader: R, stream: &str, app: &AppHandle, run_id: &str) -> String {
    let mut out = String::new();
    let mut buffer = Vec::new();
    let mut reader = BufReader::new(reader);
    loop {
        buffer.clear();
        match reader.read_until(b'\n', &mut buffer) {
            Ok(0) => break,
            Ok(_) => {
                let text = String::from_utf8_lossy(&buffer);
                let line = text.trim_end_matches(['\r', '\n']).to_string();
                let _ = app.emit(
                    "ai-review-line",
                    ReviewLineEvent {
                        run_id: run_id.to_string(),
                        stream: stream.to_string(),
                        line: line.clone(),
                    },
                );
                if out.len() < 2 * 1024 * 1024 {
                    out.push_str(&line);
                    out.push('\n');
                }
            }
            Err(_) => break,
        }
    }
    out
}

pub fn start_review(
    app: AppHandle,
    runs: &Arc<ReviewRuns>,
    request: ReviewRunRequest,
) -> AppResult<String> {
    if !is_supported(&request.program) {
        return Err(AppError::other(format!(
            "{} is not a supported AI CLI",
            request.program
        )));
    }
    let cwd = PathBuf::from(&request.cwd);
    if !cwd.is_dir() {
        return Err(AppError::other("the review working directory is missing"));
    }
    let timeout = Duration::from_secs(request.timeout_secs.unwrap_or(300).clamp(1, 1800));
    let mut output_file: Option<PathBuf> = None;
    let args: Vec<String> = request
        .args
        .iter()
        .map(|arg| {
            if arg == OUTPUT_FILE_PLACEHOLDER {
                let file = output_file.get_or_insert_with(temp_output_path).clone();
                file.to_string_lossy().into_owned()
            } else {
                arg.clone()
            }
        })
        .collect();
    let (program, launch_args) = launch_command(&request.program, &args);
    let program_dir = program.parent().map(Path::to_path_buf);
    let mut command = crate::proc::hidden(&program);
    command
        .args(&launch_args)
        .current_dir(&cwd)
        .env("PATH", search_path(program_dir.as_deref()))
        .env("NO_COLOR", "1")
        .env("CLICOLOR", "0")
        .env("TERM", "dumb")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command
        .spawn()
        .map_err(|e| AppError::other(format!("failed to launch: {e}")))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let stdin_pipe = child.stdin.take();

    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    let run_id = request
        .run_id
        .filter(|id| !id.trim().is_empty())
        .unwrap_or_else(|| format!("review-{}-{nanos}", std::process::id()));
    let cancelled = Arc::new(AtomicBool::new(false));
    let child_slot = Arc::new(Mutex::new(Some(child)));
    runs.inner
        .lock()
        .map_err(|_| AppError::other("review runner is busy"))?
        .insert(
            run_id.clone(),
            ReviewHandle {
                cancelled: Arc::clone(&cancelled),
                child: Arc::clone(&child_slot),
            },
        );

    let worker_id = run_id.clone();
    let worker_runs = Arc::clone(runs);
    let stdin_data = request.stdin.into_bytes();
    let output_path = output_file;
    std::thread::spawn(move || {
        let stdin_writer = std::thread::spawn(move || {
            if let Some(mut pipe) = stdin_pipe {
                let _ = pipe.write_all(&stdin_data);
            }
        });
        let stdout_app = app.clone();
        let stdout_id = worker_id.clone();
        let stdout_reader = stdout.map(|pipe| {
            std::thread::spawn(move || read_review_stream(pipe, "stdout", &stdout_app, &stdout_id))
        });
        let stderr_app = app.clone();
        let stderr_id = worker_id.clone();
        let stderr_reader = stderr.map(|pipe| {
            std::thread::spawn(move || read_review_stream(pipe, "stderr", &stderr_app, &stderr_id))
        });

        let started = Instant::now();
        let mut timed_out = false;
        let status: i32;
        loop {
            let exit = {
                let mut guard = child_slot.lock().unwrap_or_else(PoisonError::into_inner);
                match guard.as_mut() {
                    Some(child) => match child.try_wait() {
                        Ok(Some(exit)) => Some(exit.code().unwrap_or(-1)),
                        Ok(None) => None,
                        Err(_) => Some(-1),
                    },
                    None => Some(-1),
                }
            };
            if let Some(code) = exit {
                status = code;
                break;
            }
            if cancelled.load(Ordering::SeqCst) {
                if let Ok(mut guard) = child_slot.lock() {
                    if let Some(child) = guard.as_mut() {
                        let _ = child.kill();
                    }
                }
                status = -1;
                break;
            }
            if started.elapsed() >= timeout {
                timed_out = true;
                if let Ok(mut guard) = child_slot.lock() {
                    if let Some(child) = guard.as_mut() {
                        let _ = child.kill();
                    }
                }
                status = -1;
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let _ = stdin_writer.join();
        let stdout_text = stdout_reader
            .and_then(|reader| reader.join().ok())
            .unwrap_or_default();
        let stderr_text = stderr_reader
            .and_then(|reader| reader.join().ok())
            .unwrap_or_default();
        let output = output_path
            .as_ref()
            .and_then(|file| std::fs::read_to_string(file).ok())
            .filter(|text| !text.trim().is_empty())
            .unwrap_or(stdout_text);
        if let Some(file) = output_path.as_ref() {
            let _ = std::fs::remove_file(file);
        }
        let _ = app.emit(
            "ai-review-done",
            ReviewDoneEvent {
                run_id: worker_id.clone(),
                status,
                cancelled: cancelled.load(Ordering::SeqCst),
                timed_out,
                output,
                stderr: stderr_text.chars().take(6000).collect(),
            },
        );
        if let Ok(mut map) = worker_runs.inner.lock() {
            map.remove(&worker_id);
        }
    });

    Ok(run_id)
}

pub fn cancel_review(runs: &Arc<ReviewRuns>, run_id: &str) {
    let Ok(map) = runs.inner.lock() else {
        return;
    };
    let Some(handle) = map.get(run_id) else {
        return;
    };
    let cancelled = Arc::clone(&handle.cancelled);
    let child_slot = Arc::clone(&handle.child);
    drop(map);
    cancelled.store(true, Ordering::SeqCst);
    let mut slot = child_slot.lock().ok();
    if let Some(child) = slot.as_mut().and_then(|value| value.as_mut()) {
        let _ = child.kill();
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliStreamRequest {
    pub stream_id: String,
    pub program: String,
    pub args: Vec<String>,
    #[serde(default)]
    pub stdin: String,
    #[serde(default)]
    pub timeout_secs: Option<u64>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CliStreamChunkEvent {
    stream_id: String,
    chunk: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CliStreamDoneEvent {
    stream_id: String,
    status: i32,
    cancelled: bool,
    timed_out: bool,
    stdout: String,
    stderr: String,
    output: Option<String>,
}

#[derive(Default)]
pub struct CliStreamRuns {
    inner: Mutex<HashMap<String, ReviewHandle>>,
}

fn read_chunk_stream<R: Read>(mut reader: R, app: &AppHandle, stream_id: &str) -> String {
    let mut out = String::new();
    let mut buf = [0u8; 1024];
    let mut pending = Vec::new();
    loop {
        match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                pending.extend_from_slice(&buf[..n]);
                let chunk = crate::http::drain_utf8(&mut pending, false);
                if !chunk.is_empty() {
                    let _ = app.emit(
                        "ai-cli-stream-chunk",
                        CliStreamChunkEvent {
                            stream_id: stream_id.to_string(),
                            chunk: chunk.clone(),
                        },
                    );
                    if out.len() < 2 * 1024 * 1024 {
                        out.push_str(&chunk);
                    }
                }
            }
            Err(_) => break,
        }
    }
    let tail = crate::http::drain_utf8(&mut pending, true);
    if !tail.is_empty() {
        let _ = app.emit(
            "ai-cli-stream-chunk",
            CliStreamChunkEvent {
                stream_id: stream_id.to_string(),
                chunk: tail.clone(),
            },
        );
        if out.len() < 2 * 1024 * 1024 {
            out.push_str(&tail);
        }
    }
    out
}

pub fn start_stream(
    app: AppHandle,
    runs: &Arc<CliStreamRuns>,
    request: CliStreamRequest,
) -> AppResult<String> {
    let stream_id = request.stream_id.trim().to_string();
    if stream_id.is_empty() {
        return Err(AppError::other("streamId is required"));
    }
    if !is_supported(&request.program) {
        return Err(AppError::other(format!(
            "{} is not a supported AI CLI",
            request.program
        )));
    }
    let timeout = Duration::from_secs(request.timeout_secs.unwrap_or(240).clamp(1, 600));
    let mut output_file: Option<PathBuf> = None;
    let args: Vec<String> = request
        .args
        .iter()
        .map(|arg| {
            if arg == OUTPUT_FILE_PLACEHOLDER {
                let file = output_file.get_or_insert_with(temp_output_path).clone();
                file.to_string_lossy().into_owned()
            } else {
                arg.clone()
            }
        })
        .collect();
    let (program, launch_args) = launch_command(&request.program, &args);
    let program_dir = program.parent().map(Path::to_path_buf);
    let mut command = crate::proc::hidden(&program);
    command
        .args(&launch_args)
        .current_dir(std::env::temp_dir())
        .env("PATH", search_path(program_dir.as_deref()))
        .env("NO_COLOR", "1")
        .env("CLICOLOR", "0")
        .env("TERM", "dumb")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command
        .spawn()
        .map_err(|e| AppError::other(format!("failed to launch: {e}")))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let stdin_pipe = child.stdin.take();

    let cancelled = Arc::new(AtomicBool::new(false));
    let child_slot = Arc::new(Mutex::new(Some(child)));
    runs.inner
        .lock()
        .map_err(|_| AppError::other("cli stream runner is busy"))?
        .insert(
            stream_id.clone(),
            ReviewHandle {
                cancelled: Arc::clone(&cancelled),
                child: Arc::clone(&child_slot),
            },
        );

    let worker_id = stream_id.clone();
    let worker_runs = Arc::clone(runs);
    let stdin_data = request.stdin.into_bytes();
    let output_path = output_file;
    std::thread::spawn(move || {
        let stdin_writer = std::thread::spawn(move || {
            if let Some(mut pipe) = stdin_pipe {
                let _ = pipe.write_all(&stdin_data);
            }
        });
        let stdout_app = app.clone();
        let stdout_id = worker_id.clone();
        let stdout_reader = stdout.map(|pipe| {
            std::thread::spawn(move || read_chunk_stream(pipe, &stdout_app, &stdout_id))
        });
        let stderr_reader = stderr.map(|mut pipe| {
            std::thread::spawn(move || {
                let mut buf = Vec::new();
                let _ = pipe.read_to_end(&mut buf);
                String::from_utf8_lossy(&buf).into_owned()
            })
        });

        let started = Instant::now();
        let mut timed_out = false;
        let status: i32;
        loop {
            let exit = {
                let mut guard = child_slot.lock().unwrap_or_else(PoisonError::into_inner);
                match guard.as_mut() {
                    Some(child) => match child.try_wait() {
                        Ok(Some(exit)) => Some(exit.code().unwrap_or(-1)),
                        Ok(None) => None,
                        Err(_) => Some(-1),
                    },
                    None => Some(-1),
                }
            };
            if let Some(code) = exit {
                status = code;
                break;
            }
            if cancelled.load(Ordering::SeqCst) {
                if let Ok(mut guard) = child_slot.lock() {
                    if let Some(mut child) = guard.take() {
                        let _ = child.kill();
                        let _ = child.wait();
                    }
                }
                status = -1;
                break;
            }
            if started.elapsed() >= timeout {
                timed_out = true;
                if let Ok(mut guard) = child_slot.lock() {
                    if let Some(mut child) = guard.take() {
                        let _ = child.kill();
                        let _ = child.wait();
                    }
                }
                status = -1;
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let _ = stdin_writer.join();
        let stdout_text = stdout_reader
            .and_then(|reader| reader.join().ok())
            .unwrap_or_default();
        let stderr_text = stderr_reader
            .and_then(|reader| reader.join().ok())
            .unwrap_or_default();
        let output = output_path.as_ref().and_then(|file| {
            let content = std::fs::read_to_string(file).ok();
            let _ = std::fs::remove_file(file);
            content.filter(|c| !c.trim().is_empty())
        });
        let _ = app.emit(
            "ai-cli-stream-done",
            CliStreamDoneEvent {
                stream_id: worker_id.clone(),
                status,
                cancelled: cancelled.load(Ordering::SeqCst),
                timed_out,
                stdout: stdout_text,
                stderr: stderr_text.chars().take(6000).collect(),
                output,
            },
        );
        if let Ok(mut map) = worker_runs.inner.lock() {
            map.remove(&worker_id);
        }
    });

    Ok(stream_id)
}

pub fn cancel_stream(runs: &Arc<CliStreamRuns>, stream_id: &str) {
    let Ok(map) = runs.inner.lock() else {
        return;
    };
    let Some(handle) = map.get(stream_id) else {
        return;
    };
    let cancelled = Arc::clone(&handle.cancelled);
    let child_slot = Arc::clone(&handle.child);
    drop(map);
    cancelled.store(true, Ordering::SeqCst);
    let mut slot = child_slot.lock().ok();
    if let Some(child) = slot.as_mut().and_then(|value| value.as_mut()) {
        let _ = child.kill();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_path_covers_dedicated_installer_dirs() {
        let path = search_path(None);
        let joined = path.to_string_lossy().to_string();
        for dir in [".opencode/bin", "pnpm", ".claude/local"] {
            assert!(joined.contains(dir), "missing {dir} in {joined}");
        }
    }

    #[test]
    fn parses_opencode_models() {
        let text = "opencode-go/glm-5.2\nopencode-go/hy3\nnoise line\nopencode-go/glm-5.2\n";
        let models = parse_models("opencode", text);
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].id, "opencode-go/glm-5.2");
    }

    #[test]
    fn parses_antigravity_models() {
        let text = "Fetching available models...\ngemini-3.8-flash-high\tGemini 3.8 Flash (High)\nclaude-opus-4-6-thinking\tClaude Opus 4.6 (Thinking)\n";
        let models = parse_models("antigravity", text);
        assert_eq!(
            models,
            vec![
                CliModel {
                    id: "gemini-3.8-flash-high".into(),
                    label: "Gemini 3.8 Flash (High)".into()
                },
                CliModel {
                    id: "claude-opus-4-6-thinking".into(),
                    label: "Claude Opus 4.6 (Thinking)".into()
                },
            ]
        );
    }

    #[test]
    fn parses_cursor_models_and_ignores_prose() {
        let text = "\u{1b}[1mAvailable models\u{1b}[0m\n\nauto - Auto\ngpt-5 - GPT-5 (current)\n\nTip: use --model <id>\n";
        let models = parse_models("cursor", text);
        assert_eq!(
            models.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(),
            vec!["auto", "gpt-5"]
        );
        assert_eq!(models[1].label, "GPT-5 (current)");
    }

    #[test]
    fn strips_zero_width_characters_from_cursor_labels() {
        let models = parse_models(
            "cursor",
            "grok-4.7-low-fast - Grok 4.7  Low Fast\u{200b}\u{200b}\n",
        );
        assert_eq!(models[0].label, "Grok 4.7  Low Fast");
    }

    #[test]
    #[ignore]
    fn live_lists_models_from_installed_clis() {
        for agent in detect() {
            let result = list_models(&agent.id, &agent.path);
            println!("{} => {:?}", agent.id, result.as_ref().map(|m| m.len()));
            if let Err(error) = &result {
                println!("   error: {error:?}");
            }
        }
    }

    #[test]
    fn parses_codex_cache_and_skips_hidden() {
        let json = r#"{"models":[{"slug":"gpt-5-codex","display_name":"GPT-5 Codex","visibility":"list"},{"slug":"internal","visibility":"hide"},{"slug":"gpt-5"}]}"#;
        let models = parse_codex_cache(json);
        assert_eq!(
            models.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(),
            vec!["gpt-5-codex", "gpt-5"]
        );
    }

    #[test]
    fn rejects_unsupported_program() {
        let err = run(CliRunRequest {
            program: "echo".to_string(),
            args: vec!["hi".to_string()],
            stdin: String::new(),
            timeout_secs: Some(5),
        });
        assert!(err.is_err());
    }

    #[test]
    fn accepts_cursor_cli_under_both_of_its_names() {
        assert!(is_supported("agent"));
        assert!(is_supported("/home/u/.local/bin/cursor-agent"));
        #[cfg(windows)]
        assert!(is_supported(
            r"C:\Users\u\AppData\Local\cursor-agent\agent.exe"
        ));
        assert!(!is_supported("cursor"));
    }

    #[test]
    fn accepts_vibe_cli() {
        assert!(is_supported("vibe"));
        assert!(is_supported("/home/u/.local/bin/vibe"));
        #[cfg(windows)]
        assert!(is_supported(r"C:\Users\u\AppData\Local\bin\vibe.exe"));
    }

    #[cfg(unix)]
    fn fake_agent(dir: &Path, body: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let path = dir.join("claude");
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    #[cfg(unix)]
    #[test]
    fn runs_supported_cli_and_captures_stdout() {
        let dir = std::env::temp_dir().join(format!("gitmoire-ai-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let agent = fake_agent(&dir, "cat > /dev/null\necho pong");
        let result = run(CliRunRequest {
            program: agent.to_string_lossy().into_owned(),
            args: vec![],
            stdin: "hello".to_string(),
            timeout_secs: Some(30),
        })
        .unwrap();
        assert_eq!(result.status, 0);
        assert_eq!(result.stdout.trim(), "pong");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[cfg(unix)]
    #[test]
    fn substitutes_and_reads_output_file() {
        let dir = std::env::temp_dir().join(format!("gitmoire-ai-test-out-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let agent = fake_agent(&dir, "printf from-file > \"$2\"");
        let result = run(CliRunRequest {
            program: agent.to_string_lossy().into_owned(),
            args: vec!["--out".to_string(), OUTPUT_FILE_PLACEHOLDER.to_string()],
            stdin: String::new(),
            timeout_secs: Some(30),
        })
        .unwrap();
        assert_eq!(result.output.as_deref(), Some("from-file"));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[cfg(unix)]
    #[test]
    fn leaves_prompt_args_containing_placeholder_text_untouched() {
        let dir =
            std::env::temp_dir().join(format!("gitmoire-ai-test-prompt-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let agent = fake_agent(&dir, "printf '%s' \"$1\"");
        let prompt = format!("diff mentioning {OUTPUT_FILE_PLACEHOLDER} literally");
        let result = run(CliRunRequest {
            program: agent.to_string_lossy().into_owned(),
            args: vec![prompt.clone()],
            stdin: String::new(),
            timeout_secs: Some(30),
        })
        .unwrap();
        assert_eq!(result.stdout, prompt);
        assert!(result.output.is_none());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[cfg(unix)]
    #[test]
    fn kills_process_on_timeout() {
        let dir =
            std::env::temp_dir().join(format!("gitmoire-ai-test-slow-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let agent = fake_agent(&dir, "sleep 20");
        let started = Instant::now();
        let err = run(CliRunRequest {
            program: agent.to_string_lossy().into_owned(),
            args: vec![],
            stdin: String::new(),
            timeout_secs: Some(1),
        });
        assert!(err.is_err());
        assert!(started.elapsed() < Duration::from_secs(10));
        std::fs::remove_dir_all(&dir).ok();
    }
}
