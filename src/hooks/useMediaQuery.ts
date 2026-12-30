import { useCallback, useSyncExternalStore } from 'react';

interface QueryEntry {
  mq: MediaQueryList;
  listeners: Set<() => void>;
  onChange: () => void;
}

const queryStore = new Map<string, QueryEntry>();

function getOrCreateEntry(query: string): QueryEntry {
  let entry = queryStore.get(query);
  if (entry) return entry;
  const mq = window.matchMedia(query);
  const listeners = new Set<() => void>();
  const onChange = () => {
    for (const listener of listeners) listener();
  };
  entry = { mq, listeners, onChange };
  queryStore.set(query, entry);
  return entry;
}

function subscribeQuery(query: string, listener: () => void): () => void {
  const entry = getOrCreateEntry(query);
  if (entry.listeners.size === 0) {
    entry.mq.addEventListener('change', entry.onChange);
  }
  entry.listeners.add(listener);
  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size === 0) {
      entry.mq.removeEventListener('change', entry.onChange);
      queryStore.delete(query);
    }
  };
}

function getQuerySnapshot(query: string): boolean {
  const entry = queryStore.get(query);
  return entry ? entry.mq.matches : window.matchMedia(query).matches;
}

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback((listener: () => void) => subscribeQuery(query, listener), [query]);
  const getSnapshot = useCallback(() => getQuerySnapshot(query), [query]);
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

function detectMobileOverride(): boolean | null {
  if (typeof window === 'undefined') return null;
  const param = new URLSearchParams(window.location.search).get('mobile');
  if (param === '1' || param === 'true') return true;
  if (param === '0' || param === 'false') return false;
  return null;
}

function isAndroidHandset(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /Android/i.test(ua) && /Mobile/i.test(ua);
}

const MOBILE_OVERRIDE = detectMobileOverride();
const ANDROID_HANDSET = isAndroidHandset();

export function useIsMobile(): boolean {
  const narrow = useMediaQuery('(max-width: 767.98px)');
  if (MOBILE_OVERRIDE !== null) return MOBILE_OVERRIDE;
  if (ANDROID_HANDSET) return true;
  return narrow;
}

export const usePrefersReducedMotion = () => useMediaQuery('(prefers-reduced-motion: reduce)');
