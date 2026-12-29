//! 系统媒体控制桥接：Windows 走 SMTC，其余平台为空实现。

#[cfg(target_os = "windows")]
mod platform {
    use std::time::Duration;

    use parking_lot::Mutex;
    use souvlaki::{
        MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition,
        PlatformConfig,
    };
    use tauri::{AppHandle, Emitter, Manager};

    #[derive(PartialEq, Eq)]
    struct CachedMetadata {
        title: String,
        artist: Option<String>,
        album: Option<String>,
        cover_url: Option<String>,
        duration_ms: u64,
    }

    impl CachedMetadata {
        fn matches(
            &self,
            title: &str,
            artist: Option<&str>,
            album: Option<&str>,
            cover_url: Option<&str>,
            duration_ms: u64,
        ) -> bool {
            self.title == title
                && self.artist.as_deref() == artist
                && self.album.as_deref() == album
                && self.cover_url.as_deref() == cover_url
                && self.duration_ms == duration_ms
        }
    }

    struct BridgeInner {
        controls: Option<MediaControls>,
        last_metadata: Option<CachedMetadata>,
    }

    pub struct MediaBridge {
        inner: Mutex<BridgeInner>,
    }

    impl MediaBridge {
        pub fn new(app: &AppHandle) -> Self {
            Self {
                inner: Mutex::new(BridgeInner {
                    controls: Self::build(app),
                    last_metadata: None,
                }),
            }
        }

        /// 绑定主窗口句柄并挂接事件；初始化失败时降级为空，不阻断启动
        fn build(app: &AppHandle) -> Option<MediaControls> {
            let hwnd = app.get_webview_window("main")?.hwnd().ok()?;
            let mut controls = MediaControls::new(PlatformConfig {
                display_name: "Opal",
                dbus_name: "musicpe",
                hwnd: Some(hwnd.0),
            })
            .ok()?;
            let handle = app.clone();
            controls
                .attach(move |event| {
                    if let Some(action) = action_name(event) {
                        let _ = handle.emit("media:control", action);
                    }
                })
                .ok()?;
            Some(controls)
        }

        #[allow(clippy::too_many_arguments)]
        pub fn sync(
            &self,
            title: Option<&str>,
            artist: Option<&str>,
            album: Option<&str>,
            cover_url: Option<&str>,
            duration_ms: u64,
            is_playing: bool,
            position_ms: u64,
        ) {
            let mut guard = self.inner.lock();
            let BridgeInner {
                controls,
                last_metadata,
            } = &mut *guard;
            let Some(controls) = controls.as_mut() else {
                return;
            };
            let Some(title) = title else {
                *last_metadata = None;
                let _ = controls.set_playback(MediaPlayback::Stopped);
                return;
            };
            let progress = MediaPosition(Duration::from_millis(position_ms));
            let playback = if is_playing {
                MediaPlayback::Playing {
                    progress: Some(progress),
                }
            } else {
                MediaPlayback::Paused {
                    progress: Some(progress),
                }
            };
            if controls.set_playback(playback).is_err() {
                return;
            }
            if last_metadata
                .as_ref()
                .is_some_and(|m| m.matches(title, artist, album, cover_url, duration_ms))
            {
                return;
            }
            let duration = Some(Duration::from_millis(duration_ms));
            let metadata = MediaMetadata {
                title: Some(title),
                artist,
                album,
                cover_url,
                duration,
            };
            let ok = controls.set_metadata(metadata).is_ok()
                || controls
                    .set_metadata(MediaMetadata {
                        title: Some(title),
                        artist,
                        album,
                        cover_url: None,
                        duration,
                    })
                    .is_ok();
            if ok {
                *last_metadata = Some(CachedMetadata {
                    title: title.to_owned(),
                    artist: artist.map(str::to_owned),
                    album: album.map(str::to_owned),
                    cover_url: cover_url.map(str::to_owned),
                    duration_ms,
                });
            } else {
                *last_metadata = None;
            }
        }
    }

    fn action_name(event: MediaControlEvent) -> Option<&'static str> {
        match event {
            MediaControlEvent::Play => Some("play"),
            MediaControlEvent::Pause => Some("pause"),
            MediaControlEvent::Toggle => Some("toggle"),
            MediaControlEvent::Next => Some("next"),
            MediaControlEvent::Previous => Some("prev"),
            MediaControlEvent::Stop => Some("stop"),
            _ => None,
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod platform {
    pub struct MediaBridge;

    impl MediaBridge {
        pub fn new(_app: &tauri::AppHandle) -> Self {
            Self
        }

        #[allow(clippy::too_many_arguments)]
        pub fn sync(
            &self,
            _title: Option<&str>,
            _artist: Option<&str>,
            _album: Option<&str>,
            _cover_url: Option<&str>,
            _duration_ms: u64,
            _is_playing: bool,
            _position_ms: u64,
        ) {
        }
    }
}

pub use platform::MediaBridge;
