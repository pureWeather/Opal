mod commands;
mod lx;
mod mobile_audio;
#[cfg(target_os = "windows")]
mod platform_win;
mod playback;
mod smtc;
#[cfg(test)]
mod tests;
#[cfg(desktop)]
mod tray;
mod updater;

use std::path::{Path, PathBuf};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
use std::time::Duration;

use parking_lot::Mutex;
#[cfg(test)]
use player_engine::QueueState;
use player_engine::{EngineError, QueueManager, Store, StreamProxy};
use provider_core::{AuthAccount, MusicProvider, Platform, ProviderError};
use provider_netease::NeteaseProvider;
use provider_qqmusic::QqMusicProvider;
use serde::Serialize;
use tauri::Manager;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error(transparent)]
    Engine(#[from] EngineError),
    #[error(transparent)]
    Provider(#[from] ProviderError),
    #[error("窗口操作失败")]
    Window(#[from] tauri::Error),
    #[error("请选择另一平台上可播放的歌曲")]
    InvalidFallback,
    #[error("无法创建应用目录")]
    Directory(#[from] std::io::Error),
    #[error("音频引擎错误：{0}")]
    NativeAudio(String),
    #[error("{0}")]
    Update(String),
    #[error("{0}")]
    Lx(String),
    #[error("{0}")]
    CacheDir(String),
}

impl Serialize for AppError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

pub type AppResult<T> = Result<T, AppError>;

fn build_api_client() -> AppResult<reqwest::Client> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20))
        .pool_idle_timeout(Duration::from_secs(60))
        .build()
        .map_err(|error| AppError::Engine(EngineError::Network(error)))
}

fn build_stream_client() -> AppResult<reqwest::Client> {
    reqwest::Client::builder()
        .gzip(false)
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(30))
        .pool_idle_timeout(Duration::from_secs(60))
        .build()
        .map_err(|error| AppError::Engine(EngineError::Network(error)))
}

pub struct AppState {
    store: Store,
    queue: Mutex<QueueManager>,
    proxy: StreamProxy,
    netease: NeteaseProvider,
    qqmusic: QqMusicProvider,
    lx_store: Arc<lx::LxStore>,
    lx_host: lx::LxHost,
    api_client: reqwest::Client,
    minimize_to_tray: AtomicBool,
}

impl AppState {
    async fn open(dir: &Path) -> AppResult<Self> {
        tokio::fs::create_dir_all(dir).await?;
        let store = Store::open(dir.join("musicpe.db"))?;
        let settings = store.settings()?;
        let initial_queue = store.queue()?;
        let api_client = build_api_client()?;
        let stream_client = build_stream_client()?;
        let lx_store = Arc::new(lx::LxStore::open(dir)?);
        let (lx_host, proxy) = tokio::try_join!(
            lx::LxHost::start_with_client(lx_store.clone(), api_client.clone()),
            async {
                StreamProxy::start_with_client(dir, store.clone(), stream_client)
                    .await
                    .map_err(AppError::from)
            }
        )?;
        let state = Self {
            queue: Mutex::new(QueueManager::new(initial_queue)?),
            proxy,
            netease: NeteaseProvider::with_client(api_client.clone()),
            qqmusic: QqMusicProvider::with_client(api_client.clone()),
            lx_store,
            lx_host,
            api_client,
            minimize_to_tray: AtomicBool::new(settings.minimize_to_tray),
            store,
        };
        state.restore_accounts()?;
        Ok(state)
    }

    fn provider(&self, platform: Platform) -> &dyn MusicProvider {
        match platform {
            Platform::Netease => &self.netease,
            Platform::QqMusic => &self.qqmusic,
        }
    }

    fn restore_accounts(&self) -> AppResult<()> {
        let saved = self.store.accounts()?;
        self.netease.logout();
        self.qqmusic.logout();
        for entry in saved {
            match entry.account.platform {
                Platform::Netease => self.netease.load_session(entry.cookie, entry.account),
                Platform::QqMusic => self.qqmusic.load_session(entry.cookie, entry.account),
            }
        }
        Ok(())
    }

    fn save_account(&self, account: &AuthAccount) -> AppResult<()> {
        let cookie = self
            .provider(account.platform)
            .export_cookie()
            .ok_or(ProviderError::InvalidCookie)?;
        self.store.save_account(account, &cookie)?;
        Ok(())
    }

    /// 先修改内存中的 `QueueManager`（失败时不改变状态），再将快照序列化写入 SQLite。
    #[cfg(test)]
    fn change_queue(
        &self,
        change: impl FnOnce(&mut QueueManager) -> player_engine::Result<()>,
    ) -> AppResult<QueueState> {
        let snapshot = {
            let mut queue = self.queue.lock();
            change(&mut queue)?;
            queue.state().clone()
        };
        self.store.save_queue(&snapshot)?;
        Ok(snapshot)
    }

    fn set_minimize_to_tray(&self, value: bool) {
        self.minimize_to_tray.store(value, Ordering::Relaxed);
    }

    async fn import_backup(&self, json: &str, include_cookies: bool) -> AppResult<()> {
        let store = self.store.clone();
        let json = json.to_owned();
        let (queue_state, minimize_to_tray) = tokio::task::spawn_blocking(move || {
            store.import_backup_json_with_cookies(&json, include_cookies)?;
            let queue_state = store.queue()?;
            let minimize_to_tray = store.settings()?.minimize_to_tray;
            Ok::<_, AppError>((queue_state, minimize_to_tray))
        })
        .await
        .map_err(|error| AppError::Update(format!("导入备份失败：{error}")))??;
        {
            let mut queue = self.queue.lock();
            *queue = QueueManager::new(queue_state)?;
        }
        self.set_minimize_to_tray(minimize_to_tray);
        if include_cookies {
            self.restore_accounts()?;
        }
        self.proxy.trim_cache().await?;
        Ok(())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().plugin(mobile_audio::init());
    #[cfg(desktop)]
    let builder = builder.plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(on_global_shortcut)
            .build(),
    );
    let result = builder
        .setup(|app| {
            let dir = match portable_root() {
                Some(root) => root.join("data"),
                None => app.path().app_data_dir()?,
            };
            app.manage(tauri::async_runtime::block_on(AppState::open(&dir))?);
            app.manage(smtc::MediaBridge::new(app.handle()));
            #[cfg(desktop)]
            {
                tray::setup(app)?;
                register_close_behaviour(app)?;
                register_media_shortcuts(app.handle());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_accounts,
            commands::start_qr_login,
            commands::poll_qr_login,
            commands::login_with_cookie,
            commands::logout_account,
            commands::get_home_feed,
            commands::get_user_playlists,
            commands::get_playlist_detail,
            commands::search_music,
            commands::get_lyrics,
            commands::get_comments,
            commands::get_comment_replies,
            commands::prepare_track_playback,
            commands::search_fallback_candidates,
            commands::set_manual_fallback,
            commands::clear_fallback,
            commands::get_queue,
            commands::set_queue,
            commands::enqueue_next,
            commands::append_queue,
            commands::remove_from_queue,
            commands::reorder_queue,
            commands::set_queue_index,
            commands::queue_next,
            commands::queue_prev,
            commands::toggle_shuffle,
            commands::cycle_repeat,
            commands::cycle_playback_mode,
            commands::get_recent_tracks,
            commands::get_settings,
            commands::update_settings,
            commands::get_cache_stats,
            commands::clear_cache,
            commands::set_cache_dir,
            commands::pick_cache_dir,
            commands::open_cache_dir,
            commands::list_lx_sources,
            commands::import_lx_source,
            commands::remove_lx_source,
            commands::set_lx_source_enabled,
            commands::set_lx_source_platforms,
            commands::get_lx_runner_url,
            commands::prepare_lx_playback,
            commands::export_backup,
            commands::import_backup,
            commands::sync_media_metadata,
            commands::get_cover_proxy_url,
            commands::window_minimize,
            commands::window_toggle_maximize,
            commands::window_close,
            commands::native_audio_available,
            commands::native_audio_load,
            commands::native_audio_play,
            commands::native_audio_pause,
            commands::native_audio_seek,
            commands::native_audio_set_volume,
            commands::native_audio_set_loop,
            commands::native_audio_get_state,
            commands::native_set_status_bar_style,
            commands::get_app_version,
            commands::check_app_update,
            commands::install_app_update,
            commands::apply_app_update,
        ])
        .run(tauri::generate_context!());
    if let Err(error) = result {
        eprintln!("MusicPe 启动失败：{error}");
    }
}

/// 便携版检测：可执行文件同级存在 portable 目录或 portable.flag 标记
#[cfg(any(desktop, test))]
pub(crate) fn portable_root_in(exe_dir: &Path) -> Option<PathBuf> {
    if exe_dir.join("portable").exists() || exe_dir.join("portable.flag").exists() {
        Some(exe_dir.to_path_buf())
    } else {
        None
    }
}

#[cfg(desktop)]
pub(crate) fn portable_root() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    portable_root_in(exe.parent()?)
}

#[cfg(not(desktop))]
pub(crate) fn portable_root() -> Option<PathBuf> {
    None
}

/// 关闭窗口时按缓存设置隐藏到托盘或直接退出（避免在窗口事件里同步查 SQLite）
#[cfg(desktop)]
fn register_close_behaviour(app: &tauri::App) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let handle = app.handle().clone();
    window.on_window_event(move |event| {
        let tauri::WindowEvent::CloseRequested { api, .. } = event else {
            return;
        };
        if !handle
            .state::<AppState>()
            .minimize_to_tray
            .load(Ordering::Relaxed)
        {
            return;
        }
        api.prevent_close();
        if let Some(window) = handle.get_webview_window("main") {
            let _ = window.hide();
        }
    });
    Ok(())
}

#[cfg(desktop)]
fn register_media_shortcuts(app: &tauri::AppHandle) {
    use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut};
    for code in [
        Code::MediaPlayPause,
        Code::MediaTrackPrevious,
        Code::MediaTrackNext,
    ] {
        // 热键被其他程序占用时静默跳过，不影响启动
        let _ = app.global_shortcut().register(Shortcut::new(None, code));
    }
}

#[cfg(desktop)]
fn on_global_shortcut(
    app: &tauri::AppHandle,
    shortcut: &tauri_plugin_global_shortcut::Shortcut,
    event: tauri_plugin_global_shortcut::ShortcutEvent,
) {
    use tauri::Emitter;
    use tauri_plugin_global_shortcut::{Code, ShortcutState};
    if event.state != ShortcutState::Pressed {
        return;
    }
    let action = match shortcut.key {
        Code::MediaPlayPause => "toggle",
        Code::MediaTrackPrevious => "prev",
        Code::MediaTrackNext => "next",
        _ => return,
    };
    let _ = app.emit("media:control", action);
}
