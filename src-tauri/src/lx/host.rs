//! LX 自定义源本地 HTTP 宿主与隔离代理。

use std::{
    collections::{BTreeMap, HashMap},
    net::{IpAddr, Ipv4Addr},
    sync::Arc,
    time::Duration,
};

use axum::{
    Router,
    body::{Body, Bytes},
    extract::{Path as RoutePath, Query, State},
    http::{HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use futures_util::StreamExt;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::task::JoinHandle;

use super::{
    crypto::{self, CryptoPayload},
    store::LxStore,
};
use crate::{AppError, AppResult};

const MAX_RESPONSE_BYTES: usize = 6 * 1024 * 1024;
const MAX_TIMEOUT_MS: u64 = 60_000;

struct HostInner {
    token: String,
    store: Arc<LxStore>,
    client: reqwest::Client,
}

pub struct LxHost {
    port: u16,
    token: String,
    server: JoinHandle<()>,
}

impl LxHost {
    pub async fn start_with_client(
        store: Arc<LxStore>,
        client: reqwest::Client,
    ) -> AppResult<Self> {
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .map_err(|error| AppError::Lx(format!("无法启动音源宿主：{error}")))?;
        let port = listener
            .local_addr()
            .map_err(|error| AppError::Lx(format!("无法启动音源宿主：{error}")))?
            .port();
        let token = uuid::Uuid::new_v4().simple().to_string();
        let inner = Arc::new(HostInner {
            token: token.clone(),
            store,
            client,
        });
        let router = Router::new()
            .route("/lx/runner", get(runner_page))
            .route("/lx/runner.js", get(runner_script))
            .route("/lx/meta/{id}", get(meta_script))
            .route("/lx/source/{id}", get(source_script))
            .route("/lx/http", post(http_proxy))
            .route("/lx/crypto", post(crypto_op))
            .with_state(inner);
        let server = tokio::spawn(async move {
            if let Err(error) = axum::serve(listener, router).await {
                eprintln!("洛雪音源宿主已停止：{error}");
            }
        });
        Ok(Self {
            port,
            token,
            server,
        })
    }

    pub fn runner_url(&self, id: &str) -> String {
        format!(
            "http://127.0.0.1:{}/lx/runner?token={}&id={}",
            self.port, self.token, id
        )
    }
}

impl Drop for LxHost {
    fn drop(&mut self) {
        self.server.abort();
    }
}

fn check_token(query: &HashMap<String, String>, token: &str) -> bool {
    query.get("token").is_some_and(|value| value == token)
}

fn json_response(status: StatusCode, body: Value) -> Response {
    let mut response = Response::new(Body::from(body.to_string()));
    *response.status_mut() = status;
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn js_response(body: impl Into<String>) -> Response {
    let mut response = Response::new(Body::from(body.into()));
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/javascript; charset=utf-8"),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

async fn runner_page(
    State(inner): State<Arc<HostInner>>,
    Query(query): Query<HashMap<String, String>>,
) -> Response {
    if !check_token(&query, &inner.token) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Some(id) = query.get("id") else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    if inner.store.script(id).is_none() {
        return StatusCode::NOT_FOUND.into_response();
    }
    let token = &inner.token;
    let html = format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>MusicPe LX Source</title></head><body>\
         <script src=\"/lx/meta/{id}?token={token}\"></script>\
         <script src=\"/lx/runner.js?token={token}\"></script>\
         <script src=\"/lx/source/{id}?token={token}\"></script>\
         </body></html>"
    );
    let mut response = Response::new(Body::from(html));
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/html; charset=utf-8"),
    );
    response.headers_mut().insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(
            "default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
        ),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

async fn runner_script(
    State(inner): State<Arc<HostInner>>,
    Query(query): Query<HashMap<String, String>>,
) -> Response {
    if !check_token(&query, &inner.token) {
        return StatusCode::FORBIDDEN.into_response();
    }
    js_response(include_str!("../lx_runner.js"))
}

async fn meta_script(
    State(inner): State<Arc<HostInner>>,
    Query(query): Query<HashMap<String, String>>,
    RoutePath(id): RoutePath<String>,
) -> Response {
    if !check_token(&query, &inner.token) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Some(source) = inner.store.get(&id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Some(script) = inner.store.script(&id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let meta = json!({
        "name": source.name,
        "description": source.description,
        "version": source.version,
        "author": source.author,
        "homepage": source.homepage,
        "rawScript": script,
    });
    let json = serde_json::to_string(&meta)
        .unwrap_or_else(|_| "{}".into())
        .replace('<', "\\u003c");
    js_response(format!("window.__LX_META__ = {json};"))
}

async fn source_script(
    State(inner): State<Arc<HostInner>>,
    Query(query): Query<HashMap<String, String>>,
    RoutePath(id): RoutePath<String>,
) -> Response {
    if !check_token(&query, &inner.token) {
        return StatusCode::FORBIDDEN.into_response();
    }
    match inner.store.script(&id) {
        Some(script) => js_response(script),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HttpPayload {
    url: String,
    #[serde(default)]
    method: String,
    #[serde(default)]
    headers: BTreeMap<String, String>,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    body_type: Option<String>,
    #[serde(default)]
    body_base64: Option<bool>,
    #[serde(default)]
    form: Option<BTreeMap<String, Value>>,
    #[serde(default)]
    form_data: Option<BTreeMap<String, Value>>,
    #[serde(default)]
    timeout_ms: Option<u64>,
}

fn push_form_value(
    serializer: &mut url::form_urlencoded::Serializer<'_, String>,
    key: &str,
    value: &Value,
) {
    match value {
        Value::Null => {
            serializer.append_pair(key, "");
        }
        Value::Array(items) => {
            for item in items {
                push_form_value(serializer, key, item);
            }
        }
        Value::String(text) => {
            serializer.append_pair(key, text);
        }
        other => {
            serializer.append_pair(key, &other.to_string());
        }
    }
}

fn is_private_ipv4(ip: Ipv4Addr) -> bool {
    let octets = ip.octets();
    let is_cgnat = octets[0] == 100 && (64..=127).contains(&octets[1]);
    ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_unspecified()
        || ip.is_broadcast()
        || ip.is_documentation()
        || octets[0] == 0
        || is_cgnat
}

fn is_private_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => is_private_ipv4(ip),
        IpAddr::V6(ip) => {
            if let Some(v4) = ip.to_ipv4_mapped() {
                return is_private_ipv4(v4);
            }
            ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_unique_local()
                || ip.is_unicast_link_local()
        }
    }
}

/// 只允许公网 http/https 地址，避免源脚本借宿主访问本机或内网服务。
async fn validate_target(raw: &str) -> Result<reqwest::Url, String> {
    let parsed = reqwest::Url::parse(raw).map_err(|_| "链接格式无效".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("只支持 http/https 链接".into());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "链接缺少主机名".to_string())?;
    let port = parsed.port_or_known_default().unwrap_or(80);
    if let Ok(ip) = host.parse::<IpAddr>() {
        if is_private_ip(ip) {
            return Err("不允许访问本机或内网地址".into());
        }
        return Ok(parsed);
    }
    let addrs: Vec<_> = tokio::net::lookup_host((host, port))
        .await
        .map_err(|_| "无法解析域名".to_string())?
        .collect();
    if addrs.is_empty() {
        return Err("无法解析域名".into());
    }
    if addrs.iter().any(|addr| is_private_ip(addr.ip())) {
        return Err("不允许访问本机或内网地址".into());
    }
    Ok(parsed)
}

async fn http_proxy(
    State(inner): State<Arc<HostInner>>,
    Query(query): Query<HashMap<String, String>>,
    body: Bytes,
) -> Response {
    if !check_token(&query, &inner.token) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let payload: HttpPayload = match serde_json::from_slice(&body) {
        Ok(payload) => payload,
        Err(_) => {
            return json_response(StatusCode::BAD_REQUEST, json!({ "error": "请求参数无效" }));
        }
    };
    let url = match validate_target(&payload.url).await {
        Ok(url) => url,
        Err(message) => return json_response(StatusCode::BAD_REQUEST, json!({ "error": message })),
    };
    let method = reqwest::Method::from_bytes(payload.method.to_ascii_uppercase().as_bytes())
        .unwrap_or(reqwest::Method::GET);
    let timeout = Duration::from_millis(
        payload
            .timeout_ms
            .unwrap_or(MAX_TIMEOUT_MS)
            .clamp(1, MAX_TIMEOUT_MS),
    );
    let mut request = inner.client.request(method, url).timeout(timeout);
    let mut has_content_type = false;
    for (name, value) in &payload.headers {
        let (Ok(name), Ok(value)) = (
            reqwest::header::HeaderName::from_bytes(name.as_bytes()),
            HeaderValue::from_str(value),
        ) else {
            continue;
        };
        if name == header::CONTENT_TYPE {
            has_content_type = true;
        }
        request = request.header(name, value);
    }

    if let Some(form) = &payload.form {
        let mut serializer = url::form_urlencoded::Serializer::new(String::new());
        for (key, value) in form {
            push_form_value(&mut serializer, key, value);
        }
        if !has_content_type {
            request = request.header(header::CONTENT_TYPE, "application/x-www-form-urlencoded");
        }
        request = request.body(serializer.finish());
    } else if let Some(form_data) = &payload.form_data {
        let boundary = format!("----musicpe{}", uuid::Uuid::new_v4().simple());
        let mut multipart = Vec::new();
        for (key, value) in form_data {
            let text = match value {
                Value::String(text) => text.clone(),
                other => other.to_string(),
            };
            multipart.extend_from_slice(
                format!(
                    "--{boundary}\r\nContent-Disposition: form-data; name=\"{}\"\r\n\r\n",
                    key.replace('"', "")
                )
                .as_bytes(),
            );
            multipart.extend_from_slice(text.as_bytes());
            multipart.extend_from_slice(b"\r\n");
        }
        multipart.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
        request = request
            .header(
                header::CONTENT_TYPE,
                format!("multipart/form-data; boundary={boundary}"),
            )
            .body(multipart);
    } else if let Some(body) = &payload.body {
        let bytes = if payload.body_base64 == Some(true) {
            match STANDARD.decode(body) {
                Ok(bytes) => bytes,
                Err(_) => {
                    return json_response(
                        StatusCode::BAD_REQUEST,
                        json!({ "error": "请求体编码无效" }),
                    );
                }
            }
        } else {
            body.clone().into_bytes()
        };
        if payload.body_type.as_deref() == Some("json") && !has_content_type {
            request = request.header(header::CONTENT_TYPE, "application/json");
        }
        request = request.body(bytes);
    }

    let response = match request.send().await {
        Ok(response) => response,
        Err(error) => {
            return json_response(
                StatusCode::BAD_GATEWAY,
                json!({ "error": format!("请求失败：{error}") }),
            );
        }
    };
    let status = response.status();
    let status_message = status.canonical_reason().unwrap_or_default().to_string();
    let headers: BTreeMap<String, String> = response
        .headers()
        .iter()
        .filter_map(|(name, value)| {
            value
                .to_str()
                .ok()
                .map(|value| (name.as_str().to_string(), value.to_string()))
        })
        .collect();
    let mut raw = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = match chunk {
            Ok(chunk) => chunk,
            Err(error) => {
                return json_response(
                    StatusCode::BAD_GATEWAY,
                    json!({ "error": format!("读取响应失败：{error}") }),
                );
            }
        };
        if raw.len() + chunk.len() > MAX_RESPONSE_BYTES {
            return json_response(StatusCode::BAD_GATEWAY, json!({ "error": "响应内容过大" }));
        }
        raw.extend_from_slice(&chunk);
    }
    json_response(
        StatusCode::OK,
        json!({
            "statusCode": status.as_u16(),
            "statusMessage": status_message,
            "headers": headers,
            "rawBase64": STANDARD.encode(&raw),
        }),
    )
}

async fn crypto_op(
    State(inner): State<Arc<HostInner>>,
    Query(query): Query<HashMap<String, String>>,
    body: Bytes,
) -> Response {
    if !check_token(&query, &inner.token) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let payload: CryptoPayload = match serde_json::from_slice(&body) {
        Ok(payload) => payload,
        Err(_) => {
            return json_response(StatusCode::BAD_REQUEST, json!({ "error": "请求参数无效" }));
        }
    };
    match crypto::execute(payload) {
        Ok(value) => json_response(StatusCode::OK, value),
        Err(message) => json_response(StatusCode::BAD_REQUEST, json!({ "error": message })),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCRIPT: &str = r#"/**
 * @name 测试音源
 * @description 仅用于测试
 * @version 1.0.0
 * @author musicpe
 * @homepage https://example.com
 */
const { EVENT_NAMES, on, send } = globalThis.lx
on(EVENT_NAMES.request, () => Promise.resolve('https://example.com/a.mp3'))
send(EVENT_NAMES.inited, { sources: { tx: { name: 'QQ', type: 'music', actions: ['musicUrl'], qualitys: ['320k'] } } })
"#;

    #[test]
    fn blocks_ipv6_mapped_and_cgnat_addresses() {
        assert!(is_private_ip("::ffff:127.0.0.1".parse().unwrap()));
        assert!(is_private_ip("::ffff:10.0.0.1".parse().unwrap()));
        assert!(is_private_ip("::ffff:192.168.1.5".parse().unwrap()));
        assert!(is_private_ip("100.64.0.1".parse().unwrap()));
        assert!(is_private_ip("100.127.255.254".parse().unwrap()));
        assert!(!is_private_ip("100.63.255.255".parse().unwrap()));
        assert!(!is_private_ip("100.128.0.1".parse().unwrap()));
        assert!(!is_private_ip("::ffff:8.8.8.8".parse().unwrap()));
    }

    #[tokio::test]
    async fn rejects_private_targets() {
        assert!(validate_target("http://127.0.0.1:8080/x").await.is_err());
        assert!(validate_target("http://192.168.1.2/x").await.is_err());
        assert!(validate_target("http://[::ffff:127.0.0.1]:8080/x").await.is_err());
        assert!(validate_target("http://100.64.0.1/x").await.is_err());
        assert!(validate_target("file:///etc/passwd").await.is_err());
    }

    #[tokio::test]
    async fn host_serves_runner_and_crypto() {
        let dir = tempfile::tempdir().unwrap();
        let store = Arc::new(LxStore::open(dir.path()).unwrap());
        let meta = store.import(SCRIPT).unwrap();
        let host = LxHost::start_with_client(store.clone(), reqwest::Client::new())
            .await
            .unwrap();
        let client = reqwest::Client::new();
        let base = format!("http://127.0.0.1:{}", host.port);
        let token = &host.token;

        let page = client.get(host.runner_url(&meta.id)).send().await.unwrap();
        assert_eq!(page.status(), 200);
        let csp = page
            .headers()
            .get("content-security-policy")
            .unwrap()
            .to_str()
            .unwrap()
            .to_string();
        assert!(csp.contains("script-src 'self'"));
        let html = page.text().await.unwrap();
        assert!(html.contains("/lx/runner.js"));
        assert!(html.contains(&format!("/lx/source/{}", meta.id)));

        let runner_js = client
            .get(format!("{base}/lx/runner.js?token={token}"))
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert!(runner_js.contains("globalThis.lx"));

        let meta_js = client
            .get(format!("{base}/lx/meta/{}?token={token}", meta.id))
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert!(meta_js.starts_with("window.__LX_META__"));
        assert!(meta_js.contains("测试音源"));

        let source = client
            .get(format!("{base}/lx/source/{}?token={token}", meta.id))
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert!(source.contains("EVENT_NAMES"));

        let md5: Value = client
            .post(format!("{base}/lx/crypto?token={token}"))
            .json(&json!({ "op": "md5", "data": "abc" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(md5["hex"], "900150983cd24fb0d6963f7d28e17f72");

        let random: Value = client
            .post(format!("{base}/lx/crypto?token={token}"))
            .json(&json!({ "op": "randomBytes", "size": 16 }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(
            STANDARD
                .decode(random["base64"].as_str().unwrap())
                .unwrap()
                .len(),
            16
        );

        let deflated: Value = client
            .post(format!("{base}/lx/crypto?token={token}"))
            .json(&json!({ "op": "deflate", "data": STANDARD.encode(b"hello lx") }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let inflated: Value = client
            .post(format!("{base}/lx/crypto?token={token}"))
            .json(&json!({ "op": "inflate", "data": deflated["base64"] }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(
            STANDARD
                .decode(inflated["base64"].as_str().unwrap())
                .unwrap(),
            b"hello lx"
        );

        let blocked = client
            .post(format!("{base}/lx/http?token={token}"))
            .json(&json!({ "url": "http://127.0.0.1:1/x", "method": "GET" }))
            .send()
            .await
            .unwrap();
        assert_eq!(blocked.status(), 400);
        let body: Value = blocked.json().await.unwrap();
        assert!(body["error"].as_str().unwrap().contains("内网"));

        let forbidden = client
            .get(format!("{base}/lx/runner.js?token=bad"))
            .send()
            .await
            .unwrap();
        assert_eq!(forbidden.status(), 403);
    }
}
