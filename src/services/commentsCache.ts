import * as api from './tauri';
import type { CommentItem, CommentSort, Platform } from '../types/music';
import { AsyncDedupeCache, LruCache } from '../utils/cache';

export interface CommentListEntry {
  total: number;
  hasMore: boolean;
  nextCursor: string | null;
  page: number;
  items: CommentItem[];
}

export interface FloorEntry {
  open: boolean;
  loading: boolean;
  error: boolean;
  total: number;
  hasMore: boolean;
  nextCursor: string | null;
  page: number;
  items: CommentItem[];
}

export const EMPTY_FLOOR: FloorEntry = {
  open: false,
  loading: false,
  error: false,
  total: 0,
  hasMore: false,
  nextCursor: null,
  page: 0,
  items: [],
};

const commentCache = new AsyncDedupeCache<string, CommentListEntry>(30);
const floorCache = new LruCache<string, FloorEntry>(200);

export function mergeCommentItems(prev: CommentItem[], next: CommentItem[]): CommentItem[] {
  const out = [...prev];
  const seen = new Set(prev.map((it) => it.id));
  for (const it of next) {
    if (!seen.has(it.id)) {
      seen.add(it.id);
      out.push(it);
    }
  }
  return out;
}

export function readCommentCache(key: string): CommentListEntry | undefined {
  return commentCache.get(key);
}

export function writeCommentCache(key: string, entry: CommentListEntry): void {
  commentCache.set(key, entry);
}

export function readFloorCache(key: string): FloorEntry | undefined {
  return floorCache.get(key);
}

export function writeFloorCache(key: string, entry: FloorEntry): void {
  floorCache.set(key, entry);
}

export function getFloorCacheSnapshot(): Record<string, FloorEntry> {
  return Object.fromEntries(floorCache.entries());
}

export function clearCommentsCache(): void {
  commentCache.clear();
  floorCache.clear();
}

export function getCachedCommentCount(platform: Platform, rawId: string): number | null {
  const hot = commentCache.peek(`${platform}:${rawId}:hot`);
  if (hot) return hot.total;
  const latest = commentCache.peek(`${platform}:${rawId}:latest`);
  return latest ? latest.total : null;
}

export function fetchFirstCommentPage(
  platform: Platform,
  rawId: string,
  sort: CommentSort = 'hot',
  force = false,
): Promise<CommentListEntry> {
  const key = `${platform}:${rawId}:${sort}`;
  return commentCache.getOrLoad(
    key,
    async () => {
      const res = await api.getComments(platform, rawId, sort, 1, 20, null);
      return {
        total: res.total,
        hasMore: res.hasMore,
        nextCursor: res.nextCursor,
        page: 1,
        items: mergeCommentItems([], res.items ?? []),
      };
    },
    force,
  );
}
