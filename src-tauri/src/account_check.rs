use base64::Engine;
use serde::Serialize;

use crate::core::accounts::{self, AccountInfo};
use crate::error::{AppError, AppResult};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountCheckResult {
    pub status: String,
    pub expires_at: Option<String>,
    pub accounts: Vec<AccountInfo>,
}

enum Verdict {
    Valid { expires_at: Option<String> },
    Unauthorized,
    Unreachable,
    Unsupported,
}

pub async fn check(host: String, username: String) -> AppResult<AccountCheckResult> {
    let account = run_blocking({
        let host = host.clone();
        let username = username.clone();
        move || accounts::find(&host, &username)
    })
    .await?
    .ok_or_else(|| AppError::other(format!("no account for {username} on {host}")))?;

    let token = run_blocking({
        let host = account.host.clone();
        let username = account.username.clone();
        move || accounts::token_of(&host, &username)
    })
    .await?;

    let Some(token) = token else {
        return Ok(AccountCheckResult {
            status: "no_token".into(),
            expires_at: None,
            accounts: run_blocking(accounts::list).await?,
        });
    };

    let verdict = probe(&account, &token).await;
    let (status, expires_at, outcome) = match verdict {
        Verdict::Valid { expires_at } => ("ok", expires_at.clone(), Some((true, expires_at))),
        Verdict::Unauthorized => ("unauthorized", None, Some((false, None))),
        Verdict::Unreachable => ("unreachable", None, None),
        Verdict::Unsupported => ("unsupported", None, None),
    };

    let accounts = match outcome {
        Some((ok, expires)) => {
            run_blocking({
                let host = account.host.clone();
                let username = account.username.clone();
                move || accounts::update_check(&host, &username, ok, expires)
            })
            .await??
        }
        None => run_blocking(accounts::list).await?,
    };

    Ok(AccountCheckResult {
        status: status.into(),
        expires_at,
        accounts,
    })
}

async fn run_blocking<T: Send + 'static>(
    task: impl FnOnce() -> T + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|e| AppError::other(e.to_string()))
}

async fn probe(account: &AccountInfo, token: &str) -> Verdict {
    match account.provider.as_str() {
        "github" => probe_github(token).await,
        "gitlab" | "gitlab-self" => probe_gitlab(&account.host, token).await,
        "bitbucket" => match &account.email {
            Some(email) => probe_bitbucket(email, token).await,
            None => Verdict::Unsupported,
        },
        "bitbucket-server" => probe_bitbucket_server(&account.host, token).await,
        "gitea" | "gitea-self" => probe_gitea(&account.host, token, "https").await,
        "azure" => probe_azure(token).await,
        _ => Verdict::Unsupported,
    }
}

async fn probe_github(token: &str) -> Verdict {
    let Ok(client) = crate::http::shared_client() else {
        return Verdict::Unreachable;
    };
    let response = client
        .get("https://api.github.com/user")
        .header("authorization", format!("Bearer {token}"))
        .header("accept", "application/vnd.github+json")
        .header("user-agent", "gitmoire")
        .send()
        .await;
    match response {
        Ok(res) if res.status().is_success() => {
            let expires_at = res
                .headers()
                .get("github-authentication-token-expiration")
                .and_then(|value| value.to_str().ok())
                .map(str::to_string);
            Verdict::Valid { expires_at }
        }
        Ok(res) if res.status().as_u16() == 401 => Verdict::Unauthorized,
        _ => Verdict::Unreachable,
    }
}

async fn probe_gitlab(host: &str, token: &str) -> Verdict {
    let Ok(client) = crate::http::shared_client() else {
        return Verdict::Unreachable;
    };
    for scheme in ["https", "http"] {
        let url = format!("{scheme}://{host}/api/v4/personal_access_tokens/self");
        let Ok(res) = client
            .get(&url)
            .header("private-token", token)
            .header("user-agent", "gitmoire")
            .send()
            .await
        else {
            continue;
        };
        let status = res.status().as_u16();
        if status == 401 {
            return Verdict::Unauthorized;
        }
        if res.status().is_success() {
            let body = res.text().await.unwrap_or_default();
            let parsed: Option<serde_json::Value> = serde_json::from_str(&body).ok();
            let active = parsed
                .as_ref()
                .and_then(|v| v.get("active").and_then(serde_json::Value::as_bool))
                .unwrap_or(true);
            let revoked = parsed
                .as_ref()
                .and_then(|v| v.get("revoked").and_then(serde_json::Value::as_bool))
                .unwrap_or(false);
            if !active || revoked {
                return Verdict::Unauthorized;
            }
            let expires_at = parsed
                .as_ref()
                .and_then(|v| v.get("expires_at").and_then(serde_json::Value::as_str))
                .map(str::to_string);
            return Verdict::Valid { expires_at };
        }
        if status == 404 {
            return probe_gitlab_user(scheme, host, token).await;
        }
    }
    Verdict::Unreachable
}

async fn probe_gitlab_user(scheme: &str, host: &str, token: &str) -> Verdict {
    let Ok(client) = crate::http::shared_client() else {
        return Verdict::Unreachable;
    };
    let url = format!("{scheme}://{host}/api/v4/user");
    match client
        .get(&url)
        .header("private-token", token)
        .header("user-agent", "gitmoire")
        .send()
        .await
    {
        Ok(res) if res.status().is_success() => Verdict::Valid { expires_at: None },
        Ok(res) if res.status().as_u16() == 401 => Verdict::Unauthorized,
        _ => Verdict::Unreachable,
    }
}

async fn probe_bitbucket(email: &str, token: &str) -> Verdict {
    let Ok(client) = crate::http::shared_client() else {
        return Verdict::Unreachable;
    };
    let basic = base64::engine::general_purpose::STANDARD.encode(format!("{email}:{token}"));
    match client
        .get("https://api.bitbucket.org/2.0/user")
        .header("authorization", format!("Basic {basic}"))
        .header("user-agent", "gitmoire")
        .send()
        .await
    {
        Ok(res) if res.status().is_success() => Verdict::Valid { expires_at: None },
        Ok(res) if res.status().as_u16() == 401 => Verdict::Unauthorized,
        _ => Verdict::Unreachable,
    }
}

async fn probe_azure(token: &str) -> Verdict {
    let Ok(client) = crate::http::shared_client() else {
        return Verdict::Unreachable;
    };
    let basic = base64::engine::general_purpose::STANDARD.encode(format!(":{token}"));
    match client
        .get("https://app.vssps.visualstudio.com/_apis/profile/profiles/me?api-version=7.0")
        .header("authorization", format!("Basic {basic}"))
        .header("user-agent", "gitmoire")
        .send()
        .await
    {
        Ok(res) if res.status().is_success() => Verdict::Valid { expires_at: None },
        Ok(res) if res.status().as_u16() == 401 => Verdict::Unauthorized,
        _ => Verdict::Unreachable,
    }
}

fn gitea_loopback_host(host: &str) -> bool {
    let mut bare = host.split(':').next().unwrap_or(host).to_string();
    bare.make_ascii_lowercase();
    if bare.starts_with('[') && bare.ends_with(']') && bare.len() > 2 {
        bare = bare[1..bare.len() - 1].to_string();
    }
    bare == "localhost" || bare == "127.0.0.1" || bare == "::1"
}

fn gitea_probe_schemes(host: &str, preferred: &str) -> Vec<&'static str> {
    if preferred == "http" {
        return vec!["http"];
    }
    if gitea_loopback_host(host) {
        return vec!["https", "http"];
    }
    vec!["https"]
}

async fn probe_gitea(host: &str, token: &str, preferred: &str) -> Verdict {
    let Ok(client) = crate::http::shared_client() else {
        return Verdict::Unreachable;
    };
    let schemes = gitea_probe_schemes(host, preferred);
    for (index, scheme) in schemes.iter().enumerate() {
        let url = format!("{scheme}://{host}/api/v1/user");
        let res = match client
            .get(&url)
            .header("authorization", format!("token {token}"))
            .header("user-agent", "gitmoire")
            .send()
            .await
        {
            Ok(res) => res,
            Err(_) => {
                if index + 1 < schemes.len() {
                    continue;
                }
                return Verdict::Unreachable;
            }
        };
        let status = res.status().as_u16();
        if status == 401 || status == 403 {
            return Verdict::Unauthorized;
        }
        if res.status().is_success() {
            return Verdict::Valid { expires_at: None };
        }
        return Verdict::Unreachable;
    }
    Verdict::Unreachable
}

#[cfg(test)]
mod gitea_probe_tests {
    use super::gitea_probe_schemes;

    #[test]
    fn gitea_probe_schemes_never_downgrades_remote_hosts_to_http() {
        assert_eq!(gitea_probe_schemes("codeberg.org", "https"), vec!["https"]);
        assert_eq!(gitea_probe_schemes("git.corp:8443", "https"), vec!["https"]);
    }

    #[test]
    fn gitea_probe_schemes_allows_http_for_loopback_or_explicit_preference() {
        assert_eq!(gitea_probe_schemes("localhost", "https"), vec!["https", "http"]);
        assert_eq!(gitea_probe_schemes("127.0.0.1", "https"), vec!["https", "http"]);
        assert_eq!(gitea_probe_schemes("git.corp", "http"), vec!["http"]);
    }
}

async fn probe_bitbucket_server(host: &str, token: &str) -> Verdict {
    let Ok(client) = crate::http::shared_client() else {
        return Verdict::Unreachable;
    };
    for scheme in ["https", "http"] {
        let url = format!("{scheme}://{host}/rest/api/1.0/projects?limit=1");
        let Ok(res) = client
            .get(&url)
            .header("authorization", format!("Bearer {token}"))
            .header("user-agent", "gitmoire")
            .send()
            .await
        else {
            continue;
        };
        let status = res.status().as_u16();
        if status == 401 {
            return Verdict::Unauthorized;
        }
        if res.status().is_success() {
            return Verdict::Valid { expires_at: None };
        }
    }
    Verdict::Unreachable
}
