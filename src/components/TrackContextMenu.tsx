import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Heart, ListPlus, MessageSquare, Play } from 'lucide-react';
import { useApp } from '../state/store';
import { formatCount } from '../utils/format';
import { fetchFirstCommentPage, getCachedCommentCount } from './CommentsDrawer';
import { Cover } from './Cover';

export function TrackContextMenu() {
  const app = useApp();
  const menu = app.trackMenu;
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [commentCount, setCommentCount] = useState<number | null>(null);

  const trackPlatform = menu?.track.platform;
  const trackRawId = menu?.track.rawId;

  useEffect(() => {
    if (!trackPlatform || !trackRawId) {
      setCommentCount(null);
      return;
    }
    const cached = getCachedCommentCount(trackPlatform, trackRawId);
    setCommentCount(cached);
    if (cached !== null) return;
    let alive = true;
    fetchFirstCommentPage(trackPlatform, trackRawId, 'hot', false).then(
      (entry) => {
        if (alive) setCommentCount(entry.total);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [trackPlatform, trackRawId]);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!menu || !el) return;
    const pad = 10;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const x = Math.max(pad, Math.min(menu.x, window.innerWidth - w - pad));
    const y = Math.max(pad, Math.min(menu.y, window.innerHeight - h - pad));
    setPos({ x, y });
  }, [menu, commentCount]);

  const closeTrackMenu = app.closeTrackMenu;

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        closeTrackMenu();
      }
    };
    const onContextMenu = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        closeTrackMenu();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeTrackMenu();
      }
    };
    const onDismiss = () => closeTrackMenu();

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('contextmenu', onContextMenu, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onDismiss, true);
    window.addEventListener('resize', onDismiss);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('contextmenu', onContextMenu, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onDismiss, true);
      window.removeEventListener('resize', onDismiss);
    };
  }, [menu, closeTrackMenu]);

  if (!menu) return null;

  const { track } = menu;
  const liked = app.liked.has(track.id);

  return (
    <div
      ref={menuRef}
      className="track-ctx-menu glass"
      role="menu"
      aria-label="歌曲菜单"
      style={pos ? { left: pos.x, top: pos.y } : { left: menu.x, top: menu.y }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div className="track-ctx-head">
        <Cover url={track.coverUrl} className="track-ctx-cover" iconSize={11} />
        <span className="track-ctx-title ellipsis">{track.title}</span>
      </div>
      <div className="track-ctx-sep" aria-hidden="true" />
      <button
        type="button"
        role="menuitem"
        className="track-ctx-item"
        onClick={() => {
          if (menu.onPlay) menu.onPlay();
          else app.playTrack(track);
          app.closeTrackMenu();
        }}
      >
        <Play size={15} />
        <span>播放</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="track-ctx-item"
        onClick={() => {
          app.enqueueNextTrack(track);
          app.closeTrackMenu();
        }}
      >
        <ListPlus size={15} />
        <span>下一首播放</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="track-ctx-item"
        onClick={() => app.openComments(track)}
      >
        <MessageSquare size={15} />
        <span>
          查看评论
          {commentCount !== null && (
            <span className="track-ctx-count tnum">({formatCount(commentCount)})</span>
          )}
        </span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={`track-ctx-item${liked ? ' liked' : ''}`}
        onClick={() => {
          app.toggleLike(track);
          app.closeTrackMenu();
        }}
      >
        <Heart size={15} fill={liked ? 'currentColor' : 'none'} className={liked ? 'liked' : ''} />
        <span>{liked ? '取消喜欢' : '喜欢'}</span>
      </button>
    </div>
  );
}
