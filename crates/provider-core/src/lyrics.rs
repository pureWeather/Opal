use crate::{LyricDocument, LyricLine, LyricWord};

const CN_CREDIT_ROLES: &[&str] = &[
    "作词",
    "词",
    "作曲",
    "曲",
    "编曲",
    "词曲",
    "制作人",
    "制作",
    "演唱",
    "歌手",
    "原唱",
    "翻唱",
    "和声",
    "和声编写",
    "伴唱",
    "混音",
    "混音师",
    "混音室",
    "母带",
    "母带师",
    "母带后期",
    "录音",
    "录音师",
    "录音室",
    "监制",
    "出品",
    "出品人",
    "发行",
    "统筹",
    "企划",
    "策划",
    "配唱制作人",
    "人声编辑",
    "音频编辑",
    "吉他",
    "木吉他",
    "电吉他",
    "钢琴",
    "键盘",
    "贝斯",
    "贝司",
    "鼓",
    "弦乐",
    "弦乐编写",
    "文案",
    "封面",
    "鸣谢",
];

const EN_CREDIT_ROLES: &[&str] = &[
    "lyrics",
    "lyrics by",
    "lyricist",
    "composed by",
    "composer",
    "music",
    "music by",
    "arranged by",
    "arranger",
    "arrangement",
    "produced by",
    "producer",
    "vocal",
    "vocals",
    "mixed by",
    "mixing",
    "mastered by",
    "mastering",
    "written by",
    "op",
    "sp",
];

fn timestamp(tag: &str) -> Option<u64> {
    let (minutes, seconds) = tag.split_once(':')?;
    let (seconds, fraction) = seconds.split_once(['.', ':']).unwrap_or((seconds, ""));
    let seconds = seconds.parse::<u64>().ok()?;
    if seconds >= 60 || !fraction.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let ms = fraction
        .bytes()
        .chain([b'0'; 3])
        .take(3)
        .fold(0, |n, b| n * 10 + u64::from(b - b'0'));
    minutes
        .parse::<u64>()
        .ok()?
        .checked_mul(60_000)?
        .checked_add(seconds * 1000 + ms)
}

/// 网易云把词曲/制作信息放在 `{"t":0,"c":[{"tx":"作词: "},{"tx":"方大同"}]}` 这样的行里。
fn parse_netease_credit_json(line: &str) -> Option<String> {
    let trimmed = line.trim();
    if !(trimmed.starts_with('{') && trimmed.ends_with('}')) {
        return None;
    }
    let value = serde_json::from_str::<serde_json::Value>(trimmed).ok()?;
    let joined: String = value
        .get("c")?
        .as_array()?
        .iter()
        .filter_map(|item| item.get("tx")?.as_str())
        .collect();
    let text = normalize_credit(&joined);
    (!text.is_empty()).then_some(text)
}

/// 统一词曲/制作人行的空白与冒号：中文角色名用全角 `：`，英文角色名保留 `: `。
fn normalize_credit(raw: &str) -> String {
    let text = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    let Some(pos) = text.find([':', '：']) else {
        return text;
    };
    let left = text[..pos].trim();
    let right = text[pos..].trim_start_matches([':', '：']).trim();
    if left.is_empty() || right.is_empty() {
        return text;
    }
    if left.chars().any(|ch| !ch.is_ascii()) {
        format!("{left}：{right}")
    } else {
        format!("{left}: {right}")
    }
}

fn push_credit(credits: &mut Vec<String>, text: String) {
    if !text.is_empty() && !credits.contains(&text) {
        credits.push(text);
    }
}

fn is_credit_role(role: &str) -> bool {
    let role = role.trim();
    CN_CREDIT_ROLES.contains(&role) || EN_CREDIT_ROLES.contains(&role.to_ascii_lowercase().as_str())
}

fn is_leading_credit(text: &str, index: usize, start_ms: u64) -> bool {
    let text = text.trim();
    if index == 0
        && start_ms <= 1500
        && text.contains(" - ")
        && text.chars().count() <= 80
        && !text.contains(['。', '，', '！', '？'])
    {
        return true;
    }
    let Some(pos) = text.find([':', '：']) else {
        return false;
    };
    let value = text[pos..].trim_start_matches([':', '：']).trim();
    if value.is_empty() {
        return false;
    }
    let roles: Vec<_> = text[..pos]
        .split(['/', '、'])
        .map(str::trim)
        .filter(|role| !role.is_empty())
        .collect();
    !roles.is_empty() && roles.iter().all(|role| is_credit_role(role))
}

/// 只吃歌词头部连续出现的词曲/制作人行，遇到正文第一句立刻停手。
fn extract_leading_credits(lines: &mut Vec<LyricLine>, credits: &mut Vec<String>) {
    let mut consumed = 0;
    while let Some(line) = lines.get(consumed) {
        if !is_leading_credit(&line.text, consumed, line.start_ms) {
            break;
        }
        consumed += 1;
    }
    for line in lines.drain(0..consumed) {
        push_credit(credits, normalize_credit(&line.text));
    }
}

pub fn parse_lrc(input: &str) -> LyricDocument {
    let input = input.trim_start_matches('\u{feff}');
    let offset = input
        .lines()
        .find_map(|line| {
            line.trim()
                .strip_prefix("[offset:")?
                .strip_suffix(']')?
                .trim()
                .parse::<i64>()
                .ok()
        })
        .unwrap_or(0);
    let mut lines = Vec::new();
    let mut credits = Vec::new();
    for raw in input.lines() {
        if let Some(credit) = parse_netease_credit_json(raw) {
            push_credit(&mut credits, credit);
            continue;
        }
        let mut text = raw.trim();
        let mut starts = Vec::new();
        while let Some((tag, rest)) = text.strip_prefix('[').and_then(|s| s.split_once(']')) {
            let Some(start) = timestamp(tag) else { break };
            starts.push(start.saturating_add_signed(offset));
            text = rest.trim_start();
        }
        if !text.is_empty() {
            lines.extend(starts.into_iter().map(|start_ms| LyricLine {
                start_ms,
                duration_ms: 0,
                text: text.to_owned(),
                translation: None,
                words: vec![],
            }));
        }
    }
    lines.sort_by_key(|line| line.start_ms);
    extract_leading_credits(&mut lines, &mut credits);
    for i in 1..lines.len() {
        lines[i - 1].duration_ms = lines[i].start_ms - lines[i - 1].start_ms;
    }
    LyricDocument {
        lines,
        credits,
        ..Default::default()
    }
}

pub fn parse_yrc(input: &str) -> LyricDocument {
    parse_timed(input, true)
}

pub fn parse_qrc(input: &str) -> LyricDocument {
    parse_timed(input, false)
}

fn timing(tag: &str) -> Option<(u64, u64)> {
    let (start, duration) = tag.split_once(',')?;
    Some((start.parse().ok()?, duration.parse().ok()?))
}

fn parse_timed(input: &str, prefix_timing: bool) -> LyricDocument {
    let mut lines = Vec::new();
    let mut credits = Vec::new();
    for raw in input.trim_start_matches('\u{feff}').lines() {
        if let Some(credit) = parse_netease_credit_json(raw) {
            push_credit(&mut credits, credit);
            continue;
        }
        let Some((header, body)) = raw
            .trim()
            .strip_prefix('[')
            .and_then(|s| s.split_once(']'))
        else {
            continue;
        };
        let Some((start_ms, duration_ms)) = timing(header) else {
            continue;
        };
        let mut tags = body
            .match_indices('(')
            .filter_map(|(left, _)| {
                let (tag, _) = body[left + 1..].split_once(')')?;
                let right = left + tag.len() + 2;
                let pair = if prefix_timing {
                    tag.strip_suffix(",0")?
                } else {
                    tag
                };
                let (start, duration) = timing(pair)?;
                Some((left, right, start, duration))
            })
            .peekable();

        // YRC 的时间在字前，QRC 的时间在字后。时间均为整首歌的绝对毫秒数。
        let mut previous = 0;
        let mut words = Vec::new();
        while let Some((left, right, start_ms, duration_ms)) = tags.next() {
            let text = if prefix_timing {
                &body[right..tags.peek().map_or(body.len(), |tag| tag.0)]
            } else {
                &body[previous..left]
            };
            previous = right;
            if !text.is_empty() {
                words.push(LyricWord {
                    start_ms,
                    duration_ms,
                    text: text.to_owned(),
                });
            }
        }
        let text: String = words.iter().map(|word| word.text.as_str()).collect();
        if !text.is_empty() {
            lines.push(LyricLine {
                start_ms,
                duration_ms,
                text,
                words,
                translation: None,
            });
        }
    }
    lines.sort_by_key(|line| line.start_ms);
    extract_leading_credits(&mut lines, &mut credits);
    LyricDocument {
        has_word_timing: !lines.is_empty(),
        lines,
        credits,
        has_translation: false,
    }
}

/// 网易云 `yrc` 经常不带词曲信息，`lrc` 里有的时候补进来。
pub fn merge_credits(target: &mut LyricDocument, source: &LyricDocument) {
    for credit in &source.credits {
        if !target.credits.contains(credit) {
            target.credits.push(credit.clone());
        }
    }
}

/// 每句译文只归最近的原句；时间偏差超过半秒时留空。
pub fn merge_translation(original: &mut LyricDocument, translation: &LyricDocument) {
    let mut distances = vec![u64::MAX; original.lines.len()];
    for translated in &translation.lines {
        let pos = original
            .lines
            .partition_point(|line| line.start_ms < translated.start_ms);
        let nearest = (pos.saturating_sub(1)..=pos)
            .filter_map(|i| {
                let distance = original
                    .lines
                    .get(i)?
                    .start_ms
                    .abs_diff(translated.start_ms);
                Some((distance, i))
            })
            .min();
        if let Some((distance, i)) = nearest
            && distance <= 500
            && distance < distances[i]
        {
            distances[i] = distance;
            original.lines[i].translation = Some(translated.text.clone());
        }
    }
    original.has_translation = original.lines.iter().any(|line| line.translation.is_some());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lrc_sorts_multiple_tags_scales_fractions_and_applies_offset() {
        let doc = parse_lrc(
            "\u{feff}[ar:作者]\r\n[01:02.345][00:02.4] 同句\n[00:00.05]开头\n[00:03]中间\n[offset:-100]",
        );
        assert_eq!(
            doc.lines.iter().map(|l| l.start_ms).collect::<Vec<_>>(),
            [0, 2300, 2900, 62245]
        );
        assert_eq!(doc.lines[1].duration_ms, 600);
        assert_eq!(doc.lines[3].text, "同句");
        assert!(!doc.has_word_timing && !doc.has_translation);
    }

    #[test]
    fn yrc_and_qrc_keep_absolute_times_and_spaces() {
        let yrc = parse_yrc("[3000,900](3000,200,0)甲 (3200,700,0)乙");
        let qrc = parse_qrc("[3000,900]甲 (3000,200)乙(3200,700)");
        assert_eq!(yrc, qrc);
        assert!(yrc.has_word_timing);
        let line = &yrc.lines[0];
        assert_eq!(
            (line.start_ms, line.duration_ms, line.text.as_str()),
            (3000, 900, "甲 乙")
        );
        assert_eq!(
            line.words[1],
            LyricWord {
                start_ms: 3200,
                duration_ms: 700,
                text: "乙".into()
            }
        );
    }

    #[test]
    fn translation_chooses_closest_without_reuse_or_index_shift() {
        let mut doc =
            parse_yrc("[1000,300](1000,300,0)A\n[1400,500](1400,500,0)B\n[4200,400](4200,400,0)C");
        merge_translation(
            &mut doc,
            &parse_lrc("[00:01.30]近似\n[00:01.40]准确\n[00:03]错位\n[00:04.26]末句"),
        );
        assert!(doc.has_translation);
        assert_eq!(doc.lines[0].translation, None);
        assert_eq!(doc.lines[1].translation.as_deref(), Some("准确"));
        assert_eq!(doc.lines[2].translation.as_deref(), Some("末句"));
        assert_eq!(doc.lines[2].words[0].text, "C");
    }

    #[test]
    fn malformed_metadata_and_empty_inputs_do_not_create_lines() {
        assert_eq!(
            parse_lrc("[ar:甲]\n[00:61]丢弃\n[00:01.5]\n[18446744073709551615:11]溢出"),
            LyricDocument::default()
        );
        assert_eq!(parse_yrc("[10,20](坏数据)"), LyricDocument::default());
        assert_eq!(parse_qrc(""), LyricDocument::default());
    }

    #[test]
    fn yrc_reads_netease_credit_json_and_keeps_word_lines() {
        let doc = parse_yrc(concat!(
            "{\"t\":0,\"c\":[{\"tx\":\"作词: \"},{\"tx\":\"方大同\"}]}\n",
            "{\"t\":0,\"c\":[{\"tx\":\"作曲: \"},{\"tx\":\"方大同\"}]}\n",
            "{\"t\":0,\"c\":[{\"tx\":\"编曲: \"},{\"tx\":\"Derrick Sepnio\"}]}\n",
            "[1000,400](1000,200,0)甲 (1200,200,0)乙\n",
            "[2000,400](2000,200,0)丙 (2200,200,0)丁"
        ));
        assert_eq!(
            doc.credits,
            [
                "作词：方大同",
                "作曲：方大同",
                "编曲：Derrick Sepnio"
            ]
        );
        assert!(doc.has_word_timing);
        assert_eq!(
            doc.lines
                .iter()
                .map(|line| line.text.as_str())
                .collect::<Vec<_>>(),
            ["甲 乙", "丙 丁"]
        );
        assert_eq!(doc.lines[0].words[0].start_ms, 1000);
    }

    #[test]
    fn lrc_reads_netease_credit_json() {
        let doc = parse_lrc(concat!(
            "{\"t\":0,\"c\":[{\"tx\":\"作词： \"},{\"tx\":\"小寒\"}]}\n",
            "{\"t\":0,\"c\":[{\"tx\":\"词/曲 : \"},{\"tx\":\"方大同\"}]}\n",
            "{\"t\":0,\"c\":[{\"tx\":\"制作人: \"},{\"tx\":\"陈伟\"}]}\n",
            "[00:01.00]第一句\n",
            "[00:02.00]第二句"
        ));
        assert_eq!(doc.credits, ["作词：小寒", "词/曲：方大同", "制作人：陈伟"]);
        assert_eq!(
            doc.lines
                .iter()
                .map(|line| line.text.as_str())
                .collect::<Vec<_>>(),
            ["第一句", "第二句"]
        );
        assert_eq!(doc.lines[0].duration_ms, 1000);
    }

    #[test]
    fn lrc_moves_only_leading_credits_out_of_lines() {
        let doc = parse_lrc(concat!(
            "[00:00.00]Love Song - 方大同\n",
            "[00:00.10]词：方大同\n",
            "[00:00.20]曲：方大同\n",
            "[00:00.30]编曲：某某\n",
            "[00:12.00]爱是两人一张棉被\n",
            "[00:16.00]也是一人一瓶清水\n",
            "[00:20.00]爱是送一百枝玫瑰\n",
            "[00:24.00]天说的话：别太认真"
        ));
        assert_eq!(
            doc.credits,
            ["Love Song - 方大同", "词：方大同", "曲：方大同", "编曲：某某"]
        );
        assert_eq!(
            doc.lines
                .iter()
                .map(|line| line.text.as_str())
                .collect::<Vec<_>>(),
            [
                "爱是两人一张棉被",
                "也是一人一瓶清水",
                "爱是送一百枝玫瑰",
                "天说的话：别太认真"
            ]
        );
        assert_eq!(doc.lines[0].start_ms, 12_000);
        assert_eq!(doc.lines[0].duration_ms, 4000);
    }

    #[test]
    fn merge_credits_appends_missing_entries_in_order() {
        let mut target = LyricDocument {
            credits: vec!["作词：甲".into()],
            ..Default::default()
        };
        let source = LyricDocument {
            credits: vec!["作词：甲".into(), "作曲：乙".into(), "制作人：丙".into()],
            ..Default::default()
        };
        merge_credits(&mut target, &source);
        assert_eq!(target.credits, ["作词：甲", "作曲：乙", "制作人：丙"]);
        assert_eq!(source.credits.len(), 3);
    }
}
