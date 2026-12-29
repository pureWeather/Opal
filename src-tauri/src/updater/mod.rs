//! 应用更新：GitHub Releases 清单检测、流式下载、SHA-256 校验与原生安装。

#[cfg(any(target_os = "windows", test))]
mod windows;

use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::Emitter;
#[cfg(any(target_os = "android", target_os = "windows"))]
use tauri::Manager;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::{AppError, AppResult};

pub const UPDATE_MANIFEST_URL: &str =
    "https://github.com/pureWeather/Opal/releases/latest/download/latest.json";

pub(super) const DOWNLOAD_FAILED: &str = "下载更新失败，请重试";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseAsset {
    pub url: String,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseManifest {
    pub version: String,
    #[serde(default)]
    pub notes: String,
    pub published_at: Option<String>,
    pub android: Option<ReleaseAsset>,
    pub windows: Option<ReleaseAsset>,
    #[serde(default)]
    pub windows_installer: Option<ReleaseAsset>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub notes: String,
    pub published_at: Option<String>,
    pub download_url: Option<String>,
    pub sha256: Option<String>,
    pub install_kind: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub downloaded: u64,
    pub total: Option<u64>,
    pub percent: u8,
    pub stage: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstallOutcome {
    pub status: String,
    pub message: String,
}

pub fn current_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let core = raw
        .trim()
        .trim_start_matches(['v', 'V'])
        .split(['-', '+'])
        .next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let patch = parts.next()?.parse().ok()?;
    Some((major, minor, patch))
}

fn is_newer(latest: &str, current: &str) -> bool {
    match (parse_semver(latest), parse_semver(current)) {
        (Some(latest), Some(current)) => latest > current,
        _ => false,
    }
}

fn validate_sha256(hex_str: &str) -> bool {
    hex_str.len() == 64 && hex_str.bytes().all(|b| b.is_ascii_hexdigit())
}

fn progress(downloaded: u64, total: Option<u64>, stage: &str) -> UpdateProgress {
    let percent = match total {
        Some(total) if total > 0 => (downloaded.saturating_mul(100) / total).min(100) as u8,
        _ => 0,
    };
    UpdateProgress {
        downloaded,
        total,
        percent,
        stage: stage.to_string(),
    }
}

fn package_extension() -> &'static str {
    if cfg!(target_os = "android") {
        "apk"
    } else if cfg!(target_os = "windows") {
        "exe"
    } else {
        "bin"
    }
}

pub async fn check_update(client: &reqwest::Client) -> AppResult<UpdateCheckResult> {
    let current = current_version();
    let response = client
        .get(UPDATE_MANIFEST_URL)
        .header(reqwest::header::USER_AGENT, format!("Opal/{current}"))
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|_| AppError::Update("检查更新失败，请检查网络连接".into()))?;

    // 仓库还没有发布 Release 时视为无更新，避免首次使用就报错
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(UpdateCheckResult {
            current_version: current.clone(),
            latest_version: current,
            has_update: false,
            notes: String::new(),
            published_at: None,
            download_url: None,
            sha256: None,
            install_kind: None,
        });
    }

    let manifest: ReleaseManifest = response
        .json()
        .await
        .map_err(|_| AppError::Update("检查更新失败，请检查网络连接".into()))?;

    // 按编译目标平台选择对应安装包资产
    let (asset, install_kind) = if cfg!(target_os = "android") {
        (manifest.android.as_ref(), Some("apk"))
    } else if cfg!(target_os = "windows") {
        #[cfg(target_os = "windows")]
        let installed = windows::is_windows_installed();
        #[cfg(not(target_os = "windows"))]
        let installed = false;
        match windows::select_windows_asset(&manifest, installed) {
            Some((asset, kind)) => (Some(asset), Some(kind)),
            None => (None, None),
        }
    } else {
        (None, None)
    };

    let asset = asset.filter(|a| a.url.starts_with("https://") && validate_sha256(&a.sha256));
    let has_update = is_newer(&manifest.version, &current) && asset.is_some();
    let asset = if has_update { asset } else { None };
    let download_url = asset.map(|a| a.url.clone());
    let sha256 = asset.map(|a| a.sha256.clone());
    let install_kind = asset.and(install_kind).map(str::to_string);

    Ok(UpdateCheckResult {
        current_version: current,
        latest_version: manifest.version,
        has_update,
        notes: manifest.notes,
        published_at: manifest.published_at,
        download_url,
        sha256,
        install_kind,
    })
}

async fn file_matches_sha256(path: &std::path::Path, expected: &str) -> bool {
    let Ok(mut file) = tokio::fs::File::open(path).await else {
        return false;
    };
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        match file.read(&mut buf).await {
            Ok(0) => break,
            Ok(n) => hasher.update(&buf[..n]),
            Err(_) => return false,
        }
    }
    hex::encode(hasher.finalize()).eq_ignore_ascii_case(expected)
}

fn resolve_package_location(
    app: &tauri::AppHandle,
    version: &str,
    install_kind: Option<&str>,
) -> AppResult<(std::path::PathBuf, String, bool)> {
    let dir = match crate::portable_root() {
        Some(root) => root.join("data").join("updates"),
        None => app.path().app_cache_dir()?.join("updates"),
    };
    let safe_version: String = version
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    let use_installer =
        cfg!(target_os = "windows") && matches!(install_kind, Some("installer"));
    let file_name = if use_installer {
        format!("Opal-v{safe_version}-setup.exe")
    } else {
        format!("Opal-v{safe_version}.{}", package_extension())
    };
    Ok((dir, file_name, use_installer))
}

pub async fn install_update(
    app: &tauri::AppHandle,
    client: &reqwest::Client,
    url: String,
    sha256: String,
    version: String,
    install_kind: Option<String>,
) -> AppResult<UpdateInstallOutcome> {
    if !url.starts_with("https://") || !validate_sha256(&sha256) {
        return Err(AppError::Update("更新包信息无效".into()));
    }

    let (dir, file_name, _use_installer) =
        resolve_package_location(app, &version, install_kind.as_deref())?;
    tokio::fs::create_dir_all(&dir).await?;
    let final_path = dir.join(&file_name);
    let part_path = dir.join(format!("{file_name}.part"));

    // 首次授权后二次点击安装时，直接复用已校验通过的本地缓存包避免重复下载
    let cached_ready = file_matches_sha256(&final_path, &sha256).await;
    let (downloaded, total) = if cached_ready {
        let size = tokio::fs::metadata(&final_path)
            .await
            .map(|m| m.len())
            .unwrap_or(0);
        (size, Some(size))
    } else {
        // 下载大包时覆盖共享客户端的短请求超时
        let response = client
            .get(url.as_str())
            .header(reqwest::header::USER_AGENT, format!("Opal/{}", current_version()))
            .timeout(Duration::from_secs(600))
            .send()
            .await
            .map_err(|_| AppError::Update(DOWNLOAD_FAILED.into()))?;
        if !response.status().is_success() {
            return Err(AppError::Update(DOWNLOAD_FAILED.into()));
        }

        let total = response.content_length();
        let _ = app.emit("update:progress", progress(0, total, "downloading"));
        let mut hasher = Sha256::new();
        let mut downloaded: u64 = 0;
        let mut last_emit = Instant::now();
        {
            // 写入结束后立即关闭文件，保证下面可以原子重命名
            let mut file = tokio::fs::File::create(&part_path)
                .await
                .map_err(|_| AppError::Update(DOWNLOAD_FAILED.into()))?;
            let mut stream = std::pin::pin!(response.bytes_stream());
            while let Some(chunk) = stream.next().await {
                let chunk = chunk.map_err(|_| AppError::Update(DOWNLOAD_FAILED.into()))?;
                hasher.update(&chunk[..]);
                downloaded += chunk.len() as u64;
                file.write_all(&chunk)
                    .await
                    .map_err(|_| AppError::Update(DOWNLOAD_FAILED.into()))?;
                if last_emit.elapsed() >= Duration::from_millis(100) {
                    let _ = app.emit("update:progress", progress(downloaded, total, "downloading"));
                    last_emit = Instant::now();
                }
            }
            file.flush()
                .await
                .map_err(|_| AppError::Update(DOWNLOAD_FAILED.into()))?;
        }
        let _ = app.emit("update:progress", progress(downloaded, total, "downloading"));

        let _ = app.emit(
            "update:progress",
            UpdateProgress {
                downloaded,
                total,
                percent: 100,
                stage: "verifying".into(),
            },
        );
        if !hex::encode(hasher.finalize()).eq_ignore_ascii_case(&sha256) {
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err(AppError::Update("安装包校验失败，请重试".into()));
        }

        tokio::fs::rename(&part_path, &final_path)
            .await
            .map_err(|_| AppError::Update(DOWNLOAD_FAILED.into()))?;
        (downloaded, total)
    };
    #[cfg(target_os = "android")]
    {
        let _ = app.emit(
            "update:progress",
            UpdateProgress {
                downloaded,
                total,
                percent: 100,
                stage: "installing".into(),
            },
        );
        let outcome = app
            .state::<crate::mobile_audio::MobileAudio<tauri::Wry>>()
            .install_apk(crate::mobile_audio::InstallApkPayload {
                path: final_path.to_string_lossy().into_owned(),
            })
            .await
            .map_err(AppError::Update)?;
        Ok(UpdateInstallOutcome {
            status: outcome.status,
            message: outcome.message,
        })
    }

    #[cfg(target_os = "windows")]
    {
        let _ = app.emit(
            "update:progress",
            UpdateProgress {
                downloaded,
                total,
                percent: 100,
                stage: "ready".into(),
            },
        );
        Ok(UpdateInstallOutcome {
            status: "ready_to_restart".into(),
            message: "更新已就绪".into(),
        })
    }

    #[cfg(not(any(target_os = "android", target_os = "windows")))]
    {
        let _ = (downloaded, total);
        Err(AppError::Update("当前平台暂不支持应用内自动安装".into()))
    }
}

pub async fn apply_update(
    app: &tauri::AppHandle,
    sha256: String,
    version: String,
    install_kind: Option<String>,
) -> AppResult<UpdateInstallOutcome> {
    if !validate_sha256(&sha256) {
        return Err(AppError::Update("更新包信息无效".into()));
    }
    let (dir, file_name, use_installer) =
        resolve_package_location(app, &version, install_kind.as_deref())?;
    let final_path = dir.join(&file_name);
    if !file_matches_sha256(&final_path, &sha256).await {
        return Err(AppError::Update("更新包已失效，请重新下载".into()));
    }
    let size = tokio::fs::metadata(&final_path)
        .await
        .map(|m| m.len())
        .unwrap_or(0);

    #[cfg(target_os = "windows")]
    {
        let _ = app.emit(
            "update:progress",
            UpdateProgress {
                downloaded: size,
                total: Some(size),
                percent: 100,
                stage: "installing".into(),
            },
        );
        let message = windows::launch_update(app, &final_path, use_installer)?;
        Ok(UpdateInstallOutcome {
            status: "installing".into(),
            message: message.into(),
        })
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (size, use_installer);
        Err(AppError::Update("当前平台无需手动重启安装".into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_semver_handles_prefix_and_suffix() {
        assert_eq!(parse_semver("1.2.3"), Some((1, 2, 3)));
        assert_eq!(parse_semver("v2.0.0"), Some((2, 0, 0)));
        assert_eq!(parse_semver("V0.1.10"), Some((0, 1, 10)));
        assert_eq!(parse_semver("1.4.2-beta.1"), Some((1, 4, 2)));
        assert_eq!(parse_semver("1.4.2+build.7"), Some((1, 4, 2)));
        assert_eq!(parse_semver("1.4"), None);
        assert_eq!(parse_semver("abc"), None);
    }

    #[test]
    fn detects_newer_versions() {
        assert!(is_newer("0.1.1", "0.1.0"));
        assert!(is_newer("1.0.0", "0.9.9"));
        assert!(is_newer("v2.0.0", "1.9.9"));
        assert!(!is_newer("0.1.0", "0.1.0"));
        assert!(!is_newer("0.1.0", "0.2.0"));
        assert!(!is_newer("bad", "0.1.0"));
    }

    #[test]
    fn validates_sha256_shape() {
        let hex_digest = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
        assert!(validate_sha256(hex_digest));
        assert!(validate_sha256(&hex_digest.to_uppercase()));
        assert!(!validate_sha256(&hex_digest[..63]));
        assert!(!validate_sha256(&"z".repeat(64)));
    }

    #[test]
    fn deserializes_manifest() {
        let json = r#"{
            "version": "0.2.0",
            "notes": "修复若干问题",
            "publishedAt": "2026-01-01T00:00:00Z",
            "android": {
                "url": "https://example.com/MusicPe.apk",
                "sha256": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
            },
            "windows": null
        }"#;
        let manifest: ReleaseManifest = serde_json::from_str(json).expect("manifest");
        assert_eq!(manifest.version, "0.2.0");
        assert_eq!(manifest.notes, "修复若干问题");
        assert_eq!(
            manifest.android.expect("android").url,
            "https://example.com/MusicPe.apk"
        );
        assert!(manifest.windows.is_none());

        let minimal: ReleaseManifest =
            serde_json::from_str(r#"{ "version": "1.0.0" }"#).expect("minimal");
        assert!(minimal.notes.is_empty());
        assert!(minimal.published_at.is_none());
        assert!(minimal.windows_installer.is_none());
    }

    #[test]
    fn deserializes_manifest_with_windows_installer() {
        let json = r#"{
            "version": "0.2.0",
            "windows": {
                "url": "https://example.com/Opal-windows-x64-portable.exe",
                "sha256": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
            },
            "windowsInstaller": {
                "url": "https://example.com/Opal-windows-x64-setup.exe",
                "sha256": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
            }
        }"#;
        let manifest: ReleaseManifest = serde_json::from_str(json).expect("manifest");
        assert_eq!(
            manifest.windows_installer.expect("installer").url,
            "https://example.com/Opal-windows-x64-setup.exe"
        );
        assert_eq!(
            manifest.windows.expect("portable").url,
            "https://example.com/Opal-windows-x64-portable.exe"
        );
    }

    #[test]
    fn update_futures_stay_small_on_stack() {
        let sha_fut = file_matches_sha256(std::path::Path::new("x"), "");
        assert!(std::mem::size_of_val(&sha_fut) <= 1024);
        let client = reqwest::Client::new();
        let chk_fut = check_update(&client);
        assert!(std::mem::size_of_val(&chk_fut) <= 4096);
    }

    #[tokio::test]
    async fn file_matches_sha256_verifies_contents() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("payload.bin");
        std::fs::write(&path, b"hello").expect("write");
        assert!(file_matches_sha256(
            &path,
            "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
        )
        .await);
        assert!(!file_matches_sha256(&path, "00").await);
    }
}
