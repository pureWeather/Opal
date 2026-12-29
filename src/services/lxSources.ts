import { invoke, isTauri } from '@tauri-apps/api/core';
import type { AudioQuality, PlaybackPayload, Track } from '../types/music';

export interface LxPlatformCaps {
  name?: string | null;
  actions: string[];
  qualitys: string[];
}

export interface LxSource {
  id: string;
  name: string;
  description: string;
  version: string;
  author: string;
  homepage: string;
  enabled: boolean;
  platforms: Record<string, LxPlatformCaps>;
}

export type LxSourceStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface LxSourceView extends LxSource {
  status: LxSourceStatus;
  error: string | null;
}

export interface LxResolution {
  url: string;
  qualityTag: string;
  sourceName: string;
}

interface PendingRequest {
  resolve: (url: string) => void;
  reject: (error: Error) => void;
  timer: number;
}

interface Runner {
  iframe: HTMLIFrameElement;
  origin: string;
  status: LxSourceStatus;
  error: string | null;
  platforms: Record<string, LxPlatformCaps>;
  pending: Map<string, PendingRequest>;
  initTimer: number;
  readyWaiters: Set<() => void>;
}

const PLATFORM_KEY: Partial<Record<Track['platform'], string>> = { netease: 'wy', qqmusic: 'tx' };
const QUALITY_CANDIDATES: Record<AudioQuality, string[]> = {
  standard: ['128k'],
  high: ['320k', '128k'],
  lossless: ['flac', '320k', '128k'],
  hiRes: ['flac24bit', 'flac', '320k', '128k'],
};
const RUNNER_INIT_TIMEOUT_MS = 15000;
const RUNNER_READY_WAIT_MS = 6000;
const REQUEST_TIMEOUT_MS = 12000;

let sourceList: LxSource[] = [];
let snapshot: LxSourceView[] = [];
const runners = new Map<string, Runner>();
const listeners = new Set<() => void>();
let messageBound = false;
let initPromise: Promise<void> | null = null;

function notifyReadyWaiters(runner: Runner) {
  if (runner.readyWaiters.size === 0) return;
  for (const resolve of runner.readyWaiters) resolve();
  runner.readyWaiters.clear();
}

function emit() {
  snapshot = sourceList.map((source) => {
    const runner = runners.get(source.id);
    return {
      ...source,
      platforms: runner && Object.keys(runner.platforms).length ? runner.platforms : source.platforms,
      status: runner ? runner.status : 'idle',
      error: runner?.error ?? null,
    };
  });
  for (const listener of listeners) listener();
}

function updateSource(meta: LxSource) {
  const index = sourceList.findIndex((source) => source.id === meta.id);
  if (index === -1) sourceList = [...sourceList, meta];
  else sourceList = sourceList.map((source) => (source.id === meta.id ? meta : source));
  emit();
}

function handleMessage(sourceId: string, runner: Runner, msg: Record<string, unknown>) {
  switch (msg.type) {
    case 'inited': {
      window.clearTimeout(runner.initTimer);
      runner.platforms = (msg.sources as Record<string, LxPlatformCaps>) ?? {};
      runner.status = 'ready';
      runner.error = null;
      notifyReadyWaiters(runner);
      emit();
      const platforms = runner.platforms;
      void invoke<LxSource>('set_lx_source_platforms', { id: sourceId, platforms }).then(
        updateSource,
        () => {},
      );
      break;
    }
    case 'init-error': {
      window.clearTimeout(runner.initTimer);
      runner.status = 'error';
      runner.error = String(msg.message || '音源初始化失败');
      notifyReadyWaiters(runner);
      emit();
      break;
    }
    case 'response': {
      const requestId = String(msg.requestId || '');
      const pending = runner.pending.get(requestId);
      if (!pending) return;
      runner.pending.delete(requestId);
      window.clearTimeout(pending.timer);
      if (msg.ok) pending.resolve(String(msg.result ?? ''));
      else pending.reject(new Error(String(msg.error || '音源请求失败')));
      break;
    }
    case 'updateAlert':
      console.info('[lx] update alert:', msg.log);
      break;
  }
}

function bindMessageListener() {
  if (messageBound) return;
  messageBound = true;
  window.addEventListener('message', (event) => {
    const msg = event.data as Record<string, unknown> | null;
    if (!msg || msg.__musicpe_lx !== true) return;
    for (const [sourceId, runner] of runners) {
      if (runner.iframe.contentWindow !== event.source) continue;
      handleMessage(sourceId, runner, msg);
      break;
    }
  });
}

function destroyRunner(id: string) {
  const runner = runners.get(id);
  if (!runner) return;
  window.clearTimeout(runner.initTimer);
  for (const pending of runner.pending.values()) {
    window.clearTimeout(pending.timer);
    pending.reject(new Error('音源已停用'));
  }
  runner.pending.clear();
  notifyReadyWaiters(runner);
  runner.iframe.remove();
  runners.delete(id);
}

function ensureRunner(source: LxSource): Promise<void> {
  bindMessageListener();
  const existing = runners.get(source.id);
  if (existing && existing.status !== 'error') return Promise.resolve();
  if (existing) destroyRunner(source.id);

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.tabIndex = -1;
  iframe.dataset.lxSource = source.id;
  iframe.style.cssText =
    'position:fixed;left:0;top:0;width:0;height:0;border:0;opacity:0;pointer-events:none;';
  const runner: Runner = {
    iframe,
    origin: '',
    status: 'loading',
    error: null,
    platforms: {},
    pending: new Map(),
    initTimer: 0,
    readyWaiters: new Set(),
  };
  runners.set(source.id, runner);
  runner.initTimer = window.setTimeout(() => {
    if (runner.status !== 'loading') return;
    runner.status = 'error';
    runner.error = '音源初始化超时';
    notifyReadyWaiters(runner);
    emit();
  }, RUNNER_INIT_TIMEOUT_MS);
  emit();

  return invoke<string>('get_lx_runner_url', { id: source.id }).then(
    (url) => {
      if (runners.get(source.id) !== runner) return;
      runner.origin = new URL(url).origin;
      iframe.src = url;
      document.body.appendChild(iframe);
    },
    (error: unknown) => {
      if (runners.get(source.id) !== runner) return;
      window.clearTimeout(runner.initTimer);
      runner.status = 'error';
      runner.error = error instanceof Error ? error.message : String(error);
      notifyReadyWaiters(runner);
      emit();
    },
  );
}

function waitForLoadingRunners(): Promise<void> {
  const loading = [...runners.values()].filter((r) => r.status === 'loading');
  if (!loading.length) return Promise.resolve();
  return new Promise((resolve) => {
    let remaining = loading.length;
    const done = () => {
      window.clearTimeout(timer);
      for (const r of loading) r.readyWaiters.delete(onSettle);
      resolve();
    };
    const onSettle = () => {
      remaining -= 1;
      if (remaining <= 0) done();
    };
    const timer = window.setTimeout(done, RUNNER_READY_WAIT_MS);
    for (const r of loading) r.readyWaiters.add(onSettle);
  });
}

async function refreshLxSources(): Promise<void> {
  if (!isTauri()) return;
  bindMessageListener();
  try {
    sourceList = await invoke<LxSource[]>('list_lx_sources');
  } catch {
    sourceList = [];
  }
  for (const source of sourceList) {
    if (source.enabled) void ensureRunner(source);
    else destroyRunner(source.id);
  }
  for (const id of [...runners.keys()]) {
    if (!sourceList.some((source) => source.id === id)) destroyRunner(id);
  }
  emit();
}

export function initLxSources(): Promise<void> {
  if (!initPromise) initPromise = refreshLxSources().catch(() => {});
  return initPromise;
}

/** 延迟到浏览器空闲时初始化自定义音源，避免阻塞冷启动首屏。 */
export function scheduleLxInit(): () => void {
  if (!isTauri() || initPromise) return () => {};
  const ric = (
    window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    }
  ).requestIdleCallback;
  if (typeof ric === 'function') {
    const id = ric(() => void initLxSources(), { timeout: 2500 });
    return () => {
      (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
    };
  }
  const timer = window.setTimeout(() => void initLxSources(), 1500);
  return () => window.clearTimeout(timer);
}

export function subscribeLxSources(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getLxSnapshot(): LxSourceView[] {
  return snapshot;
}

export async function importLxSource(script: string): Promise<LxSource> {
  await initLxSources();
  const meta = await invoke<LxSource>('import_lx_source', { script });
  updateSource(meta);
  if (meta.enabled) void ensureRunner(meta);
  else destroyRunner(meta.id);
  return meta;
}

export async function removeLxSource(id: string): Promise<void> {
  await invoke<void>('remove_lx_source', { id });
  destroyRunner(id);
  sourceList = sourceList.filter((source) => source.id !== id);
  emit();
}

export async function setLxSourceEnabled(id: string, enabled: boolean): Promise<void> {
  const meta = await invoke<LxSource>('set_lx_source_enabled', { id, enabled });
  if (meta.enabled) void ensureRunner(meta);
  else destroyRunner(meta.id);
  updateSource(meta);
}

function requestUrl(
  runner: Runner,
  source: string,
  type: string,
  musicInfo: Record<string, unknown>,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const target = runner.iframe.contentWindow;
    if (!target) {
      reject(new Error('音源未就绪'));
      return;
    }
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const timer = window.setTimeout(() => {
      runner.pending.delete(requestId);
      reject(new Error('音源响应超时'));
    }, REQUEST_TIMEOUT_MS);
    runner.pending.set(requestId, { resolve, reject, timer });
    target.postMessage(
      {
        __musicpe_lx: true,
        type: 'request',
        requestId,
        source,
        action: 'musicUrl',
        info: { type, musicInfo },
      },
      runner.origin,
    );
  });
}

function formatInterval(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function buildMusicInfo(track: Track, platformKey: string): Record<string, unknown> {
  const types = ['128k', '320k', 'flac', 'flac24bit'].map((type) => ({ type, size: null }));
  const typeMap = Object.fromEntries(types.map((item) => [item.type, { size: null }]));
  const common: Record<string, unknown> = {
    singer: track.artists.map((artist) => artist.name).join('、'),
    name: track.title,
    albumName: track.album?.name ?? '',
    albumId: track.album?.id ?? '',
    source: platformKey,
    interval: formatInterval(track.durationMs),
    img: track.coverUrl ?? '',
    types,
    _types: typeMap,
    typeUrl: {},
  };
  if (platformKey === 'wy') {
    return {
      ...common,
      songmid: /^\d+$/.test(track.rawId) ? Number(track.rawId) : track.rawId,
      lrc: null,
    };
  }
  if (platformKey === 'tx') {
    return {
      ...common,
      songmid: track.rawId,
      songId: track.rawId,
      strMediaMid: track.rawId,
      albumMid: track.album?.id ?? '',
    };
  }
  return { ...common, songmid: track.rawId };
}

/** 用已启用的洛雪自定义源为当前歌曲取流；找不到可用源时返回 null。 */
export async function resolveLxStream(
  track: Track,
  quality: AudioQuality,
): Promise<LxResolution | null> {
  const platformKey = PLATFORM_KEY[track.platform];
  if (!platformKey) return null;
  await initLxSources();
  await waitForLoadingRunners();

  const tags = QUALITY_CANDIDATES[quality] ?? ['128k'];
  const musicInfo = buildMusicInfo(track, platformKey);

  for (const tag of tags) {
    const candidates = sourceList
      .filter((source) => source.enabled)
      .map((source) => {
        const runner = runners.get(source.id);
        const caps = runner?.status === 'ready' ? runner.platforms[platformKey] : undefined;
        if (!runner || !caps || !caps.actions?.includes('musicUrl') || !caps.qualitys?.includes(tag)) {
          return null;
        }
        return { source, runner, caps };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (!candidates.length) continue;

    try {
      return await Promise.any(
        candidates.map(async ({ source, runner, caps }) => {
          const url = await requestUrl(runner, platformKey, tag, musicInfo);
          if (!url) throw new Error('empty url');
          return { url, qualityTag: tag, sourceName: caps.name || source.name };
        }),
      );
    } catch {
      // 当前音质所有候选源均失败，降级到下一个音质
    }
  }
  return null;
}

export const prepareLxPlayback = (track: Track, url: string, qualityTag: string) =>
  invoke<PlaybackPayload>('prepare_lx_playback', { track, url, qualityTag });
