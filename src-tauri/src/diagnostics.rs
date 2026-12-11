use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

const LOG_LIMIT: u64 = 64 * 1024;
const RECENT: usize = 30;
const LOG: &str = "diagnostics.log";
const PREVIOUS: &str = "diagnostics.previous.log";

static DIRECTORY: OnceLock<PathBuf> = OnceLock::new();
static LOCK: Mutex<()> = Mutex::new(());

pub fn init(directory: PathBuf) {
    let _ = DIRECTORY.set(directory);
}

pub fn record(code: &str, category: &str) {
    if let (Some(dir), Ok(_lock)) = (DIRECTORY.get(), LOCK.lock()) {
        let _ = append(dir, code, category, LOG_LIMIT);
    }
}

fn safe_code(code: &str) -> &str {
    match code {
        "git" | "io" | "other" | "no_repository" | "conflict" | "auth" | "not_found" | "exists"
        | "non_fast_forward" | "hook_failed" | "plan_limit" | "forbidden" | "lfs_unconfirmed"
        | "lfs_unsupported" => code,
        _ => "other",
    }
}

fn safe_category(category: &str) -> &str {
    match category {
        "git" | "filesystem" | "hook" | "application" => category,
        _ => "application",
    }
}

fn append(dir: &Path, code: &str, category: &str, max_size: u64) -> io::Result<()> {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let line = format!(
        "{seconds} {} {}\n",
        safe_category(category),
        safe_code(code)
    );
    fs::create_dir_all(dir)?;
    let current = dir.join(LOG);
    if fs::metadata(&current).is_ok_and(|meta| meta.len() + line.len() as u64 > max_size) {
        let previous = dir.join(PREVIOUS);
        match fs::remove_file(&previous) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
        fs::rename(&current, previous)?;
    }
    OpenOptions::new()
        .create(true)
        .append(true)
        .open(current)?
        .write_all(line.as_bytes())
}

fn recent(dir: &Path) -> Vec<String> {
    let mut lines: Vec<_> = [LOG, PREVIOUS]
        .iter()
        .filter_map(|name| fs::read_to_string(dir.join(name)).ok())
        .flat_map(|file| {
            file.lines()
                .rev()
                .filter_map(parse_line)
                .take(RECENT)
                .collect::<Vec<_>>()
        })
        .take(RECENT)
        .collect();
    lines.reverse();
    lines
}

fn parse_line(line: &str) -> Option<String> {
    let mut fields = line.split_whitespace();
    let timestamp: u64 = fields.next()?.parse().ok()?;
    let category = safe_category(fields.next()?);
    let code = safe_code(fields.next()?);
    if fields.next().is_some() {
        return None;
    }
    Some(format!("{timestamp} {category} {code}"))
}

fn os_version() -> String {
    let version = if cfg!(target_os = "linux") {
        fs::read_to_string("/etc/os-release")
            .ok()
            .and_then(|release| {
                release
                    .lines()
                    .find_map(|line| line.strip_prefix("VERSION_ID="))
                    .map(|value| value.trim_matches('"').to_owned())
            })
            .or_else(|| system_version("uname", &["-r"]))
    } else if cfg!(target_os = "macos") {
        system_version("/usr/bin/sw_vers", &["-productVersion"])
    } else if cfg!(target_os = "windows") {
        system_version("cmd.exe", &["/D", "/C", "ver"]).and_then(|value| {
            value
                .split(|c: char| !c.is_ascii_digit() && c != '.')
                .find(|part| part.contains('.') && part.chars().any(|c| c.is_ascii_digit()))
                .map(str::to_owned)
        })
    } else {
        None
    };
    let version = version.filter(|value| {
        !value.is_empty()
            && value.len() < 80
            && value
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || ".-_+".contains(c))
    });
    format!(
        "{} {}",
        std::env::consts::OS,
        version.as_deref().unwrap_or("unknown version")
    )
}

fn system_version(program: &str, args: &[&str]) -> Option<String> {
    let output = crate::proc::hidden(program).args(args).output().ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

pub fn export(app_version: &str) -> String {
    let version = git2::Version::get();
    let (major, minor, patch) = version.libgit2_version();
    let errors = LOCK
        .lock()
        .ok()
        .and_then(|_lock| DIRECTORY.get().map(|dir| recent(dir)))
        .unwrap_or_default();
    let errors = if errors.is_empty() {
        "No recent errors.".into()
    } else {
        errors.join("\n")
    };
    format!(
        "gitmoire {app_version}\nOS: {} ({})\ngit2 {} / libgit2 {major}.{minor}.{patch}\n\nRecent errors (UTC epoch, category, code; messages omitted for privacy):\n{errors}",
        os_version(), std::env::consts::ARCH, version.crate_version()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unknown_fields_are_redacted_and_export_revalidates_disk() {
        assert_eq!(
            parse_line("1 /home/user/repo secretToken").as_deref(),
            Some("1 application other")
        );
        assert!(parse_line("1 git other path token").is_none());
        assert!(parse_line("https://token@host git auth").is_none());
    }

    #[test]
    fn rotates_and_reads_errors_in_order() {
        let dir = std::env::temp_dir().join(format!("gitmoire-diagnostics-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        append(&dir, "auth", "git", 32).unwrap();
        append(&dir, "not_found", "filesystem", 32).unwrap();
        append(&dir, "conflict", "git", 32).unwrap();
        let lines = recent(&dir);
        assert_eq!(lines.len(), 2);
        assert!(lines[0].ends_with("filesystem not_found"));
        assert!(lines[1].ends_with("git conflict"));
        fs::remove_dir_all(dir).unwrap();
    }
}
