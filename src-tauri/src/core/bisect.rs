use std::path::Path;

use crate::error::{AppError, AppResult};

use super::types::BisectState;

fn oid_token(text: &str) -> Option<String> {
    let mut token = text.trim().trim_start_matches('[');
    token = token.split_whitespace().next().unwrap_or("");
    token = token.trim_end_matches([']', ',', ')']);
    if token.len() >= 7 && token.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(token.to_string())
    } else {
        None
    }
}

fn parse_log(
    text: &str,
) -> (
    Vec<String>,
    Option<String>,
    Option<String>,
    usize,
    Vec<String>,
) {
    let mut good: Vec<String> = Vec::new();
    let mut bad: Option<String> = None;
    let mut result: Option<String> = None;
    let mut steps = 0usize;
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("# good:") {
            steps += 1;
            if let Some(oid) = oid_token(trimmed.trim_start_matches("# good:")) {
                if !good.contains(&oid) {
                    good.push(oid);
                }
            }
        } else if trimmed.starts_with("# bad:") {
            steps += 1;
            if let Some(oid) = oid_token(trimmed.trim_start_matches("# bad:")) {
                bad = Some(oid);
            }
        } else if trimmed.starts_with("# skip:") {
            steps += 1;
        } else if trimmed.starts_with("# first bad commit:")
            || trimmed.starts_with("# first 'bad' commit:")
        {
            let after = trimmed
                .trim_start_matches("# first bad commit:")
                .trim_start_matches("# first 'bad' commit:");
            if let Some(oid) = oid_token(after) {
                result = Some(oid);
            }
        } else if trimmed.starts_with("git bisect good") {
            if let Some(oid) = trimmed.split_whitespace().nth(3).map(str::to_string) {
                if oid.len() >= 7 && !good.contains(&oid) {
                    good.push(oid);
                }
            }
        } else if trimmed.starts_with("git bisect bad") {
            if let Some(oid) = trimmed.split_whitespace().nth(3).map(str::to_string) {
                if oid.len() >= 7 {
                    bad = Some(oid);
                }
            }
        }
    }
    let tail = text
        .lines()
        .rev()
        .take(20)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .map(str::to_string)
        .collect();
    (good, bad, result, steps, tail)
}

fn inactive() -> BisectState {
    BisectState {
        active: false,
        current_oid: None,
        good_oids: Vec::new(),
        bad_oid: None,
        result_oid: None,
        steps_done: 0,
        log_tail: Vec::new(),
    }
}

pub fn state(path: &str) -> AppResult<BisectState> {
    let repo = super::repo::open(path)?;
    let git_dir = repo.path().to_path_buf();
    let log_path = git_dir.join("BISECT_LOG");
    let has_log = Path::new(&log_path).exists();
    let has_refs = repo
        .references_glob("refs/bisect/*")
        .map(|mut refs| refs.any(|r| r.is_ok()))
        .unwrap_or(false);
    let bisecting = matches!(repo.state(), git2::RepositoryState::Bisect);
    if !has_log && !has_refs && !bisecting {
        return Ok(inactive());
    }
    let text = std::fs::read_to_string(&log_path).unwrap_or_default();
    let (good_oids, bad_oid, result_oid, steps_done, log_tail) = parse_log(&text);
    let current_oid = repo
        .head()
        .ok()
        .and_then(|h| h.target().map(|o| o.to_string()));
    Ok(BisectState {
        active: true,
        current_oid,
        good_oids,
        bad_oid,
        result_oid,
        steps_done,
        log_tail,
    })
}

fn run_git(path: &str, args: &[&str]) -> AppResult<String> {
    let output = crate::proc::hidden("git")
        .arg("-C")
        .arg(path)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()?;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).to_string());
    }
    let mut message = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if message.is_empty() {
        message = String::from_utf8_lossy(&output.stdout).trim().to_string();
    }
    if message.is_empty() {
        message = format!("git {} failed", args.join(" "));
    }
    if message.len() > 600 {
        message.truncate(600);
    }
    Err(AppError::other(message))
}

fn ensure_clean(path: &str) -> AppResult<()> {
    let summary = super::repo::status(path)?;
    if !summary.files.is_empty() {
        return Err(AppError::other(
            "working tree has uncommitted changes — stash or discard them before starting a bisect",
        ));
    }
    Ok(())
}

pub fn start(path: &str, bad: &str, good: &str) -> AppResult<BisectState> {
    if bad.trim().is_empty() || good.trim().is_empty() {
        return Err(AppError::other(
            "bisect needs both a bad commit and a known-good commit",
        ));
    }
    ensure_clean(path)?;
    let _ = run_git(path, &["bisect", "reset"]);
    run_git(path, &["bisect", "start"])?;
    if run_git(path, &["bisect", "bad", bad]).is_err() {
        let _ = run_git(path, &["bisect", "reset"]);
        return Err(AppError::other(format!(
            "'{bad}' is not a valid bad commit"
        )));
    }
    if run_git(path, &["bisect", "good", good]).is_err() {
        let _ = run_git(path, &["bisect", "reset"]);
        return Err(AppError::other(format!(
            "'{good}' is not a valid good commit"
        )));
    }
    state(path)
}

pub fn mark(path: &str, action: &str, rev: Option<&str>) -> AppResult<BisectState> {
    let action = action.trim().to_lowercase();
    if action != "good" && action != "bad" && action != "skip" {
        return Err(AppError::other("bisect mark must be good, bad, or skip"));
    }
    let mut args: Vec<&str> = vec!["bisect", &action];
    let owned;
    if let Some(r) = rev {
        let trimmed = r.trim();
        if !trimmed.is_empty() {
            owned = trimmed.to_string();
            args.push(&owned);
        }
    }
    run_git(path, &args)?;
    state(path)
}

pub fn reset(path: &str) -> AppResult<BisectState> {
    let _ = run_git(path, &["bisect", "reset"]);
    state(path)
}

#[cfg(test)]
mod tests {
    use super::parse_log;

    #[test]
    fn parses_good_bad_and_result_lines() {
        let log = "git bisect start\n\
             # bad: abc1234def5678 first message\n\
             git bisect bad abc1234def5678\n\
             # good: 00112233445566 second message\n\
             git bisect good 00112233445566\n\
             # first 'bad' commit: [abc1234def5678] first message\n";
        let (good, bad, result, steps, _) = parse_log(log);
        assert_eq!(good, vec!["00112233445566".to_string()]);
        assert_eq!(bad.as_deref(), Some("abc1234def5678"));
        assert_eq!(result.as_deref(), Some("abc1234def5678"));
        assert_eq!(steps, 2);
    }

    #[test]
    fn rejects_non_hex_tokens() {
        let log = "# good: not-a-commit\n# first bad commit: still words here\n";
        let (good, bad, result, steps, _) = parse_log(log);
        assert!(good.is_empty());
        assert!(bad.is_none());
        assert!(result.is_none());
        assert_eq!(steps, 1);
    }
}
