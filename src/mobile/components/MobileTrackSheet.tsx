import { useEffect, useRef, useState } from 'react';
import { Heart, ListPlus, MessageSquare, Play } from 'lucide-react';
import {
  useOverlay,
  usePlaybackActions,
  usePlaybackState,
  useUIActions,
  type TrackMenuState,
} from '../../state/store';
import { fetchFirstCommentPage, getCachedCommentCount } from '../../services/commentsCache';
import { useSheetDragDismiss } from '../../hooks/useSheetDragDismiss';
import { Cover, PlatformDot } from '../../components/Cover';
import { artistNames, formatCount } from '../../utils/format';

export function MobileTrackSheet() {
  const { trackMenu } = useOverlay();
  if (!trackMenu) return null;
  return <MobileTrackSheetInner menu={trackMenu} />;
}

function MobileTrackSheetInner({ menu }: { menu: TrackMenuState }) {
  const { closeTrackMenu, openComments } = useUIActions();
  const { liked: likedMap } = usePlaybackState();
  const { playTrack, enqueueNextTrack, toggleLike } = usePlaybackActions();

  const sheetRef = useRef<HTMLDivElement>(null);
  const [commentCount, setCommentCount] = useState<number | null>(null);

  const { track } = menu;
  const liked = likedMap.has(track.id);

  useEffect(() => {
    const cached = getCachedCommentCount(track.platform, track.rawId);
    setCommentCount(cached);
    if (cached !== null) return;
    let alive = true;
    fetchFirstCommentPage(track.platform, track.rawId, 'hot', false).then(
      (entry) => {
        if (alive) setCommentCount(entry.total);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [track.platform, track.rawId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeTrackMenu();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeTrackMenu]);

  const { handlers } = useSheetDragDismiss({
    targetRef: sheetRef,
    onDismiss: closeTrackMenu,
    canStart: (e) => !(e.target as HTMLElement).closest('button'),
    activationThreshold: 12,
    verticalRatio: 1.4,
    distanceThreshold: 64,
    snapBackMs: 260,
    trackDraggingState: false,
  });

  return (
    <div className="m-sheet-backdrop" onClick={closeTrackMenu}>
      <div
        ref={sheetRef}
        className="m-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={track.title}
        onClick={(e) => e.stopPropagation()}
        {...handlers}
      >
        <div className="m-sheet-grabber" aria-hidden="true" />

        <div className="m-sheet-head">
          <Cover url={track.coverUrl} className="m-sheet-cover" iconSize={20} />
          <div className="m-sheet-info min0">
            <span className="m-sheet-title ellipsis">{track.title}</span>
            <span className="m-sheet-sub ellipsis">
              <PlatformDot platform={track.platform} size={5} />
              <span className="ellipsis">{artistNames(track)}</span>
            </span>
          </div>
        </div>

        <div className="m-sheet-list">
          <button
            type="button"
            className="m-sheet-item"
            onClick={() => {
              if (menu.onPlay) menu.onPlay();
              else playTrack(track);
              closeTrackMenu();
            }}
          >
            <span className="m-sheet-icon">
              <Play size={18} fill="currentColor" />
            </span>
            <span>立即播放</span>
          </button>

          <button
            type="button"
            className="m-sheet-item"
            onClick={() => {
              enqueueNextTrack(track);
              closeTrackMenu();
            }}
          >
            <span className="m-sheet-icon">
              <ListPlus size={18} />
            </span>
            <span>下一首播放</span>
          </button>

          <button
            type="button"
            className="m-sheet-item"
            onClick={() => openComments(track)}
          >
            <span className="m-sheet-icon">
              <MessageSquare size={18} />
            </span>
            <span>查看评论</span>
            {commentCount !== null && (
              <span className="m-sheet-meta tnum">{formatCount(commentCount)}</span>
            )}
          </button>

          <button
            type="button"
            className={`m-sheet-item${liked ? ' accent' : ''}`}
            onClick={() => {
              toggleLike(track);
              closeTrackMenu();
            }}
          >
            <span className="m-sheet-icon">
              <Heart size={18} fill={liked ? 'currentColor' : 'none'} />
            </span>
            <span>{liked ? '取消喜欢' : '喜欢'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default MobileTrackSheet;
