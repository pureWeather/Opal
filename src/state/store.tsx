import { useCallback, type ReactNode } from 'react';
import {
  LibraryProvider,
  useLibrary,
  type Filter,
  type LibraryStore,
} from './libraryStore';
import {
  playbackClock,
  usePlaybackDurationMs,
  usePlaybackSecond,
  usePlaybackTimeMs,
} from './playbackClock';
import {
  derivePlaybackMode,
  PLAYBACK_MODE_LABEL,
  PlaybackProvider,
  SEEKBAR_STYLE_LABEL,
  usePlaybackActions,
  usePlaybackState,
  type CoverStyle,
  type PlaybackActions,
  type PlaybackMode,
  type PlaybackState,
  type SeekbarStyle,
} from './playbackStore';
import {
  SettingsProvider,
  useSettings,
  useUpdater,
  type SettingsStore,
  type UpdaterStore,
} from './settingsStore';
import {
  UIProvider,
  useNav,
  useOverlay,
  useToast,
  useUIActions,
  type DialogName,
  type ImmersiveOrigin,
  type NavState,
  type OverlayState,
  type Page,
  type PageKind,
  type TrackMenuState,
  type UIActions,
} from './uiStore';

export {
  derivePlaybackMode,
  PLAYBACK_MODE_LABEL,
  playbackClock,
  SEEKBAR_STYLE_LABEL,
  useLibrary,
  useNav,
  useOverlay,
  usePlaybackActions,
  usePlaybackDurationMs,
  usePlaybackSecond,
  usePlaybackState,
  usePlaybackTimeMs,
  useSettings,
  useToast,
  useUIActions,
  useUpdater,
};

export type {
  CoverStyle,
  DialogName,
  Filter,
  ImmersiveOrigin,
  LibraryStore,
  NavState,
  OverlayState,
  Page,
  PageKind,
  PlaybackActions,
  PlaybackMode,
  PlaybackState,
  SeekbarStyle,
  SettingsStore,
  TrackMenuState,
  UIActions,
  UpdaterStore,
};

/** 组合重新加载账号、设置与播放队列（备份导入 / 缓存目录迁移后使用）。 */
export function useReloadAll(): () => void {
  const { reloadLibrary } = useLibrary();
  const { reloadSettings } = useSettings();
  const { reloadQueue } = usePlaybackActions();
  return useCallback(() => {
    reloadLibrary();
    reloadSettings();
    reloadQueue();
  }, [reloadLibrary, reloadSettings, reloadQueue]);
}

export function AppProvider({ children }: { children: ReactNode }) {
  return (
    <UIProvider>
      <SettingsProvider>
        <LibraryProvider>
          <PlaybackProvider>{children}</PlaybackProvider>
        </LibraryProvider>
      </SettingsProvider>
    </UIProvider>
  );
}
