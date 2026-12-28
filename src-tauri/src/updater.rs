//! 应用更新：GitHub Releases 清单检测、流式下载、SHA-256 校验与原生安装。

use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{Emitter, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::{AppError, AppResult};

pub const UPDATE_MANIFEST_URL: &str =
    "https://github.com/pureWeather/Opal/releases/latest/download/latest.json";

const DOWNLOAD_FAILED: &str = "下载更新失败，请重试";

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

/// 非便携版且同级存在 NSIS 卸载器时视为安装版
#[cfg(any(target_os = "windows", test))]
pub(crate) fn is_installed_dir(exe_dir: &std::path::Path) -> bool {
    if crate::portable_root_in(exe_dir).is_some() {
        return false;
    }
    exe_dir.join("uninstall.exe").is_file()
}

fn is_windows_installed() -> bool {
    #[cfg(target_os = "windows")]
    {
        std::env::current_exe()
            .ok()
            .and_then(|exe| exe.parent().map(is_installed_dir))
            .unwrap_or(false)
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

/// 安装版优先用 NSIS 安装包，否则回退到单文件便携包
pub(crate) fn select_windows_asset(
    manifest: &ReleaseManifest,
    installed: bool,
) -> Option<(&ReleaseAsset, &'static str)> {
    if installed {
        let installer = manifest.windows_installer.as_ref();
        let fallback = manifest.windows.as_ref();
        return installer
            .map(|asset| (asset, "installer"))
            .or_else(|| fallback.map(|asset| (asset, "portable")));
    }
    manifest
        .windows
        .as_ref()
        .map(|asset| (asset, "portable"))
}

pub async fn check_update() -> AppResult<UpdateCheckResult> {
    let current = current_version();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(format!("Opal/{current}"))
        .build()
        .map_err(|_| AppError::Update("检查更新失败，请检查网络连接".into()))?;
    let response = client
        .get(UPDATE_MANIFEST_URL)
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
        match select_windows_asset(&manifest, is_windows_installed()) {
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
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(30))
            .user_agent(format!("Opal/{}", current_version()))
            .build()
            .map_err(|_| AppError::Update(DOWNLOAD_FAILED.into()))?;
        let response = client
            .get(url.as_str())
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
        if use_installer {
            launch_windows_nsis_update(app, &final_path)?;
            return Ok(UpdateInstallOutcome {
                status: "installing".into(),
                message: "正在静默更新并重启".into(),
            });
        }
        launch_windows_self_update(app, &final_path)?;
        Ok(UpdateInstallOutcome {
            status: "installing".into(),
            message: "正在更新并重启".into(),
        })
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (size, use_installer);
        Err(AppError::Update("当前平台无需手动重启安装".into()))
    }
}

#[cfg(target_os = "windows")]
fn windows_cmd_exe() -> std::ffi::OsString {
    std::env::var_os("ComSpec").unwrap_or_else(|| std::ffi::OsString::from(r"C:\Windows\System32\cmd.exe"))
}

/// 用后台脚本等待旧进程退出后调用 NSIS 静默覆盖安装到当前目录并重启
#[cfg(target_os = "windows")]
#[allow(clippy::zombie_processes)] // 更新脚本需在旧进程退出后独立运行，不等待其结束
fn launch_windows_nsis_update(app: &tauri::AppHandle, package: &std::path::Path) -> AppResult<()> {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let current_exe = std::env::current_exe()
        .map_err(|_| AppError::Update("无法定位当前程序，请手动重启后重试".into()))?;
    let install_dir = current_exe
        .parent()
        .ok_or_else(|| AppError::Update(DOWNLOAD_FAILED.into()))?;
    let pid = std::process::id();
    let dir = package
        .parent()
        .ok_or_else(|| AppError::Update(DOWNLOAD_FAILED.into()))?;
    let script_path = dir.join("apply-nsis-update.cmd");
    std::fs::write(
        &script_path,
        windows_nsis_update_script(&current_exe, install_dir, package, &dir.join("update.log"), pid),
    )
    .map_err(|_| AppError::Update("无法写入更新脚本，请重试".into()))?;

    std::process::Command::new(windows_cmd_exe())
        .arg("/C")
        .arg(&script_path)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|_| AppError::Update("无法启动更新程序，请重试".into()))?;

    // 先让 IPC 正常返回结果，再退出进程交给脚本静默安装
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(350)).await;
        handle.exit(0);
    });
    Ok(())
}

#[cfg(target_os = "windows")]
fn windows_nsis_update_script(
    target: &std::path::Path,
    install_dir: &std::path::Path,
    package: &std::path::Path,
    log: &std::path::Path,
    pid: u32,
) -> String {
    let target = target.display();
    let install_dir = install_dir.display();
    let package = package.display();
    let log = log.display();
    format!(
        "@echo off\r\n\
         chcp 65001 >nul\r\n\
         set \"TARGET={target}\"\r\n\
         set \"PKG={package}\"\r\n\
         set \"LOG={log}\"\r\n\
         set \"TRY=0\"\r\n\
         echo [%date% %time%] wait pid {pid} > \"%LOG%\"\r\n\
         :wait\r\n\
         tasklist /FI \"PID eq {pid}\" /NH 2>nul | find \"{pid}\" >nul\r\n\
         if errorlevel 1 goto ready\r\n\
         set /a TRY+=1\r\n\
         if %TRY% GEQ 30 goto ready\r\n\
         ping -n 2 127.0.0.1 >nul\r\n\
         goto wait\r\n\
         :ready\r\n\
         ping -n 2 127.0.0.1 >nul\r\n\
         echo [%date% %time%] run nsis >> \"%LOG%\"\r\n\
         start \"\" /WAIT \"%PKG%\" /S /UPDATE /D={install_dir}\r\n\
         set \"EC=%errorlevel%\"\r\n\
         echo [%date% %time%] nsis exit=%EC% >> \"%LOG%\"\r\n\
         if \"%EC%\"==\"0\" del \"%PKG%\" >nul 2>&1\r\n\
         start \"\" \"%TARGET%\"\r\n\
         (goto) 2>nul & del \"%~f0\"\r\n"
    )
}

/// 用后台脚本等待旧进程退出后替换可执行文件并重新启动
#[cfg(target_os = "windows")]
#[allow(clippy::zombie_processes)] // 更新脚本需在旧进程退出后独立运行，不等待其结束
fn launch_windows_self_update(app: &tauri::AppHandle, package: &std::path::Path) -> AppResult<()> {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let current_exe = std::env::current_exe()
        .map_err(|_| AppError::Update("无法定位当前程序，请手动重启后重试".into()))?;
    let pid = std::process::id();
    let dir = package
        .parent()
        .ok_or_else(|| AppError::Update(DOWNLOAD_FAILED.into()))?;
    let script_path = dir.join("apply-update.cmd");
    std::fs::write(&script_path, windows_update_script(&current_exe, package, pid))
        .map_err(|_| AppError::Update("无法写入更新脚本，请重试".into()))?;

    std::process::Command::new(windows_cmd_exe())
        .arg("/C")
        .arg(&script_path)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|_| AppError::Update("无法启动更新程序，请重试".into()))?;

    // 先让 IPC 正常返回结果，再退出进程交给脚本替换文件
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(350)).await;
        handle.exit(0);
    });
    Ok(())
}

#[cfg(target_os = "windows")]
fn windows_update_script(
    target: &std::path::Path,
    package: &std::path::Path,
    pid: u32,
) -> String {
    let target = target.display();
    let package = package.display();
    format!(
        "@echo off\r\n\
         chcp 65001 >nul\r\n\
         set \"TARGET={target}\"\r\n\
         set \"PKG={package}\"\r\n\
         set \"BAK=%TARGET%.bak\"\r\n\
         set \"TRY=0\"\r\n\
         :wait\r\n\
         tasklist /FI \"PID eq {pid}\" /NH 2>nul | find \"{pid}\" >nul\r\n\
         if errorlevel 1 goto ready\r\n\
         set /a TRY+=1\r\n\
         if %TRY% GEQ 30 goto ready\r\n\
         ping -n 2 127.0.0.1 >nul\r\n\
         goto wait\r\n\
         :ready\r\n\
         ping -n 2 127.0.0.1 >nul\r\n\
         copy /Y \"%TARGET%\" \"%BAK%\" >nul\r\n\
         set \"TRY=0\"\r\n\
         :copy\r\n\
         copy /Y \"%PKG%\" \"%TARGET%\" >nul\r\n\
         if not errorlevel 1 goto done\r\n\
         set /a TRY+=1\r\n\
         if %TRY% GEQ 30 goto rollback\r\n\
         ping -n 2 127.0.0.1 >nul\r\n\
         goto copy\r\n\
         :rollback\r\n\
         copy /Y \"%BAK%\" \"%TARGET%\" >nul\r\n\
         del \"%BAK%\" >nul 2>&1\r\n\
         del \"%PKG%\" >nul 2>&1\r\n\
         goto end\r\n\
         :done\r\n\
         del \"%BAK%\" >nul 2>&1\r\n\
         del \"%PKG%\" >nul 2>&1\r\n\
         start \"\" \"%TARGET%\"\r\n\
         :end\r\n\
         (goto) 2>nul & del \"%~f0\"\r\n"
    )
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
        assert_eq!(manifest.android.expect("android").url, "https://example.com/MusicPe.apk");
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
    fn selects_windows_asset_by_install_kind() {
        let both: ReleaseManifest = serde_json::from_str(
            r#"{
                "version": "0.2.0",
                "windows": { "url": "https://example.com/portable.exe", "sha256": "aa" },
                "windowsInstaller": { "url": "https://example.com/setup.exe", "sha256": "bb" }
            }"#,
        )
        .expect("both");
        let (asset, kind) = select_windows_asset(&both, true).expect("installed picks installer");
        assert_eq!(asset.url, "https://example.com/setup.exe");
        assert_eq!(kind, "installer");
        let (asset, kind) = select_windows_asset(&both, false).expect("portable picks portable");
        assert_eq!(asset.url, "https://example.com/portable.exe");
        assert_eq!(kind, "portable");

        let portable_only: ReleaseManifest = serde_json::from_str(
            r#"{
                "version": "0.2.0",
                "windows": { "url": "https://example.com/portable.exe", "sha256": "aa" }
            }"#,
        )
        .expect("portable_only");
        let (asset, kind) =
            select_windows_asset(&portable_only, true).expect("installed falls back");
        assert_eq!(asset.url, "https://example.com/portable.exe");
        assert_eq!(kind, "portable");
        let (asset, kind) = select_windows_asset(&portable_only, false).expect("portable");
        assert_eq!(asset.url, "https://example.com/portable.exe");
        assert_eq!(kind, "portable");

        let none: ReleaseManifest =
            serde_json::from_str(r#"{ "version": "0.2.0" }"#).expect("none");
        assert!(select_windows_asset(&none, true).is_none());
        assert!(select_windows_asset(&none, false).is_none());
    }

    #[test]
    fn detects_installed_and_portable_dirs() {
        let dir = tempfile::tempdir().expect("tempdir");
        assert!(crate::portable_root_in(dir.path()).is_none());
        assert!(!is_installed_dir(dir.path()));

        std::fs::write(dir.path().join("uninstall.exe"), b"").expect("uninstall");
        assert!(is_installed_dir(dir.path()));
        assert!(crate::portable_root_in(dir.path()).is_none());

        std::fs::write(dir.path().join("portable"), b"").expect("portable");
        assert_eq!(
            crate::portable_root_in(dir.path()),
            Some(dir.path().to_path_buf())
        );
        assert!(!is_installed_dir(dir.path()));

        let other = tempfile::tempdir().expect("tempdir");
        std::fs::write(other.path().join("portable.flag"), b"").expect("flag");
        assert_eq!(
            crate::portable_root_in(other.path()),
            Some(other.path().to_path_buf())
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn nsis_update_script_is_silent_and_restarts() {
        let target = std::path::Path::new(r"C:\App\Opal.exe");
        let install_dir = std::path::Path::new(r"C:\App");
        let package = std::path::Path::new(r"C:\App\data\updates\Opal-v0.2.0-setup.exe");
        let log = std::path::Path::new(r"C:\App\data\updates\update.log");
        let script = windows_nsis_update_script(target, install_dir, package, log, 4321);
        assert!(script.contains(r#"/S /UPDATE /D=C:\App"#));
        assert!(!script.contains(r#"/D=C:\App\""#));
        assert!(script.contains("PID eq 4321"));
        assert!(script.contains(r#"start "" "%TARGET%""#));
        assert!(script.contains("update.log"));
    }

    #[test]
    fn update_futures_stay_small_on_stack() {
        let sha_fut = file_matches_sha256(std::path::Path::new("x"), "");
        assert!(std::mem::size_of_val(&sha_fut) <= 1024);
        let chk_fut = check_update();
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
