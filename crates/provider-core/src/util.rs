//! 跨音乐平台复用的纯逻辑辅助函数（零网络/运行时依赖）。

use crate::ProviderError;

/// 去除首尾空白并将 `http://` 升级为 `https://`；空串返回空串。
pub fn https_url(url: &str) -> String {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    match trimmed.strip_prefix("http://") {
        Some(rest) => format!("https://{rest}"),
        None => trimmed.to_owned(),
    }
}

/// 将非 2xx HTTP 状态码映射为领域错误（401/403 -> `NotLoggedIn`，429 -> `RateLimited`，其余 -> `Network`）。
pub fn status_to_error(status: u16, _msg: impl Into<String>) -> ProviderError {
    match status {
        401 | 403 => ProviderError::NotLoggedIn,
        429 => ProviderError::RateLimited,
        _ => ProviderError::Network,
    }
}

/// 校验 HTTP 状态码是否成功（2xx），兼容既有平台错误映射。
pub fn check_http_status(status: u16) -> Result<(), ProviderError> {
    match status {
        200..=299 => Ok(()),
        429 => Err(ProviderError::RateLimited),
        _ => Err(ProviderError::Network),
    }
}

fn sanitize_cookie_value(raw: &str) -> String {
    if raw.contains(['\r', '\n']) {
        raw.replace(['\r', '\n'], "").trim().to_owned()
    } else {
        raw.trim().to_owned()
    }
}

fn upsert_pair(pairs: &mut Vec<(String, String)>, key: &str, value: String) {
    let key = key.trim();
    if key.is_empty() {
        return;
    }
    if value.is_empty() {
        if let Some(pos) = pairs.iter().position(|(existing, _)| existing == key) {
            pairs.remove(pos);
        }
        return;
    }
    if let Some(slot) = pairs.iter_mut().find(|(existing, _)| existing == key) {
        slot.1 = value;
    } else {
        pairs.push((key.to_owned(), value));
    }
}

/// 解析 `Cookie` 串为去重后的键值对（保留首次出现顺序，同名以最后出现的非空值为准，并移除 CR/LF）。
pub fn parse_cookie_pairs(cookie: &str) -> Vec<(String, String)> {
    let mut pairs = Vec::new();
    for segment in cookie.split(';') {
        let Some((key, value)) = segment.split_once('=') else {
            continue;
        };
        let clean_key = key.replace(['\r', '\n'], "");
        let clean_val = sanitize_cookie_value(value);
        if clean_key.trim().is_empty() || clean_val.is_empty() {
            continue;
        }
        upsert_pair(&mut pairs, &clean_key, clean_val);
    }
    pairs
}

/// 合并并去重 `Cookie` 串：保留既有键顺序，用 `updates` 覆盖或追加（空值会移除该键），输出 `k=v; ...`。
pub fn merge_cookies(existing: &str, updates: &[(&str, &str)]) -> String {
    let mut pairs = parse_cookie_pairs(existing);
    for &(key, value) in updates {
        let clean_key = key.replace(['\r', '\n'], "");
        let clean_val = sanitize_cookie_value(value);
        upsert_pair(&mut pairs, &clean_key, clean_val);
    }
    pairs
        .into_iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("; ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn https_url_upgrades_trims_and_preserves_other_schemes() {
        assert_eq!(https_url("http://p1.music.126.net/a.jpg"), "https://p1.music.126.net/a.jpg");
        assert_eq!(https_url("  http://example.com/x  "), "https://example.com/x");
        assert_eq!(https_url("https://example.com/x"), "https://example.com/x");
        assert_eq!(https_url("//example.com/x"), "//example.com/x");
        assert_eq!(https_url("   "), "");
        assert_eq!(https_url(""), "");
    }

    #[test]
    fn status_helpers_map_expected_errors() {
        assert_eq!(status_to_error(401, "unauthorized"), ProviderError::NotLoggedIn);
        assert_eq!(status_to_error(403, "forbidden"), ProviderError::NotLoggedIn);
        assert_eq!(status_to_error(429, "too many"), ProviderError::RateLimited);
        assert_eq!(status_to_error(500, "err"), ProviderError::Network);
        assert_eq!(check_http_status(200), Ok(()));
        assert_eq!(check_http_status(206), Ok(()));
        assert_eq!(check_http_status(429), Err(ProviderError::RateLimited));
        assert_eq!(check_http_status(502), Err(ProviderError::Network));
    }

    #[test]
    fn cookie_helpers_parse_dedup_sanitize_and_merge() {
        assert_eq!(
            parse_cookie_pairs(" a=1 ; b = 2 ; a=3; empty=; "),
            vec![("a".into(), "3".into()), ("b".into(), "2".into())]
        );
        assert_eq!(
            merge_cookies("a=1; os=pc", &[("a", "2"), ("__csrf", "tok")]),
            "a=2; os=pc; __csrf=tok"
        );
        assert_eq!(
            merge_cookies("a=1; b=2", &[("a", ""), ("c", "3\r\nX: 1")]),
            "b=2; c=3X: 1"
        );
        assert!(!merge_cookies("a=1\r\nInjected: 1; b=2", &[]).contains('\n'));
    }
}
