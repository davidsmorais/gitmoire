use std::collections::{BTreeMap, HashMap};
use std::path::Path;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

const OUTCOMES: [&str; 4] = ["running", "finished", "failed", "cancelled"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentRun {
    pub id: String,
    pub agent: String,
    pub repo: String,
    pub kind: String,
    pub started_at: i64,
    pub ended_at: Option<i64>,
    pub outcome: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentRunQuery {
    pub since: Option<i64>,
    pub until: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentGroup {
    pub key: String,
    pub runs: u32,
    pub finished: u32,
    pub failed: u32,
    pub cancelled: u32,
    pub total_secs: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentDay {
    pub day: String,
    pub runs: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentUsage {
    pub runs: Vec<AgentRun>,
    pub by_agent: Vec<AgentGroup>,
    pub by_repo: Vec<AgentGroup>,
    pub by_kind: Vec<AgentGroup>,
    pub by_day: Vec<AgentDay>,
}

fn db_err(error: rusqlite::Error) -> AppError {
    AppError::other(format!("agent run log: {error}"))
}

fn open_db(base: &Path) -> AppResult<Connection> {
    std::fs::create_dir_all(base)?;
    let conn = Connection::open(base.join("agent_runs.sqlite")).map_err(db_err)?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
         CREATE TABLE IF NOT EXISTS runs (
            id TEXT PRIMARY KEY,
            agent TEXT NOT NULL,
            repo TEXT NOT NULL,
            kind TEXT NOT NULL,
            started_at INTEGER NOT NULL,
            ended_at INTEGER,
            outcome TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_runs_started ON runs(started_at);",
    )
    .map_err(db_err)?;
    Ok(conn)
}

fn validate_outcome(outcome: &str) -> AppResult<()> {
    if OUTCOMES.contains(&outcome) {
        Ok(())
    } else {
        Err(AppError::other(format!(
            "unknown agent run outcome: {outcome}"
        )))
    }
}

pub fn record(base: &Path, run: &AgentRun) -> AppResult<()> {
    validate_outcome(&run.outcome)?;
    if run.id.trim().is_empty() || run.agent.trim().is_empty() {
        return Err(AppError::other("an agent run needs an id and an agent"));
    }
    let conn = open_db(base)?;
    conn.execute(
        "INSERT INTO runs (id, agent, repo, kind, started_at, ended_at, outcome)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(id) DO UPDATE SET
            agent = excluded.agent,
            repo = excluded.repo,
            kind = excluded.kind,
            ended_at = excluded.ended_at,
            outcome = excluded.outcome",
        params![
            run.id,
            run.agent,
            run.repo,
            run.kind,
            run.started_at,
            run.ended_at,
            run.outcome
        ],
    )
    .map_err(db_err)?;
    Ok(())
}

pub fn finish(base: &Path, id: &str, outcome: &str, ended_at: i64) -> AppResult<()> {
    validate_outcome(outcome)?;
    let conn = open_db(base)?;
    let changed = conn
        .execute(
            "UPDATE runs SET outcome = ?2, ended_at = ?3 WHERE id = ?1",
            params![id, outcome, ended_at],
        )
        .map_err(db_err)?;
    if changed == 0 {
        return Err(AppError::other(format!("no agent run with id {id}")));
    }
    Ok(())
}

fn day_label(secs: i64) -> String {
    let days = secs.div_euclid(86_400);
    let z = days + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}

fn group_by(runs: &[AgentRun], key: impl Fn(&AgentRun) -> String) -> Vec<AgentGroup> {
    let mut groups: HashMap<String, AgentGroup> = HashMap::new();
    for run in runs {
        let name = key(run);
        let group = groups.entry(name.clone()).or_insert_with(|| AgentGroup {
            key: name,
            runs: 0,
            finished: 0,
            failed: 0,
            cancelled: 0,
            total_secs: 0,
        });
        group.runs += 1;
        match run.outcome.as_str() {
            "finished" => group.finished += 1,
            "failed" => group.failed += 1,
            "cancelled" => group.cancelled += 1,
            _ => {}
        }
        if let Some(ended) = run.ended_at {
            group.total_secs += (ended - run.started_at).max(0);
        }
    }
    let mut list: Vec<AgentGroup> = groups.into_values().collect();
    list.sort_by(|a, b| b.runs.cmp(&a.runs).then_with(|| a.key.cmp(&b.key)));
    list
}

pub fn usage(base: &Path, query: &AgentRunQuery) -> AppResult<AgentUsage> {
    let conn = open_db(base)?;
    let mut statement = conn
        .prepare(
            "SELECT id, agent, repo, kind, started_at, ended_at, outcome FROM runs
             WHERE started_at >= ?1 AND started_at <= ?2 ORDER BY started_at DESC, id",
        )
        .map_err(db_err)?;
    let rows = statement
        .query_map(
            params![
                query.since.unwrap_or(i64::MIN),
                query.until.unwrap_or(i64::MAX)
            ],
            |row| {
                Ok(AgentRun {
                    id: row.get(0)?,
                    agent: row.get(1)?,
                    repo: row.get(2)?,
                    kind: row.get(3)?,
                    started_at: row.get(4)?,
                    ended_at: row.get(5)?,
                    outcome: row.get(6)?,
                })
            },
        )
        .map_err(db_err)?;
    let runs = rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?;
    let mut days: BTreeMap<String, u32> = BTreeMap::new();
    for run in &runs {
        *days.entry(day_label(run.started_at)).or_insert(0) += 1;
    }
    Ok(AgentUsage {
        by_agent: group_by(&runs, |run| run.agent.clone()),
        by_repo: group_by(&runs, |run| run.repo.clone()),
        by_kind: group_by(&runs, |run| run.kind.clone()),
        by_day: days
            .into_iter()
            .map(|(day, runs)| AgentDay { day, runs })
            .collect(),
        runs,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_base(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("gitmoire-runs-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    fn run(id: &str, agent: &str, repo: &str, started: i64, outcome: &str) -> AgentRun {
        AgentRun {
            id: id.into(),
            agent: agent.into(),
            repo: repo.into(),
            kind: "review".into(),
            started_at: started,
            ended_at: None,
            outcome: outcome.into(),
        }
    }

    #[test]
    fn records_finishes_and_groups_runs() {
        let base = temp_base("group");
        record(&base, &run("1", "claude", "/r/a", 1_000, "running")).unwrap();
        record(&base, &run("2", "claude", "/r/b", 90_000, "running")).unwrap();
        record(&base, &run("3", "codex", "/r/a", 91_000, "running")).unwrap();
        finish(&base, "1", "finished", 1_060).unwrap();
        finish(&base, "2", "failed", 90_030).unwrap();
        finish(&base, "3", "cancelled", 91_010).unwrap();
        let usage = usage(&base, &AgentRunQuery::default()).unwrap();
        assert_eq!(usage.runs.len(), 3);
        assert_eq!(usage.by_agent[0].key, "claude");
        assert_eq!(usage.by_agent[0].runs, 2);
        assert_eq!(usage.by_agent[0].finished, 1);
        assert_eq!(usage.by_agent[0].failed, 1);
        assert_eq!(usage.by_agent[0].total_secs, 90);
        assert_eq!(usage.by_repo[0].key, "/r/a");
        assert_eq!(usage.by_day.len(), 2);
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn date_filter_and_validation_apply() {
        let base = temp_base("filter");
        record(&base, &run("1", "claude", "/r/a", 1_000, "running")).unwrap();
        record(&base, &run("2", "claude", "/r/a", 5_000, "running")).unwrap();
        let only_late = usage(
            &base,
            &AgentRunQuery {
                since: Some(2_000),
                until: None,
            },
        )
        .unwrap();
        assert_eq!(only_late.runs.len(), 1);
        assert!(record(&base, &run("3", "claude", "/r/a", 1, "weird")).is_err());
        assert!(finish(&base, "missing", "finished", 1).is_err());
        let _ = std::fs::remove_dir_all(&base);
    }
}
