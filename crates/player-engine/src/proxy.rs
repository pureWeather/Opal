use std::{
    collections::{HashMap, VecDeque},
    io,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

use axum::{
    Router,
    body::{Body, Bytes},
    extract::{Path as RoutePath, Query, Request, State},
    http::{
        HeaderValue, StatusCode,
        header::{
            ACCEPT_RANGES, ACCESS_CONTROL_ALLOW_ORIGIN, CACHE_CONTROL, CONTENT_LENGTH,
            CONTENT_RANGE, CONTENT_TYPE, RANGE,
        },
    },
    response::{IntoResponse, Response},
    routing::get,
};
use futures_core::Stream;
use parking_lot::RwLock;
use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};
use provider_core::StreamInfo;
use tokio::{
    fs::{File, OpenOptions},
    io::{AsyncWriteExt, BufWriter},
    net::TcpListener,
    sync::Mutex,
    task::JoinHandle,
};
use tower_http::services::ServeFile;
use uuid::Uuid;

use crate::{CacheStats, EngineError, Result, Store, store::CacheEntry};

const CACHE_WRITE_BUF_BYTES: usize = 256 * 1024;
const MAX_REGISTERED_STREAMS: usize = 256;
const MAX_COVER_BYTES: usize = 16 * 1024 * 1024;

#[derive(Default)]
struct StreamRegistry {
    entries: HashMap<String, StreamInfo>,
    order: VecDeque<String>,
}

impl StreamRegistry {
    fn insert(&mut self, key: String, info: StreamInfo) {
        if self.entries.contains_key(&key) {
            self.order.retain(|existing| existing != &key);
        }
        self.entries.insert(key.clone(), info);
        self.order.push_back(key);
        while self.entries.len() > MAX_REGISTERED_STREAMS {
            if let Some(oldest) = self.order.pop_front() {
                self.entries.remove(&oldest);
            } else {
                break;
            }
        }
    }

    fn get(&self, key: &str) -> Option<StreamInfo> {
        self.entries.get(key).cloned()
    }
}

/// 异步临时文件守卫：未提交时丢弃自动清理 `.tmp` 文件。
struct TempCacheFile {
    path: Option<PathBuf>,
}

impl TempCacheFile {
    async fn create(dir: &Path) -> io::Result<(File, Self)> {
        let path = dir.join(format!("{}.tmp", Uuid::new_v4().simple()));
        let file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .await?;
        Ok((file, Self { path: Some(path) }))
    }

    fn path(&self) -> &Path {
        self.path.as_deref().expect("临时文件路径已释放")
    }

    fn disarm(&mut self) {
        self.path = None;
    }

    async fn cleanup(&mut self) {
        if let Some(path) = self.path.take() {
            let _ = tokio::fs::remove_file(path).await;
        }
    }
}

impl Drop for TempCacheFile {
    fn drop(&mut self) {
        if let Some(path) = self.path.take() {
            let _ = std::fs::remove_file(path);
        }
    }
}

pub struct StreamProxy {
    port: u16,
    inner: Arc<Inner>,
    server: JoinHandle<()>,
}

struct Inner {
    token: String,
    streams: RwLock<StreamRegistry>,
    client: reqwest::Client,
    default_dir: PathBuf,
    dir: RwLock<PathBuf>,
    store: Store,
    // 只串行化打开、提交和淘汰；网络和音频流不持锁。
    cache_lock: Mutex<()>,
}

impl StreamProxy {
    pub async fn start(app_data: impl AsRef<Path>, store: Store) -> Result<Self> {
        let client = reqwest::Client::builder()
            .gzip(false)
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(30))
            .pool_idle_timeout(Duration::from_secs(60))
            .build()?;
        Self::start_with_client(app_data, store, client).await
    }

    pub async fn start_with_client(
        app_data: impl AsRef<Path>,
        store: Store,
        client: reqwest::Client,
    ) -> Result<Self> {
        let default_dir = app_data.as_ref().join("audio_cache");
        tokio::fs::create_dir_all(&default_dir).await?;
        let dir = match store
            .settings()?
            .cache_dir
            .filter(|path| !path.trim().is_empty())
        {
            Some(custom) => match tokio::fs::create_dir_all(&custom).await {
                Ok(()) => PathBuf::from(custom),
                Err(_) => default_dir.clone(),
            },
            None => default_dir.clone(),
        };
        let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
            .await
            .map_err(EngineError::Listen)?;
        let port = listener.local_addr().map_err(EngineError::Listen)?.port();
        let inner = Arc::new(Inner {
            token: Uuid::new_v4().simple().to_string(),
            streams: RwLock::default(),
            client,
            default_dir,
            dir: RwLock::new(dir),
            store,
            cache_lock: Mutex::new(()),
        });
        let limit = inner.limit()?;
        if inner.store.cache_stats()?.size_bytes > limit {
            let bg = inner.clone();
            tokio::spawn(async move {
                let _guard = bg.cache_lock.lock().await;
                if let Ok(current_limit) = bg.limit() {
                    let _ = bg.evict(current_limit).await;
                }
            });
        }
        let router = Router::new()
            .route("/stream/{key}", get(stream))
            .route("/cover", get(cover))
            .with_state(inner.clone());
        let server = tokio::spawn(async move {
            if let Err(error) = axum::serve(listener, router).await {
                eprintln!("本地播放服务已停止：{error}");
            }
        });
        Ok(Self {
            port,
            inner,
            server,
        })
    }

    pub fn register_stream(&self, key: impl Into<String>, info: StreamInfo) -> String {
        let key = key.into();
        let url = format!(
            "http://127.0.0.1:{}/stream/{}?token={}",
            self.port,
            utf8_percent_encode(&key, NON_ALPHANUMERIC),
            self.inner.token
        );
        self.inner.streams.write().insert(key, info);
        url
    }

    pub fn cover_url(&self, upstream_url: &str) -> String {
        format!(
            "http://127.0.0.1:{}/cover?token={}&url={}",
            self.port,
            self.inner.token,
            utf8_percent_encode(upstream_url, NON_ALPHANUMERIC)
        )
    }

    pub async fn trim_cache(&self) -> Result<()> {
        let _guard = self.inner.cache_lock.lock().await;
        self.inner.evict(self.inner.limit()?).await
    }

    pub async fn clear_cache(&self) -> Result<()> {
        let _guard = self.inner.cache_lock.lock().await;
        self.inner.evict(0).await
    }

    pub fn cache_stats(&self) -> Result<CacheStats> {
        let cur = self.inner.current_dir();
        let mut stats = self.inner.store.cache_stats()?;
        stats.cache_dir = cur.to_string_lossy().into_owned();
        stats.is_custom_dir = cur != self.inner.default_dir;
        Ok(stats)
    }

    pub async fn set_cache_dir(&self, custom: Option<PathBuf>) -> Result<CacheStats> {
        let _guard = self.inner.cache_lock.lock().await;
        let target = match custom {
            Some(path) if !path.to_string_lossy().trim().is_empty() => path,
            _ => self.inner.default_dir.clone(),
        };
        let old_dir = self.inner.current_dir();
        if target == old_dir {
            self.save_cache_dir(&target)?;
            return self.cache_stats();
        }
        tokio::fs::create_dir_all(&target).await.map_err(|error| {
            io::Error::new(error.kind(), format!("无法创建缓存目录：{error}"))
        })?;
        let probe_path = target.join(format!(".opal-write-test-{}", Uuid::new_v4().simple()));
        let probe = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&probe_path)
            .await
            .map_err(|error| io::Error::new(error.kind(), format!("缓存目录不可写：{error}")))?;
        drop(probe);
        let _ = tokio::fs::remove_file(&probe_path).await;
        for entry in self.inner.store.cache_lru()? {
            let src = old_dir.join(&entry.file_name);
            let dst = target.join(&entry.file_name);
            match tokio::fs::rename(&src, &dst).await {
                Ok(()) => (),
                Err(error) if error.kind() == io::ErrorKind::NotFound => (),
                Err(error) if is_cross_device(&error) => {
                    tokio::fs::copy(&src, &dst).await?;
                    tokio::fs::remove_file(&src).await?;
                }
                Err(error) => return Err(error.into()),
            }
        }
        *self.inner.dir.write() = target.clone();
        self.save_cache_dir(&target)?;
        self.cache_stats()
    }

    fn save_cache_dir(&self, target: &Path) -> Result<()> {
        let mut settings = self.inner.store.settings()?;
        settings.cache_dir = (target != self.inner.default_dir.as_path())
            .then(|| target.to_string_lossy().into_owned());
        self.inner.store.save_settings(&settings)?;
        Ok(())
    }
}

#[cfg(windows)]
fn is_cross_device(error: &io::Error) -> bool {
    // ERROR_NOT_SAME_DEVICE
    error.raw_os_error() == Some(17)
}

#[cfg(not(windows))]
fn is_cross_device(error: &io::Error) -> bool {
    // EXDEV
    error.raw_os_error() == Some(18)
}

impl Drop for StreamProxy {
    fn drop(&mut self) {
        self.server.abort();
    }
}

impl Inner {
    fn limit(&self) -> Result<u64> {
        Ok(u64::from(self.store.cache_limit_mb()?) * 1024 * 1024)
    }

    fn current_dir(&self) -> PathBuf {
        self.dir.read().clone()
    }

    fn file(&self, name: &str) -> Result<PathBuf> {
        let id = Uuid::parse_str(name)
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "缓存文件名无效"))?;
        Ok(self.current_dir().join(id.simple().to_string()))
    }

    async fn evict(&self, limit: u64) -> Result<()> {
        let mut size = self.store.cache_stats()?.size_bytes;
        if size <= limit {
            return Ok(());
        }
        let mut removed = Vec::new();
        for entry in self.store.cache_lru()? {
            match tokio::fs::remove_file(self.file(&entry.file_name)?).await {
                Ok(()) => (),
                Err(err) if err.kind() == io::ErrorKind::NotFound => (),
                Err(err) => {
                    if !removed.is_empty() {
                        let refs: Vec<&str> = removed.iter().map(String::as_str).collect();
                        let _ = self.store.remove_caches(&refs);
                    }
                    return Err(err.into());
                }
            }
            size = size.saturating_sub(entry.size_bytes);
            removed.push(entry.key);
            if size <= limit {
                break;
            }
        }
        let refs: Vec<&str> = removed.iter().map(String::as_str).collect();
        self.store.remove_caches(&refs)
    }

    async fn cached(&self, key: &str, request: Request) -> Result<Option<Response>> {
        let _guard = self.cache_lock.lock().await;
        let Some(entry) = self.store.cached(key)? else {
            return Ok(None);
        };
        let mut response = ServeFile::new(self.file(&entry.file_name)?)
            .try_call(request)
            .await?
            .map(Body::new);
        if response.status() == StatusCode::NOT_FOUND {
            self.store.remove_cache(key)?;
            return Ok(None);
        }
        if response.status().is_success() {
            let mime = HeaderValue::from_str(&entry.content_type)
                .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "音频格式无效"))?;
            response.headers_mut().insert(CONTENT_TYPE, mime);
            self.store.touch_cache(key)?;
        }
        Ok(Some(response))
    }

    async fn commit(&self, mut temp: TempCacheFile, entry: CacheEntry) -> Result<()> {
        let _guard = self.cache_lock.lock().await;
        let limit = self.limit()?;
        if entry.size_bytes > limit || self.store.cached(&entry.key)?.is_some() {
            temp.cleanup().await;
            return Ok(());
        }
        let path = self.file(&entry.file_name)?;
        let src = temp.path();
        match tokio::fs::rename(src, &path).await {
            Ok(()) => temp.disarm(),
            Err(error) if is_cross_device(&error) => {
                tokio::fs::copy(src, &path).await?;
                temp.cleanup().await;
            }
            Err(error) => return Err(error.into()),
        }
        if let Err(error) = self.store.save_cache(&entry) {
            let _ = tokio::fs::remove_file(&path).await;
            return Err(error);
        }
        self.evict(limit).await
    }
}

impl IntoResponse for EngineError {
    fn into_response(self) -> Response {
        let status = match self {
            EngineError::Network(_) => StatusCode::BAD_GATEWAY,
            _ => StatusCode::INTERNAL_SERVER_ERROR,
        };
        (status, self.to_string()).into_response()
    }
}

async fn stream(
    State(inner): State<Arc<Inner>>,
    RoutePath(key): RoutePath<String>,
    Query(query): Query<HashMap<String, String>>,
    request: Request,
) -> Result<Response> {
    if query.get("token") != Some(&inner.token) {
        return Ok(StatusCode::FORBIDDEN.into_response());
    }
    let Some(info) = inner.streams.read().get(&key) else {
        return Ok(StatusCode::NOT_FOUND.into_response());
    };
    let range = request.headers().get(RANGE).cloned();
    if let Some(hit) = inner.cached(&key, request).await? {
        return Ok(hit);
    }
    let mut upstream = inner.client.get(info.url);
    for (header, value) in info.headers {
        upstream = upstream.header(header, value);
    }
    if let Some(range) = range {
        upstream = upstream.header(RANGE, range);
    }
    let upstream = upstream.send().await?;
    let status = upstream.status();
    let mut response = Response::new(Body::empty());
    *response.status_mut() = status;
    for header in [ACCEPT_RANGES, CONTENT_RANGE, CONTENT_LENGTH, CONTENT_TYPE] {
        if let Some(value) = upstream.headers().get(&header) {
            response.headers_mut().insert(header, value.clone());
        }
    }
    let limit = inner.limit()?;
    *response.body_mut() = match cacheable_full_length(&upstream) {
        Some(expected_len)
            if limit > 0 && expected_len.is_none_or(|size| size > 0 && size <= limit) =>
        {
            Body::from_stream(cache_stream(inner, key, upstream, expected_len))
        }
        _ => Body::from_stream(upstream.bytes_stream()),
    };
    Ok(response)
}

fn cacheable_full_length(upstream: &reqwest::Response) -> Option<Option<u64>> {
    match upstream.status() {
        StatusCode::OK => Some(upstream.content_length()),
        StatusCode::PARTIAL_CONTENT => {
            let value = upstream.headers().get(CONTENT_RANGE)?.to_str().ok()?;
            let (span, total) = value.strip_prefix("bytes ")?.split_once('/')?;
            let (start, end) = span.split_once('-')?;
            let start = start.parse::<u64>().ok()?;
            let end = end.parse::<u64>().ok()?;
            let total = total.parse::<u64>().ok()?;
            (start == 0 && total > 0 && end.checked_add(1) == Some(total)).then_some(Some(total))
        }
        _ => None,
    }
}

fn cache_stream(
    inner: Arc<Inner>,
    key: String,
    mut upstream: reqwest::Response,
    expected_len: Option<u64>,
) -> impl Stream<Item = Result<Bytes>> {
    async_stream::try_stream! {
        let length = expected_len.or_else(|| upstream.content_length());
        let content_type = upstream.headers().get(CONTENT_TYPE).and_then(|v| v.to_str().ok())
            .unwrap_or("application/octet-stream").to_owned();
        let dir = inner.current_dir();
        // 先绑定 temp 再绑定 writer，取消流时先关闭句柄再删除 .tmp（Windows 必需）。
        let (file, temp) = TempCacheFile::create(&dir).await?;
        let mut writer = BufWriter::with_capacity(CACHE_WRITE_BUF_BYTES, file);
        let mut size_bytes = 0;
        // 已知长度时，发送最后一块后客户端可能直接断开，须在此之前完成落盘。
        let last = loop {
            let Some(chunk) = upstream.chunk().await? else { break None };
            writer.write_all(&chunk).await?;
            size_bytes += chunk.len() as u64;
            if Some(size_bytes) == length { break Some(chunk); }
            yield chunk;
        };
        writer.flush().await?;
        drop(writer);
        if size_bytes > 0 && length.is_none_or(|n| n == size_bytes) {
            inner.commit(temp, CacheEntry {
                key, file_name: Uuid::new_v4().simple().to_string(), size_bytes, content_type,
            }).await?;
        }
        if let Some(chunk) = last { yield chunk; }
    }
}

fn allowed_cover_host(host: &str) -> bool {
    const SUFFIXES: &[&str] = &[
        "music.126.net",
        "126.net",
        "gtimg.cn",
        "qpic.cn",
        "y.qq.com",
        "qq.com",
    ];
    let host_bytes = host.as_bytes();
    SUFFIXES.iter().any(|suffix| {
        let suffix_bytes = suffix.as_bytes();
        host_bytes.eq_ignore_ascii_case(suffix_bytes)
            || (host_bytes.len() > suffix_bytes.len()
                && host_bytes[host_bytes.len() - suffix_bytes.len() - 1] == b'.'
                && host_bytes[host_bytes.len() - suffix_bytes.len()..]
                    .eq_ignore_ascii_case(suffix_bytes))
    })
}

fn bounded_cover_stream(mut upstream: reqwest::Response) -> impl Stream<Item = io::Result<Bytes>> {
    async_stream::try_stream! {
        let mut seen = 0usize;
        while let Some(chunk) = upstream.chunk().await.map_err(io::Error::other)? {
            seen = seen.saturating_add(chunk.len());
            if seen > MAX_COVER_BYTES {
                Err(io::Error::new(io::ErrorKind::InvalidData, "封面图片过大"))?;
            }
            yield chunk;
        }
    }
}

async fn cover(
    State(inner): State<Arc<Inner>>,
    Query(query): Query<HashMap<String, String>>,
) -> Result<Response> {
    if query.get("token") != Some(&inner.token) {
        return Ok(StatusCode::FORBIDDEN.into_response());
    }
    let Some(raw) = query.get("url") else {
        return Ok(StatusCode::BAD_REQUEST.into_response());
    };
    let Ok(parsed) = reqwest::Url::parse(raw) else {
        return Ok(StatusCode::BAD_REQUEST.into_response());
    };
    if !matches!(parsed.scheme(), "https" | "http")
        || !parsed.host_str().is_some_and(allowed_cover_host)
    {
        return Ok(StatusCode::FORBIDDEN.into_response());
    }
    let upstream = inner
        .client
        .get(parsed)
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        )
        .send()
        .await?;
    if !upstream.status().is_success() {
        return Ok(StatusCode::BAD_GATEWAY.into_response());
    }
    if upstream
        .content_length()
        .is_some_and(|len| len > MAX_COVER_BYTES as u64)
    {
        return Ok(StatusCode::PAYLOAD_TOO_LARGE.into_response());
    }
    let content_type = upstream
        .headers()
        .get(CONTENT_TYPE)
        .cloned()
        .unwrap_or_else(|| HeaderValue::from_static("image/jpeg"));
    let content_length = upstream.headers().get(CONTENT_LENGTH).cloned();
    let mut response = Response::new(Body::from_stream(bounded_cover_stream(upstream)));
    response.headers_mut().insert(CONTENT_TYPE, content_type);
    if let Some(len) = content_length {
        response.headers_mut().insert(CONTENT_LENGTH, len);
    }
    response
        .headers_mut()
        .insert(ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    response.headers_mut().insert(
        CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=86400"),
    );
    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::*;
    use provider_core::AudioQuality;

    fn sample_stream(url: &str) -> StreamInfo {
        StreamInfo {
            url: url.into(),
            headers: HashMap::new(),
            quality: AudioQuality::High,
            format: "mp3".into(),
            bitrate_kbps: 320,
            expires_at_ms: None,
        }
    }

    #[test]
    fn allowed_cover_host_matches_exact_and_subdomains_case_insensitively() {
        assert!(allowed_cover_host("p1.music.126.net"));
        assert!(allowed_cover_host("MUSIC.126.NET"));
        assert!(allowed_cover_host("y.gtimg.cn"));
        assert!(allowed_cover_host("qq.com"));
        assert!(!allowed_cover_host("evil126.net"));
        assert!(!allowed_cover_host("126.net.evil.com"));
        assert!(!allowed_cover_host(""));
    }

    #[test]
    fn stream_registry_caps_entries_and_refreshes_reinsert() {
        let mut reg = StreamRegistry::default();
        for i in 0..MAX_REGISTERED_STREAMS {
            reg.insert(format!("k{i}"), sample_stream(&format!("https://a/{i}")));
        }
        // 刷新最旧的 k0，使 k1 成为下一个被淘汰的键
        reg.insert("k0".into(), sample_stream("https://a/0-new"));
        reg.insert("extra".into(), sample_stream("https://a/extra"));
        assert_eq!(reg.entries.len(), MAX_REGISTERED_STREAMS);
        assert_eq!(
            reg.get("k0").map(|s| s.url).as_deref(),
            Some("https://a/0-new")
        );
        assert!(reg.get("k1").is_none());
        assert!(reg.get("extra").is_some());
    }
}
