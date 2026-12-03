use std::path::{Path, PathBuf};

use serde_json::{json, Value};

use crate::error::{AppError, AppResult};

const MAX_SESSIONS: usize = 40;
const MAX_BYTES: usize = 8 * 1024 * 1024;

fn repo_key(repo: &str) -> u64 {
    let mut hash = 0xcbf29ce484222325u64;
    for byte in repo.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

fn file_for(base: &Path, repo: &str) -> PathBuf {
    base.join("reviews")
        .join(format!("{:016x}.json", repo_key(repo)))
}

pub fn load(base: &Path, repo: &str) -> AppResult<Vec<Value>> {
    let file = file_for(base, repo);
    let Ok(text) = std::fs::read_to_string(&file) else {
        return Ok(Vec::new());
    };
    let Ok(value) = serde_json::from_str::<Value>(&text) else {
        return Ok(Vec::new());
    };
    Ok(value
        .get("sessions")
        .and_then(|sessions| sessions.as_array())
        .map(|sessions| {
            sessions
                .iter()
                .filter(|entry| entry.is_object())
                .cloned()
                .collect()
        })
        .unwrap_or_default())
}

pub fn save(base: &Path, repo: &str, sessions: &[Value]) -> AppResult<()> {
    if repo.trim().is_empty() {
        return Err(AppError::other("a review store needs a repository path"));
    }
    if !sessions.iter().all(|entry| entry.is_object()) {
        return Err(AppError::other("review sessions must be JSON objects"));
    }
    let kept: Vec<&Value> = sessions.iter().take(MAX_SESSIONS).collect();
    let text = serde_json::to_string_pretty(&json!({
        "version": 1,
        "sessions": kept,
    }))
    .map_err(|e| AppError::other(format!("review drafts: {e}")))?;
    if text.len() > MAX_BYTES {
        return Err(AppError::other(
            "review drafts are too large to keep on disk",
        ));
    }
    let file = file_for(base, repo);
    if let Some(parent) = file.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let tmp = file.with_extension("json.tmp");
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, &file)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_base(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "gitmoire-review-store-{label}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or_default()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn round_trips_sessions_per_repository() {
        let base = temp_base("roundtrip");
        let sessions = vec![json!({ "id": "a", "findings": [] })];
        save(&base, "/repo/one", &sessions).unwrap();
        save(&base, "/repo/two", &[json!({ "id": "b" })]).unwrap();
        assert_eq!(load(&base, "/repo/one").unwrap(), sessions);
        assert_eq!(load(&base, "/repo/two").unwrap()[0]["id"], "b");
        assert!(load(&base, "/repo/missing").unwrap().is_empty());
        std::fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn caps_stored_sessions() {
        let base = temp_base("cap");
        let sessions: Vec<Value> = (0..MAX_SESSIONS + 5)
            .map(|index| json!({ "id": format!("s{index}") }))
            .collect();
        save(&base, "/repo", &sessions).unwrap();
        assert_eq!(load(&base, "/repo").unwrap().len(), MAX_SESSIONS);
        std::fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn rejects_non_object_sessions() {
        let base = temp_base("bad");
        assert!(save(&base, "/repo", &[json!(["nope"])]).is_err());
        std::fs::remove_dir_all(&base).ok();
    }
}
