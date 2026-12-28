use provider_core::{
    Album, Artist, CommentItem, CommentPage, Platform, Playlist, RepliedComment, Track,
};
use serde_json::Value;

fn https_url(url: String) -> String {
    if let Some(rest) = url.strip_prefix("http://") {
        format!("https://{rest}")
    } else {
        url
    }
}

pub(crate) fn cover_url(album_mid: &str) -> Option<String> {
    if album_mid.is_empty() {
        return None;
    }
    Some(format!(
        "https://y.gtimg.cn/music/photo_new/T002R300x300M000{album_mid}.jpg"
    ))
}

/// 支持点号路径的安全取值。
pub(crate) fn dig<'a>(value: &'a Value, path: &str) -> Option<&'a Value> {
    let mut current = value;
    for segment in path.split('.') {
        current = current.get(segment)?;
    }
    Some(current)
}

fn scalar_string(value: &Value) -> Option<String> {
    match value {
        Value::String(text) => {
            let trimmed = text.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        }
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    }
}

fn first_string(value: &Value, keys: &[&str]) -> Option<String> {
    keys.iter().find_map(|key| {
        dig(value, key)
            .and_then(scalar_string)
            .filter(|text| !text.is_empty())
    })
}

fn to_u64(value: &Value) -> Option<u64> {
    match value {
        Value::Number(number) => number
            .as_u64()
            .or_else(|| number.as_f64().map(|f| f.max(0.0) as u64)),
        Value::String(text) => text.trim().parse().ok(),
        Value::Bool(flag) => Some(*flag as u64),
        _ => None,
    }
}

fn first_u64(value: &Value, keys: &[&str]) -> Option<u64> {
    keys.iter().find_map(|key| dig(value, key).and_then(to_u64))
}

fn parse_artist(value: &Value) -> Option<Artist> {
    match value {
        Value::String(name) => {
            let name = name.trim();
            if name.is_empty() {
                None
            } else {
                Some(Artist {
                    id: String::new(),
                    name: name.to_string(),
                })
            }
        }
        Value::Object(_) => {
            let name = first_string(value, &["name", "singerName", "title"])?;
            let id = first_string(value, &["id", "mid", "singerMid", "singer_id"])
                .unwrap_or_else(|| name.clone());
            Some(Artist { id, name })
        }
        _ => None,
    }
}

fn collect_artists(value: &Value) -> Vec<Artist> {
    let list = value
        .get("singer")
        .or_else(|| value.get("singer_list"))
        .or_else(|| value.get("singers"))
        .or_else(|| value.get("artists"));
    if let Some(Value::Array(items)) = list {
        let artists: Vec<Artist> = items.iter().filter_map(parse_artist).collect();
        if !artists.is_empty() {
            return artists;
        }
    }
    if let Some(name) = first_string(value, &["singername", "singerName", "artist"]) {
        return vec![Artist {
            id: name.clone(),
            name,
        }];
    }
    Vec::new()
}

fn parse_album(value: &Value) -> Option<Album> {
    let album_node = value.get("album").or_else(|| value.get("albuminfo"));
    let mid = album_node
        .and_then(|node| first_string(node, &["mid", "albumMid", "albummid"]))
        .or_else(|| first_string(value, &["albummid", "albumMid", "album_mid"]))
        .unwrap_or_default();
    let name = album_node
        .and_then(|node| first_string(node, &["name", "albumName", "title"]))
        .or_else(|| first_string(value, &["albumname", "albumName", "album_name"]))
        .unwrap_or_default();
    if name.is_empty() && mid.is_empty() {
        return None;
    }
    let id = album_node
        .and_then(|node| first_string(node, &["id", "albumId", "albumid"]))
        .or_else(|| first_string(value, &["albumid", "albumId"]))
        .unwrap_or_else(|| mid.clone());
    let cover = album_node
        .and_then(|node| first_string(node, &["cover", "coverUrl", "picUrl"]))
        .filter(|url| url.starts_with("http"))
        .map(https_url)
        .or_else(|| cover_url(&mid));
    Some(Album {
        id,
        name,
        cover_url: cover,
    })
}

/// `pay.payplay`: 0 免费 / 1 需绿钻 / 2 灰歌（不可播）。
fn payplay(value: &Value) -> u64 {
    first_u64(
        value,
        &[
            "pay.payplay",
            "pay.pay_play",
            "payplay",
            "pay_play",
            "song_play_vip",
        ],
    )
    .unwrap_or(0)
}

fn is_gray(value: &Value) -> bool {
    let pay = payplay(value);
    if pay >= 2 {
        return true;
    }
    if first_u64(value, &["action.switch", "action.msgid"]).unwrap_or(1) == 0 {
        return true;
    }
    first_u64(value, &["playable"]).map(|flag| flag == 0).unwrap_or(false)
}

pub(crate) fn parse_track(value: &Value) -> Option<Track> {
    if !value.is_object() {
        return None;
    }
    let raw_id = first_string(value, &["mid", "songmid", "songMid", "raw_id", "id"])?;
    let title = first_string(value, &["name", "title", "songname", "songName"])
        .unwrap_or_else(|| raw_id.clone());
    let artists = collect_artists(value);
    let album = parse_album(value);
    let duration_ms = first_u64(value, &["interval"])
        .map(|seconds| seconds.saturating_mul(1000))
        .or_else(|| {
            first_u64(
                value,
                &["duration_ms", "timelen", "duration", "playtime"],
            )
        })
        .unwrap_or(0);
    let cover_url = album
        .as_ref()
        .and_then(|item| item.cover_url.clone())
        .or_else(|| {
            first_string(value, &["albummid", "albumMid"])
                .as_deref()
                .and_then(cover_url)
        });
    let pay = payplay(value);
    let vip_required = pay == 1;
    let playable = !is_gray(value) && !raw_id.is_empty();

    Some(Track {
        id: format!("qqmusic:{raw_id}"),
        platform: Platform::QqMusic,
        raw_id,
        title,
        artists,
        album,
        duration_ms,
        cover_url,
        playable,
        vip_required,
    })
}

pub(crate) fn collect_tracks(value: &Value) -> Vec<Track> {
    match value {
        Value::Array(items) => items.iter().filter_map(parse_track).collect(),
        Value::Object(_) => {
            for key in [
                "songInfoList",
                "songlist",
                "song_list",
                "songs",
                "tracks",
                "recomSongs",
                "song",
                "list",
                "vecSong",
            ] {
                if let Some(inner) = value.get(key) {
                    let parsed = collect_tracks(inner);
                    if !parsed.is_empty() {
                        return parsed;
                    }
                }
            }
            if let Some(inner) = value.get("data") {
                return collect_tracks(inner);
            }
            Vec::new()
        }
        _ => Vec::new(),
    }
}

pub(crate) fn parse_playlist(value: &Value) -> Option<Playlist> {
    if !value.is_object() {
        return None;
    }
    let raw_id = first_string(
        value,
        &["tid", "dissid", "disstid", "topId", "top_id", "id", "mid"],
    )?;
    let name = first_string(
        value,
        &[
            "dissname",
            "diss_name",
            "title",
            "name",
            "playlist_name",
            "title_detail",
        ],
    )
    .unwrap_or_else(|| format!("歌单 {raw_id}"));
    let cover_url = first_string(
        value,
        &[
            "imgurl",
            "picurl",
            "logo",
            "cover",
            "coverUrl",
            "cover_url",
            "picUrl",
            "pic",
            "frontPicUrl",
            "headPicUrl",
            "img",
        ],
    )
    .filter(|url| url.starts_with("http"))
    .map(https_url)
    .or_else(|| {
        first_string(value, &["albummid", "albumMid"])
            .as_deref()
            .and_then(cover_url)
    });
    let track_count = first_u64(
        value,
        &["songnum", "song_count", "songnum_total", "total", "count", "song_num"],
    )
    .unwrap_or(0) as usize;
    let play_count = first_u64(
        value,
        &[
            "listennum",
            "listenNum",
            "listeners",
            "play_count",
            "accessnum",
            "visits",
            "playcount",
        ],
    )
    .unwrap_or(0);
    let creator = first_string(
        value,
        &[
            "creator.name",
            "creator.nick",
            "nick",
            "creator",
            "creatorName",
            "nickname",
            "hostname",
        ],
    )
    .unwrap_or_else(|| "QQ音乐".to_string());
    let description = first_string(
        value,
        &["desc", "dissdesc", "introduction", "description", "content"],
    );

    Some(Playlist {
        id: format!("qqmusic:{raw_id}"),
        platform: Platform::QqMusic,
        raw_id,
        name,
        cover_url,
        track_count,
        play_count,
        creator,
        description,
    })
}

pub(crate) fn collect_playlists(value: &Value) -> Vec<Playlist> {
    match value {
        Value::Array(items) => {
            let mut out = Vec::new();
            for item in items {
                if let Some(nested) = item.get("toplist") {
                    out.extend(collect_playlists(nested));
                } else if let Some(pl) = parse_playlist(item) {
                    out.push(pl);
                }
            }
            out
        }
        Value::Object(_) => {
            for key in [
                "grids",
                "group",
                "recomPlaylists",
                "recom_playlist",
                "playlists",
                "vecPlaylist",
                "v_playlist",
                "toplist",
                "playlist",
                "songlist",
                "content",
                "list",
                "data",
            ] {
                if let Some(inner) = value.get(key) {
                    let parsed = collect_playlists(inner);
                    if !parsed.is_empty() {
                        return parsed;
                    }
                }
            }
            Vec::new()
        }
        _ => Vec::new(),
    }
}

/// 解析登录用户资料：昵称、头像、绿钻标签，资料缺失时回退 `QQ用户 {uin}`。
pub(crate) fn parse_profile(data: &Value, uin: &str) -> (String, Option<String>, Option<String>) {
    let info = data
        .get("info")
        .or_else(|| data.get("userinfo"))
        .unwrap_or(data);
    let nickname = first_string(info, &["nickname", "nick", "name"])
        .or_else(|| first_string(data, &["nickname", "nick"]));
    let avatar = first_string(info, &["headurl", "headUrl", "avatarUrl", "avatar"])
        .filter(|url| url.starts_with("http"))
        .map(https_url);
    let vip_node = data.get("vip").or_else(|| info.get("vip"));
    let vip_level = vip_node
        .and_then(|node| {
            first_u64(
                node,
                &["vip_level", "vipLevel", "level", "vip_type", "viptype", "vip"],
            )
        })
        .or_else(|| first_u64(data, &["vip_level", "viptype", "vip"]))
        .unwrap_or(0);
    let vip_label = if vip_level > 0 {
        Some(format!("绿钻VIP{vip_level}"))
    } else {
        None
    };
    let nickname = nickname.unwrap_or_else(|| format!("QQ用户 {uin}"));
    (nickname, avatar, vip_label)
}

fn comment_user_name(value: &Value) -> String {
    first_string(value, &["Nick"]).unwrap_or_else(|| "QQ音乐用户".to_owned())
}

fn parse_comment_list(
    data: &Value,
    page_num: u32,
    size: u32,
    root_comment_id: Option<&str>,
    unescape: fn(&str) -> String,
) -> CommentPage {
    let list = data.get("CommentList");
    let total = list
        .and_then(|node| node.get("Total"))
        .and_then(to_u64)
        .unwrap_or(0);
    let comments = list
        .and_then(|node| node.get("Comments"))
        .and_then(Value::as_array);

    let items: Vec<CommentItem> = comments
        .into_iter()
        .flatten()
        .map(|item| {
            let replied = item
                .get("RepliedComments")
                .and_then(Value::as_array)
                .and_then(|replies| replies.first())
                .and_then(|reply| {
                    if let Some(root_id) = root_comment_id {
                        let replied_to = reply
                            .get("CmId")
                            .and_then(scalar_string);
                        if replied_to.as_deref() == Some(root_id) {
                            return None;
                        }
                    }
                    let content = unescape(
                        reply
                            .get("Content")
                            .and_then(Value::as_str)
                            .unwrap_or_default(),
                    );
                    if content.is_empty() {
                        return None;
                    }
                    Some(RepliedComment {
                        user_name: comment_user_name(reply),
                        content,
                    })
                });
            CommentItem {
                id: first_string(item, &["CmId"]).unwrap_or_default(),
                user_name: comment_user_name(item),
                avatar_url: first_string(item, &["Avatar"]).map(https_url),
                content: unescape(
                    item.get("Content")
                        .and_then(Value::as_str)
                        .unwrap_or_default(),
                ),
                time_ms: first_u64(item, &["PubTime"]).unwrap_or(0).saturating_mul(1000),
                time_text: None,
                liked_count: first_u64(item, &["PraiseNum"]).unwrap_or(0),
                reply_count: first_u64(item, &["ReplyCnt"]).unwrap_or(0),
                location: item
                    .get("Location")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned),
                replied,
            }
        })
        .collect();

    let next_cursor = comments
        .and_then(|items| items.last())
        .and_then(|last| first_string(last, &["SeqNo"]));
    let fetched = u64::from(page_num) * u64::from(size) + items.len() as u64;
    let has_more = !items.is_empty() && next_cursor.is_some() && fetched < total;

    CommentPage {
        total,
        has_more,
        next_cursor,
        items,
    }
}

pub(crate) fn comment_page(
    data: &Value,
    page_num: u32,
    size: u32,
    unescape: fn(&str) -> String,
) -> CommentPage {
    parse_comment_list(data, page_num, size, None, unescape)
}

pub(crate) fn reply_page(
    data: &Value,
    root_comment_id: &str,
    page_num: u32,
    size: u32,
    unescape: fn(&str) -> String,
) -> CommentPage {
    parse_comment_list(data, page_num, size, Some(root_comment_id), unescape)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_track_with_album_and_cover() {
        let raw = json!({
            "mid": "0039MnYb0qxYhV",
            "name": "夜曲",
            "singer": [{"id": 4558, "name": "周杰伦"}],
            "album": {"id": 123, "mid": "002fRO0N4FftzY", "name": "十一月的萧邦"},
            "interval": 226,
            "pay": {"payplay": 0}
        });
        let track = parse_track(&raw).expect("track parsed");
        assert_eq!(track.raw_id, "0039MnYb0qxYhV");
        assert_eq!(track.id, "qqmusic:0039MnYb0qxYhV");
        assert_eq!(track.title, "夜曲");
        assert_eq!(track.artists[0].name, "周杰伦");
        assert_eq!(track.duration_ms, 226_000);
        assert_eq!(
            track.cover_url.as_deref(),
            Some("https://y.gtimg.cn/music/photo_new/T002R300x300M000002fRO0N4FftzY.jpg")
        );
        assert!(track.playable);
        assert!(!track.vip_required);
    }

    #[test]
    fn maps_vip_and_gray_flags() {
        let vip = json!({"mid": "midvip", "name": "付费曲", "interval": 100, "pay": {"payplay": 1}});
        let vip_track = parse_track(&vip).expect("vip track");
        assert!(vip_track.vip_required);
        assert!(vip_track.playable);

        let gray = json!({"mid": "midgray", "name": "灰歌", "interval": 100, "pay": {"payplay": 2}});
        let gray_track = parse_track(&gray).expect("gray track");
        assert!(!gray_track.playable);
        assert!(!gray_track.vip_required);

        let locked = json!({"mid": "midlock", "name": "下架", "action": {"switch": 0}});
        assert!(!parse_track(&locked).expect("locked track").playable);
    }

    #[test]
    fn parses_playlist_and_collects_from_nested_containers() {
        let raw = json!({
            "tid": 8123456,
            "dissname": "深夜电台",
            "imgurl": "https://y.gtimg.cn/music/photo_new/T002R300x300M000x.jpg",
            "songnum": 42,
            "listennum": 98765,
            "creator": {"nick": "阿七"},
            "desc": "安静的歌"
        });
        let playlist = parse_playlist(&raw).expect("playlist parsed");
        assert_eq!(playlist.raw_id, "8123456");
        assert_eq!(playlist.name, "深夜电台");
        assert_eq!(playlist.track_count, 42);
        assert_eq!(playlist.play_count, 98765);
        assert_eq!(playlist.creator, "阿七");
        assert_eq!(playlist.description.as_deref(), Some("安静的歌"));

        let nested = json!({
            "content": {
                "toplist": [
                    {"topId": 4, "title": "飙升榜", "frontPicUrl": "http://img/1.jpg", "songnum": 100}
                ]
            }
        });
        let charts = collect_playlists(&nested);
        assert_eq!(charts.len(), 1);
        assert_eq!(charts[0].raw_id, "4");
        assert_eq!(charts[0].name, "飙升榜");

        let tracks = collect_tracks(&json!({"data": {"song": [{"mid": "a1", "name": "A"}]}}));
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].raw_id, "a1");
        assert_eq!(tracks[0].title, "A");
        assert_eq!(tracks[0].artists.len(), 0);
    }

    #[test]
    fn profile_falls_back_when_missing() {
        let data = json!({"anonymous": 0, "info": {"nick": "小明", "headurl": "http://a/b.jpg"}, "vip": {"vip_level": 6}});
        let (nick, avatar, vip) = parse_profile(&data, "10001");
        assert_eq!(nick, "小明");
        assert_eq!(avatar.as_deref(), Some("https://a/b.jpg"));
        assert_eq!(vip.as_deref(), Some("绿钻VIP6"));

        let empty = json!({});
        let (nick, avatar, vip) = parse_profile(&empty, "10001");
        assert_eq!(nick, "QQ用户 10001");
        assert_eq!(avatar, None);
        assert_eq!(vip, None);
    }

    fn unescape_test(text: &str) -> String {
        text.replace("&#39;", "'").replace("&amp;", "&")
    }

    #[test]
    fn parses_comment_page_and_pagination_cursor() {
        let data = json!({
            "CommentList": {
                "Total": 100,
                "Comments": [
                    {
                        "CmId": 7001,
                        "SeqNo": "seq-a",
                        "Nick": "听歌人",
                        "Avatar": "http://q.qlogo.cn/face1.jpg",
                        "Content": "It&#39;s good &amp; nice",
                        "PubTime": 1_710_000_000_u64,
                        "PraiseNum": 12,
                        "ReplyCnt": 3,
                        "Location": " 广东 ",
                        "RepliedComments": [
                            {"CmId": "6000", "Nick": "原主", "Content": "原话 &#39;引用&#39;"}
                        ]
                    },
                    {
                        "CmId": "7002",
                        "SeqNo": "seq-b",
                        "Nick": "",
                        "Avatar": "",
                        "Content": "第二条",
                        "PubTime": 1_710_000_100_u64,
                        "PraiseNum": 0,
                        "ReplyCnt": 0,
                        "Location": "",
                        "RepliedComments": [{"CmId": "1", "Nick": "甲", "Content": ""}]
                    }
                ]
            }
        });
        let page = comment_page(&data, 0, 20, unescape_test);
        assert_eq!(page.total, 100);
        assert!(page.has_more);
        assert_eq!(page.next_cursor.as_deref(), Some("seq-b"));
        assert_eq!(page.items.len(), 2);

        let first = &page.items[0];
        assert_eq!(first.id, "7001");
        assert_eq!(first.user_name, "听歌人");
        assert_eq!(first.avatar_url.as_deref(), Some("https://q.qlogo.cn/face1.jpg"));
        assert_eq!(first.content, "It's good & nice");
        assert_eq!(first.time_ms, 1_710_000_000_000);
        assert_eq!(first.time_text, None);
        assert_eq!(first.liked_count, 12);
        assert_eq!(first.reply_count, 3);
        assert_eq!(first.location.as_deref(), Some("广东"));
        let replied = first.replied.as_ref().expect("引用评论");
        assert_eq!(replied.user_name, "原主");
        assert_eq!(replied.content, "原话 '引用'");

        let second = &page.items[1];
        assert_eq!(second.id, "7002");
        assert_eq!(second.user_name, "QQ音乐用户");
        assert_eq!(second.avatar_url, None);
        assert_eq!(second.location, None);
        assert!(second.replied.is_none());

        // 末页：已拉取数量达到 Total 时 has_more 为 false（5 * 20 + 2 >= 100）
        let last_page = comment_page(&data, 5, 20, unescape_test);
        assert!(!last_page.has_more);
        // 空列表不继续翻页
        let empty = comment_page(&json!({"CommentList": {"Total": 50, "Comments": []}}), 0, 20, unescape_test);
        assert!(!empty.has_more);
        assert_eq!(empty.next_cursor, None);
        // 缺少 SeqNo 时无法构造下一页游标
        let no_seq = comment_page(
            &json!({"CommentList": {"Total": 50, "Comments": [{"CmId": 1}]}}),
            0,
            20,
            unescape_test,
        );
        assert!(!no_seq.has_more);
        assert_eq!(no_seq.next_cursor, None);
    }

    #[test]
    fn parses_reply_page_and_omits_direct_root_replies() {
        let data = json!({
            "CommentList": {
                "Total": 2,
                "Comments": [
                    {
                        "CmId": "8001",
                        "SeqNo": "s1",
                        "Nick": "乙",
                        "Content": "直接回楼主",
                        "PubTime": 1_710_000_000_u64,
                        "RepliedComments": [
                            {"CmId": 7001, "Nick": "楼主", "Content": "楼主的话"}
                        ]
                    },
                    {
                        "CmId": "8002",
                        "SeqNo": "s2",
                        "Nick": "丙",
                        "Content": "回楼内乙",
                        "PubTime": 1_710_000_100_u64,
                        "RepliedComments": [
                            {"CmId": "8001", "Nick": "乙", "Content": "直接回楼主"}
                        ]
                    }
                ]
            }
        });
        let page = reply_page(&data, "7001", 0, 20, unescape_test);
        assert_eq!(page.total, 2);
        assert!(!page.has_more);
        assert_eq!(page.next_cursor.as_deref(), Some("s2"));
        assert!(page.items[0].replied.is_none(), "CmId 等于 RootCmId 时省略引用");
        let replied = page.items[1].replied.as_ref().expect("回复他人保留引用");
        assert_eq!(replied.user_name, "乙");
        assert_eq!(replied.content, "直接回楼主");
    }
}
