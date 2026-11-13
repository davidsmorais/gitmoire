use std::collections::HashMap;
use std::ffi::OsStr;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use serde_json::Value;

use crate::error::AppResult;

const SESSION_LIMIT: usize = 50;
const FILE_SCAN_LIMIT: usize = 4000;
const SESSION_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);
const META_SCAN_LINES: usize = 600;

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CliSession {
    pub id: String,
    pub title: String,
    pub updated_at: Option<i64>,
    pub created_at: Option<i64>,
    pub cwd: String,
    pub resume_args: Vec<String>,
}

pub fn list(agent_id: &str, program: &str, repo_path: &str) -> AppResult<Vec<CliSession>> {
    let mut sessions = match agent_id {
        "claude" => claude_sessions(repo_path),
        "codex" => codex_sessions(repo_path),
        "opencode" => opencode_sessions(program, repo_path),
        "antigravity" => antigravity_sessions(repo_path),
        "cursor" => cursor_sessions(repo_path),
        _ => Vec::new(),
    };
    sessions.retain(|session| !session.id.is_empty());
    sessions.sort_by(|a, b| {
        b.updated_at
            .unwrap_or(0)
            .cmp(&a.updated_at.unwrap_or(0))
            .then_with(|| a.id.cmp(&b.id))
    });
    sessions.truncate(SESSION_LIMIT);
    attach_resume_args(agent_id, &mut sessions);
    sessions.retain(|session| !session.resume_args.is_empty());
    Ok(sessions)
}

fn attach_resume_args(agent_id: &str, sessions: &mut [CliSession]) {
    for session in sessions.iter_mut() {
        session.resume_args = match agent_id {
            "claude" => vec!["--resume".into(), session.id.clone()],
            "codex" => vec!["resume".into(), session.id.clone()],
            "opencode" => vec!["--session".into(), session.id.clone()],
            "antigravity" => vec!["--conversation".into(), session.id.clone()],
            "cursor" => vec!["--resume".into(), session.id.clone()],
            _ => Vec::new(),
        };
    }
}

fn normalize_path(path: &str) -> String {
    let mut out = path.replace('\\', "/").to_lowercase();
    while out.len() > 1 && out.ends_with('/') {
        out.pop();
    }
    out
}

fn same_path(a: &str, b: &str) -> bool {
    !a.trim().is_empty() && normalize_path(a) == normalize_path(b)
}

fn mtime_ms(path: &Path) -> Option<i64> {
    let modified = std::fs::metadata(path).ok()?.modified().ok()?;
    let millis = modified.duration_since(UNIX_EPOCH).ok()?.as_millis();
    Some(millis as i64)
}

fn clean_title(text: &str) -> Option<String> {
    let line = text.lines().map(str::trim).find(|line| !line.is_empty())?;
    let trimmed = line.trim_matches(|c: char| {
        c.is_whitespace() || (!c.is_alphanumeric() && c != '[' && c != '(')
    });
    if trimmed.chars().count() < 2 {
        return None;
    }
    Some(trimmed.chars().take(120).collect())
}

fn collect_files(dir: &Path, extension: &str, limit: usize) -> Vec<PathBuf> {
    let mut files = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        if files.len() >= limit {
            break;
        }
        let Ok(entries) = std::fs::read_dir(&current) else {
            continue;
        };
        for entry in entries.flatten() {
            if files.len() >= limit {
                break;
            }
            let path = entry.path();
            if path.is_dir() {
                if !entry.file_name().to_string_lossy().starts_with('.') {
                    stack.push(path);
                }
            } else if path
                .extension()
                .map(|ext| ext == OsStr::new(extension))
                .unwrap_or(false)
            {
                files.push(path);
            }
        }
    }
    files
}

fn claude_project_key(path: &str) -> String {
    path.chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect()
}

fn claude_project_dir(repo_path: &str) -> Option<PathBuf> {
    let base = crate::ai_cli::home_dir()?.join(".claude").join("projects");
    let key = claude_project_key(repo_path);
    let direct = base.join(&key);
    if direct.is_dir() {
        return Some(direct);
    }
    std::fs::read_dir(&base)
        .ok()?
        .flatten()
        .find(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .eq_ignore_ascii_case(&key)
        })
        .map(|entry| entry.path())
}

struct ClaudeMeta {
    cwd: Option<String>,
    title: Option<String>,
}

fn claude_user_text(value: &Value) -> Option<String> {
    let content = value
        .pointer("/message/content")
        .or_else(|| value.get("content"))?;
    match content {
        Value::String(text) => Some(text.clone()),
        Value::Array(blocks) => blocks
            .iter()
            .filter(|block| block.get("type").and_then(Value::as_str) == Some("text"))
            .find_map(|block| block.get("text").and_then(Value::as_str))
            .map(str::to_string),
        _ => None,
    }
}

fn claude_meta(path: &Path) -> ClaudeMeta {
    let mut meta = ClaudeMeta {
        cwd: None,
        title: None,
    };
    let Ok(file) = std::fs::File::open(path) else {
        return meta;
    };
    for line in BufReader::new(file).lines().take(META_SCAN_LINES).flatten() {
        let Ok(value) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if meta.cwd.is_none() {
            if let Some(cwd) = value.get("cwd").and_then(Value::as_str) {
                meta.cwd = Some(cwd.to_string());
            }
        }
        let kind = value.get("type").and_then(Value::as_str).unwrap_or("");
        if meta.title.is_none() && kind == "summary" {
            if let Some(title) = value
                .get("summary")
                .and_then(Value::as_str)
                .and_then(clean_title)
            {
                meta.title = Some(title);
            }
        }
        let is_meta = value
            .get("isMeta")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        if meta.title.is_none() && kind == "user" && !is_meta {
            if let Some(text) = claude_user_text(&value) {
                let text = text.trim();
                let skipped = text.starts_with('<')
                    || text.starts_with("Caveat:")
                    || text.starts_with("[Request interrupted");
                if !skipped {
                    meta.title = clean_title(text);
                }
            }
        }
        if meta.title.is_some() && meta.cwd.is_some() {
            break;
        }
    }
    meta
}

fn claude_sessions_in(dir: &Path, repo_path: &str) -> Vec<CliSession> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut sessions = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let is_transcript = path.is_file()
            && path
                .extension()
                .map(|ext| ext == OsStr::new("jsonl"))
                .unwrap_or(false);
        if !is_transcript {
            continue;
        }
        let Some(id) = path.file_stem().and_then(OsStr::to_str) else {
            continue;
        };
        if id.starts_with("agent-") {
            continue;
        }
        let meta = claude_meta(&path);
        if let Some(cwd) = meta.cwd.as_deref() {
            if !same_path(cwd, repo_path) {
                continue;
            }
        }
        sessions.push(CliSession {
            id: id.to_string(),
            title: meta.title.unwrap_or_default(),
            updated_at: mtime_ms(&path),
            created_at: None,
            cwd: repo_path.to_string(),
            resume_args: Vec::new(),
        });
    }
    sessions
}

fn claude_sessions(repo_path: &str) -> Vec<CliSession> {
    match claude_project_dir(repo_path) {
        Some(dir) => claude_sessions_in(&dir, repo_path),
        None => Vec::new(),
    }
}

fn cli_command(program: &str, cwd: &str) -> std::process::Command {
    let path = Path::new(program);
    let dir = path.parent().map(Path::to_path_buf);
    #[cfg(windows)]
    {
        let lower = program.to_ascii_lowercase();
        if lower.ends_with(".cmd") || lower.ends_with(".bat") {
            let mut command = crate::proc::hidden("cmd");
            command.arg("/C").arg(program);
            return with_cli_env(command, cwd, dir.as_deref());
        }
    }
    let command = crate::proc::hidden(program);
    with_cli_env(command, cwd, dir.as_deref())
}

fn with_cli_env(
    mut command: std::process::Command,
    cwd: &str,
    dir: Option<&Path>,
) -> std::process::Command {
    command
        .current_dir(cwd)
        .env("PATH", crate::ai_cli::search_path(dir))
        .env("NO_COLOR", "1")
        .env("CLICOLOR", "0")
        .env("TERM", "dumb");
    command
}

fn parse_opencode_sessions(text: &str, repo_path: &str) -> Vec<CliSession> {
    let Ok(Value::Array(entries)) = serde_json::from_str::<Value>(text) else {
        return Vec::new();
    };
    entries
        .iter()
        .filter_map(|entry| {
            let id = entry.get("id").and_then(Value::as_str)?;
            let directory = entry
                .get("directory")
                .and_then(Value::as_str)
                .unwrap_or(repo_path);
            if !same_path(directory, repo_path) {
                return None;
            }
            Some(CliSession {
                id: id.to_string(),
                title: entry
                    .get("title")
                    .and_then(Value::as_str)
                    .and_then(clean_title)
                    .unwrap_or_default(),
                updated_at: entry.get("updated").and_then(Value::as_i64),
                created_at: entry.get("created").and_then(Value::as_i64),
                cwd: directory.to_string(),
                resume_args: Vec::new(),
            })
        })
        .collect()
}

fn is_opencode(program: &str) -> bool {
    Path::new(program)
        .file_stem()
        .and_then(OsStr::to_str)
        .is_some_and(|stem| stem.eq_ignore_ascii_case("opencode"))
}

fn opencode_sessions(program: &str, repo_path: &str) -> Vec<CliSession> {
    if !is_opencode(program) {
        return Vec::new();
    }
    let mut command = cli_command(program, repo_path);
    command.args(["session", "list", "--max-count", "100", "--format", "json"]);
    let Ok(captured) = crate::ai_cli::capture(command, "", SESSION_TIMEOUT) else {
        return Vec::new();
    };
    if captured.status != 0 {
        return Vec::new();
    }
    parse_opencode_sessions(&captured.stdout, repo_path)
}

fn codex_session(
    path: &Path,
    repo_path: &str,
    titles: &HashMap<String, String>,
) -> Option<CliSession> {
    let file = std::fs::File::open(path).ok()?;
    let mut line = String::new();
    BufReader::new(file).read_line(&mut line).ok()?;
    let value = serde_json::from_str::<Value>(&line).ok()?;
    let payload = value.get("payload")?;
    let cwd = payload.get("cwd").and_then(Value::as_str).unwrap_or("");
    if !same_path(cwd, repo_path) {
        return None;
    }
    let id = payload
        .get("id")
        .and_then(Value::as_str)
        .map(str::to_string)
        .or_else(|| path.file_stem().and_then(OsStr::to_str).map(str::to_string))?;
    Some(CliSession {
        id: id.clone(),
        title: titles.get(&id).cloned().unwrap_or_default(),
        updated_at: mtime_ms(path),
        created_at: None,
        cwd: cwd.to_string(),
        resume_args: Vec::new(),
    })
}

fn codex_titles(dir: &Path) -> HashMap<String, String> {
    let mut titles = HashMap::new();
    let Ok(text) = std::fs::read_to_string(dir.join("session_index.jsonl")) else {
        return titles;
    };
    for line in text.lines() {
        let Ok(value) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        let id = ["id", "session_id", "sessionId"]
            .iter()
            .find_map(|key| value.get(*key).and_then(Value::as_str));
        let title = ["thread_name", "title", "name"]
            .iter()
            .find_map(|key| value.get(*key).and_then(Value::as_str))
            .and_then(clean_title);
        if let (Some(id), Some(title)) = (id, title) {
            titles.insert(id.to_string(), title);
        }
    }
    titles
}

fn codex_sessions(repo_path: &str) -> Vec<CliSession> {
    let Some(base) = crate::ai_cli::home_dir().map(|home| home.join(".codex")) else {
        return Vec::new();
    };
    let titles = codex_titles(&base);
    collect_files(&base.join("sessions"), "jsonl", FILE_SCAN_LIMIT)
        .iter()
        .filter_map(|path| codex_session(path, repo_path, &titles))
        .collect()
}

fn cursor_sessions_in(dir: &Path, repo_path: &str) -> Vec<CliSession> {
    let Ok(projects) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut sessions = Vec::new();
    for project in projects.flatten() {
        let Ok(chats) = std::fs::read_dir(project.path()) else {
            continue;
        };
        for chat in chats.flatten() {
            let path = chat.path();
            if !path.is_dir() {
                continue;
            }
            let Ok(text) = std::fs::read_to_string(path.join("meta.json")) else {
                continue;
            };
            let Ok(value) = serde_json::from_str::<Value>(&text) else {
                continue;
            };
            let cwd = value.get("cwd").and_then(Value::as_str).unwrap_or("");
            if !same_path(cwd, repo_path) {
                continue;
            }
            if value.get("hasConversation").and_then(Value::as_bool) == Some(false) {
                continue;
            }
            let Some(id) = path.file_name().and_then(OsStr::to_str) else {
                continue;
            };
            sessions.push(CliSession {
                id: id.to_string(),
                title: value
                    .get("title")
                    .and_then(Value::as_str)
                    .and_then(clean_title)
                    .unwrap_or_default(),
                updated_at: value.get("updatedAtMs").and_then(Value::as_i64),
                created_at: value.get("createdAtMs").and_then(Value::as_i64),
                cwd: cwd.to_string(),
                resume_args: Vec::new(),
            });
        }
    }
    sessions
}

fn cursor_sessions(repo_path: &str) -> Vec<CliSession> {
    match crate::ai_cli::home_dir().map(|home| home.join(".cursor").join("chats")) {
        Some(root) => cursor_sessions_in(&root, repo_path),
        None => Vec::new(),
    }
}

fn history_title(display: &str) -> Option<String> {
    if display.trim_start().starts_with('/') {
        return None;
    }
    clean_title(display)
}

fn antigravity_sessions_in(dir: &Path, repo_path: &str) -> Vec<CliSession> {
    let Ok(file) = std::fs::File::open(dir.join("history.jsonl")) else {
        return Vec::new();
    };
    let mut sessions: HashMap<String, CliSession> = HashMap::new();
    let mut pending_titles: HashMap<String, String> = HashMap::new();
    for line in BufReader::new(file).lines().map_while(Result::ok) {
        let Ok(value) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        let workspace = value.get("workspace").and_then(Value::as_str).unwrap_or("");
        if !same_path(workspace, repo_path) {
            continue;
        }
        let display = value.get("display").and_then(Value::as_str).unwrap_or("");
        let Some(id) = value.get("conversationId").and_then(Value::as_str) else {
            if let Some(title) = history_title(display) {
                pending_titles.insert(workspace.to_string(), title);
            }
            continue;
        };
        let timestamp = value.get("timestamp").and_then(Value::as_i64);
        let seed = pending_titles.remove(workspace);
        let session = sessions
            .entry(id.to_string())
            .or_insert_with(|| CliSession {
                id: id.to_string(),
                title: seed.or_else(|| history_title(display)).unwrap_or_default(),
                updated_at: timestamp,
                created_at: timestamp,
                cwd: workspace.to_string(),
                resume_args: Vec::new(),
            });
        if session.title.is_empty() {
            if let Some(title) = history_title(display) {
                session.title = title;
            }
        }
        session.updated_at = match (session.updated_at, timestamp) {
            (Some(a), Some(b)) => Some(a.max(b)),
            (a, b) => a.or(b),
        };
        session.created_at = match (session.created_at, timestamp) {
            (Some(a), Some(b)) => Some(a.min(b)),
            (a, b) => a.or(b),
        };
    }
    sessions.into_values().collect()
}

fn antigravity_sessions(repo_path: &str) -> Vec<CliSession> {
    match crate::ai_cli::home_dir().map(|home| home.join(".gemini").join("antigravity-cli")) {
        Some(dir) => antigravity_sessions_in(&dir, repo_path),
        None => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("gitmoire-sessions-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn encodes_claude_project_directories() {
        assert_eq!(claude_project_key("C:\\dev\\gitmoire"), "C--dev-gitmoire");
        assert_eq!(
            claude_project_key("/home/u/Projects/App"),
            "-home-u-Projects-App"
        );
        assert_eq!(
            claude_project_key("C:\\dev\\app\\.claude\\worktrees\\agent-1"),
            "C--dev-app--claude-worktrees-agent-1"
        );
    }

    #[test]
    fn reads_claude_transcripts_from_the_project_directory() {
        let dir = temp_dir("claude");
        let project = dir.join("C--dev-gitmoire");
        std::fs::create_dir_all(&project).unwrap();
        std::fs::write(
            project.join("11111111-1111-1111-1111-111111111111.jsonl"),
            concat!(
                "{\"type\":\"summary\",\"summary\":\"Resume linked sessions\"}\n",
                "{\"type\":\"user\",\"cwd\":\"C:\\\\dev\\\\gitmoire\",\"message\":{\"content\":\"hi\"}}\n",
            ),
        )
        .unwrap();
        std::fs::write(
            project.join("22222222-2222-2222-2222-222222222222.jsonl"),
            "{\"type\":\"user\",\"cwd\":\"C:\\\\dev\\\\other\",\"message\":{\"content\":\"elsewhere\"}}\n",
        )
        .unwrap();
        std::fs::write(project.join("agent-sidechain.jsonl"), "{}\n").unwrap();
        let sessions = claude_sessions_in(&project, "c:/dev/gitmoire/");
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].id, "11111111-1111-1111-1111-111111111111");
        assert_eq!(sessions[0].title, "Resume linked sessions");
    }

    #[test]
    fn falls_back_to_the_first_user_prompt_for_claude_titles() {
        let dir = temp_dir("claude-user");
        std::fs::write(
            dir.join("session.jsonl"),
            "{\"type\":\"user\",\"cwd\":\"/work\",\"message\":{\"content\":[{\"type\":\"text\",\"text\":\"Fix the sidebar\"}]}}\n",
        )
        .unwrap();
        assert_eq!(
            claude_meta(&dir.join("session.jsonl")).title.as_deref(),
            Some("Fix the sidebar")
        );
    }

    #[test]
    fn parses_opencode_sessions_and_filters_other_directories() {
        let json = r#"[
            {"id":"ses_a","title":"Resume linked sessions","updated":1794605824587,"created":1794605715507,"directory":"C:\\dev\\gitmoire"},
            {"id":"ses_b","title":"Other repo","updated":1794605700000,"created":1794605600000,"directory":"C:\\dev\\other"}
        ]"#;
        let sessions = parse_opencode_sessions(json, "c:/dev/gitmoire");
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].id, "ses_a");
        assert_eq!(sessions[0].title, "Resume linked sessions");
        assert_eq!(sessions[0].updated_at, Some(1794605824587));
    }

    #[test]
    fn parses_cursor_chat_metadata() {
        let dir = temp_dir("cursor");
        let chat = dir
            .join("hash")
            .join("fce7e3b4-dc46-45b2-aaf7-67c25cb6b583");
        std::fs::create_dir_all(&chat).unwrap();
        std::fs::write(
            chat.join("meta.json"),
            r#"{"createdAtMs":1794520451911,"hasConversation":true,"updatedAtMs":1794520453635,"cwd":"C:\\dev\\gitmoire","title":"Fix the sidebar"}"#,
        )
        .unwrap();
        let sessions = cursor_sessions_in(&dir, "C:\\dev\\gitmoire");
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].id, "fce7e3b4-dc46-45b2-aaf7-67c25cb6b583");
        assert_eq!(sessions[0].title, "Fix the sidebar");
        assert_eq!(sessions[0].updated_at, Some(1794520453635));
    }

    #[test]
    fn parses_codex_rollouts_and_index_titles() {
        let dir = temp_dir("codex");
        let rollouts = dir.join("sessions").join("2026").join("11").join("13");
        std::fs::create_dir_all(&rollouts).unwrap();
        std::fs::write(
            rollouts.join("rollout-1.jsonl"),
            "{\"type\":\"session_meta\",\"payload\":{\"id\":\"0199-abc\",\"cwd\":\"C:\\\\dev\\\\gitmoire\"}}\n{\"type\":\"message\"}\n",
        )
        .unwrap();
        std::fs::write(
            dir.join("session_index.jsonl"),
            "{\"id\":\"0199-abc\",\"thread_name\":\"Resume sessions\"}\n",
        )
        .unwrap();
        let titles = codex_titles(&dir);
        let sessions: Vec<_> = collect_files(&dir.join("sessions"), "jsonl", 100)
            .iter()
            .filter_map(|path| codex_session(path, "c:/dev/gitmoire", &titles))
            .collect();
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].id, "0199-abc");
        assert_eq!(sessions[0].title, "Resume sessions");
    }

    #[test]
    fn groups_antigravity_history_by_conversation() {
        let dir = temp_dir("antigravity");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("history.jsonl"),
            concat!(
                "{\"display\":\"/permissions allow-all\",\"timestamp\":500,\"workspace\":\"C:\\\\dev\\\\gitmoire\"}\n",
                "{\"display\":\"seed topic\",\"timestamp\":900,\"workspace\":\"C:\\\\dev\\\\gitmoire\"}\n",
                "{\"display\":\"first prompt\",\"timestamp\":1000,\"workspace\":\"C:\\\\dev\\\\gitmoire\",\"conversationId\":\"conv-1\"}\n",
                "{\"display\":\"second prompt\",\"timestamp\":2000,\"workspace\":\"C:\\\\dev\\\\gitmoire\",\"conversationId\":\"conv-1\"}\n",
                "{\"display\":\"elsewhere\",\"timestamp\":3000,\"workspace\":\"C:\\\\dev\\\\other\",\"conversationId\":\"conv-2\"}\n",
            ),
        )
        .unwrap();
        let sessions = antigravity_sessions_in(&dir, "c:/dev/gitmoire");
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].id, "conv-1");
        assert_eq!(sessions[0].title, "seed topic");
        assert_eq!(sessions[0].updated_at, Some(2000));
        assert_eq!(sessions[0].created_at, Some(1000));
    }

    #[test]
    fn attaches_provider_specific_resume_arguments() {
        let mut sessions = vec![
            CliSession {
                id: "one".into(),
                title: String::new(),
                updated_at: None,
                created_at: None,
                cwd: String::new(),
                resume_args: Vec::new(),
            },
            CliSession {
                id: "two".into(),
                title: String::new(),
                updated_at: None,
                created_at: None,
                cwd: String::new(),
                resume_args: Vec::new(),
            },
        ];
        attach_resume_args("claude", &mut sessions);
        assert_eq!(sessions[0].resume_args, vec!["--resume", "one"]);
        attach_resume_args("opencode", &mut sessions);
        assert_eq!(sessions[0].resume_args, vec!["--session", "one"]);
        attach_resume_args("codex", &mut sessions);
        assert_eq!(sessions[0].resume_args, vec!["resume", "one"]);
        attach_resume_args("antigravity", &mut sessions);
        assert_eq!(sessions[0].resume_args, vec!["--conversation", "one"]);
        attach_resume_args("cursor", &mut sessions);
        assert_eq!(sessions[0].resume_args, vec!["--resume", "one"]);
        attach_resume_args("gemini", &mut sessions);
        assert!(sessions[0].resume_args.is_empty());
        assert!(sessions[1].resume_args.is_empty());
    }

    #[test]
    #[ignore]
    fn live_lists_sessions_from_installed_clis() {
        let repo = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .map(|dir| dir.to_string_lossy().into_owned())
            .unwrap_or_default();
        for agent in crate::ai_cli::detect() {
            match list(&agent.id, &agent.path, &repo) {
                Ok(sessions) => {
                    println!("{} => {}", agent.id, sessions.len());
                    for session in sessions.iter().take(3) {
                        println!(
                            "   {} | {} | {:?} | {:?}",
                            session.id, session.title, session.updated_at, session.resume_args
                        );
                    }
                }
                Err(error) => println!("{} => error: {error:?}", agent.id),
            }
        }
    }

    #[test]
    fn normalizes_paths_for_comparison() {
        assert!(same_path("C:\\dev\\gitmoire\\", "c:/dev/GITMOIRE"));
        assert!(!same_path("", ""));
        assert!(!same_path("C:\\dev\\gitmoire", "C:\\dev\\gitmoire-other"));
    }
}
