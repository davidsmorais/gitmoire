use std::collections::HashMap;
use std::path::PathBuf;

use serde::Serialize;

use crate::cli::{CleanupOptions, CommitOptions, DiscardOptions, YoloOptions};
use crate::core::types::{BranchInfo, FileStatus};
use crate::error::{AppError, AppResult};

pub const GITMOJI_PREFIXES: &[(&str, &str)] = &[
    ("✨", "feat"),
    ("🐛", "fix"),
    ("📝", "docs"),
    ("🎨", "style"),
    ("♻️", "refactor"),
    ("⚡", "perf"),
    ("✅", "test"),
    ("🔧", "chore"),
    ("🚀", "ci"),
    ("🔥", "remove"),
    ("🚧", "wip"),
    ("💚", "build"),
];

pub const NO_PREFIX_CHOICE: &str = "(no prefix)";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PrefixList {
    pub id: String,
    pub name: String,
    pub values: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileSelection {
    pub all: bool,
    pub amend: bool,
    pub indices: Vec<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CommitOutcome {
    pub new_oid: String,
    pub pre_oid: Option<String>,
    pub amended: bool,
    pub message: String,
    pub files: usize,
    pub additions: u64,
    pub deletions: u64,
}

pub fn default_prefix_list() -> PrefixList {
    PrefixList {
        id: "type".to_string(),
        name: "type".to_string(),
        values: GITMOJI_PREFIXES
            .iter()
            .map(|(emoji, label)| format!("{emoji} {label}"))
            .collect(),
    }
}

pub fn split_commit_message(message: &str) -> (String, String) {
    let normalized = message.replace("\r\n", "\n");
    match normalized.find('\n') {
        None => (normalized, String::new()),
        Some(index) => {
            let summary = normalized[..index].to_string();
            let rest = &normalized[index + 1..];
            let body = rest.strip_prefix('\n').unwrap_or(rest).to_string();
            (summary, body)
        }
    }
}

pub fn join_commit_message(summary: &str, body: &str) -> String {
    let line = summary.replace("\r\n", " ").replace('\n', " ");
    if body.is_empty() {
        line
    } else {
        format!("{line}\n\n{body}")
    }
}

fn replace_tokens(template: &str, by_name: &HashMap<String, String>) -> String {
    let mut out = String::new();
    let mut rest = template;
    while let Some(start) = rest.find('<') {
        match rest[start + 1..].find('>') {
            None => break,
            Some(end_rel) => {
                let inner = &rest[start + 1..start + 1 + end_rel];
                if inner.contains('<') || inner.contains('>') || inner.is_empty() {
                    out.push_str(&rest[..start + 1]);
                    rest = &rest[start + 1..];
                } else {
                    let key = inner.trim().to_lowercase();
                    match by_name.get(&key) {
                        Some(value) => {
                            out.push_str(&rest[..start]);
                            out.push_str(value);
                        }
                        None => {
                            out.push_str(&rest[..start + 1 + end_rel + 1]);
                        }
                    }
                    rest = &rest[start + 1 + end_rel + 1..];
                }
            }
        }
    }
    out.push_str(rest);
    out
}

fn remove_empty_groups(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::new();
    let mut index = 0;
    while index < chars.len() {
        let closer = match chars[index] {
            '(' => ')',
            '[' => ']',
            '{' => '}',
            other => {
                out.push(other);
                index += 1;
                continue;
            }
        };
        let mut end = index + 1;
        while end < chars.len() && chars[end].is_whitespace() {
            end += 1;
        }
        if end < chars.len() && chars[end] == closer {
            index = end + 1;
        } else {
            out.push(chars[index]);
            index += 1;
        }
    }
    out
}

pub fn render_commit_prefix(lists: &[PrefixList], values: &[&str], template: &str) -> String {
    let selected: Vec<String> = lists
        .iter()
        .enumerate()
        .map(|(index, _)| values.get(index).copied().unwrap_or("").trim().to_string())
        .collect();
    if selected.iter().all(|value| value.is_empty()) {
        return String::new();
    }
    let trimmed = template.trim();
    if trimmed.is_empty() {
        let joined = selected
            .iter()
            .filter(|value| !value.is_empty())
            .cloned()
            .collect::<Vec<_>>()
            .join(" ");
        if joined.is_empty() {
            return String::new();
        }
        return format!("{joined}:");
    }
    let mut by_name: HashMap<String, String> = HashMap::new();
    for (list, value) in lists.iter().zip(selected.iter()) {
        let name = list.name.trim().to_lowercase();
        if !name.is_empty() {
            by_name.insert(name, value.clone());
        }
    }
    let replaced = replace_tokens(trimmed, &by_name);
    let collapsed = remove_empty_groups(&replaced);
    collapsed.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn apply_commit_prefix(prefix: &str, message: &str) -> String {
    let head = prefix.trim_end().to_string();
    if head.is_empty() {
        return message.to_string();
    }
    let separator = if head.ends_with(['-', '/', '_', '.']) {
        ""
    } else {
        " "
    };
    let (summary, body) = split_commit_message(message);
    let trimmed = summary.trim();
    let line = if trimmed.is_empty() {
        head
    } else {
        format!("{head}{separator}{trimmed}")
    };
    join_commit_message(&line, &body)
}

fn staged_glyph(kind: &str) -> char {
    match kind {
        "new" => 'A',
        "modified" => 'M',
        "deleted" => 'D',
        "renamed" => 'R',
        "typechange" => 'T',
        _ => '?',
    }
}

fn unstaged_glyph(kind: &str) -> char {
    match kind {
        "untracked" => '?',
        "modified" => 'M',
        "deleted" => 'D',
        "renamed" => 'R',
        "typechange" => 'T',
        "conflicted" => 'U',
        _ => '?',
    }
}

pub fn format_changed_files(files: &[FileStatus]) -> Vec<String> {
    files
        .iter()
        .enumerate()
        .map(|(index, file)| {
            let staged = file.staged.as_deref().map(staged_glyph).unwrap_or(' ');
            let unstaged = file.unstaged.as_deref().map(unstaged_glyph).unwrap_or(' ');
            format!("{:>3} {staged}{unstaged} {}", index + 1, file.path)
        })
        .collect()
}

pub fn parse_file_selection(input: &str, count: usize) -> Result<FileSelection, String> {
    let mut selection = FileSelection {
        all: false,
        amend: false,
        indices: Vec::new(),
    };
    let mut seen_token = false;
    for raw in input.split([',', ' ', '\t']) {
        let token = raw.trim().to_lowercase();
        if token.is_empty() {
            continue;
        }
        seen_token = true;
        if token == "a" || token == "all" {
            selection.all = true;
        } else if token == "e" || token == "amend" {
            selection.amend = true;
        } else if let Ok(number) = token.parse::<usize>() {
            if number < 1 || number > count {
                return Err(format!("file number {number} is out of range (1-{count})"));
            }
            if !selection.indices.contains(&(number - 1)) {
                selection.indices.push(number - 1);
            }
        } else {
            return Err(format!(
                "cannot parse '{raw}': use numbers like 1,2 with a=all and e=amend"
            ));
        }
    }
    if !seen_token {
        return Err("no files chosen: pick numbers like 1,2 or a for all".to_string());
    }
    selection.indices.sort_unstable();
    Ok(selection)
}

pub(crate) fn default_config_dir() -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        let home = std::env::var_os("HOME")?;
        Some(
            PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join("dev.gitmoire.app"),
        )
    }
    #[cfg(target_os = "windows")]
    {
        let roaming = std::env::var_os("APPDATA")?;
        Some(PathBuf::from(roaming).join("dev.gitmoire.app"))
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let base = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))?;
        Some(base.join("dev.gitmoire.app"))
    }
}

fn ensure_config_dir() {
    if crate::core::accounts::CONFIG_DIR.get().is_some() {
        return;
    }
    if let Some(dir) = default_config_dir() {
        let _ = crate::core::accounts::CONFIG_DIR.set(dir);
    }
}

pub fn perform_commit(
    path: &str,
    selection: &FileSelection,
    files: &[FileStatus],
    prefix: &str,
    message: &str,
    amend: bool,
) -> AppResult<CommitOutcome> {
    if selection.all {
        crate::core::stage::stage_all(path)?;
    } else {
        for index in &selection.indices {
            let file = files
                .get(*index)
                .ok_or_else(|| AppError::other("the file list changed; run the wizard again"))?;
            crate::core::stage::stage_file(path, &file.path)?;
        }
    }
    let pre_oid = crate::core::repo::info(path)?.head_oid;
    let full = apply_commit_prefix(prefix, message);
    let new_oid = if amend {
        let keep = message.trim().is_empty();
        crate::core::commit::amend(path, if keep { None } else { Some(&full) }, false, false)?
    } else {
        if message.trim().is_empty() {
            return Err(AppError::other("commit message is required"));
        }
        crate::core::commit::commit(path, &full, false)?
    };
    let committed = crate::core::diff::commit_files(path, &new_oid)?;
    let mut additions: u64 = 0;
    let mut deletions: u64 = 0;
    for file in &committed {
        additions += u64::from(file.additions);
        deletions += u64::from(file.deletions);
    }
    Ok(CommitOutcome {
        new_oid,
        pre_oid,
        amended: amend,
        message: full,
        files: committed.len(),
        additions,
        deletions,
    })
}

fn print_dry_run(
    root: &str,
    files: &[FileStatus],
    head_oid: Option<&str>,
    options: &CommitOptions,
    amend_hint: bool,
) {
    println!("Dry run: no changes made.");
    println!("Repository: {root}");
    match head_oid {
        Some(oid) => println!("HEAD: {oid}"),
        None => println!("HEAD: unborn (no commits yet)"),
    }
    println!("Changed files ({}):", files.len());
    for line in format_changed_files(files) {
        println!("{line}");
    }
    let scope = if amend_hint {
        "would amend HEAD keeping its message"
    } else {
        "would create a regular commit"
    };
    if options.no_prefix {
        println!("{scope} with no prefix.");
    } else if let Some(prefix) = &options.prefix {
        println!("{scope} with prefix '{prefix}'.");
    } else {
        println!("{scope}; the prefix picker would be offered.");
    }
}

fn prompt_selection(count: usize) -> Result<FileSelection, String> {
    loop {
        let input = inquire::Text::new("files (1,2 / a=all / e=amend):")
            .prompt()
            .map_err(|error| format!("file prompt failed: {error}"))?;
        match parse_file_selection(&input, count) {
            Ok(selection) => return Ok(selection),
            Err(reason) => eprintln!("gitmoire: commit: {reason}"),
        }
    }
}

fn prompt_prefix(options: &CommitOptions) -> Result<String, String> {
    if options.no_prefix {
        return Ok(String::new());
    }
    if let Some(prefix) = &options.prefix {
        return Ok(prefix.clone());
    }
    let list = default_prefix_list();
    let mut choices = vec![NO_PREFIX_CHOICE.to_string()];
    choices.extend(list.values.iter().cloned());
    let picked = inquire::Select::new("prefix:", choices)
        .prompt()
        .map_err(|error| format!("prefix prompt failed: {error}"))?;
    if picked == NO_PREFIX_CHOICE {
        Ok(String::new())
    } else {
        Ok(render_commit_prefix(&[list], &[&picked], ""))
    }
}

fn prompt_message(amend: bool) -> Result<String, String> {
    loop {
        let prompt = if amend {
            "message (empty = keep HEAD message):"
        } else {
            "message (required, 50/72 hint):"
        };
        let input = inquire::Text::new(prompt)
            .prompt()
            .map_err(|error| format!("message prompt failed: {error}"))?;
        if amend || !input.trim().is_empty() {
            return Ok(input);
        }
        eprintln!("gitmoire: commit: message is required");
    }
}

pub fn run_commit(path: &str, options: &CommitOptions) -> i32 {
    ensure_config_dir();
    let root = match crate::core::repo::discover(path) {
        Ok(root) => root,
        Err(error) => {
            eprintln!("gitmoire: commit: {error}");
            return 1;
        }
    };
    let status = match crate::core::repo::status(&root) {
        Ok(status) => status,
        Err(error) => {
            eprintln!("gitmoire: commit: {error}");
            return 1;
        }
    };
    if status.files.is_empty() {
        println!("nothing to commit, working tree clean");
        return 1;
    }
    if options.dry_run {
        let head = crate::core::repo::info(&root)
            .ok()
            .and_then(|info| info.head_oid);
        print_dry_run(&root, &status.files, head.as_deref(), options, false);
        return 0;
    }
    if !std::io::IsTerminal::is_terminal(&std::io::stdin()) {
        eprintln!(
            "gitmoire: commit: needs an interactive terminal; refusing to prompt on piped stdin. Use --dry-run for non-interactive runs."
        );
        return 2;
    }
    for line in format_changed_files(&status.files) {
        println!("{line}");
    }
    let selection = match prompt_selection(status.files.len()) {
        Ok(selection) => selection,
        Err(reason) => {
            eprintln!("gitmoire: commit: {reason}");
            return 1;
        }
    };
    if selection.amend {
        let info = match crate::core::repo::info(&root) {
            Ok(info) => info,
            Err(error) => {
                eprintln!("gitmoire: commit: {error}");
                return 1;
            }
        };
        match info.head_oid {
            Some(oid) => {
                let summary = crate::core::history::single(&root, &oid)
                    .map(|commit| commit.summary)
                    .unwrap_or_default();
                if summary.is_empty() {
                    println!("Amending HEAD {}", &oid[..8.min(oid.len())]);
                } else {
                    println!("Amending HEAD {} {summary}", &oid[..8.min(oid.len())]);
                }
            }
            None => {
                eprintln!("gitmoire: commit: nothing to amend: repository has no commits");
                return 1;
            }
        }
    }
    let prefix = match prompt_prefix(options) {
        Ok(prefix) => prefix,
        Err(reason) => {
            eprintln!("gitmoire: commit: {reason}");
            return 1;
        }
    };
    let message = match prompt_message(selection.amend) {
        Ok(message) => message,
        Err(reason) => {
            eprintln!("gitmoire: commit: {reason}");
            return 1;
        }
    };
    match perform_commit(
        &root,
        &selection,
        &status.files,
        &prefix,
        &message,
        selection.amend,
    ) {
        Ok(outcome) => {
            let verb = if outcome.amended {
                "Amended"
            } else {
                "Created"
            };
            println!("{verb} {}", outcome.new_oid);
            if let Some(first) = outcome.message.lines().next() {
                if !first.is_empty() {
                    println!("{first}");
                }
            }
            println!(
                "{} file(s) changed, +{} -{}",
                outcome.files, outcome.additions, outcome.deletions
            );
            match outcome.pre_oid {
                Some(oid) => println!("Undo: git reset --soft {oid}"),
                None => println!("Undo: none (this created the first commit)"),
            }
            0
        }
        Err(error) => {
            eprintln!("gitmoire: commit: {error}");
            1
        }
    }
}

pub fn yolo_block_reason(branches: &[BranchInfo]) -> Option<String> {
    let head = branches
        .iter()
        .find(|branch| branch.is_head && !branch.is_remote)?;
    let upstream = head.upstream.as_ref()?;
    if head.ahead == 0 {
        return None;
    }
    let noun = if head.ahead == 1 { "commit" } else { "commits" };
    Some(format!(
        "Yolo blocked — {} is {} {noun} ahead of {upstream}; amending would rewrite published commits",
        head.name, head.ahead
    ))
}

pub fn perform_yolo(path: &str) -> AppResult<(String, String)> {
    let pre_oid = crate::core::repo::info(path)?
        .head_oid
        .ok_or_else(|| AppError::other("nothing to amend: repository has no commits"))?;
    let new_oid = crate::core::commit::amend(path, None, true, false)?;
    Ok((new_oid, pre_oid))
}

fn print_yolo_dry_run(root: &str, pre_oid: &str, branches: &[BranchInfo]) {
    println!("Dry run: no changes made.");
    println!("Repository: {root}");
    println!("HEAD: {pre_oid}");
    println!("would amend HEAD keeping its message (hooks skipped).");
    match yolo_block_reason(branches) {
        Some(reason) => println!("warning: {reason}"),
        None => println!("upstream check: clean (no published commits would be rewritten)."),
    }
}

pub fn run_yolo(path: &str, options: &YoloOptions) -> i32 {
    ensure_config_dir();
    let root = match crate::core::repo::discover(path) {
        Ok(root) => root,
        Err(error) => {
            eprintln!("gitmoire: yolo: {error}");
            return 1;
        }
    };
    let pre_oid = match crate::core::repo::info(&root) {
        Ok(info) => info.head_oid,
        Err(error) => {
            eprintln!("gitmoire: yolo: {error}");
            return 1;
        }
    };
    let pre_oid = match pre_oid {
        Some(oid) => oid,
        None => {
            eprintln!("gitmoire: yolo: nothing to amend: repository has no commits");
            return 1;
        }
    };
    let branches = match crate::core::branch::list(&root) {
        Ok(branches) => branches,
        Err(error) => {
            eprintln!("gitmoire: yolo: {error}");
            return 1;
        }
    };
    if options.dry_run {
        print_yolo_dry_run(&root, &pre_oid, &branches);
        return 0;
    }
    if let Some(reason) = yolo_block_reason(&branches) {
        if !options.force {
            eprintln!("gitmoire: yolo: {reason} — use --force to override with confirm");
            return 1;
        }
        if !std::io::IsTerminal::is_terminal(&std::io::stdin()) {
            eprintln!("gitmoire: yolo: needs an interactive terminal; refusing to prompt on piped stdin. Use --dry-run for non-interactive runs.");
            return 2;
        }
        let confirmed = inquire::Confirm::new(
            "Branch is ahead of upstream; amending would rewrite published commits. Continue?",
        )
        .with_default(false)
        .prompt();
        match confirmed {
            Ok(true) => {}
            Ok(false) => {
                eprintln!("gitmoire: yolo: {reason}");
                return 1;
            }
            Err(error) => {
                eprintln!("gitmoire: yolo: confirm prompt failed: {error}");
                return 1;
            }
        }
    }
    match perform_yolo(&root) {
        Ok((new_oid, pre)) => {
            println!("Amended HEAD (hooks skipped) {new_oid}");
            println!("Undo: git reset --soft {pre}");
            0
        }
        Err(error) => {
            eprintln!("gitmoire: yolo: {error}");
            1
        }
    }
}

pub fn discard_scope_label(options: &DiscardOptions) -> &'static str {
    if options.staged_only {
        "staged changes only"
    } else if options.unstaged_only {
        "unstaged changes only"
    } else {
        "all changes"
    }
}

pub fn discard_targets(files: &[FileStatus], options: &DiscardOptions) -> Vec<FileStatus> {
    files
        .iter()
        .filter(|file| {
            if options.staged_only {
                file.staged.is_some()
            } else if options.unstaged_only {
                file.unstaged.is_some()
            } else {
                true
            }
        })
        .cloned()
        .collect()
}

pub fn perform_discard(
    path: &str,
    options: &DiscardOptions,
) -> AppResult<(Vec<String>, Option<String>)> {
    let pre_oid = crate::core::repo::info(path)?.head_oid;
    let mut leftovers: Vec<String> = Vec::new();
    if !options.staged_only {
        leftovers.extend(crate::core::stage::discard_all(path)?);
    }
    if !options.unstaged_only {
        leftovers.extend(crate::core::stage::discard_staged_all(path)?);
    }
    let fresh = crate::core::repo::status(path)?;
    leftovers.extend(
        discard_targets(&fresh.files, options)
            .iter()
            .map(|file| file.path.clone()),
    );
    leftovers.sort();
    leftovers.dedup();
    Ok((leftovers, pre_oid))
}

fn print_discard_dry_run(
    root: &str,
    pre_oid: Option<&str>,
    targets: &[FileStatus],
    staged: usize,
    unstaged: usize,
    options: &DiscardOptions,
) {
    println!("Dry run: no changes made.");
    println!("Repository: {root}");
    match pre_oid {
        Some(oid) => println!("HEAD: {oid}"),
        None => println!("HEAD: unborn (no commits yet)"),
    }
    println!(
        "would discard {} ({} file(s), {staged} staged, {unstaged} unstaged):",
        discard_scope_label(options),
        targets.len(),
    );
    for line in format_changed_files(targets) {
        println!("{line}");
    }
    if options.force {
        println!("note: --force still requires confirm; nothing is discarded silently.");
    }
}

fn discard_confirm_prompt(root: &str, options: &DiscardOptions) -> String {
    if options.staged_only {
        format!("Discard STAGED changes in {root}? This cannot be undone.")
    } else if options.unstaged_only {
        format!("Discard UNSTAGED changes in {root}? This cannot be undone.")
    } else {
        format!("Discard ALL changes in {root}? This cannot be undone.")
    }
}

pub fn run_discard(path: &str, options: &DiscardOptions) -> i32 {
    ensure_config_dir();
    let root = match crate::core::repo::discover(path) {
        Ok(root) => root,
        Err(error) => {
            eprintln!("gitmoire: discard: {error}");
            return 1;
        }
    };
    let pre_oid = match crate::core::repo::info(&root) {
        Ok(info) => info.head_oid,
        Err(error) => {
            eprintln!("gitmoire: discard: {error}");
            return 1;
        }
    };
    let status = match crate::core::repo::status(&root) {
        Ok(status) => status,
        Err(error) => {
            eprintln!("gitmoire: discard: {error}");
            return 1;
        }
    };
    let targets = discard_targets(&status.files, options);
    if targets.is_empty() {
        println!("nothing to discard, working tree clean");
        return 0;
    }
    let staged = targets.iter().filter(|file| file.staged.is_some()).count();
    let unstaged = targets
        .iter()
        .filter(|file| file.unstaged.is_some())
        .count();
    if options.dry_run {
        print_discard_dry_run(
            &root,
            pre_oid.as_deref(),
            &targets,
            staged,
            unstaged,
            options,
        );
        return 0;
    }
    if !std::io::IsTerminal::is_terminal(&std::io::stdin()) {
        eprintln!(
            "gitmoire: discard: needs an interactive terminal; refusing to prompt on piped stdin. Use --dry-run for non-interactive runs."
        );
        return 2;
    }
    println!("Repository: {root}");
    match pre_oid.as_deref() {
        Some(oid) => println!("HEAD: {oid}"),
        None => println!("HEAD: unborn (no commits yet)"),
    }
    println!(
        "Discard scope: {} file(s) ({staged} staged, {unstaged} unstaged):",
        targets.len(),
    );
    for line in format_changed_files(&targets) {
        println!("{line}");
    }
    let confirmed = inquire::Confirm::new(&discard_confirm_prompt(&root, options))
        .with_default(false)
        .prompt();
    match confirmed {
        Ok(true) => {}
        Ok(false) => {
            eprintln!("gitmoire: discard: cancelled; working copy untouched");
            return 1;
        }
        Err(error) => {
            eprintln!("gitmoire: discard: confirm prompt failed: {error}");
            return 1;
        }
    }
    match perform_discard(&root, options) {
        Ok((leftovers, _)) => {
            if leftovers.is_empty() {
                println!("Discarded {} file(s)", targets.len());
                match pre_oid.as_deref() {
                    Some(oid) => println!("HEAD: {oid} (unchanged)"),
                    None => println!("HEAD: unborn (no commits yet)"),
                }
                0
            } else {
                for leftover in &leftovers {
                    println!("{leftover}");
                }
                eprintln!(
                    "gitmoire: discard: {} path(s) could not be discarded (listed above)",
                    leftovers.len()
                );
                1
            }
        }
        Err(error) => {
            eprintln!("gitmoire: discard: {error}");
            1
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum MergedState {
    Merged,
    Unmerged,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupBranch {
    pub name: String,
    pub is_remote: bool,
    pub ahead: usize,
    pub behind: usize,
    pub upstream: Option<String>,
    pub merged: MergedState,
    pub target_oid8: String,
    pub protection: Option<String>,
    pub last_commit_time: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CleanupSummary {
    pub deleted_local: Vec<String>,
    pub deleted_remote: Vec<String>,
    pub kept: Vec<String>,
    pub skipped: Vec<String>,
}

pub fn merged_label(state: MergedState) -> &'static str {
    match state {
        MergedState::Merged => "yes",
        MergedState::Unmerged => "no",
        MergedState::Unknown => "?",
    }
}

fn cleanup_short_name(name: &str, is_remote: bool) -> &str {
    if is_remote {
        name.split_once('/').map(|(_, rest)| rest).unwrap_or(name)
    } else {
        name
    }
}

pub fn protection_reason(
    name: &str,
    is_remote: bool,
    is_head: bool,
    held_at: Option<&str>,
) -> Option<String> {
    if is_head {
        return Some("current branch".to_string());
    }
    match cleanup_short_name(name, is_remote) {
        "main" | "master" => Some("protected branch".to_string()),
        _ => held_at.map(|location| format!("checked out in worktree at {location}")),
    }
}

pub fn requires_second_confirm(branch: &CleanupBranch) -> bool {
    branch.is_remote || branch.merged != MergedState::Merged
}

pub fn batch_candidates(branches: &[CleanupBranch], options: &CleanupOptions) -> Vec<usize> {
    branches
        .iter()
        .enumerate()
        .filter_map(|(index, branch)| {
            if branch.protection.is_some() || branch.merged != MergedState::Merged {
                return None;
            }
            if branch.is_remote && !options.include_remote {
                return None;
            }
            Some(index)
        })
        .collect()
}

fn resolve_default_oid(repo: &git2::Repository, remotes: &[String]) -> Option<git2::Oid> {
    for remote in remotes {
        let candidate = format!("{remote}/HEAD");
        if let Ok(reference) = repo.resolve_reference_from_short_name(&candidate) {
            if let Ok(commit) = reference.peel_to_commit() {
                return Some(commit.id());
            }
        }
    }
    for candidate in ["main", "master"] {
        if let Ok(reference) = repo.resolve_reference_from_short_name(candidate) {
            if let Ok(commit) = reference.peel_to_commit() {
                return Some(commit.id());
            }
        }
    }
    for remote in remotes {
        for branch in ["main", "master"] {
            let candidate = format!("{remote}/{branch}");
            if let Ok(reference) = repo.resolve_reference_from_short_name(&candidate) {
                if let Ok(commit) = reference.peel_to_commit() {
                    return Some(commit.id());
                }
            }
        }
    }
    None
}

pub fn merged_of(repo: &git2::Repository, tip: &str, default: Option<git2::Oid>) -> MergedState {
    let base = match default {
        Some(oid) => oid,
        None => return MergedState::Unknown,
    };
    let tip_oid = match tip.parse() {
        Ok(oid) => oid,
        Err(_) => return MergedState::Unknown,
    };
    if tip_oid == base {
        return MergedState::Merged;
    }
    match repo.graph_descendant_of(base, tip_oid) {
        Ok(true) => MergedState::Merged,
        Ok(false) => MergedState::Unmerged,
        Err(_) => MergedState::Unknown,
    }
}

pub fn collect_cleanup_branches(path: &str) -> AppResult<Vec<CleanupBranch>> {
    let repo = crate::core::repo::open(path)?;
    let remotes: Vec<String> = crate::core::remote::list(path)?
        .into_iter()
        .map(|remote| remote.name)
        .collect();
    let default = resolve_default_oid(&repo, &remotes);
    let mut branches = Vec::new();
    for info in crate::core::branch::list(path)? {
        let short = cleanup_short_name(&info.name, info.is_remote).to_string();
        let held = crate::core::worktree::checked_out_elsewhere(&repo, &short);
        let merged = merged_of(&repo, &info.target_oid, default);
        let protection =
            protection_reason(&info.name, info.is_remote, info.is_head, held.as_deref());
        branches.push(CleanupBranch {
            name: info.name,
            is_remote: info.is_remote,
            ahead: info.ahead,
            behind: info.behind,
            upstream: info.upstream,
            merged,
            target_oid8: info.target_oid.chars().take(8).collect(),
            protection,
            last_commit_time: info.last_commit_time,
        });
    }
    branches.sort_by(|a, b| (a.is_remote, &a.name).cmp(&(b.is_remote, &b.name)));
    Ok(branches)
}

pub fn fetch_prune_all(path: &str) -> Vec<String> {
    let remotes = match crate::core::remote::list(path) {
        Ok(remotes) => remotes,
        Err(error) => return vec![format!("cannot list remotes: {error}")],
    };
    let mut failures = Vec::new();
    for remote in &remotes {
        if let Err(error) = crate::core::remote::fetch(path, &remote.name, true, true) {
            failures.push(format!("{}: {error}", remote.name));
        }
    }
    failures
}

pub fn format_cleanup_row(branch: &CleanupBranch) -> String {
    let scope = if branch.is_remote { "remote" } else { "local" };
    let upstream = branch.upstream.as_deref().unwrap_or("-");
    format!(
        "{}  {scope}  ahead {} behind {}  upstream {upstream}  merged {}  {}",
        branch.name,
        branch.ahead,
        branch.behind,
        merged_label(branch.merged),
        branch.target_oid8
    )
}

pub fn format_cleanup_option(branch: &CleanupBranch) -> String {
    let scope = if branch.is_remote { "remote" } else { "local" };
    format!(
        "{} [{} merged:{} {}]",
        branch.name,
        scope,
        merged_label(branch.merged),
        branch.target_oid8
    )
}

pub fn perform_cleanup_delete(path: &str, branch: &CleanupBranch) -> AppResult<()> {
    if let Some(reason) = branch.protection.as_deref() {
        return Err(AppError::other(format!(
            "refusing to delete '{}': {reason}",
            branch.name
        )));
    }
    crate::core::branch::delete(path, &branch.name, branch.is_remote)
}

fn print_cleanup_dry_run(root: &str, branches: &[CleanupBranch], options: &CleanupOptions) {
    println!("Dry run: no changes made.");
    println!("Repository: {root}");
    for branch in branches {
        match branch.protection.as_deref() {
            Some(reason) => println!("{} [skipped: {reason}]", format_cleanup_row(branch)),
            None => println!("{}", format_cleanup_row(branch)),
        }
    }
    if options.merged_only {
        let batch = batch_candidates(branches, options);
        println!("would delete {} merged branch(es):", batch.len());
        for index in batch {
            println!("  {}", branches[index].name);
        }
    } else {
        let offered = branches
            .iter()
            .filter(|branch| branch.protection.is_none())
            .count();
        println!("the picker would offer {offered} deletable branch(es); merged are pre-checked.");
    }
    if options.force {
        println!("note: --force still requires per-branch confirm; nothing is deleted silently.");
    }
}

fn print_cleanup_summary(summary: &CleanupSummary) {
    println!(
        "Deleted {} local, {} remote; kept {}; skipped {} protected.",
        summary.deleted_local.len(),
        summary.deleted_remote.len(),
        summary.kept.len(),
        summary.skipped.len()
    );
    if !summary.deleted_local.is_empty() {
        println!("deleted local: {}", summary.deleted_local.join(", "));
    }
    if !summary.deleted_remote.is_empty() {
        println!("deleted remote: {}", summary.deleted_remote.join(", "));
    }
    if !summary.kept.is_empty() {
        println!("kept: {}", summary.kept.join(", "));
    }
    if !summary.skipped.is_empty() {
        println!("skipped: {}", summary.skipped.join(", "));
    }
}

fn confirm_cleanup(prompt: &str) -> Result<bool, String> {
    inquire::Confirm::new(prompt)
        .with_default(false)
        .prompt()
        .map_err(|error| format!("confirm prompt failed: {error}"))
}

fn prompt_cleanup_selection(branches: &[CleanupBranch]) -> Result<Vec<usize>, String> {
    let mut order: Vec<usize> = (0..branches.len())
        .filter(|index| branches[*index].protection.is_none())
        .collect();
    order.sort_by(|a, b| {
        (branches[*a].is_remote, &branches[*a].name)
            .cmp(&(branches[*b].is_remote, &branches[*b].name))
    });
    let labels: Vec<String> = order
        .iter()
        .map(|index| format_cleanup_option(&branches[*index]))
        .collect();
    let defaults: Vec<usize> = order
        .iter()
        .enumerate()
        .filter_map(|(position, index)| {
            if branches[*index].merged == MergedState::Merged {
                Some(position)
            } else {
                None
            }
        })
        .collect();
    let picked = inquire::MultiSelect::new("branches to delete (type to filter):", labels.clone())
        .with_help_message(
            "locals first, then remotes; merged are pre-checked; protected branches are not listed",
        )
        .with_page_size(15)
        .with_default(&defaults)
        .prompt()
        .map_err(|error| format!("branch prompt failed: {error}"))?;
    let mut selected = Vec::new();
    for label in &picked {
        if let Some(position) = labels.iter().position(|candidate| candidate == label) {
            selected.push(order[position]);
        }
    }
    selected.sort_unstable();
    selected.dedup();
    Ok(selected)
}

fn delete_cleanup_branch(root: &str, branch: &CleanupBranch, summary: &mut CleanupSummary) {
    if requires_second_confirm(branch) {
        let prompt = if branch.is_remote {
            format!(
                "Delete remote branch '{}'? This cannot be undone.",
                branch.name
            )
        } else {
            format!(
                "Branch '{}' is not merged into the default branch. Delete anyway?",
                branch.name
            )
        };
        match confirm_cleanup(&prompt) {
            Ok(true) => {}
            Ok(false) => {
                eprintln!("gitmoire: cleanup: keeping '{}'", branch.name);
                summary.kept.push(branch.name.clone());
                return;
            }
            Err(reason) => {
                eprintln!("gitmoire: cleanup: {reason}");
                summary.kept.push(branch.name.clone());
                return;
            }
        }
    }
    match perform_cleanup_delete(root, branch) {
        Ok(()) => {
            println!("Deleted '{}'", branch.name);
            if branch.is_remote {
                summary.deleted_remote.push(branch.name.clone());
            } else {
                summary.deleted_local.push(branch.name.clone());
            }
        }
        Err(error) => {
            eprintln!(
                "gitmoire: cleanup: cannot delete '{}': {error}",
                branch.name
            );
            summary.kept.push(branch.name.clone());
        }
    }
}

pub fn run_cleanup(path: &str, options: &CleanupOptions) -> i32 {
    ensure_config_dir();
    let root = match crate::core::repo::discover(path) {
        Ok(root) => root,
        Err(error) => {
            eprintln!("gitmoire: cleanup: {error}");
            return 1;
        }
    };
    for failure in fetch_prune_all(&root) {
        eprintln!("gitmoire: cleanup: fetch failed ({failure}); continuing offline");
    }
    let branches = match collect_cleanup_branches(&root) {
        Ok(branches) => branches,
        Err(error) => {
            eprintln!("gitmoire: cleanup: {error}");
            return 1;
        }
    };
    if branches.is_empty() {
        println!("nothing to clean up: no branches found");
        return 0;
    }
    if options.dry_run {
        print_cleanup_dry_run(&root, &branches, options);
        return 0;
    }
    if !std::io::IsTerminal::is_terminal(&std::io::stdin()) {
        eprintln!(
            "gitmoire: cleanup: needs an interactive terminal; refusing to prompt on piped stdin. Use --dry-run for non-interactive runs."
        );
        return 2;
    }
    println!("Repository: {root}");
    for branch in &branches {
        match branch.protection.as_deref() {
            Some(reason) => println!("{} [skipped: {reason}]", format_cleanup_row(branch)),
            None => println!("{}", format_cleanup_row(branch)),
        }
    }
    let mut summary = CleanupSummary::default();
    for branch in &branches {
        if branch.protection.is_some() {
            summary.skipped.push(branch.name.clone());
        }
    }
    if options.merged_only {
        let batch = batch_candidates(&branches, options);
        if batch.is_empty() {
            println!("nothing to clean up: no merged branches eligible for batch delete");
            print_cleanup_summary(&summary);
            return 0;
        }
        let names = batch
            .iter()
            .map(|index| branches[*index].name.as_str())
            .collect::<Vec<_>>()
            .join(", ");
        match confirm_cleanup(&format!(
            "Delete {} merged branch(es)? This cannot be undone: {names}",
            batch.len()
        )) {
            Ok(true) => {}
            Ok(false) => {
                eprintln!("gitmoire: cleanup: cancelled; branches untouched");
                return 1;
            }
            Err(reason) => {
                eprintln!("gitmoire: cleanup: {reason}");
                return 1;
            }
        }
        for index in batch {
            delete_cleanup_branch(&root, &branches[index], &mut summary);
        }
    } else {
        let selected = match prompt_cleanup_selection(&branches) {
            Ok(selected) => selected,
            Err(reason) => {
                eprintln!("gitmoire: cleanup: {reason}");
                return 1;
            }
        };
        if selected.is_empty() {
            println!("nothing selected; branches untouched");
            print_cleanup_summary(&summary);
            return 0;
        }
        for index in selected {
            let branch = &branches[index];
            if !branch.is_remote && branch.merged != MergedState::Merged && !options.force {
                eprintln!(
                    "gitmoire: cleanup: keeping unmerged '{}': use --force to delete with confirm",
                    branch.name
                );
                summary.kept.push(branch.name.clone());
                continue;
            }
            delete_cleanup_branch(&root, branch, &mut summary);
        }
    }
    print_cleanup_summary(&summary);
    0
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::*;

    fn prefix_list(name: &str) -> PrefixList {
        PrefixList {
            id: name.to_string(),
            name: name.to_string(),
            values: vec!["a".to_string(), "b".to_string()],
        }
    }

    #[test]
    fn gitmoji_catalog_matches_the_typescript_source() {
        let values = default_prefix_list();
        assert_eq!(values.id, "type");
        assert_eq!(values.name, "type");
        assert_eq!(
            values.values,
            vec![
                "✨ feat",
                "🐛 fix",
                "📝 docs",
                "🎨 style",
                "♻️ refactor",
                "⚡ perf",
                "✅ test",
                "🔧 chore",
                "🚀 ci",
                "🔥 remove",
                "🚧 wip",
                "💚 build",
            ]
        );
    }

    #[test]
    fn split_and_join_round_trip() {
        assert_eq!(
            split_commit_message("hello"),
            ("hello".to_string(), String::new())
        );
        assert_eq!(
            split_commit_message("one\n\ntwo\nthree"),
            ("one".to_string(), "two\nthree".to_string())
        );
        assert_eq!(
            split_commit_message("one\r\n\r\ntwo"),
            ("one".to_string(), "two".to_string())
        );
        assert_eq!(join_commit_message("one", ""), "one");
        assert_eq!(join_commit_message("a\nb", "body"), "a b\n\nbody");
    }

    #[test]
    fn render_without_template_appends_a_colon() {
        let lists = vec![default_prefix_list()];
        assert_eq!(render_commit_prefix(&lists, &[], ""), "");
        assert_eq!(render_commit_prefix(&lists, &["✨ feat"], ""), "✨ feat:");
        assert_eq!(
            render_commit_prefix(&lists, &["  ✨ feat  "], ""),
            "✨ feat:"
        );
    }

    #[test]
    fn render_with_template_matches_gui_semantics() {
        let lists = vec![default_prefix_list()];
        assert_eq!(
            render_commit_prefix(&lists, &["✨ feat"], "<type>:"),
            "✨ feat:"
        );
        assert_eq!(
            render_commit_prefix(&lists, &["✨ feat"], "<TYPE>:"),
            "✨ feat:"
        );
        assert_eq!(
            render_commit_prefix(&lists, &["✨ feat"], "x <unknown>"),
            "x <unknown>"
        );
        assert_eq!(render_commit_prefix(&[], &[], "<type>:"), "");
    }

    #[test]
    fn render_drops_empty_groups_like_the_gui() {
        let lists = vec![prefix_list("type"), prefix_list("scope")];
        assert_eq!(
            render_commit_prefix(&lists, &["feat", ""], "(<scope>) <type>:"),
            "feat:"
        );
        assert_eq!(
            render_commit_prefix(&lists, &["feat", "  "], "[<scope>] <type>"),
            "feat"
        );
    }

    #[test]
    fn apply_prefix_matches_gui_semantics() {
        assert_eq!(apply_commit_prefix("", "hello"), "hello");
        assert_eq!(apply_commit_prefix("✨ feat:", "hello"), "✨ feat: hello");
        assert_eq!(apply_commit_prefix("feat-", "hello"), "feat-hello");
        assert_eq!(apply_commit_prefix("v1.0.", "hello"), "v1.0.hello");
        assert_eq!(apply_commit_prefix("✨ feat:", ""), "✨ feat:");
        assert_eq!(
            apply_commit_prefix("✨ feat:", "hello\n\nbody text"),
            "✨ feat: hello\n\nbody text"
        );
        assert_eq!(
            apply_commit_prefix("✨ feat:", "  spaced  "),
            "✨ feat: spaced"
        );
    }

    #[test]
    fn selection_parses_numbers_all_and_amend() {
        assert_eq!(
            parse_file_selection("1,2", 3).unwrap(),
            FileSelection {
                all: false,
                amend: false,
                indices: vec![0, 1],
            }
        );
        assert_eq!(
            parse_file_selection("2,2,1", 3).unwrap().indices,
            vec![0, 1]
        );
        assert_eq!(
            parse_file_selection("a", 3).unwrap(),
            FileSelection {
                all: true,
                amend: false,
                indices: vec![],
            }
        );
        assert_eq!(
            parse_file_selection("E", 3).unwrap(),
            FileSelection {
                all: false,
                amend: true,
                indices: vec![],
            }
        );
        assert_eq!(
            parse_file_selection("1, e", 3).unwrap(),
            FileSelection {
                all: false,
                amend: true,
                indices: vec![0],
            }
        );
        assert!(parse_file_selection("", 3).is_err());
        assert!(parse_file_selection("   ", 3).is_err());
        assert!(parse_file_selection("0", 3).is_err());
        assert!(parse_file_selection("4", 3).is_err());
        assert!(parse_file_selection("nope", 3).is_err());
    }

    #[test]
    fn changed_files_show_status_glyphs() {
        let files = vec![
            FileStatus {
                path: "new.txt".to_string(),
                orig_path: None,
                staged: Some("new".to_string()),
                unstaged: None,
            },
            FileStatus {
                path: "wild.txt".to_string(),
                orig_path: None,
                staged: None,
                unstaged: Some("untracked".to_string()),
            },
            FileStatus {
                path: "both.txt".to_string(),
                orig_path: None,
                staged: Some("modified".to_string()),
                unstaged: Some("modified".to_string()),
            },
        ];
        let rows = format_changed_files(&files);
        assert_eq!(rows[0], "  1 A  new.txt");
        assert_eq!(rows[1], "  2  ? wild.txt");
        assert_eq!(rows[2], "  3 MM both.txt");
    }

    fn temp_repo() -> PathBuf {
        static SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "gitmoire-wizard-{}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.to_string_lossy().into_owned();
        crate::test_api::init(&path).unwrap();
        crate::test_api::set_config(Some(&path), "user.name", "Test User", false).unwrap();
        crate::test_api::set_config(Some(&path), "user.email", "test@gitmoire.dev", false).unwrap();
        crate::test_api::set_config(Some(&path), "core.autocrlf", "false", false).unwrap();
        dir
    }

    fn write(repo: &Path, file: &str, content: &str) {
        let full = repo.join(file);
        if let Some(parent) = full.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(full, content).unwrap();
    }

    #[test]
    fn perform_commit_stages_only_the_selection() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        write(&repo, "a.txt", "a\n");
        write(&repo, "b.txt", "b\n");
        let files = crate::test_api::status(&path).unwrap().files;
        assert_eq!(files.len(), 2);
        let first = files.iter().position(|file| file.path == "a.txt").unwrap();
        let selection = FileSelection {
            all: false,
            amend: false,
            indices: vec![first],
        };
        let outcome =
            perform_commit(&path, &selection, &files, "✨ feat:", "hello", false).unwrap();
        assert!(!outcome.amended);
        assert_eq!(outcome.message, "✨ feat: hello");
        assert!(outcome.pre_oid.is_none());
        let rest = crate::test_api::status(&path).unwrap().files;
        assert_eq!(
            rest.iter()
                .map(|file| file.path.as_str())
                .collect::<Vec<_>>(),
            vec!["b.txt"]
        );
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn perform_commit_all_then_amend_keeps_the_message() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        write(&repo, "a.txt", "one\n");
        let files = crate::test_api::status(&path).unwrap().files;
        let all = FileSelection {
            all: true,
            amend: false,
            indices: vec![],
        };
        let first = perform_commit(&path, &all, &files, "", "first", false).unwrap();
        write(&repo, "a.txt", "two\n");
        let files = crate::test_api::status(&path).unwrap().files;
        let amend = FileSelection {
            all: true,
            amend: true,
            indices: vec![],
        };
        let second = perform_commit(&path, &amend, &files, "", "", true).unwrap();
        assert!(second.amended);
        assert_eq!(second.pre_oid, Some(first.new_oid.clone()));
        assert_ne!(second.new_oid, first.new_oid);
        let commit = crate::test_api::history_commit(&path, &second.new_oid).unwrap();
        assert_eq!(commit.summary, "first");
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn perform_commit_rejects_an_empty_message() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        write(&repo, "a.txt", "one\n");
        let files = crate::test_api::status(&path).unwrap().files;
        let all = FileSelection {
            all: true,
            amend: false,
            indices: vec![],
        };
        assert!(perform_commit(&path, &all, &files, "", "   ", false).is_err());
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn dry_run_leaves_the_working_copy_untouched() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        write(&repo, "a.txt", "one\n");
        let options = CommitOptions {
            dry_run: true,
            ..CommitOptions::default()
        };
        assert_eq!(run_commit(&path, &options), 0);
        let files = crate::test_api::status(&path).unwrap().files;
        assert_eq!(files.len(), 1);
        let _ = std::fs::remove_dir_all(&repo);
    }

    fn yolo_branch(
        name: &str,
        head: bool,
        remote: bool,
        upstream: Option<&str>,
        ahead: usize,
    ) -> BranchInfo {
        BranchInfo {
            name: name.to_string(),
            is_head: head,
            is_remote: remote,
            upstream: upstream.map(str::to_string),
            ahead,
            behind: 0,
            target_oid: "abc".to_string(),
            last_commit_time: 0,
        }
    }

    #[test]
    fn yolo_block_needs_upstream_and_ahead() {
        assert_eq!(yolo_block_reason(&[]), None);
        assert_eq!(
            yolo_block_reason(&[yolo_branch("main", true, false, None, 3)]),
            None
        );
        assert_eq!(
            yolo_block_reason(&[yolo_branch("main", true, false, Some("origin/main"), 0)]),
            None
        );
        assert_eq!(
            yolo_block_reason(&[yolo_branch("main", false, false, Some("origin/main"), 2)]),
            None
        );
        assert_eq!(
            yolo_block_reason(&[yolo_branch("origin/main", true, true, Some("x"), 5)]),
            None
        );
    }

    #[test]
    fn yolo_block_warns_about_rewriting_published_commits() {
        let reason = yolo_block_reason(&[yolo_branch(
            "feature",
            true,
            false,
            Some("origin/feature"),
            2,
        )])
        .unwrap();
        assert!(reason.contains("would rewrite published commits"));
        assert!(reason.contains("feature"));
        assert!(reason.contains("origin/feature"));
        let singular =
            yolo_block_reason(&[yolo_branch("main", true, false, Some("origin/main"), 1)]).unwrap();
        assert!(singular.contains("1 commit ahead"));
    }

    #[test]
    fn yolo_block_reflects_live_branch_list_without_upstream() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        write(&repo, "a.txt", "one\n");
        crate::test_api::stage_all(&path).unwrap();
        crate::test_api::commit(&path, "first", false).unwrap();
        let branches = crate::core::branch::list(&path).unwrap();
        assert_eq!(yolo_block_reason(&branches), None);
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn perform_yolo_keeps_the_message_and_moves_head() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        write(&repo, "a.txt", "one\n");
        crate::test_api::stage_all(&path).unwrap();
        crate::test_api::commit(&path, "first", false).unwrap();
        write(&repo, "a.txt", "two\n");
        crate::test_api::stage_all(&path).unwrap();
        let (new_oid, pre_oid) = perform_yolo(&path).unwrap();
        assert_ne!(new_oid, pre_oid);
        let commit = crate::test_api::history_commit(&path, &new_oid).unwrap();
        assert_eq!(commit.summary, "first");
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn run_yolo_needs_a_commit_to_amend() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        assert_ne!(run_yolo(&path, &YoloOptions::default()), 0);
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn run_yolo_dry_run_is_piped_safe_and_leaves_head_alone() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        write(&repo, "a.txt", "one\n");
        crate::test_api::stage_all(&path).unwrap();
        crate::test_api::commit(&path, "first", false).unwrap();
        let before = crate::test_api::repo_info(&path).unwrap().head_oid.unwrap();
        let options = YoloOptions {
            dry_run: true,
            ..YoloOptions::default()
        };
        assert_eq!(run_yolo(&path, &options), 0);
        let after = crate::test_api::repo_info(&path).unwrap().head_oid.unwrap();
        assert_eq!(before, after);
        let forced = YoloOptions {
            force: true,
            dry_run: true,
            ..YoloOptions::default()
        };
        assert_eq!(run_yolo(&path, &forced), 0);
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn run_yolo_amends_without_upstream() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        write(&repo, "a.txt", "one\n");
        crate::test_api::stage_all(&path).unwrap();
        crate::test_api::commit(&path, "first", false).unwrap();
        let before = crate::test_api::repo_info(&path).unwrap().head_oid.unwrap();
        write(&repo, "a.txt", "two\n");
        crate::test_api::stage_all(&path).unwrap();
        assert_eq!(run_yolo(&path, &YoloOptions::default()), 0);
        let after = crate::test_api::repo_info(&path).unwrap().head_oid.unwrap();
        assert_ne!(before, after);
        let commit = crate::test_api::history_commit(&path, &after).unwrap();
        assert_eq!(commit.summary, "first");
        let _ = std::fs::remove_dir_all(&repo);
    }

    fn discard_file(path: &str, staged: Option<&str>, unstaged: Option<&str>) -> FileStatus {
        FileStatus {
            path: path.to_string(),
            orig_path: None,
            staged: staged.map(str::to_string),
            unstaged: unstaged.map(str::to_string),
        }
    }

    fn discard_options(staged_only: bool, unstaged_only: bool) -> DiscardOptions {
        DiscardOptions {
            staged_only,
            unstaged_only,
            ..DiscardOptions::default()
        }
    }

    #[test]
    fn discard_scope_label_names_the_scope() {
        assert_eq!(
            discard_scope_label(&DiscardOptions::default()),
            "all changes"
        );
        assert_eq!(
            discard_scope_label(&discard_options(true, false)),
            "staged changes only"
        );
        assert_eq!(
            discard_scope_label(&discard_options(false, true)),
            "unstaged changes only"
        );
    }

    #[test]
    fn discard_confirm_prompt_is_explicit_and_defaults_to_no() {
        assert_eq!(
            discard_confirm_prompt("/repo", &DiscardOptions::default()),
            "Discard ALL changes in /repo? This cannot be undone."
        );
        assert_eq!(
            discard_confirm_prompt("/repo", &discard_options(true, false)),
            "Discard STAGED changes in /repo? This cannot be undone."
        );
        assert_eq!(
            discard_confirm_prompt("/repo", &discard_options(false, true)),
            "Discard UNSTAGED changes in /repo? This cannot be undone."
        );
    }

    #[test]
    fn discard_targets_follow_the_scope_flags() {
        let files = vec![
            discard_file("staged.txt", Some("modified"), None),
            discard_file("unstaged.txt", None, Some("modified")),
            discard_file("both.txt", Some("modified"), Some("modified")),
            discard_file("fresh.txt", None, Some("untracked")),
        ];
        let both = discard_targets(&files, &DiscardOptions::default());
        assert_eq!(both.len(), 4);
        let staged = discard_targets(&files, &discard_options(true, false));
        assert_eq!(
            staged
                .iter()
                .map(|file| file.path.as_str())
                .collect::<Vec<_>>(),
            vec!["staged.txt", "both.txt"]
        );
        let unstaged = discard_targets(&files, &discard_options(false, true));
        assert_eq!(
            unstaged
                .iter()
                .map(|file| file.path.as_str())
                .collect::<Vec<_>>(),
            vec!["unstaged.txt", "both.txt", "fresh.txt"]
        );
        assert!(discard_targets(&[], &DiscardOptions::default()).is_empty());
    }

    fn commit_file(repo: &Path, path: &str, file: &str, content: &str, message: &str) {
        write(repo, file, content);
        crate::test_api::stage_all(path).unwrap();
        crate::test_api::commit(path, message, false).unwrap();
    }

    #[test]
    fn perform_discard_clears_staged_unstaged_and_untracked() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        commit_file(&repo, &path, "a.txt", "one\n", "first");
        write(&repo, "a.txt", "two\n");
        crate::test_api::stage_file(&path, "a.txt").unwrap();
        write(&repo, "a.txt", "three\n");
        write(&repo, "wild.txt", "wild\n");
        let before = crate::test_api::status(&path).unwrap();
        assert!(!before.files.is_empty());
        let (leftovers, pre_oid) = perform_discard(&path, &DiscardOptions::default()).unwrap();
        assert!(leftovers.is_empty());
        assert!(pre_oid.is_some());
        let after = crate::test_api::status(&path).unwrap();
        assert!(after.files.is_empty());
        assert_eq!(
            std::fs::read_to_string(repo.join("a.txt")).unwrap(),
            "one\n"
        );
        assert!(!repo.join("wild.txt").exists());
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn perform_discard_staged_only_keeps_unstaged_edits() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        commit_file(&repo, &path, "a.txt", "one\n", "first");
        write(&repo, "a.txt", "two\n");
        write(&repo, "b.txt", "b\n");
        crate::test_api::stage_file(&path, "b.txt").unwrap();
        let (leftovers, _) = perform_discard(&path, &discard_options(true, false)).unwrap();
        assert!(leftovers.is_empty());
        let after = crate::test_api::status(&path).unwrap();
        assert_eq!(
            after
                .files
                .iter()
                .map(|file| file.path.as_str())
                .collect::<Vec<_>>(),
            vec!["a.txt"]
        );
        let kept = after
            .files
            .iter()
            .find(|file| file.path == "a.txt")
            .unwrap();
        assert_eq!(kept.staged, None);
        assert_eq!(kept.unstaged.as_deref(), Some("modified"));
        assert_eq!(
            std::fs::read_to_string(repo.join("a.txt")).unwrap(),
            "two\n"
        );
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn perform_discard_unstaged_only_keeps_staged_entries() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        commit_file(&repo, &path, "a.txt", "one\n", "first");
        write(&repo, "a.txt", "two\n");
        crate::test_api::stage_file(&path, "a.txt").unwrap();
        write(&repo, "a.txt", "three\n");
        let (leftovers, _) = perform_discard(&path, &discard_options(false, true)).unwrap();
        assert!(leftovers.is_empty());
        let after = crate::test_api::status(&path).unwrap();
        assert_eq!(after.files.len(), 1);
        assert_eq!(after.files[0].staged.as_deref(), Some("modified"));
        assert_eq!(after.files[0].unstaged, None);
        assert_eq!(
            std::fs::read_to_string(repo.join("a.txt")).unwrap(),
            "two\n"
        );
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn run_discard_reports_a_clean_tree_as_success() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        commit_file(&repo, &path, "a.txt", "one\n", "first");
        assert_eq!(run_discard(&path, &DiscardOptions::default()), 0);
        assert_eq!(run_discard(&path, &discard_options(true, false)), 0);
        let after = crate::test_api::status(&path).unwrap();
        assert!(after.files.is_empty());
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn run_discard_dry_run_is_piped_safe_and_leaves_the_workdir_alone() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        commit_file(&repo, &path, "a.txt", "one\n", "first");
        write(&repo, "a.txt", "two\n");
        write(&repo, "wild.txt", "wild\n");
        let options = DiscardOptions {
            dry_run: true,
            ..DiscardOptions::default()
        };
        assert_eq!(run_discard(&path, &options), 0);
        let staged_only = DiscardOptions {
            staged_only: true,
            dry_run: true,
            ..DiscardOptions::default()
        };
        assert_eq!(run_discard(&path, &staged_only), 0);
        let forced = DiscardOptions {
            force: true,
            dry_run: true,
            ..DiscardOptions::default()
        };
        assert_eq!(run_discard(&path, &forced), 0);
        let after = crate::test_api::status(&path).unwrap();
        assert_eq!(after.files.len(), 2);
        assert_eq!(
            std::fs::read_to_string(repo.join("a.txt")).unwrap(),
            "two\n"
        );
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn run_discard_needs_a_repo() {
        assert_ne!(
            run_discard("/tmp/does-not-exist-gizmo", &DiscardOptions::default()),
            0
        );
    }

    fn cleanup_branch(
        name: &str,
        is_remote: bool,
        merged: MergedState,
        protection: Option<&str>,
    ) -> CleanupBranch {
        CleanupBranch {
            name: name.to_string(),
            is_remote,
            ahead: 0,
            behind: 0,
            upstream: None,
            merged,
            target_oid8: "abc12345".to_string(),
            protection: protection.map(str::to_string),
            last_commit_time: 0,
        }
    }

    fn cleanup_options(merged_only: bool, include_remote: bool) -> CleanupOptions {
        CleanupOptions {
            merged_only,
            include_remote,
            ..CleanupOptions::default()
        }
    }

    #[test]
    fn merged_label_marks_the_unknown_state() {
        assert_eq!(merged_label(MergedState::Merged), "yes");
        assert_eq!(merged_label(MergedState::Unmerged), "no");
        assert_eq!(merged_label(MergedState::Unknown), "?");
    }

    #[test]
    fn protection_matrix_refuses_current_main_and_held_branches() {
        assert_eq!(
            protection_reason("feature", false, true, None),
            Some("current branch".to_string())
        );
        assert_eq!(
            protection_reason("origin/feature", true, true, None),
            Some("current branch".to_string())
        );
        assert_eq!(
            protection_reason("main", false, false, None),
            Some("protected branch".to_string())
        );
        assert_eq!(
            protection_reason("master", false, false, None),
            Some("protected branch".to_string())
        );
        assert_eq!(
            protection_reason("origin/main", true, false, None),
            Some("protected branch".to_string())
        );
        assert_eq!(
            protection_reason("origin/master", true, false, None),
            Some("protected branch".to_string())
        );
        assert_eq!(protection_reason("maintenance", false, false, None), None);
        assert_eq!(protection_reason("origin/feature", true, false, None), None);
        assert_eq!(
            protection_reason("feature", false, false, Some("/tmp/wt")),
            Some("checked out in worktree at /tmp/wt".to_string())
        );
        assert_eq!(
            protection_reason("origin/feature", true, false, Some("/tmp/wt")),
            Some("checked out in worktree at /tmp/wt".to_string())
        );
        assert_eq!(
            protection_reason("main", false, false, Some("/tmp/wt")),
            Some("protected branch".to_string())
        );
    }

    #[test]
    fn second_confirm_covers_remotes_and_everything_unmerged() {
        assert!(!requires_second_confirm(&cleanup_branch(
            "merged-local",
            false,
            MergedState::Merged,
            None
        )));
        assert!(requires_second_confirm(&cleanup_branch(
            "wip",
            false,
            MergedState::Unmerged,
            None
        )));
        assert!(requires_second_confirm(&cleanup_branch(
            "mystery",
            false,
            MergedState::Unknown,
            None
        )));
        assert!(requires_second_confirm(&cleanup_branch(
            "origin/merged",
            true,
            MergedState::Merged,
            None
        )));
        assert!(requires_second_confirm(&cleanup_branch(
            "origin/wip",
            true,
            MergedState::Unmerged,
            None
        )));
    }

    #[test]
    fn batch_candidates_keep_locals_only_unless_remote_opt_in() {
        let branches = vec![
            cleanup_branch("merged-a", false, MergedState::Merged, None),
            cleanup_branch("wip", false, MergedState::Unmerged, None),
            cleanup_branch("mystery", false, MergedState::Unknown, None),
            cleanup_branch("main", false, MergedState::Merged, Some("protected branch")),
            cleanup_branch("origin/merged", true, MergedState::Merged, None),
            cleanup_branch("origin/wip", true, MergedState::Unmerged, None),
        ];
        let locals = batch_candidates(&branches, &cleanup_options(true, false));
        assert_eq!(
            locals
                .iter()
                .map(|index| branches[*index].name.as_str())
                .collect::<Vec<_>>(),
            vec!["merged-a"]
        );
        let with_remote = batch_candidates(&branches, &cleanup_options(true, true));
        assert_eq!(
            with_remote
                .iter()
                .map(|index| branches[*index].name.as_str())
                .collect::<Vec<_>>(),
            vec!["merged-a", "origin/merged"]
        );
        assert!(batch_candidates(&[], &cleanup_options(true, true)).is_empty());
    }

    #[test]
    fn merged_of_without_a_default_is_always_unknown() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        commit_file(&repo, &path, "a.txt", "one\n", "first");
        let opened = crate::core::repo::open(&path).unwrap();
        let tip = crate::core::repo::info(&path).unwrap().head_oid.unwrap();
        assert_eq!(merged_of(&opened, &tip, None), MergedState::Unknown);
        assert_eq!(merged_of(&opened, "not-an-oid", None), MergedState::Unknown);
        let _ = std::fs::remove_dir_all(&repo);
    }

    fn setup_merged_repo() -> (PathBuf, String) {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        commit_file(&repo, &path, "a.txt", "one\n", "first");
        let default = crate::test_api::repo_info(&path)
            .unwrap()
            .head_branch
            .unwrap();
        crate::test_api::branch_create(&path, "merged-feature", None, false).unwrap();
        crate::test_api::branch_create(&path, "wip-feature", None, false).unwrap();
        crate::test_api::checkout_branch(&path, "wip-feature").unwrap();
        write(&repo, "a.txt", "wip\n");
        crate::test_api::stage_all(&path).unwrap();
        crate::test_api::commit(&path, "wip work", false).unwrap();
        crate::test_api::checkout_branch(&path, &default).unwrap();
        crate::test_api::checkout_branch(&path, "merged-feature").unwrap();
        write(&repo, "a.txt", "two\n");
        crate::test_api::stage_all(&path).unwrap();
        crate::test_api::commit(&path, "feature work", false).unwrap();
        crate::test_api::checkout_branch(&path, &default).unwrap();
        crate::test_api::merge(&path, "merged-feature", false, false).unwrap();
        (repo, default)
    }

    #[test]
    fn merged_heuristic_separates_merged_from_unmerged() {
        let (repo, default) = setup_merged_repo();
        let path = repo.to_string_lossy().into_owned();
        let branches = collect_cleanup_branches(&path).unwrap();
        let by_name = |name: &str| branches.iter().find(|branch| branch.name == name).unwrap();
        assert_eq!(by_name("merged-feature").merged, MergedState::Merged);
        assert_eq!(by_name("wip-feature").merged, MergedState::Unmerged);
        assert_eq!(by_name(&default).merged, MergedState::Merged);
        assert_eq!(
            by_name(&default).protection,
            Some("current branch".to_string())
        );
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn unresolvable_default_marks_everything_unknown_and_never_batches() {
        let repo = temp_repo();
        let path = repo.to_string_lossy().into_owned();
        commit_file(&repo, &path, "a.txt", "one\n", "first");
        let default = crate::test_api::repo_info(&path)
            .unwrap()
            .head_branch
            .unwrap();
        crate::test_api::branch_create(&path, "lonely", None, false).unwrap();
        crate::test_api::checkout_branch(&path, "lonely").unwrap();
        crate::core::branch::delete(&path, &default, false).unwrap();
        let branches = collect_cleanup_branches(&path).unwrap();
        assert!(!branches.is_empty());
        for branch in &branches {
            assert_eq!(branch.merged, MergedState::Unknown);
        }
        assert!(batch_candidates(&branches, &cleanup_options(true, true)).is_empty());
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn worktree_held_branches_carry_their_location_as_protection() {
        let (repo, _) = setup_merged_repo();
        let path = repo.to_string_lossy().into_owned();
        let wt_dir = std::env::temp_dir().join(format!(
            "gitmoire-wt-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let request = crate::core::types::WorktreeAddRequest {
            directory: wt_dir.to_string_lossy().into_owned(),
            branch: "held-branch".to_string(),
            create_branch: true,
            base: None,
        };
        crate::test_api::worktree_add(&path, &request).unwrap();
        let branches = collect_cleanup_branches(&path).unwrap();
        let held = branches
            .iter()
            .find(|branch| branch.name == "held-branch")
            .unwrap();
        assert!(held
            .protection
            .as_deref()
            .is_some_and(|reason| reason.starts_with("checked out in worktree at")));
        assert!(perform_cleanup_delete(&path, held).is_err());
        let wt_name = wt_dir.file_name().unwrap().to_string_lossy().into_owned();
        crate::test_api::worktree_remove(&path, &wt_name, true).unwrap();
        let _ = std::fs::remove_dir_all(&wt_dir);
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn remote_tracking_branches_list_with_merged_state_and_delete_locally() {
        let (repo, _) = setup_merged_repo();
        let path = repo.to_string_lossy().into_owned();
        let opened = crate::core::repo::open(&path).unwrap();
        let tip = opened
            .resolve_reference_from_short_name("merged-feature")
            .unwrap()
            .peel_to_commit()
            .unwrap()
            .id();
        opened
            .reference("refs/remotes/origin/merged-feature", tip, false, "")
            .unwrap();
        let branches = collect_cleanup_branches(&path).unwrap();
        let remote = branches
            .iter()
            .find(|branch| branch.name == "origin/merged-feature")
            .unwrap();
        assert!(remote.is_remote);
        assert_eq!(remote.merged, MergedState::Merged);
        assert_eq!(remote.protection, None);
        assert!(requires_second_confirm(remote));
        assert!(perform_cleanup_delete(&path, remote).is_ok());
        let after = collect_cleanup_branches(&path).unwrap();
        assert!(after
            .iter()
            .all(|branch| branch.name != "origin/merged-feature"));
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn perform_cleanup_delete_refuses_protected_branches() {
        let (repo, _) = setup_merged_repo();
        let path = repo.to_string_lossy().into_owned();
        let current_name = crate::test_api::repo_info(&path)
            .unwrap()
            .head_branch
            .unwrap();
        let branches = collect_cleanup_branches(&path).unwrap();
        let current = branches
            .iter()
            .find(|branch| branch.name == current_name)
            .unwrap();
        assert_eq!(current.protection.as_deref(), Some("current branch"));
        assert!(perform_cleanup_delete(&path, current).is_err());
        let _ = std::fs::remove_dir_all(&repo);
    }

    fn dry_cleanup_options() -> CleanupOptions {
        CleanupOptions {
            dry_run: true,
            ..CleanupOptions::default()
        }
    }

    #[test]
    fn run_cleanup_dry_run_is_piped_safe_and_keeps_every_branch() {
        let (repo, _) = setup_merged_repo();
        let path = repo.to_string_lossy().into_owned();
        let before: Vec<String> = crate::test_api::branches(&path)
            .unwrap()
            .iter()
            .map(|branch| branch.name.clone())
            .collect();
        assert_eq!(run_cleanup(&path, &dry_cleanup_options()), 0);
        assert_eq!(
            run_cleanup(
                &path,
                &CleanupOptions {
                    dry_run: true,
                    merged_only: true,
                    ..CleanupOptions::default()
                }
            ),
            0
        );
        assert_eq!(
            run_cleanup(
                &path,
                &CleanupOptions {
                    dry_run: true,
                    merged_only: true,
                    include_remote: true,
                    force: true,
                    ..CleanupOptions::default()
                }
            ),
            0
        );
        let after: Vec<String> = crate::test_api::branches(&path)
            .unwrap()
            .iter()
            .map(|branch| branch.name.clone())
            .collect();
        assert_eq!(before, after);
        assert!(after.contains(&"merged-feature".to_string()));
        assert!(after.contains(&"wip-feature".to_string()));
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn run_cleanup_needs_a_repo() {
        assert_ne!(
            run_cleanup("/tmp/does-not-exist-gizmo", &CleanupOptions::default()),
            0
        );
    }
}
