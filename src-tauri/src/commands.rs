use std::collections::BTreeMap;

use player_engine::{CacheStats, QueueManager, QueueState, Settings, matcher::rank_candidates};
use provider_core::{
    AudioQuality, AuthAccount, CommentPage, CommentSort, FallbackMatch, HomeFeed, LyricDocument,
    Platform, Playlist, QrLoginSession, QrLoginStatus, SearchResult, Track,
};
#[cfg(target_os = "android")]
use tauri::Manager;
#[cfg(desktop)]
use tauri::Window;
use tauri::{AppHandle, State};

use crate::{
    AppError, AppResult, AppState,
    lx::{LxPlatformCaps, LxSourceMeta},
    mobile_audio::{
        LoopPayload, MobileAudio, NativeAudioState, NativeLoadPayload, SeekPayload,
        StatusBarPayload, VolumePayload,
    },
    playback::{self, PlaybackPayload},
    smtc::MediaBridge,
    updater::{self, UpdateCheckResult, UpdateInstallOutcome},
};

/// 异步执行阻塞的队列修改与 SQLite 持久化，避免阻塞 IPC/UI 线程。
async fn change_queue_async(
    state: &State<'_, AppState>,
    change: impl FnOnce(&mut QueueManager) -> player_engine::Result<()>,
) -> AppResult<QueueState> {
    let snapshot = {
        let mut queue = state.queue.lock();
        change(&mut queue)?;
        queue.state().clone()
    };
    let store = state.store.clone();
    let to_save = snapshot.clone();
    tokio::task::spawn_blocking(move || store.save_queue(&to_save))
        .await
        .map_err(|error| AppError::CacheDir(format!("保存队列失败：{error}")))??;
    Ok(snapshot)
}

async fn run_blocking<T, F>(task: F) -> AppResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> AppResult<T> + Send + 'static,
{
    tokio::task::spawn_blocking(task)
        .await
        .map_err(|error| AppError::Lx(format!("后台任务失败：{error}")))?
}

#[tauri::command]
pub fn get_accounts(state: State<'_, AppState>) -> Vec<AuthAccount> {
    [Platform::Netease, Platform::QqMusic]
        .into_iter()
        .filter_map(|platform| state.provider(platform).current_account())
        .collect()
}

#[tauri::command]
pub async fn start_qr_login(
    state: State<'_, AppState>,
    platform: Platform,
) -> AppResult<QrLoginSession> {
    Ok(state.provider(platform).start_qr_login().await?)
}

#[tauri::command]
pub async fn poll_qr_login(
    state: State<'_, AppState>,
    platform: Platform,
    key: String,
) -> AppResult<QrLoginStatus> {
    let status = state.provider(platform).poll_qr_login(&key).await?;
    if let QrLoginStatus::Confirmed(account) = &status {
        state.save_account(account)?;
    }
    Ok(status)
}

#[tauri::command]
pub async fn login_with_cookie(
    state: State<'_, AppState>,
    platform: Platform,
    cookie: String,
) -> AppResult<AuthAccount> {
    let account = state
        .provider(platform)
        .login_with_cookie(cookie.trim())
        .await?;
    state.save_account(&account)?;
    Ok(account)
}

#[tauri::command]
pub async fn logout_account(state: State<'_, AppState>, platform: Platform) -> AppResult<()> {
    let store = state.store.clone();
    run_blocking(move || Ok(store.remove_account(platform)?)).await?;
    state.provider(platform).logout();
    Ok(())
}

#[tauri::command]
pub async fn get_home_feed(state: State<'_, AppState>, platform: Platform) -> AppResult<HomeFeed> {
    Ok(state.provider(platform).home_feed().await?)
}

#[tauri::command]
pub async fn get_user_playlists(
    state: State<'_, AppState>,
    platform: Platform,
) -> AppResult<Vec<Playlist>> {
    Ok(state.provider(platform).user_playlists().await?)
}

#[tauri::command]
pub async fn get_playlist_detail(
    state: State<'_, AppState>,
    platform: Platform,
    raw_id: String,
) -> AppResult<(Playlist, Vec<Track>)> {
    Ok(state.provider(platform).playlist_detail(&raw_id).await?)
}

#[tauri::command]
pub async fn search_music(
    state: State<'_, AppState>,
    platform: Platform,
    keyword: String,
    limit: usize,
    offset: usize,
) -> AppResult<SearchResult> {
    Ok(state
        .provider(platform)
        .search(&keyword, limit, offset)
        .await?)
}

#[tauri::command]
pub async fn get_lyrics(
    state: State<'_, AppState>,
    platform: Platform,
    raw_id: String,
) -> AppResult<LyricDocument> {
    Ok(state.provider(platform).lyrics(&raw_id).await?)
}

#[tauri::command]
pub async fn get_comments(
    state: State<'_, AppState>,
    platform: Platform,
    raw_id: String,
    sort: CommentSort,
    page: u32,
    page_size: u32,
    cursor: Option<String>,
) -> AppResult<CommentPage> {
    Ok(state
        .provider(platform)
        .comments(&raw_id, sort, page, page_size, cursor.as_deref())
        .await?)
}

#[tauri::command]
pub async fn get_comment_replies(
    state: State<'_, AppState>,
    platform: Platform,
    raw_id: String,
    root_comment_id: String,
    page: u32,
    page_size: u32,
    cursor: Option<String>,
) -> AppResult<CommentPage> {
    Ok(state
        .provider(platform)
        .comment_replies(
            &raw_id,
            &root_comment_id,
            page,
            page_size,
            cursor.as_deref(),
        )
        .await?)
}

#[tauri::command]
pub async fn prepare_track_playback(
    state: State<'_, AppState>,
    track: Track,
    quality: AudioQuality,
) -> AppResult<PlaybackPayload> {
    playback::prepare(
        &state.store,
        &state.proxy,
        state.provider(track.platform),
        state.provider(track.platform.other()),
        track,
        quality,
    )
    .await
}

#[tauri::command]
pub async fn search_fallback_candidates(
    state: State<'_, AppState>,
    track: Track,
) -> AppResult<Vec<FallbackMatch>> {
    let tracks = playback::candidates(state.provider(track.platform.other()), &track).await?;
    Ok(rank_candidates(&track, &tracks))
}

#[tauri::command]
pub async fn set_manual_fallback(
    state: State<'_, AppState>,
    source_track: Track,
    target_track: Track,
) -> AppResult<FallbackMatch> {
    let store = state.store.clone();
    run_blocking(move || playback::save_manual(&store, source_track, target_track)).await
}

#[tauri::command]
pub async fn clear_fallback(state: State<'_, AppState>, source_track_id: String) -> AppResult<()> {
    let store = state.store.clone();
    run_blocking(move || Ok(store.clear_fallback(&source_track_id)?)).await
}

#[tauri::command]
pub fn get_queue(state: State<'_, AppState>) -> QueueState {
    state.queue.lock().state().clone()
}

#[tauri::command]
pub async fn set_queue(
    state: State<'_, AppState>,
    items: Vec<Track>,
    current_index: Option<usize>,
) -> AppResult<QueueState> {
    change_queue_async(&state, |q| q.set_queue(items, current_index)).await
}

#[tauri::command]
pub async fn enqueue_next(state: State<'_, AppState>, track: Track) -> AppResult<QueueState> {
    change_queue_async(&state, |q| {
        q.insert_next(track);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn append_queue(state: State<'_, AppState>, track: Track) -> AppResult<QueueState> {
    change_queue_async(&state, |q| {
        q.append(track);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn remove_from_queue(state: State<'_, AppState>, index: usize) -> AppResult<QueueState> {
    change_queue_async(&state, |q| q.remove(index)).await
}

#[tauri::command]
pub async fn reorder_queue(
    state: State<'_, AppState>,
    from: usize,
    to: usize,
) -> AppResult<QueueState> {
    change_queue_async(&state, |q| q.reorder(from, to)).await
}

#[tauri::command]
pub async fn set_queue_index(state: State<'_, AppState>, index: usize) -> AppResult<QueueState> {
    change_queue_async(&state, |q| q.set_current(index)).await
}

#[tauri::command]
pub async fn queue_next(state: State<'_, AppState>, auto_advance: bool) -> AppResult<QueueState> {
    change_queue_async(&state, |q| {
        q.next(auto_advance);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn queue_prev(state: State<'_, AppState>) -> AppResult<QueueState> {
    change_queue_async(&state, |q| {
        q.prev();
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn toggle_shuffle(state: State<'_, AppState>) -> AppResult<QueueState> {
    change_queue_async(&state, |q| {
        q.toggle_shuffle();
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn cycle_repeat(state: State<'_, AppState>) -> AppResult<QueueState> {
    change_queue_async(&state, |q| {
        q.cycle_repeat();
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn cycle_playback_mode(state: State<'_, AppState>) -> AppResult<QueueState> {
    change_queue_async(&state, |q| {
        q.cycle_playback_mode();
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn get_recent_tracks(state: State<'_, AppState>) -> AppResult<Vec<Track>> {
    let store = state.store.clone();
    run_blocking(move || Ok(store.recent_tracks()?)).await
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> AppResult<Settings> {
    let store = state.store.clone();
    run_blocking(move || Ok(store.settings()?)).await
}

#[tauri::command]
pub async fn update_settings(
    state: State<'_, AppState>,
    mut settings: Settings,
) -> AppResult<Settings> {
    let store = state.store.clone();
    let saved = run_blocking(move || {
        settings.cache_dir = store.settings()?.cache_dir;
        store.save_settings(&settings)?;
        Ok(settings)
    })
    .await?;
    state.set_minimize_to_tray(saved.minimize_to_tray);
    state.proxy.trim_cache().await?;
    Ok(saved)
}

#[tauri::command]
pub fn get_cache_stats(state: State<'_, AppState>) -> AppResult<CacheStats> {
    Ok(state.proxy.cache_stats()?)
}

#[tauri::command]
pub async fn set_cache_dir(
    state: State<'_, AppState>,
    path: Option<String>,
) -> AppResult<CacheStats> {
    let path = path
        .map(|p| p.trim().to_owned())
        .filter(|p| !p.is_empty())
        .map(std::path::PathBuf::from);
    Ok(state.proxy.set_cache_dir(path).await?)
}

#[cfg(target_os = "windows")]
#[tauri::command]
pub async fn pick_cache_dir(
    window: Window,
    state: State<'_, AppState>,
) -> AppResult<Option<String>> {
    let current = state.proxy.cache_stats()?.cache_dir;
    let owner_hwnd = window.hwnd().ok().map(|handle| handle.0 as isize);
    let picked = tokio::task::spawn_blocking(move || {
        crate::platform_win::pick_folder(&current, owner_hwnd)
    })
    .await
    .map_err(|error| AppError::CacheDir(format!("选择目录失败：{error}")))?;
    picked.map_err(AppError::CacheDir)
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub async fn pick_cache_dir() -> AppResult<Option<String>> {
    Ok(None)
}

#[cfg(target_os = "windows")]
#[tauri::command]
pub fn open_cache_dir(state: State<'_, AppState>) -> AppResult<()> {
    let dir = state.proxy.cache_stats()?.cache_dir;
    std::fs::create_dir_all(&dir)
        .map_err(|error| AppError::CacheDir(format!("无法创建缓存目录：{error}")))?;
    std::process::Command::new("explorer.exe")
        .arg(&dir)
        .spawn()
        .map_err(|error| AppError::CacheDir(format!("打开缓存目录失败：{error}")))?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn open_cache_dir() -> AppResult<()> {
    Ok(())
}

#[tauri::command]
pub async fn clear_cache(state: State<'_, AppState>) -> AppResult<()> {
    Ok(state.proxy.clear_cache().await?)
}

#[tauri::command]
pub fn list_lx_sources(state: State<'_, AppState>) -> Vec<LxSourceMeta> {
    state.lx_store.list()
}

#[tauri::command]
pub async fn import_lx_source(
    state: State<'_, AppState>,
    script: String,
) -> AppResult<LxSourceMeta> {
    let lx_store = state.lx_store.clone();
    run_blocking(move || lx_store.import(&script)).await
}

#[tauri::command]
pub async fn remove_lx_source(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let lx_store = state.lx_store.clone();
    run_blocking(move || lx_store.remove(&id)).await
}

#[tauri::command]
pub async fn set_lx_source_enabled(
    state: State<'_, AppState>,
    id: String,
    enabled: bool,
) -> AppResult<LxSourceMeta> {
    let lx_store = state.lx_store.clone();
    run_blocking(move || lx_store.set_enabled(&id, enabled)).await
}

#[tauri::command]
pub async fn set_lx_source_platforms(
    state: State<'_, AppState>,
    id: String,
    platforms: BTreeMap<String, LxPlatformCaps>,
) -> AppResult<LxSourceMeta> {
    let lx_store = state.lx_store.clone();
    run_blocking(move || lx_store.set_platforms(&id, platforms)).await
}

#[tauri::command]
pub fn get_lx_runner_url(state: State<'_, AppState>, id: String) -> AppResult<String> {
    if state.lx_store.get(&id).is_none() {
        return Err(AppError::Lx("音源不存在".into()));
    }
    Ok(state.lx_host.runner_url(&id))
}

#[tauri::command]
pub async fn prepare_lx_playback(
    state: State<'_, AppState>,
    track: Track,
    url: String,
    quality_tag: String,
) -> AppResult<PlaybackPayload> {
    playback::prepare_lx(&state.store, &state.proxy, track, &url, &quality_tag)
}

#[tauri::command]
pub async fn export_backup(
    state: State<'_, AppState>,
    include_cookies: Option<bool>,
) -> AppResult<String> {
    let store = state.store.clone();
    let include = include_cookies.unwrap_or(false);
    run_blocking(move || Ok(store.export_backup_json_with_cookies(include)?)).await
}

#[tauri::command]
pub async fn import_backup(
    state: State<'_, AppState>,
    json: String,
    include_cookies: Option<bool>,
) -> AppResult<()> {
    state
        .import_backup(&json, include_cookies.unwrap_or(false))
        .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn sync_media_metadata(
    media: State<'_, MediaBridge>,
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    cover_url: Option<String>,
    duration_ms: u64,
    is_playing: bool,
    position_ms: u64,
) -> AppResult<()> {
    media.sync(
        title.as_deref(),
        artist.as_deref(),
        album.as_deref(),
        cover_url.as_deref(),
        duration_ms,
        is_playing,
        position_ms,
    );
    Ok(())
}

#[tauri::command]
pub fn get_cover_proxy_url(state: State<'_, AppState>, url: String) -> String {
    state.proxy.cover_url(&url)
}

#[cfg(desktop)]
#[tauri::command]
pub fn window_minimize(window: Window) -> AppResult<()> {
    Ok(window.minimize()?)
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn window_minimize() -> AppResult<()> {
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
pub fn window_toggle_maximize(window: Window) -> AppResult<()> {
    if window.is_maximized()? {
        window.unmaximize()?;
    } else {
        window.maximize()?;
    }
    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn window_toggle_maximize() -> AppResult<()> {
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
pub fn window_close(window: Window) -> AppResult<()> {
    Ok(window.close()?)
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn window_close() -> AppResult<()> {
    Ok(())
}

#[tauri::command]
pub fn native_audio_available() -> bool {
    MobileAudio::<tauri::Wry>::is_available()
}

macro_rules! native_audio_command {
    ($fn_name:ident, $method:ident, $payload:ty) => {
        #[cfg(target_os = "android")]
        #[tauri::command]
        pub async fn $fn_name(app: AppHandle, payload: $payload) -> AppResult<()> {
            app.state::<MobileAudio<tauri::Wry>>()
                .$method(payload)
                .await
                .map_err(AppError::NativeAudio)
        }

        #[cfg(not(target_os = "android"))]
        #[tauri::command]
        pub fn $fn_name(payload: $payload) -> AppResult<()> {
            let _ = payload;
            Ok(())
        }
    };
    ($fn_name:ident, $method:ident -> $ret:ty, $default:expr) => {
        #[cfg(target_os = "android")]
        #[tauri::command]
        pub async fn $fn_name(app: AppHandle) -> AppResult<$ret> {
            app.state::<MobileAudio<tauri::Wry>>()
                .$method()
                .await
                .map_err(AppError::NativeAudio)
        }

        #[cfg(not(target_os = "android"))]
        #[tauri::command]
        pub fn $fn_name() -> AppResult<$ret> {
            Ok($default)
        }
    };
}

native_audio_command!(native_audio_load, load, NativeLoadPayload);
native_audio_command!(native_audio_play, play -> (), ());
native_audio_command!(native_audio_pause, pause -> (), ());
native_audio_command!(native_audio_seek, seek, SeekPayload);
native_audio_command!(native_audio_set_volume, set_volume, VolumePayload);
native_audio_command!(native_audio_set_loop, set_loop, LoopPayload);
native_audio_command!(native_audio_get_state, get_state -> NativeAudioState, NativeAudioState::default());
native_audio_command!(native_set_status_bar_style, set_status_bar_style, StatusBarPayload);

#[tauri::command]
pub fn get_app_version() -> String {
    updater::current_version()
}

#[tauri::command]
pub async fn check_app_update(state: State<'_, AppState>) -> AppResult<UpdateCheckResult> {
    updater::check_update(&state.api_client).await
}

#[tauri::command]
pub async fn install_app_update(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    sha256: String,
    version: String,
    install_kind: Option<String>,
) -> AppResult<UpdateInstallOutcome> {
    Box::pin(updater::install_update(
        &app,
        &state.api_client,
        url,
        sha256,
        version,
        install_kind,
    ))
    .await
}

#[tauri::command]
pub async fn apply_app_update(
    app: AppHandle,
    sha256: String,
    version: String,
    install_kind: Option<String>,
) -> AppResult<UpdateInstallOutcome> {
    Box::pin(updater::apply_update(&app, sha256, version, install_kind)).await
}
