//! 网易云接口 JSON 到领域模型的映射。

use provider_core::{
    Album, Artist, AuthAccount, CommentItem, CommentPage, Platform, Playlist, RepliedComment, Track,
};
use serde_json::Value;

fn text_of(value: &Value) -> Option<String> {
    match value {
        Value::String(text) if !text.is_empty() => Some(text.clone()),
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    }
}

pub fn text(value: &Value, key: &str) -> Option<String> {
    text_of(value.get(key)?)
}

fn number(value: &Value, key: &str) -> u64 {
    value
        .get(key)
        .and_then(|field| match field {
            Value::Number(number) => number.as_u64(),
            Value::String(text) => text.parse().ok(),
            _ => None,
        })
        .unwrap_or(0)
}

pub fn at<'a>(value: &'a Value, keys: &[&str]) -> Option<&'a Value> {
    keys.iter().try_fold(value, |node, key| node.get(key))
}

pub fn array_at(value: &Value, keys: &[&str]) -> Vec<Value> {
    at(value, keys)
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
}

pub fn count_at(value: &Value, keys: &[&str]) -> u64 {
    at(value, keys)
        .and_then(|node| match node {
            Value::Number(number) => number.as_u64(),
            Value::Array(items) => Some(items.len() as u64),
            _ => None,
        })
        .unwrap_or(0)
}

/// 封面、头像、资源地址统一升级为 https。
pub fn https(url: &str) -> String {
    match url.strip_prefix("http://") {
        Some(rest) => format!("https://{rest}"),
        None => url.to_owned(),
    }
}

fn optional_url(value: &Value, key: &str) -> Option<String> {
    text(value, key)
        .map(|url| https(&url))
        .filter(|url| !url.is_empty())
}

fn artists_of(song: &Value) -> Vec<Artist> {
    song.get("ar")
        .or_else(|| song.get("artists"))
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|artist| {
                    Some(Artist {
                        id: text(artist, "id")?,
                        name: text(artist, "name")?,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn album_of(song: &Value) -> Option<Album> {
    let album = song.get("al").or_else(|| song.get("album"))?;
    let id = text(album, "id")?;
    Some(Album {
        id,
        name: text(album, "name").unwrap_or_default(),
        cover_url: optional_url(album, "picUrl")
            .or_else(|| optional_url(album, "blurPicUrl"))
            .or_else(|| optional_url(album, "img1v1Url")),
    })
}

fn flag(privilege: Option<&Value>, key: &str) -> Option<i64> {
    privilege?.get(key)?.as_i64()
}

/// 兼容 `/weapi/personalized/newsong` 的 `{song: {...}}` 外壳与标准歌曲对象。
pub fn track(value: &Value) -> Option<Track> {
    let song = value
        .get("song")
        .filter(|song| song.is_object())
        .unwrap_or(value);
    let raw_id = text(song, "id")?;
    let privilege = song.get("privilege").or_else(|| value.get("privilege"));
    let fee = song
        .get("fee")
        .and_then(Value::as_i64)
        .or_else(|| flag(privilege, "fee"))
        .unwrap_or(0);
    let playable = !matches!(flag(privilege, "st"), Some(status) if status < 0);
    let duration = if number(song, "dt") > 0 {
        number(song, "dt")
    } else {
        number(song, "duration")
    };
    let album = album_of(song);
    Some(Track {
        id: format!("netease:{raw_id}"),
        platform: Platform::Netease,
        raw_id,
        title: text(song, "name")
            .or_else(|| text(song, "title"))
            .unwrap_or_default(),
        artists: artists_of(song),
        cover_url: album
            .as_ref()
            .and_then(|album| album.cover_url.clone())
            .or_else(|| optional_url(value, "picUrl")),
        album,
        duration_ms: duration,
        playable,
        vip_required: fee == 1,
    })
}

pub fn tracks(values: &[Value]) -> Vec<Track> {
    values.iter().filter_map(track).collect()
}

pub fn playlist(value: &Value) -> Option<Playlist> {
    let raw_id = text(value, "id")?;
    let track_count = match number(value, "trackCount") as usize {
        0 => value
            .get("tracks")
            .and_then(Value::as_array)
            .map_or(0, Vec::len),
        count => count,
    };
    Some(Playlist {
        id: format!("netease:{raw_id}"),
        platform: Platform::Netease,
        raw_id,
        name: text(value, "name").unwrap_or_default(),
        cover_url: optional_url(value, "coverImgUrl").or_else(|| optional_url(value, "picUrl")),
        track_count,
        play_count: number(value, "playCount"),
        creator: value
            .get("creator")
            .and_then(|creator| text(creator, "nickname"))
            .or_else(|| text(value, "creator"))
            .unwrap_or_default(),
        description: text(value, "description"),
    })
}

pub fn playlists(values: &[Value]) -> Vec<Playlist> {
    values.iter().filter_map(playlist).collect()
}

pub fn account(value: &Value) -> Option<AuthAccount> {
    if let Some(profile) = value.get("profile").filter(|profile| profile.is_object()) {
        let uid = text(profile, "userId").or_else(|| {
            value
                .get("account")
                .and_then(|account| text(account, "id"))
        })?;
        let is_vip = profile
            .get("vipType")
            .and_then(Value::as_i64)
            .unwrap_or(0)
            > 0;
        return Some(AuthAccount {
            platform: Platform::Netease,
            uid,
            nickname: text(profile, "nickname").unwrap_or_default(),
            avatar_url: optional_url(profile, "avatarUrl"),
            vip_label: is_vip.then(|| "黑胶VIP".to_owned()),
            is_logged_in: true,
        });
    }
    let uid = value
        .get("account")
        .and_then(|account| text(account, "id"))?;
    Some(AuthAccount {
        platform: Platform::Netease,
        uid,
        nickname: "网易云用户".to_owned(),
        avatar_url: None,
        vip_label: None,
        is_logged_in: true,
    })
}

/// 灰歌（`st < 0`）、空地址与 `freeTrialInfo` 均视为不可播放。
pub fn trial_blocked(value: &Value) -> bool {
    match value.get("freeTrialInfo") {
        None | Some(Value::Null) => false,
        Some(Value::Bool(flag)) => *flag,
        Some(Value::Array(items)) => !items.is_empty(),
        Some(Value::Object(map)) => !map.is_empty(),
        Some(_) => true,
    }
}

fn comment_user_name(value: Option<&Value>) -> String {
    value
        .and_then(|user| text(user, "nickname"))
        .filter(|name| !name.trim().is_empty())
        .unwrap_or_else(|| "网易云用户".to_owned())
}

fn comment_item(value: &Value, root_parent_id: Option<i64>) -> Option<CommentItem> {
    let id = text(value, "commentId")?;
    let user = value.get("user");
    let avatar_url = user
        .and_then(|user| text(user, "avatarUrl"))
        .filter(|url| !url.is_empty())
        .map(|url| https(&url));
    let time_text = text(value, "timeStr").filter(|s| !s.trim().is_empty());
    let location = at(value, &["ipLocation", "location"])
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let reply_count = value
        .get("showFloorComment")
        .map(|floor| number(floor, "replyCount"))
        .unwrap_or(0);
    let replied = value
        .get("beReplied")
        .and_then(Value::as_array)
        .and_then(|items| items.first())
        .and_then(|reply| {
            let content = reply.get("content").and_then(Value::as_str).unwrap_or("");
            if content.trim().is_empty() {
                return None;
            }
            if let Some(root_id) = root_parent_id {
                let replied_to = reply.get("beRepliedCommentId").and_then(|v| {
                    v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))
                });
                if replied_to == Some(root_id) {
                    return None;
                }
            }
            Some(RepliedComment {
                user_name: comment_user_name(reply.get("user")),
                content: content.to_owned(),
            })
        });

    Some(CommentItem {
        id,
        user_name: comment_user_name(user),
        avatar_url,
        content: text(value, "content").unwrap_or_default(),
        time_ms: number(value, "time"),
        time_text,
        liked_count: number(value, "likedCount"),
        reply_count,
        location,
        replied,
    })
}

fn collect_comment_items(data: &Value, root_parent_id: Option<i64>) -> Vec<CommentItem> {
    data.get("comments")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|item| comment_item(item, root_parent_id))
                .collect()
        })
        .unwrap_or_default()
}

/// `/api/v2/resource/comments` 的 `data` 节点。
pub fn comment_page(data: &Value) -> CommentPage {
    let has_more = data.get("hasMore").and_then(Value::as_bool).unwrap_or(false);
    let next_cursor = if has_more {
        data.get("cursor")
            .and_then(text_of)
            .filter(|cursor| !cursor.trim().is_empty())
    } else {
        None
    };
    CommentPage {
        total: number(data, "totalCount"),
        has_more,
        next_cursor,
        items: collect_comment_items(data, None),
    }
}

/// `/api/resource/comment/floor/get` 的 `data` 节点（楼中楼）。
pub fn floor_page(data: &Value, root_parent_id: i64) -> CommentPage {
    let has_more = data.get("hasMore").and_then(Value::as_bool).unwrap_or(false);
    let time = number(data, "time");
    let next_cursor = if has_more && time != 0 {
        Some(time.to_string())
    } else {
        None
    };
    CommentPage {
        total: number(data, "totalCount"),
        has_more,
        next_cursor,
        items: collect_comment_items(data, Some(root_parent_id)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn track_parses_standard_and_newsong_shapes() {
        let standard = json!({
            "id": 186016,
            "name": "晴天",
            "dt": 269_000,
            "fee": 1,
            "ar": [{"id": 6452, "name": "周杰伦"}],
            "al": {"id": 18875, "name": "叶惠美", "picUrl": "http://p1.music.126.net/a.jpg"},
            "privilege": {"st": -200, "fee": 1}
        });
        let parsed = track(&standard).expect("标准歌曲");
        assert_eq!(parsed.raw_id, "186016");
        assert_eq!(parsed.id, "netease:186016");
        assert_eq!(parsed.title, "晴天");
        assert_eq!(parsed.duration_ms, 269_000);
        assert_eq!(
            parsed
                .album
                .as_ref()
                .and_then(|album| album.cover_url.as_deref()),
            Some("https://p1.music.126.net/a.jpg")
        );
        assert_eq!(parsed.artists[0].name, "周杰伦");
        assert!(parsed.vip_required && !parsed.playable, "灰歌与 VIP 同时标记");

        let wrapped = json!({
            "id": 9,
            "picUrl": "http://p2.music.126.net/b.jpg",
            "song": {"id": 9, "name": "新闻", "duration": 1_000, "artists": [{"id": 1, "name": "甲"}], "album": {"id": 2, "name": "乙"}}
        });
        let wrapped_track = track(&wrapped).expect("newsong 外壳");
        assert_eq!(wrapped_track.title, "新闻");
        assert_eq!(wrapped_track.duration_ms, 1_000);
        assert_eq!(wrapped_track.artists[0].id, "1");
        assert_eq!(
            wrapped_track.album.as_ref().map(|album| album.name.as_str()),
            Some("乙")
        );
        assert_eq!(
            wrapped_track.cover_url.as_deref(),
            Some("https://p2.music.126.net/b.jpg")
        );
        assert!(wrapped_track.playable && !wrapped_track.vip_required);
        assert!(track(&json!({"name": "无 id"})).is_none());
    }

    #[test]
    fn playlist_and_account_capture_display_fields() {
        let parsed = playlist(&json!({
            "id": 24381616,
            "name": "华语",
            "coverImgUrl": "http://p1.music.126.net/pl.jpg",
            "trackCount": 100,
            "playCount": 1234,
            "creator": {"nickname": "网易云"},
            "description": "好听"
        }))
        .expect("歌单");
        assert_eq!(parsed.id, "netease:24381616");
        assert_eq!(parsed.track_count, 100);
        assert_eq!(
            parsed.cover_url.as_deref(),
            Some("https://p1.music.126.net/pl.jpg")
        );
        assert_eq!(parsed.creator, "网易云");

        let from_tracks = playlist(&json!({"id": 1, "name": "空", "tracks": [{}, {}]}))
            .expect("以 tracks 推算数量");
        assert_eq!(from_tracks.track_count, 2);

        let parsed = account(&json!({
            "code": 200,
            "account": {"id": 712345},
            "profile": {"userId": 712345, "nickname": "听歌的人", "avatarUrl": "http://p3.music.126.net/u.jpg", "vipType": 11}
        }))
        .expect("账号");
        assert_eq!(parsed.uid, "712345");
        assert_eq!(parsed.vip_label.as_deref(), Some("黑胶VIP"));
        assert_eq!(
            parsed.avatar_url.as_deref(),
            Some("https://p3.music.126.net/u.jpg")
        );
        assert!(parsed.is_logged_in);

        let plain = account(&json!({"profile": {"userId": 1, "nickname": "甲", "vipType": 0}}))
            .expect("普通账号");
        assert_eq!(plain.vip_label, None);
        assert!(account(&json!({"code": 200})).is_none());

        let fallback = account(&json!({"code": 200, "account": {"id": 9988}, "profile": null}))
            .expect("profile 缺失时回退到 account.id");
        assert_eq!(fallback.uid, "9988");
        assert_eq!(fallback.nickname, "网易云用户");
        assert!(fallback.is_logged_in);
    }

    #[test]
    fn trial_info_and_empty_urls_mark_unavailable() {
        assert!(!trial_blocked(&json!({"url": "x"})));
        assert!(!trial_blocked(&json!({"freeTrialInfo": null})));
        assert!(trial_blocked(&json!({"freeTrialInfo": {"start": 0, "end": 30}})));
        assert!(trial_blocked(&json!({"freeTrialInfo": [{"start": 0}]})));
        assert!(!trial_blocked(&json!({"freeTrialInfo": []})));
        assert!(trial_blocked(&json!({"freeTrialInfo": true})));
    }

    #[test]
    fn nested_lookups_and_urls_are_safe() {
        let value = json!({"data": {"dailySongs": [{"id": 1, "name": "甲"}]}});
        assert_eq!(array_at(&value, &["data", "dailySongs"]).len(), 1);
        assert_eq!(count_at(&value, &["data", "dailySongs"]), 1);
        assert!(array_at(&value, &["data", "missing"]).is_empty());
        assert!(array_at(&value, &["data", "dailySongs", "0", "id"]).is_empty());
        assert_eq!(at(&value, &["data", "dailySongs", "0", "name"]).and_then(Value::as_str), None);
        assert_eq!(https("http://a/b"), "https://a/b");
        assert_eq!(https("https://a/b"), "https://a/b");
        assert_eq!(https("//a/b"), "//a/b");
    }

    #[test]
    fn parses_comment_page_with_replied_and_fallbacks() {
        let data = json!({
            "totalCount": 128,
            "hasMore": true,
            "cursor": 1710000000000_i64,
            "comments": [
                {
                    "commentId": 9001,
                    "user": {"nickname": "阿云", "avatarUrl": "http://p1.music.126.net/a.jpg"},
                    "content": "好听",
                    "time": 1710000000123_i64,
                    "timeStr": "2024-03-09",
                    "likedCount": 42,
                    "showFloorComment": {"replyCount": 5},
                    "ipLocation": {"location": " 浙江 "},
                    "beReplied": [{
                        "content": "原评论",
                        "user": {"nickname": "原楼主"}
                    }]
                },
                {
                    "commentId": "9002",
                    "user": {"nickname": "", "avatarUrl": ""},
                    "content": "沙发",
                    "time": 1710000000000_i64,
                    "timeStr": "",
                    "likedCount": 0,
                    "ipLocation": {"location": "  "},
                    "beReplied": [{"content": "", "user": {"nickname": "某人"}}]
                }
            ]
        });
        let page = comment_page(&data);
        assert_eq!(page.total, 128);
        assert!(page.has_more);
        assert_eq!(page.next_cursor.as_deref(), Some("1710000000000"));
        assert_eq!(page.items.len(), 2);

        let first = &page.items[0];
        assert_eq!(first.id, "9001");
        assert_eq!(first.user_name, "阿云");
        assert_eq!(
            first.avatar_url.as_deref(),
            Some("https://p1.music.126.net/a.jpg")
        );
        assert_eq!(first.content, "好听");
        assert_eq!(first.time_ms, 1_710_000_000_123);
        assert_eq!(first.time_text.as_deref(), Some("2024-03-09"));
        assert_eq!(first.liked_count, 42);
        assert_eq!(first.reply_count, 5);
        assert_eq!(first.location.as_deref(), Some("浙江"));
        let replied = first.replied.as_ref().expect("被回复内容");
        assert_eq!(replied.user_name, "原楼主");
        assert_eq!(replied.content, "原评论");

        let second = &page.items[1];
        assert_eq!(second.id, "9002");
        assert_eq!(second.user_name, "网易云用户");
        assert_eq!(second.avatar_url, None);
        assert_eq!(second.time_text, None);
        assert_eq!(second.reply_count, 0);
        assert_eq!(second.location, None);
        assert!(second.replied.is_none());

        let ended = comment_page(&json!({"totalCount": 1, "hasMore": false, "cursor": "abc"}));
        assert!(!ended.has_more);
        assert_eq!(ended.next_cursor, None);
        assert!(ended.items.is_empty());
    }

    #[test]
    fn floor_page_keeps_only_indirect_replies() {
        let data = json!({
            "totalCount": 9,
            "hasMore": true,
            "time": 1710000123456_u64,
            "comments": [
                {
                    "commentId": 11,
                    "user": {"nickname": "乙"},
                    "content": "直接回复楼主",
                    "time": 1710000100000_i64,
                    "beReplied": [{
                        "beRepliedCommentId": 500,
                        "content": "楼主原话",
                        "user": {"nickname": "楼主"}
                    }]
                },
                {
                    "commentId": 12,
                    "user": {"nickname": "丙"},
                    "content": "回复楼内他人",
                    "time": 1710000200000_i64,
                    "beReplied": [{
                        "beRepliedCommentId": 11,
                        "content": "直接回复楼主",
                        "user": {"nickname": "乙"}
                    }]
                }
            ]
        });
        let page = floor_page(&data, 500);
        assert_eq!(page.total, 9);
        assert!(page.has_more);
        assert_eq!(page.next_cursor.as_deref(), Some("1710000123456"));
        assert_eq!(page.items.len(), 2);
        assert!(page.items[0].replied.is_none(), "直接回复楼主不展示引用");
        let replied = page.items[1].replied.as_ref().expect("回复楼内他人保留引用");
        assert_eq!(replied.user_name, "乙");
        assert_eq!(replied.content, "直接回复楼主");

        let zero_time = floor_page(&json!({"totalCount": 0, "hasMore": true, "time": 0}), 500);
        assert_eq!(zero_time.next_cursor, None);
        let no_more = floor_page(
            &json!({"totalCount": 2, "hasMore": false, "time": 1710000123456_u64}),
            500,
        );
        assert_eq!(no_more.next_cursor, None);
    }
}
