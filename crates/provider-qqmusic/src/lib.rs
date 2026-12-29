mod crypto;
mod parse;
mod rpc;

use std::collections::HashMap;
use std::time::Duration;

use async_trait::async_trait;
use base64::{Engine as _, engine::general_purpose::{STANDARD, STANDARD_NO_PAD}};
use parking_lot::RwLock;
use provider_core::{
    AudioQuality, AuthAccount, CommentPage, CommentSort, HomeFeed, LyricDocument, MusicProvider,
    Platform, Playlist, ProviderError, ProviderSession, QrLoginSession, QrLoginStatus, SearchResult,
    StreamInfo, Track, util::check_http_status,
};
use reqwest::Client;
use serde_json::{Value, json};
use tokio::{
    sync::Mutex,
    time::{Instant, sleep_until},
};

const PT_APPID: &str = "716027609";
const PT_3RD_AID: &str = "100497308";
const PT_DAID: &str = "383";
const PT_LOGIN_JUMP: &str = "https%3A%2F%2Fgraph.qq.com%2Foauth2.0%2Flogin_jump";

pub struct QqMusicProvider {
    client: Client,
    next_request: Mutex<Instant>,
    session: RwLock<ProviderSession>,
    song_id_cache: RwLock<HashMap<String, String>>,
}

impl QqMusicProvider {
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
            song_id_cache: RwLock::new(HashMap::new()),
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

    fn stored_cookie(&self) -> Result<String, ProviderError> {
        let cookie = self
            .session
            .read()
            .cookie
            .as_deref()
            .map(crypto::sanitize_cookie)
            .filter(|cookie| !cookie.is_empty())
            .ok_or(ProviderError::NotLoggedIn)?;
        Ok(cookie)
    }

    fn optional_cookie(&self) -> String {
        self.session
            .read()
            .cookie
            .as_deref()
            .map(crypto::sanitize_cookie)
            .unwrap_or_default()
    }

    fn identity(cookie: &str) -> Result<(String, String), ProviderError> {
        let uin = crypto::extract_uin(cookie).ok_or(ProviderError::InvalidCookie)?;
        let key = crypto::extract_music_key(cookie).ok_or(ProviderError::InvalidCookie)?;
        Ok((uin, key))
    }

    async fn send(&self, cookie: &str, body: &Value) -> Result<Value, ProviderError> {
        let client = self.client().await;
        rpc::post_musics(client, cookie, body).await
    }

    /// 组装并签名请求 `musics.fcg`。
    async fn call(
        &self,
        cookie: &str,
        requests: &[(&str, &str, &str, Value)],
    ) -> Result<Value, ProviderError> {
        let uin = crypto::extract_uin(cookie).unwrap_or_else(|| "0".to_string());
        let key = crypto::extract_music_key(cookie);
        let body = rpc::build_body(&uin, key.as_deref(), requests);
        self.send(cookie, &body).await
    }

    async fn resolve_numeric_song_id(&self, raw_id: &str) -> Result<String, ProviderError> {
        if !raw_id.is_empty() && raw_id.bytes().all(|b| b.is_ascii_digit()) {
            return Ok(raw_id.to_owned());
        }
        if let Some(cached) = self.song_id_cache.read().get(raw_id).cloned() {
            return Ok(cached);
        }
        let resp = self
            .call(
                &self.optional_cookie(),
                &[(
                    "songinfo",
                    "music.pf_song_detail_svr",
                    "get_song_detail_yqq",
                    json!({ "song_mid": raw_id }),
                )],
            )
            .await?;
        let song_id = rpc::response_data(&resp, "songinfo")
            .and_then(|data| data.get("track_info"))
            .and_then(|track| track.get("id"))
            .and_then(|id| match id {
                Value::String(s) if !s.is_empty() => Some(s.clone()),
                Value::Number(n) => Some(n.to_string()),
                _ => None,
            })
            .ok_or(ProviderError::Parse)?;
        let mut cache = self.song_id_cache.write();
        if cache.len() >= 512 {
            cache.clear();
        }
        cache.insert(raw_id.to_owned(), song_id.clone());
        Ok(song_id)
    }
}

fn decode_base64(input: &str) -> Option<String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return None;
    }
    let cleaned: String = trimmed.chars().filter(|c| !c.is_whitespace()).collect();
    let bytes = STANDARD
        .decode(&cleaned)
        .or_else(|_| STANDARD_NO_PAD.decode(cleaned.trim_end_matches('=')))
        .ok()?;
    let text = String::from_utf8(bytes).ok()?;
    Some(unescape_entities(&text))
}

fn unescape_entities(text: &str) -> String {
    if !text.contains('&') {
        return text.to_owned();
    }
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let after = &rest[amp..];
        let matched = [
            ("&#39;", "'"),
            ("&apos;", "'"),
            ("&quot;", "\""),
            ("&lt;", "<"),
            ("&gt;", ">"),
            ("&nbsp;", " "),
            ("&amp;", "&"),
        ]
        .into_iter()
        .find(|(entity, _)| after.starts_with(entity));
        if let Some((entity, replacement)) = matched {
            out.push_str(replacement);
            rest = &after[entity.len()..];
        } else {
            out.push('&');
            rest = &after[1..];
        }
    }
    out.push_str(rest);
    out
}

#[async_trait]
impl MusicProvider for QqMusicProvider {
    fn platform(&self) -> Platform {
        Platform::QqMusic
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
        let stamp = fastrand::u32(0..1_000_000_000);
        let url = format!(
            "https://ssl.ptlogin2.qq.com/ptqrshow?appid={PT_APPID}&e=2&l=M&s=3&d=72&v=4&t=0.{stamp}&daid={PT_DAID}&pt_3rd_aid={PT_3RD_AID}&pt_uistyle=40"
        );
        let client = self.client().await;
        let response = client
            .get(&url)
            .header("User-Agent", rpc::DESKTOP_UA)
            .header("Referer", "https://xui.ptlogin2.qq.com/")
            .send()
            .await
            .map_err(|_| ProviderError::Network)?;
        check_http_status(response.status().as_u16())?;
        let qrsig = rpc::set_cookie_pairs(response.headers())
            .into_iter()
            .find_map(|(name, value)| (name == "qrsig" && !value.is_empty()).then_some(value))
            .ok_or(ProviderError::Parse)?;
        let bytes = response.bytes().await.map_err(|_| ProviderError::Network)?;
        if bytes.is_empty() {
            return Err(ProviderError::Parse);
        }
        let token = crypto::hash33(&qrsig);
        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let qr_url = format!(
            "https://ssl.ptlogin2.qq.com/ptqrlogin?u1={PT_LOGIN_JUMP}&ptqrtoken={token}&ptredirect=0&h=1&t=1&g=1&from_ui=1&ptlang=2052&action=0-0-{now_ms}&js_ver=20102616&js_type=1&pt_uistyle=40&aid={PT_APPID}&daid={PT_DAID}&pt_3rd_aid={PT_3RD_AID}&has_onekey=1"
        );
        Ok(QrLoginSession {
            platform: Platform::QqMusic,
            key: qrsig,
            qr_image_data_url: format!("data:image/png;base64,{}", STANDARD.encode(&bytes)),
            qr_url,
        })
    }

    async fn poll_qr_login(&self, key: &str) -> Result<QrLoginStatus, ProviderError> {
        let qrsig: String = key.chars().filter(|c| !matches!(c, '\r' | '\n')).collect();
        if qrsig.is_empty() {
            return Err(ProviderError::Parse);
        }
        let token = crypto::hash33(&qrsig);
        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let url = format!(
            "https://ssl.ptlogin2.qq.com/ptqrlogin?u1={PT_LOGIN_JUMP}&ptqrtoken={token}&ptredirect=0&h=1&t=1&g=1&from_ui=1&ptlang=2052&action=0-0-{now_ms}&js_ver=20102616&js_type=1&pt_uistyle=40&aid={PT_APPID}&daid={PT_DAID}&pt_3rd_aid={PT_3RD_AID}&has_onekey=1"
        );
        let client = self.client().await;
        let response = client
            .get(&url)
            .header("User-Agent", rpc::DESKTOP_UA)
            .header("Referer", "https://xui.ptlogin2.qq.com/")
            .header("Cookie", format!("qrsig={qrsig}"))
            .send()
            .await
            .map_err(|_| ProviderError::Network)?;
        check_http_status(response.status().as_u16())?;
        let text = response.text().await.map_err(|_| ProviderError::Network)?;
        let callback = rpc::parse_ptui_cb(&text).ok_or(ProviderError::Parse)?;
        match callback.code.as_str() {
            "66" => Ok(QrLoginStatus::Waiting),
            "67" => Ok(QrLoginStatus::Scanned {
                nickname: callback.nickname,
            }),
            "65" | "68" => Ok(QrLoginStatus::Expired),
            "0" => {
                let authorize_url = callback.url.ok_or(ProviderError::Parse)?;
                let cookie = rpc::exchange_qq_qr_cookies(&self.client, &authorize_url).await?;
                let account = self.login_with_cookie(&cookie).await?;
                Ok(QrLoginStatus::Confirmed(account))
            }
            _ => Err(ProviderError::Parse),
        }
    }

    async fn login_with_cookie(&self, cookie: &str) -> Result<AuthAccount, ProviderError> {
        ProviderSession::validate_cookie(cookie)?;
        let clean = crypto::sanitize_cookie(cookie);
        let (uin, key) = Self::identity(&clean)?;
        let body = rpc::build_body(
            &uin,
            Some(&key),
            &[(
                "req_0",
                "music.UserInfo.userInfoServer",
                "GetLoginUserInfo",
                json!({}),
            )],
        );
        let response = match self.send(&clean, &body).await {
            Ok(response) => Some(response),
            Err(ProviderError::Network) => return Err(ProviderError::Network),
            Err(ProviderError::RateLimited) => return Err(ProviderError::RateLimited),
            Err(_) => None,
        };
        let mut account = AuthAccount {
            platform: Platform::QqMusic,
            uid: uin.clone(),
            nickname: format!("QQ用户 {uin}"),
            avatar_url: None,
            vip_label: None,
            is_logged_in: true,
        };
        if let Some(data) = response
            .as_ref()
            .and_then(|value| rpc::response_data(value, "req_0"))
        {
            if data.get("anonymous").and_then(Value::as_i64) == Some(1) {
                return Err(ProviderError::InvalidCookie);
            }
            let (nickname, avatar, vip) = parse::parse_profile(data, &uin);
            account.nickname = nickname;
            account.avatar_url = avatar;
            account.vip_label = vip;
        }
        self.load_session(clean, account.clone());
        Ok(account)
    }

    async fn home_feed(&self) -> Result<HomeFeed, ProviderError> {
        let cookie = self.optional_cookie();
        let response = self
            .call(
                &cookie,
                &[
                    (
                        "req_0",
                        "playlist.HotRecommendServer",
                        "get_new_hot_recommend",
                        json!({"cmd": 0, "page": 0, "size": 12}),
                    ),
                    (
                        "req_1",
                        "musicToplist.ToplistInfoServer",
                        "GetAll",
                        json!({}),
                    ),
                    (
                        "req_2",
                        "music.recommend.RecommendFeed",
                        "GetRecommendFeed",
                        json!({"page": 0, "num": 10}),
                    ),
                    (
                        "req_3",
                        "musicToplist.ToplistInfoServer",
                        "GetDetail",
                        json!({"topId": 26, "offset": 0, "num": 20}),
                    ),
                ],
            )
            .await?;
        let daily_tracks = rpc::response_data(&response, "req_2")
            .map(parse::collect_tracks)
            .unwrap_or_default();
        let everyone_listening = rpc::response_data(&response, "req_3")
            .map(parse::collect_tracks)
            .unwrap_or_default();
        let recommended_playlists = rpc::response_data(&response, "req_0")
            .map(parse::collect_playlists)
            .unwrap_or_default();
        let charts = rpc::response_data(&response, "req_1")
            .map(parse::collect_playlists)
            .unwrap_or_default();
        Ok(HomeFeed {
            platform: Platform::QqMusic,
            daily_tracks,
            everyone_listening,
            recommended_playlists,
            charts,
        })
    }

    async fn user_playlists(&self) -> Result<Vec<Playlist>, ProviderError> {
        let cookie = self.stored_cookie()?;
        let uin = crypto::extract_uin(&cookie).ok_or(ProviderError::InvalidCookie)?;
        let response = self
            .call(
                &cookie,
                &[
                    (
                        "req_0",
                        "music.srfDissInfo.aiDissInfo",
                        "uniform_get_Dissinfo",
                        json!({"uin": uin, "dirid": 201, "tag": 1, "inCharset": "utf8"}),
                    ),
                    (
                        "req_1",
                        "music.playlist.PlaylistSquare",
                        "GetAllPlaylist",
                        json!({
                            "uin": uin,
                            "host_uin": uin,
                            "page": 0,
                            "num": 100,
                            "sortId": 5,
                            "sin": 0,
                            "order": 1
                        }),
                    ),
                ],
            )
            .await?;
        let mut playlists: Vec<Playlist> = Vec::new();
        let favorite_data = rpc::response_data(&response, "req_0");
        if let Some(data) = favorite_data {
            let node = data
                .get("playlist")
                .or_else(|| data.get("dissinfo"))
                .or_else(|| data.get("dirinfo"))
                .unwrap_or(data);
            let tracks = parse::collect_tracks(data);
            let mut favorite = match parse::parse_playlist(node) {
                Some(playlist) => playlist,
                None => Playlist {
                    id: "qqmusic:201".to_string(),
                    platform: Platform::QqMusic,
                    raw_id: "201".to_string(),
                    name: "我喜欢".to_string(),
                    cover_url: None,
                    track_count: tracks.len(),
                    play_count: 0,
                    creator: "我".to_string(),
                    description: None,
                },
            };
            if favorite.track_count == 0 {
                favorite.track_count = tracks.len();
            }
            playlists.push(favorite);
        }
        if let Some(data) = rpc::response_data(&response, "req_1") {
            for playlist in parse::collect_playlists(data) {
                if playlists.iter().any(|item| item.raw_id == playlist.raw_id) {
                    continue;
                }
                playlists.push(playlist);
            }
        }
        if playlists.is_empty() {
            return Err(ProviderError::Parse);
        }
        Ok(playlists)
    }

    async fn playlist_detail(
        &self,
        raw_id: &str,
    ) -> Result<(Playlist, Vec<Track>), ProviderError> {
        let cookie = self.optional_cookie();
        let disstid = raw_id
            .parse::<u64>()
            .map(Value::from)
            .unwrap_or_else(|_| json!(raw_id));
        let response = self
            .call(
                &cookie,
                &[(
                    "req_0",
                    "music.srfDissInfo.aiDissInfo",
                    "uniform_get_Dissinfo",
                    json!({
                        "disstid": disstid,
                        "onlysonglist": 0,
                        "tag": 1,
                        "inCharset": "utf8"
                    }),
                )],
            )
            .await?;
        let mut tracks = rpc::response_data(&response, "req_0")
            .map(|data| match data.get("songlist") {
                Some(list) => parse::collect_tracks(list),
                None => parse::collect_tracks(data),
            })
            .unwrap_or_default();
        let mut playlist = rpc::response_data(&response, "req_0")
            .and_then(|data| {
                let node = data
                    .get("playlist")
                    .or_else(|| data.get("dissinfo"))
                    .or_else(|| data.get("dirinfo"))
                    .unwrap_or(data);
                parse::parse_playlist(node).or_else(|| parse::parse_playlist(data))
            });
        // 若按歌单未拉到曲目且 ID 为数字，按榜单 ID 拉取榜单详情
        if tracks.is_empty()
            && let Ok(top_id) = raw_id.parse::<u64>()
        {
            let top_resp = self
                .call(
                    &cookie,
                    &[(
                        "req_0",
                        "musicToplist.ToplistInfoServer",
                        "GetDetail",
                        json!({"topId": top_id, "offset": 0, "num": 100}),
                    )],
                )
                .await?;
            if let Some(data) = rpc::response_data(&top_resp, "req_0") {
                tracks = parse::collect_tracks(data);
                if let Some(meta) = data.get("data").and_then(parse::parse_playlist) {
                    playlist = Some(meta);
                }
            }
        }
        let mut playlist = playlist.unwrap_or_else(|| Playlist {
            id: format!("qqmusic:{raw_id}"),
            platform: Platform::QqMusic,
            raw_id: raw_id.to_string(),
            name: format!("歌单 {raw_id}"),
            cover_url: None,
            track_count: tracks.len(),
            play_count: 0,
            creator: "QQ音乐".to_string(),
            description: None,
        });
        if playlist.track_count == 0 {
            playlist.track_count = tracks.len();
        }
        Ok((playlist, tracks))
    }

    async fn search(
        &self,
        keyword: &str,
        limit: usize,
        offset: usize,
    ) -> Result<SearchResult, ProviderError> {
        let cookie = self.optional_cookie();
        let limit = limit.max(1);
        let page_num = (offset / limit) as i64 + 1;
        let mut requests: Vec<(&str, &str, &str, Value)> = vec![(
            "req_0",
            "music.search.SearchCgiService",
            "DoSearchForQQMusicDesktop",
            json!({
                "query": keyword,
                "num_per_page": limit,
                "page_num": page_num,
                "search_type": 0,
                "grp": 1
            }),
        )];
        if offset == 0 {
            requests.push((
                "req_1",
                "music.search.SearchCgiService",
                "DoSearchForQQMusicDesktop",
                json!({
                    "query": keyword,
                    "num_per_page": limit,
                    "page_num": 1,
                    "search_type": 3,
                    "grp": 1
                }),
            ));
        }
        let response = self.call(&cookie, &requests).await?;
        let song_data = rpc::response_data(&response, "req_0");
        let tracks = song_data
            .map(|data| parse::collect_tracks(data.get("body").unwrap_or(data)))
            .unwrap_or_default();
        let total = song_data
            .and_then(|data| parse::dig(data, "body.song.totalnum"))
            .and_then(Value::as_u64)
            .unwrap_or(tracks.len() as u64);
        let playlists = if offset == 0 {
            rpc::response_data(&response, "req_1")
                .map(|data| parse::collect_playlists(data.get("body").unwrap_or(data)))
                .unwrap_or_default()
        } else {
            Vec::new()
        };
        let has_more = total > (offset + tracks.len()) as u64;
        Ok(SearchResult {
            tracks,
            playlists,
            has_more,
        })
    }

    async fn search_tracks(
        &self,
        keyword: &str,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<Track>, ProviderError> {
        let cookie = self.optional_cookie();
        let limit = limit.max(1);
        let page_num = (offset / limit) as i64 + 1;
        let response = self
            .call(
                &cookie,
                &[(
                    "req_0",
                    "music.search.SearchCgiService",
                    "DoSearchForQQMusicDesktop",
                    json!({
                        "query": keyword,
                        "num_per_page": limit,
                        "page_num": page_num,
                        "search_type": 0,
                        "grp": 1
                    }),
                )],
            )
            .await?;
        Ok(rpc::response_data(&response, "req_0")
            .map(|data| parse::collect_tracks(data.get("body").unwrap_or(data)))
            .unwrap_or_default())
    }

    async fn lyrics(&self, raw_id: &str) -> Result<LyricDocument, ProviderError> {
        let cookie = self.optional_cookie();
        let url = format!(
            "https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid={}&format=json&nobase64=0",
            rpc::encode_component(raw_id)
        );
        let client = self.client().await;
        let mut request = client
            .get(&url)
            .header("User-Agent", rpc::DESKTOP_UA)
            .header("Referer", rpc::REFERER);
        if !cookie.is_empty() {
            request = request.header("Cookie", cookie);
        }
        let response = request.send().await.map_err(|_| ProviderError::Network)?;
        check_http_status(response.status().as_u16())?;
        let bytes = response.bytes().await.map_err(|_| ProviderError::Network)?;
        let value: Value = serde_json::from_slice(&bytes).map_err(|_| ProviderError::Parse)?;
        let lyric_raw = value.get("lyric").and_then(Value::as_str).unwrap_or("");
        let lyric_text = decode_base64(lyric_raw).unwrap_or_else(|| lyric_raw.to_string());
        if lyric_text.trim().is_empty() {
            return Err(ProviderError::Unavailable);
        }
        let mut document = provider_core::lyrics::parse_lrc(&lyric_text);
        let translation_raw = value.get("trans").and_then(Value::as_str).unwrap_or("");
        if let Some(translation_text) = decode_base64(translation_raw) {
            let translation = provider_core::lyrics::parse_lrc(&translation_text);
            provider_core::lyrics::merge_translation(&mut document, &translation);
        }
        Ok(document)
    }

    async fn resolve_stream(
        &self,
        raw_id: &str,
        quality: AudioQuality,
    ) -> Result<StreamInfo, ProviderError> {
        let cookie = self.stored_cookie()?;
        let (uin, key) = Self::identity(&cookie)?;
        let guid = format!("{:010}", fastrand::u64(0..10_000_000_000));
        let candidates = rpc::stream_candidates(quality);
        let filenames: Vec<String> = candidates
            .iter()
            .map(|candidate| rpc::candidate_filename(candidate, raw_id))
            .collect();
        let songmids = vec![raw_id; filenames.len()];
        let songtypes = vec![0; filenames.len()];
        let body = rpc::build_body(
            &uin,
            Some(&key),
            &[(
                "req_0",
                "music.vkey.GetVkey",
                "CgiGetVkey",
                json!({
                    "guid": guid,
                    "songmid": songmids,
                    "songtype": songtypes,
                    "uin": uin,
                    "loginflag": 1,
                    "platform": "20",
                    "filename": filenames
                }),
            )],
        );
        let response = self.send(&cookie, &body).await?;
        let data =
            rpc::response_data(&response, "req_0").ok_or(ProviderError::Unavailable)?;
        let sip: Vec<String> = data
            .get("sip")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(|item| item.as_str().map(|value| value.to_string()))
                    .collect()
            })
            .unwrap_or_default();
        let midurlinfo = data
            .get("midurlinfo")
            .ok_or(ProviderError::Unavailable)?;
        for candidate in &candidates {
            if let Some(url) = rpc::pick_stream_url(candidate, raw_id, midurlinfo, &sip) {
                let mut headers = HashMap::new();
                headers.insert("Referer".to_string(), rpc::REFERER.to_string());
                headers.insert("User-Agent".to_string(), rpc::DESKTOP_UA.to_string());
                headers.insert("Cookie".to_string(), cookie.clone());
                return Ok(StreamInfo {
                    url,
                    headers,
                    quality: candidate.quality,
                    format: candidate.ext.to_string(),
                    bitrate_kbps: candidate.bitrate_kbps,
                    expires_at_ms: None,
                });
            }
        }
        Err(ProviderError::Unavailable)
    }

    async fn comments(
        &self,
        raw_id: &str,
        sort: CommentSort,
        page: u32,
        page_size: u32,
        cursor: Option<&str>,
    ) -> Result<CommentPage, ProviderError> {
        let song_id = self.resolve_numeric_song_id(raw_id).await?;
        let page_num = page.saturating_sub(1);
        let size = page_size.clamp(1, 50);
        let last_seq = cursor.unwrap_or("");
        let (method, param) = match sort {
            CommentSort::Hot => (
                "GetHotCommentList",
                json!({
                    "BizType": 1,
                    "BizId": song_id,
                    "LastCommentSeqNo": last_seq,
                    "PageSize": size,
                    "PageNum": page_num,
                    "HotType": 1,
                    "WithAirborne": 1,
                }),
            ),
            CommentSort::Latest => (
                "GetNewCommentList",
                json!({
                    "BizType": 1,
                    "BizId": song_id,
                    "LastCommentSeqNo": last_seq,
                    "PageSize": size,
                    "PageNum": page_num,
                    "HashTagID": "",
                }),
            ),
        };
        let resp = self
            .call(
                &self.optional_cookie(),
                &[("cmt", "music.globalComment.CommentRead", method, param)],
            )
            .await?;
        let data = rpc::response_data(&resp, "cmt").ok_or(ProviderError::Parse)?;
        Ok(parse::comment_page(data, page_num, size, unescape_entities))
    }

    async fn comment_replies(
        &self,
        raw_id: &str,
        root_comment_id: &str,
        page: u32,
        page_size: u32,
        cursor: Option<&str>,
    ) -> Result<CommentPage, ProviderError> {
        let song_id = self.resolve_numeric_song_id(raw_id).await?;
        let page_num = page.saturating_sub(1);
        let size = page_size.clamp(1, 50);
        let last_seq = cursor.unwrap_or("");
        let resp = self
            .call(
                &self.optional_cookie(),
                &[("sub", "music.globalComment.CommentRead", "GetReplyCommentList", json!({
                    "BizType": 1,
                    "BizId": song_id,
                    "RootCmId": root_comment_id,
                    "LastCommentSeqNo": last_seq,
                    "PageSize": size,
                    "PageNum": page_num,
                }))],
            )
            .await?;
        let data = rpc::response_data(&resp, "sub").ok_or(ProviderError::Parse)?;
        Ok(parse::reply_page(
            data,
            root_comment_id,
            page_num,
            size,
            unescape_entities,
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_base64_lyrics_and_entities() {
        let encoded = STANDARD.encode("It&#39;s me");
        assert_eq!(decode_base64(&encoded).as_deref(), Some("It's me"));
        assert_eq!(decode_base64(""), None);
        assert_eq!(decode_base64("   "), None);
    }

    /// 立即就绪的 future 轮询（测试里只用不发网络请求的分支）。
    fn block_on_ready<F: std::future::Future>(future: F) -> F::Output {
        let waker = std::task::Waker::noop();
        let mut context = std::task::Context::from_waker(waker);
        let mut future = Box::pin(future);
        match future.as_mut().poll(&mut context) {
            std::task::Poll::Ready(output) => output,
            std::task::Poll::Pending => panic!("future unexpectedly pending"),
        }
    }

    #[test]
    fn restore_cookie_is_offline_and_rejects_garbage() {
        let provider = QqMusicProvider::new().expect("provider");
        assert_eq!(
            block_on_ready(MusicProvider::restore_cookie(&provider, "bad cookie"))
                .expect_err("invalid cookie"),
            ProviderError::InvalidCookie
        );
        let restored =
            block_on_ready(MusicProvider::restore_cookie(&provider, "uin=o123; qqmusic_key=abc"))
                .expect("restore");
        assert!(restored.is_none());
        assert_eq!(
            provider.export_cookie().as_deref(),
            Some("uin=o123; qqmusic_key=abc")
        );
        assert!(provider.current_account().is_none());

        let account = AuthAccount {
            platform: Platform::QqMusic,
            uid: "123".to_string(),
            nickname: "测试".to_string(),
            avatar_url: None,
            vip_label: None,
            is_logged_in: true,
        };
        provider.load_session("uin=o123; qqmusic_key=abc".to_string(), account.clone());
        assert_eq!(provider.current_account(), Some(account));
        provider.logout();
        assert!(provider.current_account().is_none());
        assert!(provider.export_cookie().is_none());
    }
}
