use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter};

use crate::error::{AppError, AppResult};
use crate::orchestra_log;

pub const EVENT: &str = "orchestra-message";
pub(crate) const LOG_FILE: &str = "messages.jsonl";
const HEARTBEAT_FILE: &str = "app.alive";
const APP_CURSOR_FILE: &str = "app.cursor";
const REPLAY_WINDOW_MS: u64 = 10 * 60 * 1000;
const HEARTBEAT_FRESH_MS: u64 = 4000;
const POLL: Duration = Duration::from_millis(400);
const MAX_TASKS: usize = 12;

pub const KINDS: [&str; 7] = [
    "start",
    "plan",
    "plan-decision",
    "done",
    "waiting",
    "blocked",
    "info",
];

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: String,
    pub ts: u64,
    pub run: String,
    pub from: String,
    pub to: String,
    pub kind: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub wake: bool,
    #[serde(default)]
    pub data: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanTask {
    pub id: String,
    pub title: String,
    pub prompt: String,
    #[serde(default)]
    pub agent: Option<String>,
    #[serde(default)]
    pub branch: Option<String>,
    #[serde(default = "default_true")]
    pub isolated: bool,
    #[serde(default)]
    pub depends_on: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub summary: String,
    pub tasks: Vec<PlanTask>,
}

fn default_true() -> bool {
    true
}

pub fn private_bin_dir() -> Result<PathBuf, String> {
    Ok(Bus::default()?.dir.join("bin"))
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn is_slug(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 48
        && value
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        && !value.starts_with('-')
}

pub fn is_model(value: &str) -> bool {
    let mut chars = value.chars();
    chars.next().is_some_and(|c| c.is_ascii_alphanumeric())
        && value.len() <= 100
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._:/@-[]".contains(c))
}

pub fn slugify(value: &str) -> String {
    let mut out = String::new();
    for c in value.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
    }
    let trimmed = out.trim_end_matches('-');
    trimmed.chars().take(48).collect()
}

pub fn validate_plan(plan: &Plan) -> Result<(), String> {
    if plan.tasks.is_empty() {
        return Err("plan has no tasks".into());
    }
    if plan.tasks.len() > MAX_TASKS {
        return Err(format!("plan has more than {MAX_TASKS} tasks"));
    }
    let mut seen = HashSet::new();
    for task in &plan.tasks {
        if !is_slug(&task.id) {
            return Err(format!(
                "task id '{}' must be lowercase letters, digits and dashes",
                task.id
            ));
        }
        if !seen.insert(task.id.as_str()) {
            return Err(format!("duplicate task id '{}'", task.id));
        }
        if task.prompt.trim().is_empty() {
            return Err(format!("task '{}' has an empty prompt", task.id));
        }
        if task.id == "orchestrator" || task.id == "all" || task.id == "user" {
            return Err(format!("task id '{}' is reserved", task.id));
        }
    }
    for task in &plan.tasks {
        for dep in &task.depends_on {
            if dep == &task.id {
                return Err(format!("task '{}' depends on itself", task.id));
            }
            if !seen.contains(dep.as_str()) {
                return Err(format!(
                    "task '{}' depends on unknown task '{dep}'",
                    task.id
                ));
            }
        }
    }
    Ok(())
}

pub struct Bus {
    pub(crate) dir: PathBuf,
}

static COUNTER: AtomicU64 = AtomicU64::new(0);

impl Bus {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    pub fn default() -> Result<Self, String> {
        if let Some(dir) = std::env::var_os("GITMOIRE_ORCHESTRA_DIR") {
            return Ok(Self::new(PathBuf::from(dir)));
        }
        let base = crate::core::accounts::CONFIG_DIR
            .get()
            .cloned()
            .or_else(crate::wizard::default_config_dir)
            .ok_or("could not locate the gitmoire config directory")?;
        Ok(Self::new(base.join("orchestration")))
    }

    pub(crate) fn log_path(&self) -> PathBuf {
        self.dir.join(LOG_FILE)
    }

    pub fn new_id() -> String {
        format!(
            "{:x}-{:x}-{:x}",
            now_ms(),
            std::process::id(),
            COUNTER.fetch_add(1, Ordering::SeqCst)
        )
    }

    pub fn append(&self, message: &Message) -> Result<(), String> {
        fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
        let _ = orchestra_log::migrate_legacy_log(&self.dir);
        let mut line = serde_json::to_string(message).map_err(|e| e.to_string())?;
        line.push('\n');
        let bytes = line.as_bytes();
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.log_path())
            .map_err(|e| e.to_string())?;
        file.write_all(bytes).map_err(|e| e.to_string())?;
        orchestra_log::mirror_append(&self.dir, &message.run, bytes)?;
        let _ = orchestra_log::maybe_rotate_live_log(&self.dir);
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn send(
        &self,
        run: &str,
        from: &str,
        to: &str,
        kind: &str,
        text: &str,
        wake: bool,
        data: Value,
    ) -> Result<Message, String> {
        let message = Message {
            id: Self::new_id(),
            ts: now_ms(),
            run: run.to_string(),
            from: from.to_string(),
            to: to.to_string(),
            kind: kind.to_string(),
            text: text.to_string(),
            wake,
            data,
        };
        self.append(&message)?;
        Ok(message)
    }

    pub fn read_from(&self, offset: u64) -> (Vec<Message>, u64) {
        let Ok(mut file) = fs::File::open(self.log_path()) else {
            return (Vec::new(), offset);
        };
        let len = file.metadata().map(|m| m.len()).unwrap_or(0);
        let start = orchestra_log::read_from_adjusted_offset(len, offset);
        if file.seek(SeekFrom::Start(start)).is_err() {
            return (Vec::new(), start);
        }
        let mut buf = Vec::new();
        if file.read_to_end(&mut buf).is_err() {
            return (Vec::new(), start);
        }
        let mut messages = Vec::new();
        let mut consumed = 0usize;
        while let Some(pos) = buf[consumed..].iter().position(|b| *b == b'\n') {
            let line = &buf[consumed..consumed + pos];
            consumed += pos + 1;
            if let Ok(message) = serde_json::from_slice::<Message>(line) {
                messages.push(message);
            }
        }
        (messages, start + consumed as u64)
    }

    pub fn read_run(&self, run: &str) -> Vec<Message> {
        let _ = orchestra_log::migrate_legacy_log(&self.dir);
        let path = orchestra_log::run_log_path(&self.dir, run);
        orchestra_log::read_run_file(&path)
    }

    fn read_offset(&self, file: &str) -> u64 {
        fs::read_to_string(self.dir.join(file))
            .ok()
            .and_then(|s| s.trim().parse().ok())
            .unwrap_or(0)
    }

    fn write_offset(&self, file: &str, offset: u64) {
        let _ = fs::create_dir_all(&self.dir);
        let _ = fs::write(self.dir.join(file), offset.to_string());
    }

    fn inbox_cursor_name(run: &str, name: &str) -> String {
        format!("cursor-{}__{}.txt", slugify(run), slugify(name))
    }

    pub fn app_alive(&self) -> bool {
        self.read_offset(HEARTBEAT_FILE) + HEARTBEAT_FRESH_MS > now_ms()
    }

    fn beat(&self) {
        self.write_offset(HEARTBEAT_FILE, now_ms());
    }
}

fn addressed_to(message: &Message, name: &str, run: &str) -> bool {
    (run.is_empty() || message.run == run)
        && message.from != name
        && (message.to == name || message.to == "all")
        && !matches!(message.kind.as_str(), "start" | "plan" | "plan-decision")
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Identity {
    pub name: String,
    pub run: String,
    pub repo: String,
}

impl Identity {
    pub fn from_env() -> Self {
        let get = |k: &str| std::env::var(k).unwrap_or_default();
        Self {
            name: get("GITMOIRE_AGENT"),
            run: get("GITMOIRE_RUN"),
            repo: get("GITMOIRE_REPO"),
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum AgentCommand {
    Start {
        prompt: String,
        name: Option<String>,
        agent: Option<String>,
        model: Option<String>,
        role: Option<String>,
        worktree: Option<String>,
        repo: Option<String>,
        run: Option<String>,
        wake: bool,
    },
    Notify {
        to: String,
        kind: String,
        text: String,
        wake: bool,
        hook: bool,
    },
    Inbox {
        peek: bool,
        json: bool,
    },
    Wait {
        from: Vec<String>,
        timeout: Option<u64>,
        json: bool,
    },
    Plan {
        file: String,
        wait: bool,
    },
    Status {
        json: bool,
    },
    Help,
}

pub const AGENT_HELP: &str = "Usage:
  gitmoire agent start --prompt <text> [options]   Start a new agent tab with a prompt
      --prompt-file <path>   Read the prompt from a file (use - for stdin)
      --name <slug>          Callsign other agents use to reach it
      --agent <id>           claude, codex, gemini, ... (default: the role's provider)
      --model <name>         Model for that agent (default: the role's model)
      --role <role>          orchestrator | planner | developer | reviewer | fixer: use the
                             provider and model the user chose for that role in gitmoire
      --worktree <branch>    Run it on this branch: its own worktree when the branch is free,
                             or the worktree already holding it (a fixer joining a worker)
      --repo <path>          Repository (default: $GITMOIRE_REPO or the current directory)
  gitmoire agent notify --to <name|all|orchestrator> --status <done|waiting|blocked|info> [text]
      --wake                 Also type the message into the target agent's terminal
  gitmoire agent inbox [--peek] [--json]            Print unread messages sent to you
  gitmoire agent wait [--for a,b] [--timeout secs]  Block until the named agents are done
                                                    (or, without --for, until a message arrives)
  gitmoire agent plan <file.json> [--no-wait]       Submit a battleplan; waits for approval
  gitmoire agent status [--json]                    Last known status of every agent in this run

Identity comes from $GITMOIRE_AGENT, $GITMOIRE_RUN and $GITMOIRE_REPO, which gitmoire sets for every agent it launches.";

fn take_value<'a>(args: &'a [String], i: &mut usize, flag: &str) -> Result<&'a str, String> {
    *i += 1;
    args.get(*i)
        .map(String::as_str)
        .ok_or_else(|| format!("missing value after {flag}"))
}

pub fn parse_command(args: &[String]) -> Result<AgentCommand, String> {
    let Some(sub) = args.first().map(String::as_str) else {
        return Ok(AgentCommand::Help);
    };
    if matches!(sub, "-h" | "--help" | "help") {
        return Ok(AgentCommand::Help);
    }
    let rest = &args[1..];
    let mut i = 0;
    match sub {
        "start" => {
            let (mut prompt, mut name, mut agent, mut worktree, mut repo, mut run) =
                (None, None, None, None, None, None);
            let (mut model, mut role) = (None, None);
            let mut wake = false;
            while i < rest.len() {
                match rest[i].as_str() {
                    "-h" | "--help" => return Ok(AgentCommand::Help),
                    "--prompt" => prompt = Some(take_value(rest, &mut i, "--prompt")?.to_string()),
                    "--prompt-file" => {
                        let path = take_value(rest, &mut i, "--prompt-file")?;
                        prompt = Some(read_prompt_file(path)?);
                    }
                    "--name" => name = Some(take_value(rest, &mut i, "--name")?.to_string()),
                    "--agent" => agent = Some(take_value(rest, &mut i, "--agent")?.to_string()),
                    "--model" => model = Some(take_value(rest, &mut i, "--model")?.to_string()),
                    "--role" => role = Some(take_value(rest, &mut i, "--role")?.to_string()),
                    "--worktree" => {
                        worktree = Some(take_value(rest, &mut i, "--worktree")?.to_string())
                    }
                    "--repo" => repo = Some(take_value(rest, &mut i, "--repo")?.to_string()),
                    "--run" => run = Some(take_value(rest, &mut i, "--run")?.to_string()),
                    "--wake" => wake = true,
                    other => return Err(format!("start: unknown argument: {other}")),
                }
                i += 1;
            }
            let prompt = prompt
                .filter(|p| !p.trim().is_empty())
                .ok_or("start: --prompt or --prompt-file is required")?;
            if let Some(n) = &name {
                if !is_slug(n) {
                    return Err("start: --name must be lowercase letters, digits and dashes".into());
                }
            }
            if let Some(m) = &model {
                if !is_model(m) {
                    return Err("start: --model contains unsupported characters".into());
                }
            }
            if let Some(r) = &role {
                if !matches!(
                    r.as_str(),
                    "orchestrator" | "planner" | "developer" | "reviewer" | "fixer"
                ) {
                    return Err(
                        "start: --role must be orchestrator, planner, developer, reviewer or fixer"
                            .into(),
                    );
                }
            }
            Ok(AgentCommand::Start {
                prompt,
                name,
                agent,
                model,
                role,
                worktree,
                repo,
                run,
                wake,
            })
        }
        "notify" => {
            let (mut to, mut kind) = (None, None);
            let mut wake = false;
            let mut hook = false;
            let mut text: Vec<&str> = Vec::new();
            while i < rest.len() {
                match rest[i].as_str() {
                    "-h" | "--help" => return Ok(AgentCommand::Help),
                    "--to" => to = Some(take_value(rest, &mut i, "--to")?.to_string()),
                    "--status" => kind = Some(take_value(rest, &mut i, "--status")?.to_string()),
                    "--wake" => wake = true,
                    "--hook" => hook = true,
                    flag if flag.starts_with("--") => {
                        return Err(format!("notify: unknown argument: {flag}"))
                    }
                    value => text.push(value),
                }
                i += 1;
            }
            let to = to.ok_or("notify: --to is required")?;
            let kind = kind.ok_or("notify: --status is required")?;
            if !matches!(kind.as_str(), "done" | "waiting" | "blocked" | "info") {
                return Err("notify: --status must be done, waiting, blocked or info".into());
            }
            let text = if hook {
                // Hook payloads (JSON) arrive as extra args or stdin; never treat them as text.
                match kind.as_str() {
                    "waiting" => "Needs your input".to_string(),
                    _ => "Finished this turn".to_string(),
                }
            } else {
                text.join(" ")
            };
            Ok(AgentCommand::Notify {
                to,
                kind,
                text,
                wake,
                hook,
            })
        }
        "inbox" => {
            let (mut peek, mut json) = (false, false);
            for arg in rest {
                match arg.as_str() {
                    "-h" | "--help" => return Ok(AgentCommand::Help),
                    "--peek" => peek = true,
                    "--json" => json = true,
                    other => return Err(format!("inbox: unknown argument: {other}")),
                }
            }
            Ok(AgentCommand::Inbox { peek, json })
        }
        "wait" => {
            let (mut from, mut timeout, mut json) = (Vec::new(), None, false);
            while i < rest.len() {
                match rest[i].as_str() {
                    "-h" | "--help" => return Ok(AgentCommand::Help),
                    "--for" => {
                        from = take_value(rest, &mut i, "--for")?
                            .split(',')
                            .map(|s| s.trim().to_string())
                            .filter(|s| !s.is_empty())
                            .collect()
                    }
                    "--timeout" => {
                        timeout = Some(
                            take_value(rest, &mut i, "--timeout")?
                                .parse::<u64>()
                                .map_err(|_| "wait: --timeout must be a number of seconds")?,
                        )
                    }
                    "--json" => json = true,
                    other => return Err(format!("wait: unknown argument: {other}")),
                }
                i += 1;
            }
            Ok(AgentCommand::Wait {
                from,
                timeout,
                json,
            })
        }
        "plan" => {
            let (mut file, mut wait) = (None, true);
            for arg in rest {
                match arg.as_str() {
                    "-h" | "--help" => return Ok(AgentCommand::Help),
                    "--no-wait" => wait = false,
                    value if !value.starts_with('-') && file.is_none() => {
                        file = Some(value.to_string())
                    }
                    other => return Err(format!("plan: unknown argument: {other}")),
                }
            }
            Ok(AgentCommand::Plan {
                file: file.ok_or("plan: path to a battleplan JSON file is required")?,
                wait,
            })
        }
        "status" => Ok(AgentCommand::Status {
            json: rest.iter().any(|a| a == "--json"),
        }),
        other => Err(format!("unknown agent command: {other}")),
    }
}

fn read_prompt_file(path: &str) -> Result<String, String> {
    if path == "-" {
        let mut buf = String::new();
        std::io::stdin()
            .read_to_string(&mut buf)
            .map_err(|e| e.to_string())?;
        return Ok(buf);
    }
    fs::read_to_string(path).map_err(|e| format!("could not read {path}: {e}"))
}

fn describe(message: &Message) -> String {
    let label = match message.kind.as_str() {
        "done" => "DONE",
        "waiting" => "WAITING FOR USER",
        "blocked" => "BLOCKED",
        "plan-decision" => "PLAN",
        _ => "INFO",
    };
    if message.text.is_empty() {
        format!("[{label}] {}", message.from)
    } else {
        format!("[{label}] {}: {}", message.from, message.text)
    }
}

fn print_messages(messages: &[Message], json: bool) {
    for message in messages {
        if json {
            println!("{}", serde_json::to_string(message).unwrap_or_default());
        } else {
            println!("{}", describe(message));
        }
    }
}

fn ensure_app_running(bus: &Bus) {
    if cfg!(test) || bus.app_alive() {
        return;
    }
    if let Ok(exe) = std::env::current_exe() {
        let mut cmd = crate::proc::hidden(exe);
        cmd.arg("--wake-orchestra");
        let _ = cmd
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn();
    }
}

pub fn run_cli(args: &[String]) -> i32 {
    let command = match parse_command(args) {
        Ok(AgentCommand::Help) => {
            println!("{AGENT_HELP}");
            return 0;
        }
        Ok(command) => command,
        Err(error) => {
            eprintln!("gitmoire agent: {error}\n\n{AGENT_HELP}");
            return 2;
        }
    };
    let bus = match Bus::default() {
        Ok(bus) => bus,
        Err(error) => {
            eprintln!("gitmoire agent: {error}");
            return 1;
        }
    };
    execute(&bus, &Identity::from_env(), command, &mut |ms| {
        std::thread::sleep(Duration::from_millis(ms))
    })
}

pub fn execute(bus: &Bus, me: &Identity, command: AgentCommand, sleep: &mut dyn FnMut(u64)) -> i32 {
    let from = if me.name.is_empty() {
        "cli"
    } else {
        me.name.as_str()
    };
    match command {
        AgentCommand::Help => {
            println!("{AGENT_HELP}");
            0
        }
        AgentCommand::Start {
            prompt,
            name,
            agent,
            model,
            role,
            worktree,
            repo,
            run,
            wake,
        } => {
            let run = run
                .or_else(|| (!me.run.is_empty()).then(|| me.run.clone()))
                .unwrap_or_else(|| "adhoc".to_string());
            let repo = repo
                .or_else(|| (!me.repo.is_empty()).then(|| me.repo.clone()))
                .unwrap_or_else(|| {
                    std::env::current_dir()
                        .map(|d| d.to_string_lossy().into_owned())
                        .unwrap_or_default()
                });
            let repo = crate::cli::resolve_path(&repo, None);
            let name = name.unwrap_or_else(|| format!("agent-{:x}", now_ms() % 0xfffff));
            let data = serde_json::json!({
                "name": name,
                "prompt": prompt,
                "agent": agent,
                "model": model,
                "role": role,
                "worktree": worktree,
                "repo": repo,
            });
            match bus.send(&run, from, "gitmoire", "start", "", wake, data) {
                Ok(_) => {
                    ensure_app_running(bus);
                    println!("started {name} (run {run})");
                    0
                }
                Err(error) => {
                    eprintln!("gitmoire agent: {error}");
                    1
                }
            }
        }
        AgentCommand::Notify {
            to,
            kind,
            text,
            wake,
            hook,
        } => {
            if hook && me.name.is_empty() {
                return 0;
            }
            let run = if me.run.is_empty() { "adhoc" } else { &me.run };
            match bus.send(run, from, &to, &kind, &text, wake, Value::Null) {
                Ok(_) => {
                    println!("sent {kind} to {to}");
                    0
                }
                Err(error) => {
                    eprintln!("gitmoire agent: {error}");
                    1
                }
            }
        }
        AgentCommand::Inbox { peek, json } => {
            let cursor = Bus::inbox_cursor_name(&me.run, from);
            let offset = bus.read_offset(&cursor);
            let (messages, next) = bus.read_from(offset);
            let mine: Vec<Message> = messages
                .into_iter()
                .filter(|m| addressed_to(m, from, &me.run))
                .collect();
            if !peek {
                bus.write_offset(&cursor, next);
            }
            if mine.is_empty() && !json {
                println!("inbox empty");
            }
            print_messages(&mine, json);
            0
        }
        AgentCommand::Wait {
            from: targets,
            timeout,
            json,
        } => {
            let mut waited = 0u64;
            let cursor = Bus::inbox_cursor_name(&me.run, from);
            let mut offset = bus.read_offset(&cursor);
            loop {
                if targets.is_empty() {
                    let (messages, next) = bus.read_from(offset);
                    offset = next;
                    let mine: Vec<Message> = messages
                        .into_iter()
                        .filter(|m| addressed_to(m, from, &me.run))
                        .collect();
                    if !mine.is_empty() {
                        bus.write_offset(&cursor, offset);
                        print_messages(&mine, json);
                        return 0;
                    }
                } else {
                    let log = bus.read_run(&me.run);
                    if let Some(blocker) = log
                        .iter()
                        .rev()
                        .find(|m| targets.contains(&m.from) && m.kind == "blocked")
                    {
                        print_messages(std::slice::from_ref(blocker), json);
                        return 4;
                    }
                    let finished: Vec<&Message> = targets
                        .iter()
                        .filter_map(|t| log.iter().rev().find(|m| &m.from == t && m.kind == "done"))
                        .collect();
                    if finished.len() == targets.len() {
                        let owned: Vec<Message> = finished.into_iter().cloned().collect();
                        print_messages(&owned, json);
                        return 0;
                    }
                }
                if timeout.is_some_and(|t| waited >= t * 1000) {
                    eprintln!("gitmoire agent: wait timed out");
                    return 124;
                }
                sleep(500);
                waited += 500;
            }
        }
        AgentCommand::Plan { file, wait } => {
            let raw = match fs::read_to_string(&file) {
                Ok(raw) => raw,
                Err(error) => {
                    eprintln!("gitmoire agent: could not read {file}: {error}");
                    return 1;
                }
            };
            let plan: Plan = match serde_json::from_str(&raw) {
                Ok(plan) => plan,
                Err(error) => {
                    eprintln!("gitmoire agent: invalid battleplan JSON: {error}");
                    return 1;
                }
            };
            if let Err(error) = validate_plan(&plan) {
                eprintln!("gitmoire agent: invalid battleplan: {error}");
                return 1;
            }
            let run = if me.run.is_empty() { "adhoc" } else { &me.run };
            let data = serde_json::to_value(&plan).unwrap_or(Value::Null);
            let sent = match bus.send(run, from, "user", "plan", &plan.summary, false, data) {
                Ok(message) => message,
                Err(error) => {
                    eprintln!("gitmoire agent: {error}");
                    return 1;
                }
            };
            ensure_app_running(bus);
            if !wait {
                println!("battleplan submitted; await approval with: gitmoire agent wait");
                return 0;
            }
            println!("battleplan submitted — waiting for the user to approve it in gitmoire…");
            loop {
                let decision = bus.read_run(run).into_iter().find(|m| {
                    m.kind == "plan-decision"
                        && m.data.get("planId").and_then(Value::as_str) == Some(sent.id.as_str())
                });
                if let Some(decision) = decision {
                    let approved =
                        decision.data.get("approved").and_then(Value::as_bool) == Some(true);
                    println!("{}", describe(&decision));
                    return if approved { 0 } else { 1 };
                }
                sleep(500);
            }
        }
        AgentCommand::Status { json } => {
            let log = bus.read_run(&me.run);
            let mut latest: Vec<Message> = Vec::new();
            for message in log
                .into_iter()
                .filter(|m| matches!(m.kind.as_str(), "done" | "waiting" | "blocked" | "info"))
            {
                latest.retain(|m| m.from != message.from);
                latest.push(message);
            }
            if latest.is_empty() && !json {
                println!("no agent has reported yet");
            }
            print_messages(&latest, json);
            0
        }
    }
}

#[derive(Default)]
struct Delivery {
    ready: bool,
    buffer: Vec<Message>,
}

#[derive(Default)]
pub struct OrchestraState {
    delivery: Mutex<Delivery>,
}

pub fn spawn_tail(app: AppHandle, state: std::sync::Arc<OrchestraState>) {
    let bus = match Bus::default() {
        Ok(bus) => bus,
        Err(error) => {
            eprintln!(
                "[orchestra] message bus unavailable, agent messages will not arrive: {error}"
            );
            return;
        }
    };
    std::thread::spawn(move || {
        let mut offset = bus.read_offset(APP_CURSOR_FILE);
        loop {
            bus.beat();
            let (messages, next) = bus.read_from(offset);
            if next != offset {
                offset = next;
                bus.write_offset(APP_CURSOR_FILE, offset);
            }
            let cutoff = now_ms().saturating_sub(REPLAY_WINDOW_MS);
            for message in messages.into_iter().filter(|m| m.ts >= cutoff) {
                let mut delivery = state
                    .delivery
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner);
                if delivery.ready {
                    let _ = app.emit(EVENT, &message);
                } else {
                    delivery.buffer.push(message);
                }
            }
            std::thread::sleep(POLL);
        }
    });
}

#[tauri::command]
pub fn orchestra_drain(state: tauri::State<'_, std::sync::Arc<OrchestraState>>) -> Vec<Message> {
    let mut delivery = state
        .delivery
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    delivery.ready = true;
    std::mem::take(&mut delivery.buffer)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn orchestra_send(
    run: String,
    from: String,
    to: String,
    kind: String,
    text: String,
    wake: Option<bool>,
    data: Option<Value>,
) -> AppResult<Message> {
    if !KINDS.contains(&kind.as_str()) {
        return Err(AppError::other(format!("unknown message kind: {kind}")));
    }
    let bus = Bus::default().map_err(AppError::other)?;
    bus.send(
        &run,
        &from,
        &to,
        &kind,
        &text,
        wake.unwrap_or(false),
        data.unwrap_or(Value::Null),
    )
    .map_err(AppError::other)
}

#[tauri::command]
pub fn orchestra_history(run: String) -> AppResult<Vec<Message>> {
    let bus = Bus::default().map_err(AppError::other)?;
    Ok(bus.read_run(&run))
}

#[tauri::command]
pub fn orchestra_write_file(run: String, name: String, contents: String) -> AppResult<String> {
    let safe_run = slugify(&run);
    let safe_name = slugify(&name);
    if safe_run.is_empty() || safe_name.is_empty() {
        return Err(AppError::other("invalid run or file name"));
    }
    let bus = Bus::default().map_err(AppError::other)?;
    let dir = bus.dir.join("runs").join(safe_run);
    fs::create_dir_all(&dir)?;
    let path = dir.join(format!("{safe_name}.md"));
    fs::write(&path, contents)?;
    Ok(path.to_string_lossy().into_owned())
}

pub const SKILL_BODY: &str = include_str!("../skills/gitmoire-orchestration/SKILL.md");

pub const OPENCODE_PLUGIN_NAME: &str = "gitmoire-notify";
pub const OPENCODE_PLUGIN_SERVER: &str = include_str!("../plugins/gitmoire-notify/index.ts");
pub const OPENCODE_PLUGIN_TUI: &str = include_str!("../plugins/gitmoire-notify/tui.ts");

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpencodePluginStatus {
    pub installed: bool,
    pub path: String,
}

pub fn opencode_plugins_dir() -> Option<PathBuf> {
    if let Some(base) = std::env::var_os("XDG_CONFIG_HOME").filter(|value| !value.is_empty()) {
        return Some(PathBuf::from(base).join("opencode").join("plugins"));
    }
    crate::ai_cli::home_dir().map(|home| home.join(".config").join("opencode").join("plugins"))
}

fn opencode_plugin_dir() -> Option<PathBuf> {
    opencode_plugins_dir().map(|dir| dir.join(OPENCODE_PLUGIN_NAME))
}

fn opencode_plugin_files() -> Vec<(PathBuf, &'static str)> {
    opencode_plugin_dir()
        .map(|dir| {
            vec![
                (dir.join("index.ts"), OPENCODE_PLUGIN_SERVER),
                (dir.join("tui.ts"), OPENCODE_PLUGIN_TUI),
            ]
        })
        .unwrap_or_default()
}

#[tauri::command]
pub fn orchestra_opencode_plugin_status() -> OpencodePluginStatus {
    let dir = opencode_plugin_dir();
    let files = opencode_plugin_files();
    let installed = !files.is_empty()
        && files
            .iter()
            .all(|(path, body)| fs::read_to_string(path).is_ok_and(|found| found == *body));
    OpencodePluginStatus {
        installed,
        path: dir
            .map(|d| d.to_string_lossy().into_owned())
            .unwrap_or_default(),
    }
}

#[tauri::command]
pub fn orchestra_install_opencode_plugin() -> AppResult<OpencodePluginStatus> {
    let dir = opencode_plugin_dir()
        .ok_or_else(|| AppError::other("could not find your home directory"))?;
    fs::create_dir_all(&dir)?;
    for (path, body) in opencode_plugin_files() {
        fs::write(path, body)?;
    }
    Ok(OpencodePluginStatus {
        installed: true,
        path: dir.to_string_lossy().into_owned(),
    })
}

fn cursor_hooks_path() -> Option<PathBuf> {
    crate::ai_cli::home_dir().map(|home| home.join(".cursor").join("hooks.json"))
}

fn cursor_hook_command(exe: &str) -> String {
    format!(
        "\"{}\" _agent notify --to user --status done --hook",
        exe.replace('\\', "/")
    )
}

/// Merges a `stop` hook into Cursor's user-level hooks.json. The hook is a no-op outside
/// gitmoire-launched sessions (it exits early when `$GITMOIRE_AGENT` is unset).
fn merge_cursor_hooks(existing: Option<&str>, command: &str) -> Result<String, String> {
    let mut root: Value = match existing.map(str::trim).filter(|t| !t.is_empty()) {
        Some(text) => serde_json::from_str(text).map_err(|e| format!("hooks.json: {e}"))?,
        None => serde_json::json!({}),
    };
    let obj = root.as_object_mut().ok_or("hooks.json is not an object")?;
    obj.entry("version").or_insert(serde_json::json!(1));
    let hooks = obj
        .entry("hooks")
        .or_insert_with(|| serde_json::json!({}))
        .as_object_mut()
        .ok_or("hooks.json: `hooks` is not an object")?;
    let stop = hooks
        .entry("stop")
        .or_insert_with(|| serde_json::json!([]))
        .as_array_mut()
        .ok_or("hooks.json: `stop` is not an array")?;
    let ours = |h: &Value| {
        h.get("command")
            .and_then(Value::as_str)
            .is_some_and(|c| c.contains("_agent notify") && c.contains("--hook"))
    };
    stop.retain(|h| !ours(h));
    stop.push(serde_json::json!({ "command": command }));
    serde_json::to_string_pretty(&root).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn orchestra_install_cursor_hooks() -> AppResult<()> {
    let path =
        cursor_hooks_path().ok_or_else(|| AppError::other("could not find your home directory"))?;
    let exe = std::env::current_exe()?;
    let command = cursor_hook_command(&exe.to_string_lossy());
    let existing = fs::read_to_string(&path).ok();
    let merged = merge_cursor_hooks(existing.as_deref(), &command).map_err(AppError::other)?;
    if existing.as_deref() == Some(merged.as_str()) {
        return Ok(());
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, merged)?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillStatus {
    pub installed: bool,
    pub path: String,
}

fn skill_file() -> Option<PathBuf> {
    crate::ai_cli::home_dir().map(|h| {
        h.join(".claude")
            .join("skills")
            .join("gitmoire-orchestration")
            .join("SKILL.md")
    })
}

#[tauri::command]
pub fn orchestra_skill_status() -> SkillStatus {
    match skill_file() {
        Some(path) => SkillStatus {
            installed: fs::read_to_string(&path).is_ok_and(|s| s == SKILL_BODY),
            path: path.to_string_lossy().into_owned(),
        },
        None => SkillStatus {
            installed: false,
            path: String::new(),
        },
    }
}

#[tauri::command]
pub fn orchestra_install_skill() -> AppResult<SkillStatus> {
    let path = skill_file().ok_or_else(|| AppError::other("could not find your home directory"))?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::write(&path, SKILL_BODY)?;
    Ok(SkillStatus {
        installed: true,
        path: path.to_string_lossy().into_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    fn temp_bus(tag: &str) -> Bus {
        let dir = std::env::temp_dir().join(format!(
            "gitmoire-orchestra-test-{tag}-{}-{}",
            std::process::id(),
            now_ms()
        ));
        Bus::new(dir)
    }

    fn me(name: &str, run: &str) -> Identity {
        Identity {
            name: name.into(),
            run: run.into(),
            repo: String::new(),
        }
    }

    #[test]
    fn parses_start() {
        let cmd = parse_command(&args(&[
            "start",
            "--prompt",
            "do it",
            "--name",
            "api-1",
            "--worktree",
            "feat/x",
        ]))
        .unwrap();
        match cmd {
            AgentCommand::Start {
                prompt,
                name,
                worktree,
                ..
            } => {
                assert_eq!(prompt, "do it");
                assert_eq!(name.as_deref(), Some("api-1"));
                assert_eq!(worktree.as_deref(), Some("feat/x"));
            }
            other => panic!("unexpected {other:?}"),
        }
    }

    #[test]
    fn start_accepts_role_and_model() {
        let cmd = parse_command(&args(&[
            "start",
            "--prompt",
            "review",
            "--role",
            "reviewer",
            "--model",
            "claude-opus-5-5",
        ]))
        .unwrap();
        match cmd {
            AgentCommand::Start { role, model, .. } => {
                assert_eq!(role.as_deref(), Some("reviewer"));
                assert_eq!(model.as_deref(), Some("claude-opus-5-5"));
            }
            other => panic!("unexpected {other:?}"),
        }
        assert!(parse_command(&args(&["start", "--prompt", "x", "--role", "boss"])).is_err());
        assert!(parse_command(&args(&["start", "--prompt", "x", "--model", "--yolo"])).is_err());
        assert!(parse_command(&args(&["start", "--prompt", "x", "--model", "a b"])).is_err());
        for role in ["orchestrator", "planner", "developer", "fixer"] {
            assert!(parse_command(&args(&["start", "--prompt", "x", "--role", role])).is_ok());
        }
    }

    #[test]
    fn start_requires_prompt_and_valid_name() {
        assert!(parse_command(&args(&["start"])).is_err());
        assert!(parse_command(&args(&["start", "--prompt", "x", "--name", "Bad Name"])).is_err());
    }

    #[test]
    fn notify_joins_text_and_checks_status() {
        let cmd = parse_command(&args(&[
            "notify",
            "--to",
            "orchestrator",
            "--status",
            "done",
            "all",
            "green",
        ]))
        .unwrap();
        assert_eq!(
            cmd,
            AgentCommand::Notify {
                to: "orchestrator".into(),
                kind: "done".into(),
                text: "all green".into(),
                wake: false,
                hook: false
            }
        );
        let hooked = parse_command(&args(&[
            "notify",
            "--to",
            "user",
            "--status",
            "waiting",
            "--hook",
            "{\"x\":1}",
        ]))
        .unwrap();
        assert_eq!(
            hooked,
            AgentCommand::Notify {
                to: "user".into(),
                kind: "waiting".into(),
                text: "Needs your input".into(),
                wake: false,
                hook: true
            }
        );
        assert!(parse_command(&args(&["notify", "--to", "a", "--status", "nope"])).is_err());
    }

    #[test]
    fn plan_validation() {
        let task = |id: &str, deps: &[&str]| PlanTask {
            id: id.into(),
            title: id.into(),
            prompt: "p".into(),
            agent: None,
            branch: None,
            isolated: true,
            depends_on: deps.iter().map(|s| s.to_string()).collect(),
        };
        let ok = Plan {
            summary: "s".into(),
            tasks: vec![task("a", &[]), task("b", &["a"])],
        };
        assert!(validate_plan(&ok).is_ok());
        let dup = Plan {
            summary: "s".into(),
            tasks: vec![task("a", &[]), task("a", &[])],
        };
        assert!(validate_plan(&dup).is_err());
        let unknown = Plan {
            summary: "s".into(),
            tasks: vec![task("a", &["zzz"])],
        };
        assert!(validate_plan(&unknown).is_err());
        let reserved = Plan {
            summary: "s".into(),
            tasks: vec![task("orchestrator", &[])],
        };
        assert!(validate_plan(&reserved).is_err());
        assert!(validate_plan(&Plan {
            summary: "s".into(),
            tasks: vec![]
        })
        .is_err());
    }

    #[test]
    fn skill_has_frontmatter() {
        assert!(SKILL_BODY.starts_with(
            "---
name: gitmoire-orchestration
"
        ));
    }

    #[test]
    fn opencode_plugin_reports_turns_and_permissions() {
        assert!(OPENCODE_PLUGIN_TUI.contains("GITMOIRE_AGENT"));
        assert!(OPENCODE_PLUGIN_TUI.contains("permission.asked"));
        assert!(OPENCODE_PLUGIN_TUI.contains("session.idle"));
        assert!(OPENCODE_PLUGIN_TUI.contains("_agent"));
        assert!(OPENCODE_PLUGIN_SERVER.contains("Plugin.define"));
    }

    #[test]
    fn cursor_hooks_merge_keeps_user_hooks_and_is_idempotent() {
        let existing = r#"{"version":1,"hooks":{"stop":[{"command":"mine"}],"afterFileEdit":[{"command":"fmt"}]}}"#;
        let once = merge_cursor_hooks(Some(existing), "\"x\" _agent notify --hook").unwrap();
        let twice = merge_cursor_hooks(Some(&once), "\"x\" _agent notify --hook").unwrap();
        assert_eq!(once, twice);
        assert!(once.contains("mine") && once.contains("afterFileEdit"));
        assert!(merge_cursor_hooks(Some("[]"), "c").is_err());
    }

    #[test]
    fn slugify_cleans_names() {
        assert_eq!(slugify("Fix the API!"), "fix-the-api");
        assert!(is_slug("api-2"));
        assert!(!is_slug("-x"));
        assert!(!is_slug("A"));
    }

    #[test]
    fn read_from_only_returns_complete_lines() {
        let bus = temp_bus("partial");
        bus.send("r", "a", "b", "info", "one", false, Value::Null)
            .unwrap();
        let (first, offset) = bus.read_from(0);
        assert_eq!(first.len(), 1);
        let mut file = OpenOptions::new()
            .append(true)
            .open(bus.log_path())
            .unwrap();
        file.write_all(b"{\"id\":\"x\"").unwrap();
        let (second, same) = bus.read_from(offset);
        assert!(second.is_empty());
        assert_eq!(same, offset);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn inbox_is_per_agent_and_advances() {
        let bus = temp_bus("inbox");
        bus.send("r", "worker", "boss", "done", "ok", false, Value::Null)
            .unwrap();
        bus.send("r", "worker", "other", "info", "no", false, Value::Null)
            .unwrap();
        let mut nap = |_| {};
        assert_eq!(
            execute(
                &bus,
                &me("boss", "r"),
                AgentCommand::Inbox {
                    peek: false,
                    json: true
                },
                &mut nap
            ),
            0
        );
        let offset = bus.read_offset(&Bus::inbox_cursor_name("r", "boss"));
        assert!(offset > 0);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn wait_returns_when_targets_done_and_flags_blocked() {
        let bus = temp_bus("wait");
        bus.send("r", "a", "boss", "done", "", false, Value::Null)
            .unwrap();
        bus.send("r", "b", "boss", "done", "", false, Value::Null)
            .unwrap();
        let mut nap = |_| {};
        let cmd = AgentCommand::Wait {
            from: vec!["a".into(), "b".into()],
            timeout: Some(1),
            json: true,
        };
        assert_eq!(execute(&bus, &me("boss", "r"), cmd, &mut nap), 0);

        let pending = AgentCommand::Wait {
            from: vec!["a".into(), "c".into()],
            timeout: Some(1),
            json: true,
        };
        assert_eq!(
            execute(&bus, &me("boss", "r"), pending.clone(), &mut nap),
            124
        );
        bus.send("r", "c", "boss", "blocked", "stuck", false, Value::Null)
            .unwrap();
        assert_eq!(execute(&bus, &me("boss", "r"), pending, &mut nap), 4);
        let _ = fs::remove_dir_all(&bus.dir);
    }

    #[test]
    fn plan_waits_for_decision() {
        let bus = temp_bus("plan");
        let file = bus.dir.join("plan.json");
        fs::create_dir_all(&bus.dir).unwrap();
        fs::write(
            &file,
            r#"{"summary":"s","tasks":[{"id":"a","title":"A","prompt":"do a"}]}"#,
        )
        .unwrap();
        let bus_dir = bus.dir.clone();
        let mut approved = false;
        let mut nap = |_: u64| {
            if !approved {
                approved = true;
                let b = Bus::new(bus_dir.clone());
                let plan_id = b
                    .read_run("r")
                    .into_iter()
                    .find(|m| m.kind == "plan")
                    .unwrap()
                    .id;
                b.send(
                    "r",
                    "gitmoire",
                    "boss",
                    "plan-decision",
                    "approved",
                    false,
                    serde_json::json!({ "planId": plan_id, "approved": true }),
                )
                .unwrap();
            }
        };
        let code = execute(
            &bus,
            &me("boss", "r"),
            AgentCommand::Plan {
                file: file.to_string_lossy().into_owned(),
                wait: true,
            },
            &mut nap,
        );
        assert_eq!(code, 0);
        let _ = fs::remove_dir_all(&bus.dir);
    }
}
