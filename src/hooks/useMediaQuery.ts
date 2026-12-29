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

export const useIsMobile = () => useMediaQuery('(max-width: 767.98px)');
export const usePrefersReducedMotion = () => useMediaQuery('(prefers-reduced-motion: reduce)');
