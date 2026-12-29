import { useSyncExternalStore } from 'react';

type Listener = () => void;

let timeMs = 0;
let second = 0;
let durationMs = 0;

const timeListeners = new Set<Listener>();
const secondListeners = new Set<Listener>();
const durationListeners = new Set<Listener>();

function emit(listeners: Set<Listener>) {
  for (const listener of listeners) listener();
}

function subscribeTime(listener: Listener): () => void {
  timeListeners.add(listener);
  return () => {
    timeListeners.delete(listener);
  };
}

function subscribeSecond(listener: Listener): () => void {
  secondListeners.add(listener);
  return () => {
    secondListeners.delete(listener);
  };
}

function subscribeDuration(listener: Listener): () => void {
  durationListeners.add(listener);
  return () => {
    durationListeners.delete(listener);
  };
}

/**
 * 独立于 React 树的播放进度时钟。
 * rAF 高频更新直接写入此处，避免触发 AppProvider 或无关业务组件重渲染。
 */
export const playbackClock = {
  getTime: () => timeMs,
  getSecond: () => second,
  getDuration: () => durationMs,

  setTime(ms: number) {
    const next = Math.max(0, Math.round(ms));
    if (next === timeMs) return;
    timeMs = next;
    emit(timeListeners);

    const nextSec = Math.floor(next / 1000);
    if (nextSec !== second) {
      second = nextSec;
      emit(secondListeners);
    }
  },

  setDuration(ms: number) {
    const next = Math.max(0, Math.round(ms));
    if (next === durationMs) return;
    durationMs = next;
    emit(durationListeners);
  },

  reset(nextDurationMs = 0) {
    this.setTime(0);
    this.setDuration(nextDurationMs);
  },
};

/** 高频（rAF 逐帧）播放进度（毫秒），仅用于平滑进度条与逐字歌词叶子节点。 */
export function usePlaybackTimeMs(): number {
  return useSyncExternalStore(subscribeTime, playbackClock.getTime, playbackClock.getTime);
}

/** 1Hz 整秒播放进度（秒），用于时间文字显示，将更新频率从 60fps 降至 1fps。 */
export function usePlaybackSecond(): number {
  return useSyncExternalStore(subscribeSecond, playbackClock.getSecond, playbackClock.getSecond);
}

/** 当前曲目时长（毫秒），仅在切歌或元数据加载完成时变更。 */
export function usePlaybackDurationMs(): number {
  return useSyncExternalStore(
    subscribeDuration,
    playbackClock.getDuration,
    playbackClock.getDuration,
  );
}
