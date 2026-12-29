//! LX 自定义源元数据与脚本存储（含内存缓存，避免每次加载 iframe 同步读盘）。

use std::{
    collections::{BTreeMap, HashMap},
    path::{Path, PathBuf},
};

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};

use crate::{AppError, AppResult};

const ALLOWED_SOURCES: [&str; 6] = ["kw", "kg", "tx", "wy", "mg", "local"];
const ALLOWED_ACTIONS: [&str; 3] = ["musicUrl", "lyric", "pic"];
const ALLOWED_QUALITYS: [&str; 4] = ["128k", "320k", "flac", "flac24bit"];
const MAX_SCRIPT_BYTES: usize = 4 * 1024 * 1024;
const MAX_NAME_CHARS: usize = 64;

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LxPlatformCaps {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub actions: Vec<String>,
    #[serde(default)]
    pub qualitys: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LxSourceMeta {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub homepage: String,
    pub enabled: bool,
    #[serde(default)]
    pub platforms: BTreeMap<String, LxPlatformCaps>,
}

#[derive(Debug, Default)]
struct LxHeader {
    name: String,
    description: String,
    version: String,
    author: String,
    homepage: String,
}

/// 解析 LX 自定义源头部注释里的 `@name / @description / @version / @author / @homepage`。
fn parse_header(script: &str) -> Option<LxHeader> {
    let trimmed = script.trim_start_matches('\u{feff}').trim_start();
    let rest = trimmed.strip_prefix("/*")?;
    let end = rest.find("*/")?;
    let block = &rest[..end];
    let mut header = LxHeader::default();
    for line in block.lines() {
        let line = line.trim().trim_start_matches('*').trim();
        let Some(field) = line.strip_prefix('@') else {
            continue;
        };
        let (key, value) = match field.split_once(char::is_whitespace) {
            Some((key, value)) => (key, value.trim()),
            None => (field, ""),
        };
        if value.is_empty() {
            continue;
        }
        match key {
            "name" => header.name = value.to_string(),
            "description" => header.description = value.to_string(),
            "version" => header.version = value.to_string(),
            "author" => header.author = value.to_string(),
            "homepage" => header.homepage = value.to_string(),
            _ => {}
        }
    }
    if header.name.is_empty() {
        return None;
    }
    Some(header)
}

fn truncate_chars(value: &str, max_chars: usize) -> String {
    value.chars().take(max_chars).collect()
}

pub struct LxStore {
    dir: PathBuf,
    index_path: PathBuf,
    sources: Mutex<Vec<LxSourceMeta>>,
    scripts_cache: Mutex<HashMap<String, String>>,
}

impl LxStore {
    pub fn open(dir: &Path) -> AppResult<Self> {
        let dir = dir.join("lx_sources");
        std::fs::create_dir_all(&dir)?;
        let index_path = dir.join("index.json");
        let sources = match std::fs::read_to_string(&index_path) {
            Ok(text) => serde_json::from_str::<Vec<LxSourceMeta>>(&text).unwrap_or_default(),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(error) => return Err(error.into()),
        };
        Ok(Self {
            dir,
            index_path,
            sources: Mutex::new(sources),
            scripts_cache: Mutex::new(HashMap::new()),
        })
    }

    fn save(&self, sources: &[LxSourceMeta]) -> AppResult<()> {
        let text = serde_json::to_string_pretty(sources)
            .map_err(|error| AppError::Lx(format!("无法保存音源配置：{error}")))?;
        std::fs::write(&self.index_path, text)?;
        Ok(())
    }

    pub fn list(&self) -> Vec<LxSourceMeta> {
        self.sources.lock().clone()
    }

    pub fn get(&self, id: &str) -> Option<LxSourceMeta> {
        self.sources
            .lock()
            .iter()
            .find(|source| source.id == id)
            .cloned()
    }

    fn script_path(&self, id: &str) -> Option<PathBuf> {
        // id 只允许 UUID 字符，避免路径穿越
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return None;
        }
        Some(self.dir.join(format!("{id}.js")))
    }

    pub fn script(&self, id: &str) -> Option<String> {
        if let Some(cached) = self.scripts_cache.lock().get(id).cloned() {
            return Some(cached);
        }
        let path = self.script_path(id)?;
        let content = std::fs::read_to_string(path).ok()?;
        self.scripts_cache
            .lock()
            .insert(id.to_owned(), content.clone());
        Some(content)
    }

    pub fn import(&self, script: &str) -> AppResult<LxSourceMeta> {
        if script.len() > MAX_SCRIPT_BYTES {
            return Err(AppError::Lx("音源脚本过大".into()));
        }
        let header =
            parse_header(script).ok_or_else(|| AppError::Lx("脚本头部缺少 @name 信息".into()))?;
        let name = truncate_chars(&header.name, MAX_NAME_CHARS);
        let mut sources = self.sources.lock();
        let existing = sources.iter().position(|source| source.name == name);
        let id = match existing {
            Some(index) => sources[index].id.clone(),
            None => uuid::Uuid::new_v4().simple().to_string(),
        };
        let path = self
            .script_path(&id)
            .ok_or_else(|| AppError::Lx("音源 ID 无效".into()))?;
        std::fs::write(&path, script)?;
        let mut meta = LxSourceMeta {
            id: id.clone(),
            name,
            description: truncate_chars(&header.description, 160),
            version: truncate_chars(&header.version, 32),
            author: truncate_chars(&header.author, 64),
            homepage: truncate_chars(&header.homepage, 256),
            enabled: true,
            platforms: BTreeMap::new(),
        };
        match existing {
            Some(index) => {
                meta.enabled = sources[index].enabled;
                sources[index] = meta.clone();
            }
            None => sources.push(meta.clone()),
        }
        self.save(sources.as_slice())?;
        self.scripts_cache.lock().insert(id, script.to_owned());
        Ok(meta)
    }

    pub fn remove(&self, id: &str) -> AppResult<()> {
        let mut sources = self.sources.lock();
        let Some(index) = sources.iter().position(|source| source.id == id) else {
            return Err(AppError::Lx("音源不存在".into()));
        };
        if let Some(path) = self.script_path(id) {
            match std::fs::remove_file(path) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => return Err(error.into()),
            }
        }
        sources.remove(index);
        self.save(sources.as_slice())?;
        self.scripts_cache.lock().remove(id);
        Ok(())
    }

    pub fn set_enabled(&self, id: &str, enabled: bool) -> AppResult<LxSourceMeta> {
        let mut sources = self.sources.lock();
        let source = sources
            .iter_mut()
            .find(|source| source.id == id)
            .ok_or_else(|| AppError::Lx("音源不存在".into()))?;
        source.enabled = enabled;
        let updated = source.clone();
        self.save(sources.as_slice())?;
        Ok(updated)
    }

    pub fn set_platforms(
        &self,
        id: &str,
        platforms: BTreeMap<String, LxPlatformCaps>,
    ) -> AppResult<LxSourceMeta> {
        let sanitized: BTreeMap<String, LxPlatformCaps> = platforms
            .into_iter()
            .filter(|(key, _)| ALLOWED_SOURCES.contains(&key.as_str()))
            .map(|(key, caps)| {
                let actions = caps
                    .actions
                    .into_iter()
                    .filter(|action| ALLOWED_ACTIONS.contains(&action.as_str()))
                    .collect();
                let qualitys = caps
                    .qualitys
                    .into_iter()
                    .filter(|quality| ALLOWED_QUALITYS.contains(&quality.as_str()))
                    .collect();
                (
                    key,
                    LxPlatformCaps {
                        name: caps.name.map(|name| truncate_chars(&name, 64)),
                        actions,
                        qualitys,
                    },
                )
            })
            .collect();
        let mut sources = self.sources.lock();
        let source = sources
            .iter_mut()
            .find(|source| source.id == id)
            .ok_or_else(|| AppError::Lx("音源不存在".into()))?;
        source.platforms = sanitized;
        let updated = source.clone();
        self.save(sources.as_slice())?;
        Ok(updated)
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
    fn parses_header_metadata() {
        let header = parse_header(SCRIPT).expect("header");
        assert_eq!(header.name, "测试音源");
        assert_eq!(header.description, "仅用于测试");
        assert_eq!(header.version, "1.0.0");
        assert_eq!(header.author, "musicpe");
        assert_eq!(header.homepage, "https://example.com");
        assert!(parse_header("const a = 1").is_none());
    }

    #[test]
    fn store_import_list_toggle_remove_and_cache() {
        let dir = tempfile::tempdir().unwrap();
        let store = LxStore::open(dir.path()).unwrap();
        let meta = store.import(SCRIPT).unwrap();
        assert_eq!(meta.name, "测试音源");
        assert!(meta.enabled);
        assert_eq!(store.list().len(), 1);
        assert!(store.script(&meta.id).unwrap().contains("EVENT_NAMES"));

        // 删除磁盘文件后仍可命中内存缓存，移除后失效
        std::fs::remove_file(store.script_path(&meta.id).unwrap()).unwrap();
        assert!(store.script(&meta.id).unwrap().contains("EVENT_NAMES"));

        let disabled = store.set_enabled(&meta.id, false).unwrap();
        assert!(!disabled.enabled);
        let platforms = BTreeMap::from([(
            "tx".to_string(),
            LxPlatformCaps {
                name: Some("QQ".into()),
                actions: vec!["musicUrl".into()],
                qualitys: vec!["320k".into(), "bad".into()],
            },
        )]);
        let updated = store.set_platforms(&meta.id, platforms).unwrap();
        assert_eq!(updated.platforms["tx"].qualitys, vec!["320k".to_string()]);

        store.remove(&meta.id).unwrap();
        assert!(store.list().is_empty());
        assert!(store.script(&meta.id).is_none());
    }

    #[test]
    fn import_dedups_by_truncated_name() {
        let dir = tempfile::tempdir().unwrap();
        let store = LxStore::open(dir.path()).unwrap();
        let long_name_a = format!("{}AAA", "a".repeat(MAX_NAME_CHARS));
        let long_name_b = format!("{}BBB", "a".repeat(MAX_NAME_CHARS));
        let script_a = format!("/**\n * @name {long_name_a}\n * @version 1.0\n */\nconsole.log(1)");
        let script_b = format!("/**\n * @name {long_name_b}\n * @version 2.0\n */\nconsole.log(2)");

        let first = store.import(&script_a).unwrap();
        let second = store.import(&script_b).unwrap();
        assert_eq!(first.id, second.id);
        assert_eq!(store.list().len(), 1);
        assert_eq!(second.version, "2.0");
        assert!(store.script(&first.id).unwrap().contains("console.log(2)"));
    }
}
