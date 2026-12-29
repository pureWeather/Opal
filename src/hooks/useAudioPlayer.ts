import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  nativeAudioAvailable,
  nativeAudioGetState,
  nativeAudioLoad,
  nativeAudioPause,
  nativeAudioPlay,
  nativeAudioSeek,
  nativeAudioSetLoop,
  nativeAudioSetVolume,
  prepareTrackPlayback,
  queueNext,
  subscribeNativeAudio,
  type NativeLoadPayload,
} from '../services/tauri';
import { prepareLxPlayback, resolveLxStream } from '../services/lxSources';
import { playbackClock } from '../state/playbackClock';
import type { AudioQuality, PlaybackPayload, QueueState } from '../types/music';
import { artistNames } from '../utils/format';

interface PlayerOptions {
  queue: QueueState;
  setQueue: (q: QueueState) => void;
  quality: AudioQuality;
  volume: number;
  autoplayNextRef: RefObject<boolean>;
  onError: (message: string) => void;
}

export interface AudioPlayer {
  audioProps: {
    ref: RefObject<HTMLAudioElement | null>;
    onPlay: () => void;
    onPause: () => void;
    onEnded: () => void;
    onLoadedMetadata: () => void;
  };
  payload: PlaybackPayload | null;
  isPlaying: boolean;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  seekTo: (ms: number) => void;
  reload: () => void;
}

export function useAudioPlayer({
  queue,
  setQueue,
  quality,
  volume,
  autoplayNextRef,
  onError,
}: PlayerOptions): AudioPlayer {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [payload, setPayload] = useState<PlaybackPayload | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [token, setToken] = useState(0);
  // null = 检测中；true = Android Media3 原生后台服务；false = 桌面 <audio>
  const [nativeMode, setNativeMode] = useState<boolean | null>(null);

  const currentTrack =
    queue.currentIndex !== null ? (queue.items[queue.currentIndex] ?? null) : null;
  const trackId = currentTrack?.id ?? null;

  const trackRef = useRef(currentTrack);
  trackRef.current = currentTrack;
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const payloadRef = useRef(payload);
  payloadRef.current = payload;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const autoplayRef = useRef(false);
  const durationRef = useRef(0);
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const nativeModeRef = useRef(false);
  nativeModeRef.current = nativeMode === true;
  // 原生播放进度锚点：posMs(原生时刻) + 自 atMs 起的本地流逝 = 实时进度
  const anchorRef = useRef({ posMs: 0, atMs: 0 });

  useEffect(() => {
    let alive = true;
    void nativeAudioAvailable().then((available) => {
      if (alive) setNativeMode(available);
    });
    return () => {
      alive = false;
    };
  }, []);

  // 切歌 / 换音质 / 手动重新载入时向后端换取播放地址（启动恢复队列默认不自动外放）
  useEffect(() => {
    const track = trackRef.current;
    if (!track) {
      setPayload(null);
      setIsPlaying(false);
      durationRef.current = 0;
      playbackClock.reset(0);
      return;
    }
    const shouldPlay = autoplayNextRef.current;
    autoplayRef.current = shouldPlay;
    setPayload(null);
    anchorRef.current = { posMs: 0, atMs: 0 };
    durationRef.current = track.durationMs;
    playbackClock.reset(track.durationMs);

    if (!shouldPlay) {
      if (nativeModeRef.current) void nativeAudioPause();
      else audioRef.current?.pause();
      setIsPlaying(false);
      return;
    }

    let cancelled = false;
    if (!nativeModeRef.current) audioRef.current?.pause();
    prepareTrackPlayback(track, quality)
      .then((p) => {
        if (!cancelled) setPayload(p);
      })
      .catch(async () => {
        if (cancelled) return;
        try {
          const resolved = await resolveLxStream(track, quality);
          if (resolved) {
            const p = await prepareLxPlayback(track, resolved.url, resolved.qualityTag);
            if (!cancelled) setPayload(p);
            return;
          }
        } catch {
          // 音源解析失败时继续走统一错误提示
        }
        if (cancelled) return;
        setIsPlaying(false);
        onError('这首歌暂时无法播放');
      });
    return () => {
      cancelled = true;
    };
  }, [trackId, quality, token, onError, autoplayNextRef]);

  // 桌面：绑定 <audio> 音源并开始播放
  useEffect(() => {
    if (nativeMode !== false) return;
    const audio = audioRef.current;
    if (!audio || !payload) return;
    audio.src = payload.proxyUrl;
    audio.load();
    if (autoplayRef.current) {
      const played = audio.play();
      if (played) {
        played.then(
          () => setIsPlaying(true),
          () => setIsPlaying(false),
        );
      }
    }
  }, [payload, nativeMode]);

  // Android：交给 Media3 后台服务装载，绝不触碰 <audio>
  useEffect(() => {
    if (nativeMode !== true || !payload) return;
    const track = trackRef.current;
    const loadPayload: NativeLoadPayload = {
      url: payload.proxyUrl,
      title: payload.resolvedTrack.title,
      artist: artistNames(payload.resolvedTrack),
      album: payload.resolvedTrack.album?.name ?? null,
      coverUrl: payload.resolvedTrack.coverUrl ?? track?.coverUrl ?? null,
      durationMs: payload.resolvedTrack.durationMs || track?.durationMs || 0,
      autoplay: autoplayRef.current,
      loopOne: queueRef.current.repeatMode === 'single',
      volume: volumeRef.current,
    };
    nativeAudioLoad(loadPayload).then(
      () => {
        anchorRef.current = { posMs: 0, atMs: performance.now() };
        setIsPlaying(autoplayRef.current);
      },
      () => {
        setIsPlaying(false);
        onError('这首歌暂时无法播放');
      },
    );
  }, [payload, nativeMode, onError]);

  useEffect(() => {
    const clamped = Math.max(0, Math.min(1, volume));
    if (nativeMode === true) {
      void nativeAudioSetVolume(clamped);
      return;
    }
    const audio = audioRef.current;
    if (audio) audio.volume = clamped;
  }, [volume, nativeMode]);

  useEffect(() => {
    if (nativeMode === true) {
      void nativeAudioSetLoop(queue.repeatMode === 'single');
      return;
    }
    const audio = audioRef.current;
    if (audio) audio.loop = queue.repeatMode === 'single';
  }, [queue.repeatMode, nativeMode]);

  // 桌面 / Android：仅在页面可见且播放中以 rAF 写入外部 playbackClock（零 React 重渲染）
  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;

    const sample = () => {
      if (nativeMode === true) {
        const { posMs, atMs } = anchorRef.current;
        const raw = Math.max(0, Math.round(posMs + (performance.now() - atMs)));
        const cap = durationRef.current;
        playbackClock.setTime(cap > 0 ? Math.min(cap, raw) : raw);
      } else {
        const audio = audioRef.current;
        if (audio) playbackClock.setTime(audio.currentTime * 1000);
      }
    };

    const tick = () => {
      if (document.hidden) {
        raf = 0;
        return;
      }
      sample();
      raf = requestAnimationFrame(tick);
    };

    const start = () => {
      if (raf || document.hidden) return;
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (raf) {
          cancelAnimationFrame(raf);
          raf = 0;
        }
      } else {
        sample();
        start();
      }
    };

    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [isPlaying, nativeMode]);

  const handleEnded = useCallback(() => {
    setIsPlaying(false);
    const before = queueRef.current;
    autoplayNextRef.current = true;
    queueNext(true)
      .then((next) => {
        const same =
          next.currentIndex === before.currentIndex && next.items.length === before.items.length;
        setQueue(next);
        if (same && next.repeatMode !== 'off') {
          playbackClock.setTime(0);
          if (nativeModeRef.current) {
            anchorRef.current = { posMs: 0, atMs: performance.now() };
            void nativeAudioSeek(0);
            void nativeAudioPlay();
            setIsPlaying(true);
            return;
          }
          const audio = audioRef.current;
          if (audio) {
            audio.currentTime = 0;
            void audio.play();
            setIsPlaying(true);
          }
        }
      })
      .catch(() => {
        /* 队列结束或后端不可用：停在当前曲目 */
      });
  }, [setQueue, autoplayNextRef]);

  // Android：原生事件 → 状态同步 / 播完续播 / 异常提示
  useEffect(() => {
    if (nativeMode !== true) return;
    return subscribeNativeAudio((event) => {
      if (event.type === 'state') {
        anchorRef.current = { posMs: event.positionMs, atMs: performance.now() };
        setIsPlaying(event.isPlaying);
        if (!event.isPlaying) playbackClock.setTime(event.positionMs);
        if (event.durationMs > 0) {
          durationRef.current = event.durationMs;
          playbackClock.setDuration(event.durationMs);
        }
        return;
      }
      if (event.type === 'ended') {
        handleEnded();
        return;
      }
      if (event.type === 'error') {
        setIsPlaying(false);
        onError('播放中断，请重试');
      }
    });
  }, [nativeMode, handleEnded, onError]);

  // Android：熄屏再亮屏时校准锚点，与真实播放进度无感对齐
  useEffect(() => {
    if (nativeMode !== true) return;
    const sync = () => {
      if (document.visibilityState !== 'visible') return;
      void nativeAudioGetState().then(
        (state) => {
          anchorRef.current = { posMs: state.positionMs, atMs: performance.now() };
          setIsPlaying(state.isPlaying);
          playbackClock.setTime(state.positionMs);
          if (state.durationMs > 0) {
            durationRef.current = state.durationMs;
            playbackClock.setDuration(state.durationMs);
          }
        },
        () => {},
      );
    };
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, [nativeMode]);

  const play = useCallback(() => {
    if (nativeModeRef.current) {
      if (!payloadRef.current) {
        autoplayNextRef.current = true;
        setToken((t) => t + 1);
        return;
      }
      anchorRef.current = { posMs: anchorRef.current.posMs, atMs: performance.now() };
      void nativeAudioPlay();
      setIsPlaying(true);
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;
    if (!payloadRef.current) {
      autoplayNextRef.current = true;
      setToken((t) => t + 1);
      return;
    }
    const started = audio.play();
    if (started) {
      started.then(
        () => setIsPlaying(true),
        () => setIsPlaying(false),
      );
    }
  }, [autoplayNextRef]);

  const pause = useCallback(() => {
    if (nativeModeRef.current) void nativeAudioPause();
    else audioRef.current?.pause();
    setIsPlaying(false);
  }, []);

  const toggle = useCallback(() => {
    if (isPlayingRef.current) pause();
    else play();
  }, [pause, play]);

  const seekTo = useCallback((ms: number) => {
    const target = Math.max(0, ms);
    playbackClock.setTime(target);
    if (nativeModeRef.current) {
      anchorRef.current = { posMs: target, atMs: performance.now() };
      void nativeAudioSeek(target);
      return;
    }
    const audio = audioRef.current;
    if (audio) audio.currentTime = target / 1000;
  }, []);

  const reload = useCallback(() => {
    autoplayNextRef.current = true;
    autoplayRef.current = true;
    setToken((t) => t + 1);
  }, [autoplayNextRef]);

  const onPlay = useCallback(() => setIsPlaying(true), []);
  const onPause = useCallback(() => setIsPlaying(false), []);

  const onLoadedMetadata = useCallback(() => {
    const audio = audioRef.current;
    if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
      const ms = Math.round(audio.duration * 1000);
      durationRef.current = ms;
      playbackClock.setDuration(ms);
    }
  }, []);

  const audioProps = useMemo(
    () => ({
      ref: audioRef,
      onPlay,
      onPause,
      onEnded: handleEnded,
      onLoadedMetadata,
    }),
    [onPlay, onPause, handleEnded, onLoadedMetadata],
  );

  return useMemo(
    () => ({
      audioProps,
      payload,
      isPlaying,
      play,
      pause,
      toggle,
      seekTo,
      reload,
    }),
    [audioProps, payload, isPlaying, play, pause, toggle, seekTo, reload],
  );
}
