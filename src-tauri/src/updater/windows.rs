//! Windows 应用更新资产选择与后台覆盖安装脚本生成。

use std::path::Path;
#[cfg(target_os = "windows")]
use std::time::Duration;

use super::{ReleaseAsset, ReleaseManifest};
#[cfg(target_os = "windows")]
use super::DOWNLOAD_FAILED;
#[cfg(target_os = "windows")]
use crate::{AppError, AppResult};

/// 非便携版且同级存在 NSIS 卸载器时视为安装版
#[cfg(any(target_os = "windows", test))]
pub(crate) fn is_installed_dir(exe_dir: &Path) -> bool {
    if crate::portable_root_in(exe_dir).is_some() {
        return false;
    }
    exe_dir.join("uninstall.exe").is_file()
}

#[cfg(target_os = "windows")]
pub(super) fn is_windows_installed() -> bool {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(is_installed_dir))
        .unwrap_or(false)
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

#[cfg(target_os = "windows")]
fn windows_cmd_exe() -> std::ffi::OsString {
    std::env::var_os("ComSpec")
        .unwrap_or_else(|| std::ffi::OsString::from(r"C:\Windows\System32\cmd.exe"))
}

#[cfg(target_os = "windows")]
fn wait_for_pid_script(pid: u32) -> String {
    format!(
        "set \"TRY=0\"\r\n\
         :wait\r\n\
         tasklist /FI \"PID eq {pid}\" /NH 2>nul | find \"{pid}\" >nul\r\n\
         if errorlevel 1 goto ready\r\n\
         set /a TRY+=1\r\n\
         if %TRY% GEQ 30 goto ready\r\n\
         ping -n 2 127.0.0.1 >nul\r\n\
         goto wait\r\n\
         :ready\r\n\
         ping -n 2 127.0.0.1 >nul\r\n"
    )
}

#[cfg(target_os = "windows")]
fn windows_nsis_update_script(
    target: &Path,
    install_dir: &Path,
    package: &Path,
    log: &Path,
    pid: u32,
) -> String {
    let target = target.display();
    let install_dir = install_dir.display();
    let package = package.display();
    let log = log.display();
    let wait = wait_for_pid_script(pid);
    format!(
        "@echo off\r\n\
         chcp 65001 >nul\r\n\
         set \"TARGET={target}\"\r\n\
         set \"PKG={package}\"\r\n\
         set \"LOG={log}\"\r\n\
         echo [%date% %time%] wait pid {pid} > \"%LOG%\"\r\n\
         {wait}\
         echo [%date% %time%] run nsis >> \"%LOG%\"\r\n\
         start \"\" /WAIT \"%PKG%\" /S /UPDATE /D={install_dir}\r\n\
         set \"EC=%errorlevel%\"\r\n\
         echo [%date% %time%] nsis exit=%EC% >> \"%LOG%\"\r\n\
         if \"%EC%\"==\"0\" del \"%PKG%\" >nul 2>&1\r\n\
         start \"\" \"%TARGET%\"\r\n\
         (goto) 2>nul & del \"%~f0\"\r\n"
    )
}

#[cfg(target_os = "windows")]
fn windows_update_script(target: &Path, package: &Path, pid: u32) -> String {
    let target = target.display();
    let package = package.display();
    let wait = wait_for_pid_script(pid);
    format!(
        "@echo off\r\n\
         chcp 65001 >nul\r\n\
         set \"TARGET={target}\"\r\n\
         set \"PKG={package}\"\r\n\
         set \"BAK=%TARGET%.bak\"\r\n\
         {wait}\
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

/// 用后台脚本等待旧进程退出后执行 NSIS 覆盖安装或替换单文件并重启
#[cfg(target_os = "windows")]
#[allow(clippy::zombie_processes)] // 更新脚本需在旧进程退出后独立运行，不等待其结束
pub(super) fn launch_update(
    app: &tauri::AppHandle,
    package: &Path,
    use_installer: bool,
) -> AppResult<&'static str> {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let current_exe = std::env::current_exe()
        .map_err(|_| AppError::Update("无法定位当前程序，请手动重启后重试".into()))?;
    let pid = std::process::id();
    let dir = package
        .parent()
        .ok_or_else(|| AppError::Update(DOWNLOAD_FAILED.into()))?;
    let (script_name, script, message) = if use_installer {
        let install_dir = current_exe
            .parent()
            .ok_or_else(|| AppError::Update(DOWNLOAD_FAILED.into()))?;
        (
            "apply-nsis-update.cmd",
            windows_nsis_update_script(&current_exe, install_dir, package, &dir.join("update.log"), pid),
            "正在静默更新并重启",
        )
    } else {
        (
            "apply-update.cmd",
            windows_update_script(&current_exe, package, pid),
            "正在更新并重启",
        )
    };
    let script_path = dir.join(script_name);
    std::fs::write(&script_path, script)
        .map_err(|_| AppError::Update("无法写入更新脚本，请重试".into()))?;

    std::process::Command::new(windows_cmd_exe())
        .arg("/C")
        .arg(&script_path)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|_| AppError::Update("无法启动更新程序，请重试".into()))?;

    // 先让 IPC 正常返回结果，再退出进程交给脚本执行更新
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(350)).await;
        handle.exit(0);
    });
    Ok(message)
}

#[cfg(test)]
mod tests {
    use super::*;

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
        let target = Path::new(r"C:\App\Opal.exe");
        let install_dir = Path::new(r"C:\App");
        let package = Path::new(r"C:\App\data\updates\Opal-v0.2.0-setup.exe");
        let log = Path::new(r"C:\App\data\updates\update.log");
        let script = windows_nsis_update_script(target, install_dir, package, log, 4321);
        assert!(script.contains(r#"/S /UPDATE /D=C:\App"#));
        assert!(!script.contains(r#"/D=C:\App\""#));
        assert!(script.contains("PID eq 4321"));
        assert!(script.contains(r#"start "" "%TARGET%""#));
        assert!(script.contains("update.log"));
    }
}
