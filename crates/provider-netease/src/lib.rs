//! 网易云音乐直连协议（weapi / eapi）。

mod crypto;
mod parse;

use std::{collections::HashMap, time::Duration};

use async_trait::async_trait;
use parking_lot::RwLock;
use provider_core::{
    AudioQuality, AuthAccount, CommentPage, CommentSort, HomeFeed, LyricDocument, MusicProvider,
    Platform, Playlist, ProviderError, ProviderSession, QrLoginSession, QrLoginStatus, SearchResult,
    StreamInfo, Track,
    lyrics::{merge_credits, merge_translation, parse_lrc, parse_yrc},
    util::check_http_status,
};
use qrcode::QrCode;
use reqwest::{Client, Response, header};
use serde_json::{Value, json};
use tokio::{
    sync::Mutex,
    time::{Instant, sleep_until},
};

const BASE: &str = "https://music.163.com";
const EAPI_ORIGIN: &str = "https://interface3.music.163.com";
const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const EAPI_UA: &str = "Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36 Chrome/91.0.4472.164 NeteaseMusicDesktop/3.1.29.205117";
const REFERER: &str = "https://music.163.com/";
const ORIGIN: &str = "https://music.163.com";
const MAX_TRACKS: usize = 1000;
const DETAIL_BATCH: usize = 400;

pub struct NeteaseProvider {
    client: Client,
    next_request: Mutex<Instant>,
    session: RwLock<ProviderSession>,
}

fn is_logged_in(cookie: &str) -> bool {
    crypto::cookie_value(cookie, "MUSIC_U").is_some()
}

fn eapi_header_and_cookie(cookie: &str) -> (Value, String) {
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let request_id = format!("{ms}_{:04}", fastrand::u16(0..1000));
    let mut header = json!({
        "osver": "Microsoft-Windows-10-Professional-build-19045-64bit",
        "os": "pc",
        "appver": "3.1.17.204416",
        "versioncode": "140",
        "channel": "netease",
        "requestId": request_id,
    });
    if let Value::Object(map) = &mut header {
        for key in ["MUSIC_U", "__csrf", "NMTID"] {
            if let Some(value) = crypto::cookie_value(cookie, key) {
                map.insert(key.to_owned(), Value::String(value));
            }
        }
    }
    let header_cookie = crypto::merge_cookie(
        "os=pc; appver=3.1.17.204416; osver=Microsoft-Windows-10-Professional-build-19045-64bit; channel=netease",
        cookie,
    );
    (header, header_cookie)
}

fn weapi_body(payload: Value, cookie: &str) -> String {
    let mut payload = payload;
    if let Value::Object(map) = &mut payload {
        map.insert(
            "csrf_token".to_owned(),
            Value::String(crypto::csrf_token(cookie)),
        );
    }
    crypto::weapi(&payload.to_string())
}

fn check_code(value: &Value) -> Result<(), ProviderError> {
    match value.get("code").and_then(Value::as_i64).unwrap_or(200) {
        200 => Ok(()),
        301 => Err(ProviderError::NotLoggedIn),
        429 | 405 | -462 => Err(ProviderError::RateLimited),
        _ => Err(ProviderError::Parse),
    }
}

fn qr_image_data_url(content: &str) -> Result<String, ProviderError> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let code = QrCode::new(content.as_bytes()).map_err(|_| ProviderError::Parse)?;
    let svg = code
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(240, 240)
        .quiet_zone(true)
        .build();
    Ok(format!(
        "data:image/svg+xml;base64,{}",
        STANDARD.encode(svg)
    ))
}

impl NeteaseProvider {
    pub fn new() -> Result<Self, ProviderError> {
        let client = Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(20))
            .pool_idle_timeout(Duration::from_secs(60))
            .build()
            .map_err(|_| ProviderError::Network)?;
        Ok(Self::with_client(client))
    }

    pub fn with_client(client: Client) -> Self {
        Self {
            client,
            next_request: Mutex::new(Instant::now()),
            session: RwLock::default(),
        }
    }

    pub async fn client(&self) -> &Client {
        let mut next = self.next_request.lock().await;
        sleep_until(*next).await;
        *next = Instant::now() + Duration::from_millis(350);
        &self.client
    }

    pub fn load_session(&self, cookie: String, account: AuthAccount) {
        *self.session.write() = ProviderSession {
            cookie: Some(cookie),
            account: Some(account),
        };
    }

    fn cookie(&self) -> String {
        crypto::normalize_cookie(self.session.read().cookie.as_deref().unwrap_or_default())
    }

    async fn post_form(
        &self,
        url: &str,
        body: String,
        cookie: &str,
    ) -> Result<Response, ProviderError> {
        let mut req = self
            .client()
            .await
            .post(url)
            .header(header::USER_AGENT, USER_AGENT)
            .header(header::REFERER, REFERER)
            .header(header::ORIGIN, ORIGIN)
            .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded");
        if !cookie.is_empty() {
            req = req.header(header::COOKIE, cookie);
        }
        let response = req
            .body(body)
            .send()
            .await
            .map_err(|_| ProviderError::Network)?;
        check_http_status(response.status().as_u16())?;
        Ok(response)
    }

    async fn weapi(&self, path: &str, payload: Value) -> Result<Value, ProviderError> {
        let cookie = self.cookie();
        self.weapi_with_cookie(path, payload, &cookie).await
    }

    async fn weapi_with_cookie(
        &self,
        path: &str,
        payload: Value,
        cookie: &str,
    ) -> Result<Value, ProviderError> {
        let body = weapi_body(payload, cookie);
        let url = format!("{BASE}{path}");
        let response = self.post_form(&url, body, cookie).await?;
        let value: Value = response.json().await.map_err(|_| ProviderError::Parse)?;
        check_code(&value)?;
        Ok(value)
    }

    async fn eapi(&self, url: &str, path: &str, payload: Value) -> Result<Value, ProviderError> {
        let cookie = self.cookie();
        let body = crypto::eapi(path, &payload.to_string());
        let response = self.post_form(url, body, &cookie).await?;
        let value: Value = response.json().await.map_err(|_| ProviderError::Parse)?;
        check_code(&value)?;
        Ok(value)
    }

    async fn post_eapi_raw(
        &self,
        path: &str,
        mut payload: Value,
        cookie: &str,
    ) -> Result<Response, ProviderError> {
        let (header_val, header_cookie) = eapi_header_and_cookie(cookie);
        if let Value::Object(map) = &mut payload {
            map.insert("e_r".to_owned(), Value::Bool(false));
            map.insert("header".to_owned(), header_val);
        }
        let url = format!(
            "{EAPI_ORIGIN}/eapi{}",
            path.strip_prefix("/api").unwrap_or(path)
        );
        let body = crypto::eapi(path, &payload.to_string());
        let response = self
            .client()
            .await
            .post(&url)
            .header(header::USER_AGENT, EAPI_UA)
            .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
            .header(header::COOKIE, header_cookie)
            .body(body)
            .send()
            .await
            .map_err(|_| ProviderError::Network)?;
        check_http_status(response.status().as_u16())?;
        Ok(response)
    }

    async fn fetch_account(&self, cookie: &str) -> Result<AuthAccount, ProviderError> {
        if let Ok(value) = self
            .weapi_with_cookie("/weapi/nuser/account/get", json!({}), cookie)
            .await
            && let Some(account) = parse::account(&value)
        {
            return Ok(account);
        }
        let response = self
            .post_eapi_raw("/api/nuser/account/get", json!({}), cookie)
            .await?;
        let value: Value = response.json().await.map_err(|_| ProviderError::Parse)?;
        check_code(&value)?;
        parse::account(&value).ok_or(ProviderError::InvalidCookie)
    }

    async fn collect(&self, path: &str, payload: Value, keys: &[&str]) -> Option<Value> {
        let value = self.weapi(path, payload).await.ok()?;
        (!parse::array_at(&value, keys).is_empty()).then_some(value)
    }

    async fn search_songs(
        &self,
        query: &str,
        limit: usize,
        offset: usize,
        cookie: &str,
    ) -> Result<(Vec<Track>, u64), ProviderError> {
        let song_resp = self
            .post_form(
                &format!(
                    "{BASE}/api/cloudsearch/pc?s={query}&type=1&limit={limit}&offset={offset}&total=true"
                ),
                String::new(),
                cookie,
            )
            .await?;
        let value: Value = song_resp.json().await.map_err(|_| ProviderError::Parse)?;
        check_code(&value)?;
        let result = value.get("result").unwrap_or(&Value::Null);
        let tracks = parse::tracks(parse::array_at(result, &["songs"]));
        let total = parse::count_at(result, &["songCount"]);
        Ok((tracks, total))
    }

    async fn search_playlists(&self, query: &str, cookie: &str) -> Result<Vec<Playlist>, ProviderError> {
        let pl_resp = self
            .post_form(
                &format!(
                    "{BASE}/api/cloudsearch/pc?s={query}&type=1000&limit=12&offset=0&total=true"
                ),
                String::new(),
                cookie,
            )
            .await?;
        let extra: Value = pl_resp.json().await.map_err(|_| ProviderError::Parse)?;
        check_code(&extra)?;
        Ok(parse::playlists(parse::array_at(
            &extra,
            &["result", "playlists"],
        )))
    }

    async fn song_detail(&self, ids: &[String]) -> Result<Vec<Track>, ProviderError> {
        let mut tracks = Vec::with_capacity(ids.len());
        let batches: Vec<_> = ids.chunks(DETAIL_BATCH).collect();
        if batches.len() <= 1 {
            for batch in batches {
                let slots: Vec<Value> = batch.iter().map(|id| json!({ "id": id })).collect();
                let slots = serde_json::to_string(&slots).map_err(|_| ProviderError::Parse)?;
                let value = self
                    .weapi(
                        "/weapi/v3/song/detail",
                        json!({ "c": slots, "ids": format!("[{}]", batch.join(",")) }),
                    )
                    .await?;
                tracks.extend(parse::tracks(parse::array_at(&value, &["songs"])));
            }
            return Ok(tracks);
        }
        // 多批次时重叠网络 RTT（仍保留每客户端 350ms 发包间隔）。
        let mut pending = Vec::with_capacity(batches.len());
        for batch in batches {
            let slots: Vec<Value> = batch.iter().map(|id| json!({ "id": id })).collect();
            let slots = serde_json::to_string(&slots).map_err(|_| ProviderError::Parse)?;
            let ids_param = format!("[{}]", batch.join(","));
            pending.push(self.weapi(
                "/weapi/v3/song/detail",
                json!({ "c": slots, "ids": ids_param }),
            ));
        }
        let mut pending_iter = pending.into_iter();
        let (first, second) = match (pending_iter.next(), pending_iter.next()) {
            (Some(a), Some(b)) => tokio::join!(a, b),
            _ => unreachable!(),
        };
        tracks.extend(parse::tracks(parse::array_at(&first?, &["songs"])));
        tracks.extend(parse::tracks(parse::array_at(&second?, &["songs"])));
        for fut in pending_iter {
            tracks.extend(parse::tracks(parse::array_at(&fut.await?, &["songs"])));
        }
        Ok(tracks)
    }
}

#[async_trait]
impl MusicProvider for NeteaseProvider {
    fn platform(&self) -> Platform {
        Platform::Netease
    }

    async fn restore_cookie(&self, cookie: &str) -> Result<Option<AuthAccount>, ProviderError> {
        self.session.write().restore_cookie(cookie)
    }

    fn export_cookie(&self) -> Option<String> {
        self.session.read().cookie.clone()
    }

    fn current_account(&self) -> Option<AuthAccount> {
        self.session.read().account.clone()
    }

    fn logout(&self) {
        *self.session.write() = ProviderSession::default();
    }

    async fn start_qr_login(&self) -> Result<QrLoginSession, ProviderError> {
        let response = self
            .post_eapi_raw("/api/login/qrcode/unikey", json!({ "type": 3 }), "")
            .await?;
        let value: Value = response.json().await.map_err(|_| ProviderError::Parse)?;
        check_code(&value)?;
        let key = parse::text(&value, "unikey").ok_or(ProviderError::Parse)?;
        let qr_url = format!("https://music.163.com/login?codekey={key}");
        Ok(QrLoginSession {
            platform: Platform::Netease,
            key,
            qr_image_data_url: qr_image_data_url(&qr_url)?,
            qr_url,
        })
    }

    async fn poll_qr_login(&self, key: &str) -> Result<QrLoginStatus, ProviderError> {
        let cookie = self.cookie();
        let response = self
            .post_eapi_raw(
                "/api/login/qrcode/client/login",
                json!({ "key": key, "type": 3 }),
                &cookie,
            )
            .await?;
        let set_cookies: Vec<String> = response
            .headers()
            .get_all(header::SET_COOKIE)
            .iter()
            .filter_map(|raw| raw.to_str().ok().map(str::to_owned))
            .collect();
        let value: Value = response.json().await.map_err(|_| ProviderError::Parse)?;
        match value.get("code").and_then(Value::as_i64) {
            Some(800) => Ok(QrLoginStatus::Expired),
            Some(801) => Ok(QrLoginStatus::Waiting),
            Some(802) => Ok(QrLoginStatus::Scanned {
                nickname: parse::text(&value, "nickname"),
            }),
            Some(803) => {
                let mut additions = set_cookies
                    .iter()
                    .filter_map(|raw| crypto::parse_set_cookie(raw))
                    .map(|(name, value)| format!("{name}={value}"))
                    .collect::<Vec<_>>();
                if let Some(extra) = value
                    .get("cookie")
                    .and_then(Value::as_str)
                    .filter(|extra| !extra.is_empty())
                {
                    additions.push(extra.to_owned());
                }
                let merged = crypto::merge_cookie(&cookie, &additions.join("; "));
                if !is_logged_in(&merged) {
                    return Err(ProviderError::InvalidCookie);
                }
                let account = self.fetch_account(&merged).await?;
                self.load_session(merged, account.clone());
                Ok(QrLoginStatus::Confirmed(account))
            }
            Some(-462) | Some(8821) | Some(405) => Err(ProviderError::RateLimited),
            _ => Err(ProviderError::Parse),
        }
    }

    async fn login_with_cookie(&self, cookie: &str) -> Result<AuthAccount, ProviderError> {
        ProviderSession::validate_cookie(cookie)?;
        let cookie = crypto::normalize_cookie(cookie);
        if !is_logged_in(&cookie) {
            return Err(ProviderError::InvalidCookie);
        }
        let account = self.fetch_account(&cookie).await?;
        self.load_session(cookie, account.clone());
        Ok(account)
    }

    async fn home_feed(&self) -> Result<HomeFeed, ProviderError> {
        let logged_in = is_logged_in(&self.cookie());
        let daily_fut = async {
            if logged_in {
                self.collect(
                    "/weapi/v3/discovery/recommend/songs",
                    json!({}),
                    &["data", "dailySongs"],
                )
                .await
            } else {
                None
            }
        };
        let listen_fut = self.collect(
            "/weapi/personalized/newsong",
            json!({ "limit": 20 }),
            &["result"],
        );
        let playlist_fut = self.collect(
            "/weapi/personalized/playlist",
            json!({ "limit": 12, "offset": 0, "total": true }),
            &["result"],
        );
        let chart_fut = self.collect("/weapi/toplist", json!({}), &["list"]);
        let (daily, listen, playlists, charts) =
            tokio::join!(daily_fut, listen_fut, playlist_fut, chart_fut);
        Ok(HomeFeed {
            platform: Platform::Netease,
            daily_tracks: daily
                .as_ref()
                .map(|v| parse::tracks(parse::array_at(v, &["data", "dailySongs"])))
                .unwrap_or_default(),
            everyone_listening: listen
                .as_ref()
                .map(|v| parse::tracks(parse::array_at(v, &["result"])))
                .unwrap_or_default(),
            recommended_playlists: playlists
                .as_ref()
                .map(|v| parse::playlists(parse::array_at(v, &["result"])))
                .unwrap_or_default(),
            charts: charts
                .as_ref()
                .map(|v| parse::playlists(parse::array_at(v, &["list"])))
                .unwrap_or_default(),
        })
    }

    async fn user_playlists(&self) -> Result<Vec<Playlist>, ProviderError> {
        let uid = self
            .session
            .read()
            .account
            .as_ref()
            .map(|account| account.uid.clone())
            .ok_or(ProviderError::NotLoggedIn)?;
        let value = self
            .weapi(
                "/weapi/user/playlist",
                json!({ "uid": uid, "limit": 100, "offset": 0, "includeVideo": true }),
            )
            .await?;
        Ok(parse::playlists(parse::array_at(&value, &["playlist"])))
    }

    async fn playlist_detail(
        &self,
        raw_id: &str,
    ) -> Result<(Playlist, Vec<Track>), ProviderError> {
        let value = self
            .weapi(
                "/weapi/v6/playlist/detail",
                json!({ "id": raw_id, "n": 1000, "s": 0 }),
            )
            .await?;
        let node = value.get("playlist").ok_or(ProviderError::Parse)?;
        let playlist = parse::playlist(node).ok_or(ProviderError::Parse)?;
        let mut tracks = parse::tracks(parse::array_at(node, &["tracks"]));
        let ids: Vec<String> = parse::array_at(node, &["trackIds"])
            .iter()
            .filter_map(|item| parse::text(item, "id"))
            .collect();
        let wanted = ids.len().min(MAX_TRACKS);
        if wanted > tracks.len() {
            let detail = self.song_detail(&ids[..wanted]).await?;
            let mut by_id: HashMap<String, Track> = detail
                .into_iter()
                .map(|track| (track.raw_id.clone(), track))
                .collect();
            let ordered: Vec<Track> = ids[..wanted]
                .iter()
                .filter_map(|id| by_id.remove(id))
                .collect();
            if !ordered.is_empty() {
                tracks = ordered;
            }
        }
        Ok((playlist, tracks))
    }

    async fn search(
        &self,
        keyword: &str,
        limit: usize,
        offset: usize,
    ) -> Result<SearchResult, ProviderError> {
        let cookie = self.cookie();
        let query = crypto::encode_component(keyword);
        let ((tracks, total), playlists) = if offset == 0 {
            let (songs_res, pl_res) = tokio::join!(
                self.search_songs(&query, limit, offset, &cookie),
                self.search_playlists(&query, &cookie),
            );
            (songs_res?, pl_res?)
        } else {
            (self.search_songs(&query, limit, offset, &cookie).await?, Vec::new())
        };
        Ok(SearchResult {
            has_more: total > (offset + tracks.len()) as u64,
            tracks,
            playlists,
        })
    }

    async fn search_tracks(
        &self,
        keyword: &str,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<Track>, ProviderError> {
        let cookie = self.cookie();
        let query = crypto::encode_component(keyword);
        Ok(self.search_songs(&query, limit, offset, &cookie).await?.0)
    }

    async fn lyrics(&self, raw_id: &str) -> Result<LyricDocument, ProviderError> {
        let value = self
            .eapi(
                &format!("{EAPI_ORIGIN}/eapi/song/lyric/v1"),
                "/api/song/lyric/v1",
                json!({
                    "id": raw_id,
                    "cp": false,
                    "tv": 0,
                    "lv": 0,
                    "rv": 0,
                    "kv": 0,
                    "yv": 0,
                    "ytv": 0,
                    "yrv": 0
                }),
            )
            .await?;
        let line = |keys: &[&str]| {
            parse::at(&value, keys)
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned()
        };
        let yrc = line(&["yrc", "lyric"]);
        let lrc = line(&["lrc", "lyric"]);
        let mut document = if !yrc.trim().is_empty() {
            let mut parsed = parse_yrc(&yrc);
            if parsed.lines.is_empty() {
                parse_lrc(&lrc)
            } else {
                if !lrc.trim().is_empty() {
                    merge_credits(&mut parsed, &parse_lrc(&lrc));
                }
                parsed
            }
        } else {
            parse_lrc(&lrc)
        };
        let translation = line(&["tlyric", "lyric"]);
        if !translation.trim().is_empty() {
            merge_translation(&mut document, &parse_lrc(&translation));
        }
        Ok(document)
    }

    async fn resolve_stream(
        &self,
        raw_id: &str,
        quality: AudioQuality,
    ) -> Result<StreamInfo, ProviderError> {
        let level = match quality {
            AudioQuality::Standard => "standard",
            AudioQuality::High => "exhigh",
            AudioQuality::Lossless => "lossless",
            AudioQuality::HiRes => "hires",
        };
        let value = self
            .eapi(
                &format!("{EAPI_ORIGIN}/eapi/song/enhance/player/url/v1"),
                "/api/song/enhance/player/url/v1",
                json!({ "ids": format!("[{raw_id}]"), "level": level, "encodeType": "flac" }),
            )
            .await?;
        let entry = value
            .get("data")
            .and_then(Value::as_array)
            .and_then(|items| items.first())
            .ok_or(ProviderError::Unavailable)?;
        let url = parse::text(entry, "url").unwrap_or_default();
        if url.is_empty() || parse::trial_blocked(entry) {
            return Err(ProviderError::Unavailable);
        }
        let actual_quality = match parse::text(entry, "level").as_deref() {
            Some("hires" | "jyeffect" | "sky" | "jymaster") => AudioQuality::HiRes,
            Some("lossless") => AudioQuality::Lossless,
            Some("exhigh") => AudioQuality::High,
            Some("standard" | "higher") => AudioQuality::Standard,
            _ => quality,
        };
        let bitrate_kbps = (entry.get("br").and_then(Value::as_u64).unwrap_or(0) / 1000) as u32;
        let format = parse::text(entry, "type")
            .map(|kind| kind.to_lowercase())
            .unwrap_or_else(|| "mp3".to_owned());
        let mut headers = HashMap::new();
        headers.insert("Referer".to_owned(), REFERER.to_owned());
        headers.insert("User-Agent".to_owned(), USER_AGENT.to_owned());
        Ok(StreamInfo {
            url: parse::https(&url),
            headers,
            quality: actual_quality,
            format,
            bitrate_kbps,
            expires_at_ms: entry
                .get("expi")
                .and_then(Value::as_u64)
                .map(|seconds| seconds * 1000),
        })
    }

    async fn comments(
        &self,
        raw_id: &str,
        sort: CommentSort,
        page: u32,
        page_size: u32,
        cursor: Option<&str>,
    ) -> Result<CommentPage, ProviderError> {
        let cookie = self.cookie();
        let sort_type = match sort {
            CommentSort::Hot => 2,
            CommentSort::Latest => 3,
        };
        let response = self
            .post_eapi_raw(
                "/api/v2/resource/comments",
                json!({
                    "threadId": format!("R_SO_4_{raw_id}"),
                    "pageNo": page.max(1),
                    "pageSize": page_size.clamp(1, 50),
                    "sortType": sort_type,
                    "cursor": cursor.unwrap_or("-1"),
                    "showInner": true,
                }),
                &cookie,
            )
            .await?;
        let body: Value = response.json().await.map_err(|_| ProviderError::Parse)?;
        check_code(&body)?;
        let data = body.get("data").ok_or(ProviderError::Parse)?;
        Ok(parse::comment_page(data))
    }

    async fn comment_replies(
        &self,
        raw_id: &str,
        root_comment_id: &str,
        _page: u32,
        page_size: u32,
        cursor: Option<&str>,
    ) -> Result<CommentPage, ProviderError> {
        let parent_id: i64 = root_comment_id
            .parse()
            .map_err(|_| ProviderError::Parse)?;
        let time_cursor: i64 = cursor.and_then(|c| c.parse().ok()).unwrap_or(-1);
        let cookie = self.cookie();
        let response = self
            .post_eapi_raw(
                "/api/resource/comment/floor/get",
                json!({
                    "parentCommentId": parent_id,
                    "threadId": format!("R_SO_4_{raw_id}"),
                    "time": time_cursor,
                    "limit": page_size.clamp(1, 50),
                }),
                &cookie,
            )
            .await?;
        let body: Value = response.json().await.map_err(|_| ProviderError::Parse)?;
        check_code(&body)?;
        let data = body.get("data").ok_or(ProviderError::Parse)?;
        Ok(parse::floor_page(data, parent_id))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn qr_image_is_svg_data_url() {
        let url = qr_image_data_url("https://music.163.com/login?codekey=abc").expect("二维码");
        let encoded = url
            .strip_prefix("data:image/svg+xml;base64,")
            .expect("data url 前缀");
        let svg = base64::Engine::decode(&base64::engine::general_purpose::STANDARD, encoded)
            .expect("base64");
        let svg = String::from_utf8(svg).expect("utf8");
        assert!(svg.contains("<svg"), "SVG 根元素");
        assert!(svg.contains("</svg>"));
        assert!(svg.contains("viewBox"));
    }

    #[test]
    fn weapi_body_carries_csrf_and_hides_payload() {
        let body = weapi_body(json!({ "id": "1" }), "MUSIC_U=tok; __csrf=tok2");
        assert!(body.starts_with("params="));
        assert!(body.contains("&encSecKey="));
        assert!(!body.contains("MUSIC_U"));
    }

    #[test]
    fn error_codes_map_to_provider_errors() {
        assert_eq!(check_code(&json!({})), Ok(()));
        assert_eq!(check_code(&json!({"code": 200})), Ok(()));
        assert_eq!(check_code(&json!({"code": 301})), Err(ProviderError::NotLoggedIn));
        assert_eq!(check_code(&json!({"code": 429})), Err(ProviderError::RateLimited));
        assert_eq!(check_code(&json!({"code": 404})), Err(ProviderError::Parse));
    }
}
