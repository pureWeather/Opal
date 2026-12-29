import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import * as api from '../services/tauri';
import { scheduleLxInit } from '../services/lxSources';
import { useAudioPlayer } from '../hooks/useAudioPlayer';
import type { LyricDocument, PlaybackPayload, QueueState, Track } from '../types/music';
import { AsyncDedupeCache } from '../utils/cache';
import { artistNames } from '../utils/format';
import { playbackClock, usePlaybackDurationMs } from './playbackClock';
import { useSettings } from './settingsStore';
import { useOverlay, useUIActions } from './uiStore';

export type PlaybackMode = 'list' | 'single' | 'shuffle';
export type CoverStyle = 'square' | 'vinyl' | 'disc';
export type SeekbarStyle = 'capsule' | 'line' | 'wave' | 'bars';

export const PLAYBACK_MODE_LABEL: Record<PlaybackMode, string> = {
  list: '列表循环',
  single: '单曲循环',
  shuffle: '随机播放',
};

export const SEEKBAR_STYLE_LABEL: Record<SeekbarStyle, string> = {
  capsule: '极简胶囊',
  line: '经典细线',
  wave: '律动波浪',
  bars: '声波刻度',
};

const COVER_STYLE_KEY = 'musicpe.coverStyle';
const SEEKBAR_STYLE_KEY = 'musicpe.seekbarStyle';
const COVER_STYLES: readonly CoverStyle[] = ['square', 'vinyl', 'disc'];
const SEEKBAR_STYLES: readonly SeekbarStyle[] = ['capsule', 'line', 'wave', 'bars'];

function readStoredEnum<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw && (allowed as readonly string[]).includes(raw)) return raw as T;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore storage errors
  }
}

export function derivePlaybackMode(queue: QueueState): PlaybackMode {
  if (queue.shuffle) return 'shuffle';
  if (queue.repeatMode === 'single') return 'single';
  return 'list';
}

const EMPTY_QUEUE: QueueState = {
  items: [],
  currentIndex: null,
  repeatMode: 'list',
  shuffle: false,
};

const lyricCache = new AsyncDedupeCache<string, LyricDocument>(40);

export interface PlaybackState {
  queue: QueueState;
  currentTrack: Track | null;
  payload: PlaybackPayload | null;
  isPlaying: boolean;
  playbackMode: PlaybackMode;
  volume: number;
  lyric: LyricDocument | null;
  lyricLoading: boolean;
  liked: Map<string, Track>;
  coverStyle: CoverStyle;
  seekbarStyle: SeekbarStyle;
}

export interface PlaybackActions {
  playTrack: (track: Track, list?: Track[]) => void;
  togglePlay: () => void;
  next: () => void;
  prev: () => void;
  seekTo: (ms: number) => void;
  setVolume: (v: number) => void;
  playQueueIndex: (i: number) => void;
  reorderQueueItems: (from: number, to: number) => void;
  removeQueueItem: (i: number) => void;
  enqueueNextTrack: (track: Track) => void;
  cyclePlaybackMode: () => void;
  setCoverStyle: (style: CoverStyle) => void;
  setSeekbarStyle: (style: SeekbarStyle) => void;
  reloadPlayback: () => void;
  toggleLike: (track: Track) => void;
  reloadQueue: () => void;
}

const PlaybackStateContext = createContext<PlaybackState | null>(null);
const PlaybackActionsContext = createContext<PlaybackActions | null>(null);

export function usePlaybackState(): PlaybackState {
  const ctx = useContext(PlaybackStateContext);
  if (!ctx) throw new Error('应用状态未初始化');
  return ctx;
}

export function usePlaybackActions(): PlaybackActions {
  const ctx = useContext(PlaybackActionsContext);
  if (!ctx) throw new Error('应用状态未初始化');
  return ctx;
}

/** 独立订阅 durationMs 并同步系统媒体元数据，跳过冷启动首次空同步。 */
function MediaMetadataSync({ track, isPlaying }: { track: Track | null; isPlaying: boolean }) {
  const durationMs = usePlaybackDurationMs();
  const hasSyncedRef = useRef(false);
  const trackRef = useRef(track);
  trackRef.current = track;
  const trackId = track?.id ?? '';

  useEffect(() => {
    const target = trackRef.current;
    if (!target && !hasSyncedRef.current) return;
    hasSyncedRef.current = true;
    void api
      .syncMediaMetadata({
        title: target?.title ?? null,
        artist: target ? artistNames(target) : null,
        album: target?.album?.name ?? null,
        coverUrl: target?.coverUrl ?? null,
        durationMs,
        isPlaying,
        positionMs: playbackClock.getTime(),
      })
      .catch(() => {});
  }, [trackId, isPlaying, durationMs]);

  return null;
}

/** 仅在播放或沉浸页打开时按需拉取歌词并走 LRU 缓存，避免冷启动暂停态多余请求。 */
function LyricsLoader({
  track,
  isPlaying,
  onChange,
}: {
  track: Track | null;
  isPlaying: boolean;
  onChange: (lyric: LyricDocument | null, loading: boolean) => void;
}) {
  const { immersive } = useOverlay();
  const trackRef = useRef(track);
  trackRef.current = track;
  const lyricKey = track ? `${track.platform}:${track.rawId}` : null;
  const shouldFetch = Boolean(lyricKey) && (isPlaying || immersive);

  useEffect(() => {
    const target = trackRef.current;
    if (!target || !lyricKey) {
      onChange(null, false);
      return;
    }
    const cached = lyricCache.get(lyricKey);
    if (cached) {
      onChange(cached, false);
      return;
    }
    if (!shouldFetch) {
      onChange(null, false);
      return;
    }
    let alive = true;
    onChange(null, true);
    lyricCache
      .getOrLoad(lyricKey, () => api.getLyrics(target.platform, target.rawId))
      .then(
        (doc) => {
          if (alive) onChange(doc, false);
        },
        () => {
          if (alive) onChange(null, false);
        },
      );
    return () => {
      alive = false;
    };
  }, [lyricKey, shouldFetch, onChange]);

  return null;
}

export function PlaybackProvider({ children }: { children: ReactNode }) {
  const { settings, patchSettings } = useSettings();
  const { showToast } = useUIActions();

  const [queue, setQueueState] = useState<QueueState>(EMPTY_QUEUE);
  const queueRef = useRef(queue);
  queueRef.current = queue;

  const [volume, setVolumeState] = useState(settings.volume);
  const [lyricState, setLyricState] = useState<{
    lyric: LyricDocument | null;
    loading: boolean;
  }>({ lyric: null, loading: false });
  const [liked, setLiked] = useState<Map<string, Track>>(() => new Map());
  const [coverStyle, setCoverStyleState] = useState<CoverStyle>(() =>
    readStoredEnum(COVER_STYLE_KEY, COVER_STYLES, 'square'),
  );
  const [seekbarStyle, setSeekbarStyleState] = useState<SeekbarStyle>(() =>
    readStoredEnum(SEEKBAR_STYLE_KEY, SEEKBAR_STYLES, 'wave'),
  );

  // 同步外部加载/恢复的音量，不与本地拖动冲突
  const lastCommittedVolumeRef = useRef(settings.volume);
  useEffect(() => {
    if (settings.volume !== lastCommittedVolumeRef.current) {
      lastCommittedVolumeRef.current = settings.volume;
      setVolumeState(settings.volume);
    }
  }, [settings.volume]);

  const autoplayNextRef = useRef(false);

  const player = useAudioPlayer({
    queue,
    setQueue: setQueueState,
    quality: settings.preferredQuality,
    volume,
    autoplayNextRef,
    onError: showToast,
  });

  const reloadQueue = useCallback(() => {
    autoplayNextRef.current = false;
    void api.getQueue().then(setQueueState, () => {});
  }, []);

  useEffect(() => {
    reloadQueue();
    return scheduleLxInit();
  }, [reloadQueue]);

  const volumeTimerRef = useRef<number | undefined>(undefined);
  const pendingVolumeRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (volumeTimerRef.current !== undefined) {
        window.clearTimeout(volumeTimerRef.current);
        volumeTimerRef.current = undefined;
        if (pendingVolumeRef.current !== null) {
          const v = pendingVolumeRef.current;
          pendingVolumeRef.current = null;
          lastCommittedVolumeRef.current = v;
          patchSettings({ volume: v });
        }
      }
    };
  }, [patchSettings]);

  const setVolume = useCallback(
    (v: number) => {
      setVolumeState(v);
      pendingVolumeRef.current = v;
      window.clearTimeout(volumeTimerRef.current);
      volumeTimerRef.current = window.setTimeout(() => {
        volumeTimerRef.current = undefined;
        pendingVolumeRef.current = null;
        lastCommittedVolumeRef.current = v;
        patchSettings({ volume: v });
      }, 480);
    },
    [patchSettings],
  );

  const setCoverStyle = useCallback((style: CoverStyle) => {
    setCoverStyleState(style);
    writeStored(COVER_STYLE_KEY, style);
  }, []);

  const setSeekbarStyle = useCallback((style: SeekbarStyle) => {
    setSeekbarStyleState(style);
    writeStored(SEEKBAR_STYLE_KEY, style);
  }, []);

  const playTrack = useCallback(
    (track: Track, list?: Track[]) => {
      autoplayNextRef.current = true;
      const curQueue = queueRef.current;
      const existing = curQueue.items.findIndex((t) => t.id === track.id);
      if (!list && existing >= 0) {
        if (existing === curQueue.currentIndex) {
          player.toggle();
          return;
        }
        api.setQueueIndex(existing).then(setQueueState, () => showToast('切换歌曲失败'));
        return;
      }
      const items = list && list.some((t) => t.id === track.id) ? list : [track];
      const index = Math.max(0, items.findIndex((t) => t.id === track.id));
      api.setQueue(items, index).then(setQueueState, () => showToast('暂时无法播放'));
    },
    [player.toggle, showToast],
  );

  const next = useCallback(() => {
    autoplayNextRef.current = true;
    api.queueNext(false).then(setQueueState, () => showToast('切换歌曲失败'));
  }, [showToast]);

  const prev = useCallback(() => {
    autoplayNextRef.current = true;
    api.queuePrev().then(setQueueState, () => {});
  }, []);

  const playQueueIndex = useCallback((i: number) => {
    autoplayNextRef.current = true;
    api.setQueueIndex(i).then(setQueueState, () => {});
  }, []);

  const reorderQueueItems = useCallback((from: number, to: number) => {
    api.reorderQueue(from, to).then(setQueueState, () => {});
  }, []);

  const removeQueueItem = useCallback((i: number) => {
    api.removeFromQueue(i).then(setQueueState, () => {});
  }, []);

  const enqueueNextTrack = useCallback(
    (track: Track) => {
      api.enqueueNext(track).then(
        (q) => {
          setQueueState(q);
          showToast('已加到下一首');
        },
        () => showToast('操作失败'),
      );
    },
    [showToast],
  );

  const cyclePlaybackMode = useCallback(() => {
    api.cyclePlaybackMode().then(
      (nextQueue) => {
        setQueueState(nextQueue);
        showToast(PLAYBACK_MODE_LABEL[derivePlaybackMode(nextQueue)]);
      },
      () => {},
    );
  }, [showToast]);

  const toggleLike = useCallback((track: Track) => {
    setLiked((prevMap) => {
      const nextMap = new Map(prevMap);
      if (nextMap.has(track.id)) nextMap.delete(track.id);
      else nextMap.set(track.id, track);
      return nextMap;
    });
  }, []);

  const handleLyricChange = useCallback((lyric: LyricDocument | null, loading: boolean) => {
    setLyricState((prev) =>
      prev.lyric === lyric && prev.loading === loading ? prev : { lyric, loading },
    );
  }, []);

  // ---- 系统媒体控制（SMTC / 托盘 / 全局媒体键 / Android 锁屏与耳机）----
  const mediaActionsRef = useRef({
    play: player.play,
    pause: player.pause,
    toggle: player.toggle,
    next,
    prev,
  });
  mediaActionsRef.current = {
    play: player.play,
    pause: player.pause,
    toggle: player.toggle,
    next,
    prev,
  };

  useEffect(() => {
    const dispatchControl = (action: string) => {
      const actions = mediaActionsRef.current;
      switch (action) {
        case 'play':
          actions.play();
          break;
        case 'pause':
        case 'stop':
          actions.pause();
          break;
        case 'toggle':
          actions.toggle();
          break;
        case 'next':
          actions.next();
          break;
        case 'prev':
          actions.prev();
          break;
      }
    };

    let alive = true;
    let stop: (() => void) | null = null;
    if (isTauri()) {
      void listen<string>('media:control', (event) => dispatchControl(event.payload)).then(
        (unlisten) => {
          if (alive) stop = unlisten;
          else unlisten();
        },
        () => {},
      );
    }
    const unsubscribe = api.subscribeNativeAudio((event) => {
      if (event.type === 'control') dispatchControl(event.action);
    });
    return () => {
      alive = false;
      stop?.();
      unsubscribe();
    };
  }, []);

  const playbackMode = derivePlaybackMode(queue);
  const currentTrack =
    queue.currentIndex !== null ? (queue.items[queue.currentIndex] ?? null) : null;
  const resolvedTrack = player.payload?.resolvedTrack ?? currentTrack;

  const stateValue = useMemo<PlaybackState>(
    () => ({
      queue,
      currentTrack,
      payload: player.payload,
      isPlaying: player.isPlaying,
      playbackMode,
      volume,
      lyric: lyricState.lyric,
      lyricLoading: lyricState.loading,
      liked,
      coverStyle,
      seekbarStyle,
    }),
    [
      queue,
      currentTrack,
      player.payload,
      player.isPlaying,
      playbackMode,
      volume,
      lyricState.lyric,
      lyricState.loading,
      liked,
      coverStyle,
      seekbarStyle,
    ],
  );

  const actionsValue = useMemo<PlaybackActions>(
    () => ({
      playTrack,
      togglePlay: player.toggle,
      next,
      prev,
      seekTo: player.seekTo,
      setVolume,
      playQueueIndex,
      reorderQueueItems,
      removeQueueItem,
      enqueueNextTrack,
      cyclePlaybackMode,
      setCoverStyle,
      setSeekbarStyle,
      reloadPlayback: player.reload,
      toggleLike,
      reloadQueue,
    }),
    [
      playTrack,
      player.toggle,
      next,
      prev,
      player.seekTo,
      setVolume,
      playQueueIndex,
      reorderQueueItems,
      removeQueueItem,
      enqueueNextTrack,
      cyclePlaybackMode,
      setCoverStyle,
      setSeekbarStyle,
      player.reload,
      toggleLike,
      reloadQueue,
    ],
  );

  return (
    <PlaybackActionsContext.Provider value={actionsValue}>
      <PlaybackStateContext.Provider value={stateValue}>
        {children}
        <MediaMetadataSync track={resolvedTrack} isPlaying={player.isPlaying} />
        <LyricsLoader
          track={resolvedTrack}
          isPlaying={player.isPlaying}
          onChange={handleLyricChange}
        />
        <audio {...player.audioProps} preload="auto" />
      </PlaybackStateContext.Provider>
    </PlaybackActionsContext.Provider>
  );
}
