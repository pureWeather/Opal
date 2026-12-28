import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { ChevronDown, ThumbsUp, X } from 'lucide-react';
import { useApp } from '../state/store';
import * as api from '../services/tauri';
import type { CommentItem, CommentSort, Track } from '../types/music';
import { artistNames, formatCount } from '../utils/format';
import { Cover, EmptyState, PlatformDot } from './Cover';
import { SegmentedControl } from './SegmentedControl';

interface CommentListEntry {
  total: number;
  hasMore: boolean;
  nextCursor: string | null;
  page: number;
  items: CommentItem[];
}

interface FloorEntry {
  open: boolean;
  loading: boolean;
  error: boolean;
  total: number;
  hasMore: boolean;
  nextCursor: string | null;
  page: number;
  items: CommentItem[];
}

const COMMENT_CACHE_LIMIT = 30;
const FLOOR_CACHE_LIMIT = 200;
const EMPTY_FLOOR: FloorEntry = {
  open: false,
  loading: false,
  error: false,
  total: 0,
  hasMore: false,
  nextCursor: null,
  page: 0,
  items: [],
};

const commentCache = new Map<string, CommentListEntry>();
const floorCache = new Map<string, FloorEntry>();
const inFlightFirst = new Map<string, Promise<CommentListEntry>>();

export function getCachedCommentCount(platform: Track['platform'], rawId: string): number | null {
  const hot = commentCache.get(`${platform}:${rawId}:hot`);
  if (hot) return hot.total;
  const latest = commentCache.get(`${platform}:${rawId}:latest`);
  return latest ? latest.total : null;
}

export function fetchFirstCommentPage(
  platform: Track['platform'],
  rawId: string,
  sort: CommentSort = 'hot',
  force = false,
): Promise<CommentListEntry> {
  const key = `${platform}:${rawId}:${sort}`;
  if (!force) {
    const hit = readCommentCache(key);
    if (hit) return Promise.resolve(hit);
    const pending = inFlightFirst.get(key);
    if (pending) return pending;
  }
  const req = api
    .getComments(platform, rawId, sort, 1, 20, null)
    .then((res) => {
      const entry: CommentListEntry = {
        total: res.total,
        hasMore: res.hasMore,
        nextCursor: res.nextCursor,
        page: 1,
        items: mergeItems([], res.items ?? []),
      };
      writeCommentCache(key, entry);
      return entry;
    })
    .finally(() => {
      if (inFlightFirst.get(key) === req) inFlightFirst.delete(key);
    });
  inFlightFirst.set(key, req);
  return req;
}

function readCommentCache(key: string): CommentListEntry | undefined {
  const hit = commentCache.get(key);
  if (!hit) return undefined;
  commentCache.delete(key);
  commentCache.set(key, hit);
  return hit;
}

function writeCommentCache(key: string, entry: CommentListEntry) {
  commentCache.delete(key);
  commentCache.set(key, entry);
  while (commentCache.size > COMMENT_CACHE_LIMIT) {
    const oldest = commentCache.keys().next().value;
    if (oldest === undefined) break;
    commentCache.delete(oldest);
  }
}

function writeFloorCache(key: string, entry: FloorEntry) {
  floorCache.delete(key);
  floorCache.set(key, entry);
  while (floorCache.size > FLOOR_CACHE_LIMIT) {
    const oldest = floorCache.keys().next().value;
    if (oldest === undefined) break;
    floorCache.delete(oldest);
  }
}

function mergeItems(prev: CommentItem[], next: CommentItem[]): CommentItem[] {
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

function formatCommentTime(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  if (d.getFullYear() === now.getFullYear()) {
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const itemTime = (item: CommentItem) => item.timeText || formatCommentTime(item.timeMs);

const SORT_OPTIONS: readonly { key: CommentSort; label: string }[] = [
  { key: 'hot', label: '最热' },
  { key: 'latest', label: '最新' },
];

export function CommentsDrawer() {
  const app = useApp();
  const track = app.commentsTrack;
  const closeComments = app.closeComments;

  const [sort, setSort] = useState<CommentSort>('hot');
  const [view, setView] = useState<{
    key: string;
    data: CommentListEntry | null;
    loading: boolean;
    error: boolean;
  }>({ key: '', data: null, loading: false, error: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const [floors, setFloors] = useState<Record<string, FloorEntry>>(() =>
    Object.fromEntries(floorCache),
  );
  const [dragging, setDragging] = useState(false);

  const listRef = useRef<CommentListEntry | null>(null);
  const floorsRef = useRef(floors);
  floorsRef.current = floors;
  const loadingMoreRef = useRef(false);
  const reqSeqRef = useRef(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startY: number; dy: number; pointerId: number } | null>(null);
  const resetTimerRef = useRef<number | null>(null);

  const platform = track?.platform;
  const rawId = track?.rawId;
  const trackKey = platform && rawId ? `${platform}:${rawId}` : '';
  const listKey = trackKey ? `${trackKey}:${sort}` : '';

  const patchFloor = useCallback((key: string, patch: Partial<FloorEntry>) => {
    const prev = floorsRef.current;
    const cur = prev[key] ?? EMPTY_FLOOR;
    const nextEntry = { ...cur, ...patch };
    const nextMap = { ...prev, [key]: nextEntry };
    floorsRef.current = nextMap;
    writeFloorCache(key, nextEntry);
    setFloors(nextMap);
  }, []);

  const loadFirst = useCallback(
    (force: boolean) => {
      if (!platform || !rawId) return;
      const key = `${platform}:${rawId}:${sort}`;
      const seq = ++reqSeqRef.current;
      loadingMoreRef.current = false;
      setLoadingMore(false);

      const cached = force ? undefined : readCommentCache(key);
      if (cached) {
        listRef.current = cached;
        setView({ key, data: cached, loading: false, error: false });
        return;
      }

      listRef.current = null;
      setView({ key, data: null, loading: true, error: false });
      fetchFirstCommentPage(platform, rawId, sort, force).then(
        (entry) => {
          if (seq !== reqSeqRef.current) return;
          listRef.current = entry;
          setView({ key, data: entry, loading: false, error: false });
        },
        () => {
          if (seq !== reqSeqRef.current) return;
          listRef.current = null;
          setView({ key, data: null, loading: false, error: true });
        },
      );
    },
    [platform, rawId, sort],
  );

  useEffect(() => {
    if (!platform || !rawId) {
      reqSeqRef.current++;
      loadingMoreRef.current = false;
      listRef.current = null;
      setLoadingMore(false);
      return;
    }
    bodyRef.current?.scrollTo({ top: 0 });
    loadFirst(false);
  }, [trackKey, sort, platform, rawId, loadFirst]);

  useEffect(() => {
    if (!track) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeComments();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [track, closeComments]);

  useEffect(() => {
    setSort('hot');
    const el = drawerRef.current;
    if (el) {
      el.style.transition = '';
      el.style.transform = '';
    }
    setDragging(false);
    dragRef.current = null;
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  }, [trackKey]);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
    };
  }, []);

  const loadMore = () => {
    if (!platform || !rawId || loadingMoreRef.current) return;
    const cur = listRef.current;
    if (!cur || !cur.hasMore) return;
    const seq = reqSeqRef.current;
    const nextPage = cur.page + 1;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    api.getComments(platform, rawId, sort, nextPage, 20, cur.nextCursor).then(
      (res) => {
        if (seq !== reqSeqRef.current) return;
        const prev = listRef.current ?? cur;
        const entry: CommentListEntry = {
          total: res.total,
          hasMore: res.hasMore,
          nextCursor: res.nextCursor,
          page: nextPage,
          items: mergeItems(prev.items, res.items ?? []),
        };
        writeCommentCache(listKey, entry);
        listRef.current = entry;
        setView((v) => (v.key === listKey ? { ...v, data: entry } : v));
      },
      () => {
        if (seq === reqSeqRef.current) app.showToast('加载更多评论失败');
      },
    ).finally(() => {
      loadingMoreRef.current = false;
      if (seq === reqSeqRef.current) setLoadingMore(false);
    });
  };

  const fetchReplies = useCallback(
    (target: Track, item: CommentItem, pageNum: number, cursor: string | null, append: boolean) => {
      const key = `${target.platform}:${target.rawId}:${item.id}`;
      if (floorsRef.current[key]?.loading) return;
      patchFloor(key, { loading: true, error: false, total: item.replyCount });
      api.getCommentReplies(target.platform, target.rawId, item.id, pageNum, 15, cursor).then(
        (res) => {
          const latest = floorsRef.current[key];
          patchFloor(key, {
            loading: false,
            error: false,
            total: res.total,
            hasMore: res.hasMore,
            nextCursor: res.nextCursor,
            page: pageNum,
            items: mergeItems(append && latest ? latest.items : [], res.items ?? []),
          });
        },
        () => {
          patchFloor(key, { loading: false, error: true });
        },
      );
    },
    [patchFloor],
  );

  const toggleFloor = (target: Track, item: CommentItem) => {
    const key = `${target.platform}:${target.rawId}:${item.id}`;
    const cur = floorsRef.current[key] ?? { ...EMPTY_FLOOR, total: item.replyCount };
    if (cur.open) {
      patchFloor(key, { open: false });
      return;
    }
    patchFloor(key, { open: true });
    if (cur.items.length === 0 && cur.page === 0 && !cur.loading && !cur.error) {
      fetchReplies(target, item, 1, null, false);
    }
  };

  const onHandleDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (window.innerWidth >= 768) return;
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    dragRef.current = { startY: e.clientY, dy: 0, pointerId: e.pointerId };
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore inactive pointer
    }
  };

  const onHandleMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    const el = drawerRef.current;
    if (!st || !el || st.pointerId !== e.pointerId) return;
    const dy = Math.max(0, e.clientY - st.startY);
    st.dy = dy;
    el.style.transition = 'none';
    el.style.transform = `translate3d(0, ${dy}px, 0)`;
  };

  const onHandleEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore released pointer
      }
    }
    if (!st) return;
    const el = drawerRef.current;
    if (st.dy > 72) {
      if (el) {
        el.style.transition = '';
        el.style.transform = '';
      }
      setDragging(false);
      closeComments();
      return;
    }
    if (el) {
      el.style.transition = 'transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = 'translate3d(0, 0, 0)';
      resetTimerRef.current = window.setTimeout(() => {
        resetTimerRef.current = null;
        if (drawerRef.current) {
          drawerRef.current.style.transition = '';
          drawerRef.current.style.transform = '';
        }
      }, 280);
    }
    setDragging(false);
  };

  if (!track) return null;

  const cachedNow = readCommentCache(listKey) ?? null;
  const curList = view.key === listKey ? (view.data ?? cachedNow) : cachedNow;
  listRef.current = curList;
  const loading = view.key === listKey ? view.loading : !curList;
  const error = view.key === listKey ? view.error : false;

  return (
    <>
      <div className="cmt-backdrop" onClick={closeComments} aria-hidden="true" />
      <aside
        ref={drawerRef}
        className={`cmt-drawer${dragging ? ' dragging' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="歌曲评论"
      >
        <div
          className="cmt-handle"
          onPointerDown={onHandleDown}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleEnd}
          onPointerCancel={onHandleEnd}
        >
          <span className="cmt-handle-bar" aria-hidden="true" />
        </div>

        <header className="cmt-head">
          <Cover url={track.coverUrl} className="cmt-head-cover" iconSize={18} />
          <div className="cmt-head-text min0">
            <div className="cmt-head-title ellipsis">{track.title}</div>
            <div className="cmt-head-sub ellipsis">
              <PlatformDot platform={track.platform} size={5} />
              <span className="ellipsis">{artistNames(track)}</span>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn sm"
            aria-label="关闭评论"
            onClick={closeComments}
          >
            <X size={17} />
          </button>
        </header>

        <div className="cmt-bar">
          <span className="cmt-total tnum">
            {curList ? `${formatCount(curList.total)} 条评论` : ''}
          </span>
          <SegmentedControl
            options={SORT_OPTIONS}
            value={sort}
            onChange={setSort}
            ariaLabel="评论排序"
            className="cmt-seg"
          />
        </div>

        <div ref={bodyRef} className="cmt-body scroll">
          {loading ? (
            <div className="cmt-skel-list" aria-busy="true">
              {Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="cmt-skel-item">
                  <div className="skel cmt-skel-avatar" />
                  <div className="cmt-skel-lines">
                    <div className="skel skel-line sm w36" />
                    <div className={`skel skel-line ${i % 2 === 0 ? 'w86' : 'w68'}`} />
                    <div className="skel skel-line w52" />
                  </div>
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="cmt-state">
              <p>评论加载失败</p>
              <button type="button" className="cmt-more-btn" onClick={() => loadFirst(true)}>
                重试
              </button>
            </div>
          ) : !curList || curList.items.length === 0 ? (
            <EmptyState text="暂无评论" />
          ) : (
            <ul className="cmt-list">
              {curList.items.map((item) => {
                const floorKey = `${track.platform}:${track.rawId}:${item.id}`;
                const floor = floors[floorKey];
                const floorOpen = Boolean(floor?.open);
                const replied = item.replied;
                const timeLabel = itemTime(item);
                const metaLine = `${timeLabel}${item.location ? ` · ${item.location}` : ''}`;

                return (
                  <li key={item.id} className="cmt-item">
                    <Cover url={item.avatarUrl} className="cmt-avatar" iconSize={17} />
                    <div className="cmt-item-main min0">
                      <div className="cmt-item-head">
                        <span className="cmt-user ellipsis">{item.userName}</span>
                        <span className="cmt-likes tnum">
                          <ThumbsUp size={12} />
                          {formatCount(item.likedCount)}
                        </span>
                      </div>
                      {metaLine && <div className="cmt-time ellipsis">{metaLine}</div>}
                      <p className="cmt-text">{item.content}</p>

                      {replied && (
                        <div className="cmt-quote">
                          @{replied.userName}：{replied.content}
                        </div>
                      )}

                      {item.replyCount > 0 && (
                        <button
                          type="button"
                          className={`cmt-reply-toggle${floorOpen ? ' on' : ''}`}
                          aria-expanded={floorOpen}
                          onClick={() => toggleFloor(track, item)}
                        >
                          <span>
                            {floorOpen ? '收起回复' : `展开 ${item.replyCount} 条回复`}
                          </span>
                          <ChevronDown size={13} />
                        </button>
                      )}

                      {floorOpen && floor && (
                        <div className="cmt-floor">
                          {floor.loading && floor.items.length === 0 ? (
                            <div className="cmt-floor-skel" aria-busy="true">
                              <div className="skel skel-line sm w44" />
                              <div className="skel skel-line w72" />
                            </div>
                          ) : floor.error && floor.items.length === 0 ? (
                            <div className="cmt-floor-err">
                              <span>加载失败</span>
                              <button
                                type="button"
                                className="cmt-floor-btn"
                                onClick={() => fetchReplies(track, item, 1, null, false)}
                              >
                                重试
                              </button>
                            </div>
                          ) : (
                            <>
                              <ul className="cmt-replies">
                                {floor.items.map((reply) => {
                                  const replyTime = itemTime(reply);
                                  const replyMeta = `${replyTime}${
                                    reply.location ? ` · ${reply.location}` : ''
                                  }`;
                                  return (
                                    <li key={reply.id} className="cmt-reply">
                                      <Cover
                                        url={reply.avatarUrl}
                                        className="cmt-reply-avatar"
                                        iconSize={13}
                                      />
                                      <div className="cmt-reply-main min0">
                                        <div className="cmt-reply-user ellipsis">
                                          {reply.userName}
                                          {reply.replied && (
                                            <span className="cmt-reply-to ellipsis">
                                              {' '}回复 {reply.replied.userName}
                                            </span>
                                          )}
                                        </div>
                                        <p className="cmt-text">{reply.content}</p>
                                        <div className="cmt-reply-foot">
                                          {replyMeta && (
                                            <span className="cmt-time ellipsis">{replyMeta}</span>
                                          )}
                                          <span className="cmt-likes tnum">
                                            <ThumbsUp size={11} />
                                            {formatCount(reply.likedCount)}
                                          </span>
                                        </div>
                                      </div>
                                    </li>
                                  );
                                })}
                              </ul>
                              <div className="cmt-floor-foot">
                                {floor.hasMore && !floor.error && (
                                  <button
                                    type="button"
                                    className="cmt-floor-btn"
                                    disabled={floor.loading}
                                    onClick={() =>
                                      fetchReplies(
                                        track,
                                        item,
                                        floor.page + 1,
                                        floor.nextCursor,
                                        true,
                                      )
                                    }
                                  >
                                    {floor.loading ? '加载中…' : '展开更多回复'}
                                  </button>
                                )}
                                {floor.error && floor.items.length > 0 && (
                                  <>
                                    <span className="cmt-floor-err-text">加载失败</span>
                                    <button
                                      type="button"
                                      className="cmt-floor-btn"
                                      onClick={() =>
                                        fetchReplies(
                                          track,
                                          item,
                                          floor.page + 1,
                                          floor.nextCursor,
                                          true,
                                        )
                                      }
                                    >
                                      重试
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  className="cmt-floor-btn"
                                  onClick={() => patchFloor(floorKey, { open: false })}
                                >
                                  收起回复
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {!loading && !error && curList && curList.items.length > 0 && curList.hasMore && (
            <div className="cmt-more-wrap">
              <button
                type="button"
                className="cmt-more-btn"
                disabled={loadingMore}
                onClick={loadMore}
              >
                {loadingMore ? '加载中…' : '加载更多'}
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
