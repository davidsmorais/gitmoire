use std::path::Path;
use std::time::Duration;

use serde::Serialize;

use crate::error::{AppError, AppResult};

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ActionOutput {
    pub status: i32,
    pub stdout: String,
    pub stderr: String,
}

pub fn run_background(
    cwd: String,
    program: String,
    args: Vec<String>,
    timeout_ms: Option<u64>,
) -> AppResult<ActionOutput> {
    let program = program.trim();
    if program.is_empty() {
        return Err(AppError::other("no command provided"));
    }
    let search_path = crate::ai_cli::search_path(None);
    let resolved = which::which_in(program, Some(search_path), &cwd)
        .unwrap_or_else(|_| Path::new(program).to_path_buf());
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(120_000).clamp(1_000, 600_000));
    let mut command = crate::proc::hidden(resolved);
    command
        .current_dir(&cwd)
        .args(&args)
        .env("NO_COLOR", "1")
        .env("CLICOLOR", "0")
        .env("TERM", "dumb");
    let captured = crate::ai_cli::capture(command, "", timeout)?;
    Ok(ActionOutput {
        status: captured.status,
        stdout: captured.stdout,
        stderr: captured.stderr,
    })
}
