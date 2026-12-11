use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::error::{AppError, AppResult};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpRequest {
    pub url: String,
    pub method: String,
    pub headers: HashMap<String, String>,
    #[serde(default)]
    pub body: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpResponse {
    pub status: u16,
    pub body: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpStreamRequest {
    pub stream_id: String,
    pub url: String,
    pub method: String,
    pub headers: HashMap<String, String>,
    #[serde(default)]
    pub body: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct HttpStreamChunkEvent {
    stream_id: String,
    chunk: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct HttpStreamDoneEvent {
    stream_id: String,
    status: u16,
    error: Option<String>,
    cancelled: bool,
}

#[derive(Default)]
pub struct HttpStreams {
    inner: Mutex<HashMap<String, tauri::async_runtime::JoinHandle<()>>>,
}

pub(crate) fn shared_client() -> AppResult<&'static reqwest::Client> {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client);
    }
    let built = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| AppError::other(e.to_string()))?;
    Ok(CLIENT.get_or_init(|| built))
}

fn stream_client() -> AppResult<&'static reqwest::Client> {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client);
    }
    let built = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(30))
        .read_timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| AppError::other(e.to_string()))?;
    Ok(CLIENT.get_or_init(|| built))
}

fn validate_url(url: &str) -> AppResult<()> {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err(AppError::other("only http(s) URLs are allowed"));
    }
    Ok(())
}

fn build_request(
    client: &reqwest::Client,
    url: &str,
    method: &str,
    headers: &HashMap<String, String>,
    body: Option<String>,
) -> AppResult<reqwest::RequestBuilder> {
    validate_url(url)?;
    let mut builder = match method {
        "GET" => client.get(url),
        "POST" => client.post(url),
        other => return Err(AppError::other(format!("unsupported method {other}"))),
    };
    for (k, v) in headers {
        builder = builder.header(k, v);
    }
    if let Some(body) = body {
        builder = builder.body(body);
    }
    Ok(builder)
}

pub(crate) fn drain_utf8(pending: &mut Vec<u8>, eof: bool) -> String {
    let mut out = String::new();
    loop {
        match std::str::from_utf8(pending) {
            Ok(valid) => {
                out.push_str(valid);
                pending.clear();
                break;
            }
            Err(err) => {
                let valid_up_to = err.valid_up_to();
                if valid_up_to > 0 {
                    if let Ok(prefix) = std::str::from_utf8(&pending[..valid_up_to]) {
                        out.push_str(prefix);
                    }
                }
                match err.error_len() {
                    Some(invalid_len) => {
                        out.push('\u{FFFD}');
                        pending.drain(..valid_up_to + invalid_len);
                    }
                    None => {
                        pending.drain(..valid_up_to);
                        if eof && !pending.is_empty() {
                            out.push_str(&String::from_utf8_lossy(pending));
                            pending.clear();
                        }
                        break;
                    }
                }
            }
        }
    }
    out
}

pub async fn request(req: HttpRequest) -> AppResult<HttpResponse> {
    let client = shared_client()?;
    let builder = build_request(client, &req.url, &req.method, &req.headers, req.body)?;
    let response = builder
        .send()
        .await
        .map_err(|e| AppError::other(format!("request failed: {e}")))?;
    let status = response.status().as_u16();
    let body = response
        .text()
        .await
        .map_err(|e| AppError::other(format!("failed to read response: {e}")))?;
    Ok(HttpResponse { status, body })
}

fn finish_stream(
    app: &AppHandle,
    streams: &Arc<HttpStreams>,
    stream_id: &str,
    status: u16,
    error: Option<String>,
) {
    let removed = streams
        .inner
        .lock()
        .ok()
        .and_then(|mut map| map.remove(stream_id))
        .is_some();
    if removed {
        let _ = app.emit(
            "http-stream-done",
            HttpStreamDoneEvent {
                stream_id: stream_id.to_string(),
                status,
                error,
                cancelled: false,
            },
        );
    }
}

pub fn start_stream(
    app: AppHandle,
    streams: &Arc<HttpStreams>,
    req: HttpStreamRequest,
) -> AppResult<String> {
    let stream_id = req.stream_id.trim().to_string();
    if stream_id.is_empty() {
        return Err(AppError::other("streamId is required"));
    }
    let client = stream_client()?;
    let builder = build_request(client, &req.url, &req.method, &req.headers, req.body)?;

    let worker_id = stream_id.clone();
    let worker_streams = Arc::clone(streams);
    let worker_app = app.clone();

    let mut map = streams
        .inner
        .lock()
        .map_err(|_| AppError::other("http stream registry is busy"))?;
    let handle = tauri::async_runtime::spawn(async move {
        let mut response = match builder.send().await {
            Ok(res) => res,
            Err(err) => {
                finish_stream(
                    &worker_app,
                    &worker_streams,
                    &worker_id,
                    0,
                    Some(format!("request failed: {err}")),
                );
                return;
            }
        };
        let status = response.status().as_u16();
        if !(200..300).contains(&status) {
            let body = response.text().await.unwrap_or_default();
            let detail: String = body.chars().take(1000).collect();
            finish_stream(
                &worker_app,
                &worker_streams,
                &worker_id,
                status,
                Some(detail),
            );
            return;
        }
        let mut pending = Vec::new();
        loop {
            match response.chunk().await {
                Ok(Some(bytes)) => {
                    pending.extend_from_slice(&bytes);
                    let chunk = drain_utf8(&mut pending, false);
                    if !chunk.is_empty() {
                        let _ = worker_app.emit(
                            "http-stream-chunk",
                            HttpStreamChunkEvent {
                                stream_id: worker_id.clone(),
                                chunk,
                            },
                        );
                    }
                }
                Ok(None) => {
                    let tail = drain_utf8(&mut pending, true);
                    if !tail.is_empty() {
                        let _ = worker_app.emit(
                            "http-stream-chunk",
                            HttpStreamChunkEvent {
                                stream_id: worker_id.clone(),
                                chunk: tail,
                            },
                        );
                    }
                    finish_stream(&worker_app, &worker_streams, &worker_id, status, None);
                    return;
                }
                Err(err) => {
                    finish_stream(
                        &worker_app,
                        &worker_streams,
                        &worker_id,
                        status,
                        Some(format!("failed to read stream: {err}")),
                    );
                    return;
                }
            }
        }
    });
    map.insert(stream_id.clone(), handle);
    Ok(stream_id)
}

pub fn cancel_stream(app: &AppHandle, streams: &Arc<HttpStreams>, stream_id: &str) {
    let handle = streams
        .inner
        .lock()
        .ok()
        .and_then(|mut map| map.remove(stream_id));
    if let Some(handle) = handle {
        handle.abort();
        let _ = app.emit(
            "http-stream-done",
            HttpStreamDoneEvent {
                stream_id: stream_id.to_string(),
                status: 0,
                error: None,
                cancelled: true,
            },
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drain_utf8_preserves_split_multibyte_chars() {
        let full = "hello 🚀 — world".as_bytes();
        let mut pending = Vec::new();
        let mut out = String::new();
        for &byte in full {
            pending.push(byte);
            out.push_str(&drain_utf8(&mut pending, false));
        }
        out.push_str(&drain_utf8(&mut pending, true));
        assert_eq!(out, "hello 🚀 — world");
        assert!(pending.is_empty());
    }

    #[test]
    fn drain_utf8_replaces_invalid_bytes_and_flushes_on_eof() {
        let mut pending = vec![b'a', 0xff, b'b', 0xe2, 0x80];
        assert_eq!(drain_utf8(&mut pending, false), "a\u{FFFD}b");
        assert_eq!(pending, vec![0xe2, 0x80]);
        assert_eq!(drain_utf8(&mut pending, true), "\u{FFFD}");
        assert!(pending.is_empty());
    }

    #[test]
    fn build_request_rejects_non_http_schemes_and_bad_methods() {
        let client = shared_client().unwrap();
        let headers = HashMap::new();
        assert!(build_request(client, "file:///etc/passwd", "GET", &headers, None).is_err());
        assert!(build_request(client, "https://example.com", "DELETE", &headers, None).is_err());
        assert!(build_request(
            client,
            "https://example.com",
            "POST",
            &headers,
            Some("{}".into())
        )
        .is_ok());
    }
}
