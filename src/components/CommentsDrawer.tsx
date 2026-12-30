import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useOverlay, useUIActions } from '../state/store';
import * as api from '../services/tauri';
import {
  EMPTY_FLOOR,
  fetchFirstCommentPage,
  getFloorCacheSnapshot,
  mergeCommentItems,
  readCommentCache,
  writeCommentCache,
  writeFloorCache,
  type CommentListEntry,
  type FloorEntry,
} from '../services/commentsCache';
import { useSheetDragDismiss } from '../hooks/useSheetDragDismiss';
import type { CommentItem, CommentSort, Track } from '../types/music';
import { artistNames, formatCount } from '../utils/format';
import { CommentItemRow } from './CommentItem';
import { Cover, EmptyState, PlatformDot } from './Cover';
import { SegmentedControl } from './SegmentedControl';

const SORT_OPTIONS: readonly { key: CommentSort; label: string }[] = [
  { key: 'hot', label: '最热' },
  { key: 'latest', label: '最新' },
];

export function CommentsDrawer() {
  const { commentsTrack } = useOverlay();
  if (!commentsTrack) return null;
  return (
    <CommentsDrawerContent
      key={`${commentsTrack.platform}:${commentsTrack.rawId}`}
      track={commentsTrack}
    />
  );
}

function CommentsDrawerContent({ track }: { track: Track }) {
  const { closeComments, showToast } = useUIActions();

  const [sort, setSort] = useState<CommentSort>('hot');
  const [view, setView] = useState<{
    key: string;
    data: CommentListEntry | null;
    loading: boolean;
    error: boolean;
  }>({ key: '', data: null, loading: false, error: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const [floors, setFloors] = useState<Record<string, FloorEntry>>(getFloorCacheSnapshot);

  const trackRef = useRef(track);
  trackRef.current = track;
  const listRef = useRef<CommentListEntry | null>(null);
  const floorsRef = useRef(floors);
  floorsRef.current = floors;
  const loadingMoreRef = useRef(false);
  const reqSeqRef = useRef(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLElement>(null);

  const platform = track.platform;
  const rawId = track.rawId;
  const trackKey = `${platform}:${rawId}`;
  const listKey = `${trackKey}:${sort}`;

  const { dragging, handlers: handleDragHandlers } = useSheetDragDismiss({
    targetRef: drawerRef,
    onDismiss: closeComments,
    canStart: () =>
      document.documentElement.dataset.shell === 'mobile' || window.innerWidth < 768,
    activationThreshold: 0,
    distanceThreshold: 72,
    snapBackMs: 260,
    trackDraggingState: true,
  });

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
    bodyRef.current?.scrollTo({ top: 0 });
    loadFirst(false);
  }, [trackKey, sort, loadFirst]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeComments();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [closeComments]);

  const loadMore = useCallback(() => {
    if (loadingMoreRef.current) return;
    const cur = listRef.current;
    if (!cur || !cur.hasMore) return;
    const seq = reqSeqRef.current;
    const nextPage = cur.page + 1;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    api
      .getComments(platform, rawId, sort, nextPage, 20, cur.nextCursor)
      .then(
        (res) => {
          if (seq !== reqSeqRef.current) return;
          const prev = listRef.current ?? cur;
          const entry: CommentListEntry = {
            total: res.total,
            hasMore: res.hasMore,
            nextCursor: res.nextCursor,
            page: nextPage,
            items: mergeCommentItems(prev.items, res.items ?? []),
          };
          writeCommentCache(listKey, entry);
          listRef.current = entry;
          setView((v) => (v.key === listKey ? { ...v, data: entry } : v));
        },
        () => {
          if (seq === reqSeqRef.current) showToast('加载更多评论失败');
        },
      )
      .finally(() => {
        loadingMoreRef.current = false;
        if (seq === reqSeqRef.current) setLoadingMore(false);
      });
  }, [platform, rawId, sort, listKey, showToast]);

  const fetchReplies = useCallback(
    (item: CommentItem, pageNum: number, cursor: string | null, append: boolean) => {
      const target = trackRef.current;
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
            items: mergeCommentItems(append && latest ? latest.items : [], res.items ?? []),
          });
        },
        () => {
          patchFloor(key, { loading: false, error: true });
        },
      );
    },
    [patchFloor],
  );

  const toggleFloor = useCallback(
    (item: CommentItem) => {
      const target = trackRef.current;
      const key = `${target.platform}:${target.rawId}:${item.id}`;
      const cur = floorsRef.current[key] ?? { ...EMPTY_FLOOR, total: item.replyCount };
      if (cur.open) {
        patchFloor(key, { open: false });
        return;
      }
      patchFloor(key, { open: true });
      if (cur.items.length === 0 && cur.page === 0 && !cur.loading && !cur.error) {
        fetchReplies(item, 1, null, false);
      }
    },
    [patchFloor, fetchReplies],
  );

  const collapseFloor = useCallback(
    (itemId: string) => {
      const target = trackRef.current;
      patchFloor(`${target.platform}:${target.rawId}:${itemId}`, { open: false });
    },
    [patchFloor],
  );

  const cachedForKey = useMemo(() => readCommentCache(listKey) ?? null, [listKey]);
  const curList = view.key === listKey ? (view.data ?? cachedForKey) : cachedForKey;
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
        <div className="cmt-handle" {...handleDragHandlers}>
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
              {curList.items.map((item) => (
                <CommentItemRow
                  key={item.id}
                  item={item}
                  floor={floors[`${trackKey}:${item.id}`]}
                  onToggleFloor={toggleFloor}
                  onFetchReplies={fetchReplies}
                  onCollapseFloor={collapseFloor}
                />
              ))}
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
