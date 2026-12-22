use std::io::{Read, Write};
use std::process::Stdio;
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::error::{AppError, AppResult};

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PatchFile {
    pub path: String,
    pub additions: Option<u32>,
    pub deletions: Option<u32>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PatchSummary {
    pub files: Vec<PatchFile>,
    pub additions: u32,
    pub deletions: u32,
}

fn failure(output: &std::process::Output, label: &str) -> AppError {
    let mut message = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if message.is_empty() {
        message = String::from_utf8_lossy(&output.stdout).trim().to_string();
    }
    if message.is_empty() {
        message = format!("git {label} failed");
    }
    if message.len() > 800 {
        message.truncate(800);
    }
    AppError::other(message)
}

pub(crate) fn run_git(path: &str, args: &[&str], stdin: Option<&str>) -> AppResult<String> {
    run_git_within(path, args, stdin, None)
}

fn wait_within(mut child: std::process::Child, limit: Duration) -> AppResult<std::process::Output> {
    let mut stdout = child.stdout.take();
    let mut stderr = child.stderr.take();
    let out_reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(pipe) = stdout.as_mut() {
            let _ = pipe.read_to_end(&mut buf);
        }
        buf
    });
    let err_reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(pipe) = stderr.as_mut() {
            let _ = pipe.read_to_end(&mut buf);
        }
        buf
    });
    let deadline = Instant::now() + limit;
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err(AppError::other("git took too long and was stopped"));
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    Ok(std::process::Output {
        status,
        stdout: out_reader.join().unwrap_or_default(),
        stderr: err_reader.join().unwrap_or_default(),
    })
}

pub(crate) fn run_git_within(
    path: &str,
    args: &[&str],
    stdin: Option<&str>,
    limit: Option<Duration>,
) -> AppResult<String> {
    run_git_bytes_within(path, args, stdin.map(str::as_bytes), limit)
}

pub(crate) fn run_git_bytes_within(
    path: &str,
    args: &[&str],
    stdin: Option<&[u8]>,
    limit: Option<Duration>,
) -> AppResult<String> {
    let mut command = crate::proc::hidden("git");
    command
        .arg("-C")
        .arg(path)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if stdin.is_some() {
        command.stdin(Stdio::piped());
    } else {
        command.stdin(Stdio::null());
    }
    let mut child = command.spawn()?;
    if let Some(bytes) = stdin {
        if let Some(mut pipe) = child.stdin.take() {
            pipe.write_all(bytes)?;
        }
    }
    let output = match limit {
        Some(limit) => wait_within(child, limit)?,
        None => child.wait_with_output()?,
    };
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).to_string());
    }
    Err(failure(&output, args.first().copied().unwrap_or("command")))
}

fn valid_oid(oid: &str) -> bool {
    (4..=64).contains(&oid.len()) && oid.chars().all(|c| c.is_ascii_hexdigit())
}

pub fn format(path: &str, oids: &[String]) -> AppResult<String> {
    if oids.is_empty() {
        return Err(AppError::other("pick at least one commit"));
    }
    let mut out = String::new();
    for oid in oids {
        if !valid_oid(oid) {
            return Err(AppError::other(format!("not a commit id: {oid}")));
        }
        out.push_str(&run_git(
            path,
            &["format-patch", "-1", "--stdout", "--binary", oid],
            None,
        )?);
    }
    Ok(out)
}

fn parse_numstat(text: &str) -> PatchSummary {
    let mut files = Vec::new();
    let mut additions = 0u32;
    let mut deletions = 0u32;
    for line in text.lines() {
        let mut parts = line.splitn(3, '\t');
        let (Some(add), Some(del), Some(file)) = (parts.next(), parts.next(), parts.next()) else {
            continue;
        };
        let add = add.parse::<u32>().ok();
        let del = del.parse::<u32>().ok();
        additions += add.unwrap_or(0);
        deletions += del.unwrap_or(0);
        files.push(PatchFile {
            path: file.to_string(),
            additions: add,
            deletions: del,
        });
    }
    PatchSummary {
        files,
        additions,
        deletions,
    }
}

pub fn inspect(path: &str, patch: &str) -> AppResult<PatchSummary> {
    if patch.trim().is_empty() {
        return Err(AppError::other("the patch is empty"));
    }
    let text = run_git(path, &["apply", "--numstat", "-"], Some(patch))?;
    let summary = parse_numstat(&text);
    if summary.files.is_empty() {
        return Err(AppError::other("no file changes found in the patch"));
    }
    Ok(summary)
}

pub fn apply(path: &str, patch: &str) -> AppResult<PatchSummary> {
    let summary = inspect(path, patch)?;
    run_git(path, &["apply", "--3way", "--index", "-"], Some(patch))?;
    Ok(summary)
}
