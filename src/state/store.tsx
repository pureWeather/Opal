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

/**
 * 临时兼容层：仅供未迁移的页面与组件在 Wave 2A 编译通过，Wave 2B 全面迁移至领域 hooks 后删除。
 * @deprecated 请改用 usePlaybackState / usePlaybackActions / usePlaybackTimeMs / useLibrary / useSettings / useUpdater / useNav / useOverlay / useUIActions / useToast
 */
export function useApp() {
  const nav = useNav();
  const overlay = useOverlay();
  const toast = useToast();
  const ui = useUIActions();
  const settings = useSettings();
  const updater = useUpdater();
  const library = useLibrary();
  const playback = usePlaybackState();
  const playbackActions = usePlaybackActions();
  const currentTimeMs = usePlaybackTimeMs();
  const durationMs = usePlaybackDurationMs();
  const reloadFromStore = useReloadAll();

  return {
    ...library,
    ...nav,
    ...overlay,
    ...ui,
    ...settings,
    ...updater,
    ...playback,
    ...playbackActions,
    currentTimeMs,
    durationMs,
    toast,
    reloadFromStore,
  };
}
