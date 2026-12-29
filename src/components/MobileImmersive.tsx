import {
  memo,
  useCallback,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  Heart,
  ListMusic,
  MessageSquare,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import {
  PLAYBACK_MODE_LABEL,
  playbackClock,
  useOverlay,
  usePlaybackActions,
  usePlaybackDurationMs,
  usePlaybackSecond,
  usePlaybackState,
  usePlaybackTimeMs,
  useSettings,
  useUIActions,
  type SeekbarStyle,
} from '../state/store';
import { useImmersiveMorph } from '../hooks/useImmersiveMorph';
import { useSheetDragDismiss } from '../hooks/useSheetDragDismiss';
import type { AudioQuality, LyricDocument, LyricLine, Track } from '../types/music';
import { AlbumCoverStage, CoverStyleMenu, PlaybackModeIcon } from './AlbumCoverStage';
import { FluidCoverCanvas } from './FluidCoverCanvas';
import { DepthLyricsView } from './DepthLyricsView';
import { SquigglySeekbar } from './SquigglySeekbar';
import { MorphToggleIcon } from './MotionPrimitives';
import { Cover } from './Cover';
import { QueueList } from './QueueList';
import { QualityMenu } from './QualityMenu';
import { artistNames, formatTime } from '../utils/format';
import '../styles/immersive.css';

type SubView = 'cover' | 'lyrics' | 'queue';

function findLyricIndex(lines: LyricLine[], timeMs: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (lines[mid].startMs <= timeMs) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

const MobileSeekbarLive = memo(function MobileSeekbarLive({
  playing,
  reducedMotion,
  variant,
  seed,
  onSeek,
}: {
  playing: boolean;
  reducedMotion: boolean;
  variant: SeekbarStyle;
  seed: string;
  onSeek: (ms: number) => void;
}) {
  const currentTimeMs = usePlaybackTimeMs();
  const durationMs = usePlaybackDurationMs();
  return (
    <SquigglySeekbar
      progressMs={currentTimeMs}
      durationMs={durationMs}
      playing={playing}
      reducedMotion={reducedMotion}
      variant={variant}
      seed={seed}
      onSeek={onSeek}
    />
  );
});

const MobileSeekbar = memo(function MobileSeekbar({
  active,
  playing,
  reducedMotion,
  variant,
  seed,
  onSeek,
}: {
  active: boolean;
  playing: boolean;
  reducedMotion: boolean;
  variant: SeekbarStyle;
  seed: string;
  onSeek: (ms: number) => void;
}) {
  if (active) {
    return (
      <MobileSeekbarLive
        playing={playing}
        reducedMotion={reducedMotion}
        variant={variant}
        seed={seed}
        onSeek={onSeek}
      />
    );
  }
  return (
    <SquigglySeekbar
      progressMs={playbackClock.getTime()}
      durationMs={playbackClock.getDuration()}
      playing={false}
      reducedMotion={reducedMotion}
      variant={variant}
      seed={seed}
      onSeek={onSeek}
    />
  );
});

const MobileElapsedTime = memo(function MobileElapsedTime() {
  const sec = usePlaybackSecond();
  return <span>{formatTime(sec * 1000)}</span>;
});

const MobileRemainingTime = memo(function MobileRemainingTime() {
  const sec = usePlaybackSecond();
  const durationMs = usePlaybackDurationMs();
  const restSec = Math.max(0, Math.floor(durationMs / 1000) - sec);
  return <span>-{formatTime(restSec * 1000)}</span>;
});

function renderLyricPreview(lines: LyricLine[], timeMs: number) {
  const previewIdx = findLyricIndex(lines, timeMs);
  const previewLine = previewIdx >= 0 ? lines[previewIdx] : null;
  const previewSub =
    previewLine?.translation ?? (previewIdx >= 0 ? (lines[previewIdx + 1]?.text ?? null) : null);
  return (
    <div className="m-lyric-preview">
      <span className="m-lyric-preview-line ellipsis">{previewLine?.text ?? ''}</span>
      <span className="m-lyric-preview-sub ellipsis">{previewSub ?? ''}</span>
    </div>
  );
}

const MobileLyricPreviewLive = memo(function MobileLyricPreviewLive({
  lines,
}: {
  lines: LyricLine[];
}) {
  const currentTimeMs = usePlaybackTimeMs();
  return renderLyricPreview(lines, currentTimeMs);
});

const MobileLyricPreview = memo(function MobileLyricPreview({
  active,
  lines,
}: {
  active: boolean;
  lines: LyricLine[];
}) {
  if (active) return <MobileLyricPreviewLive lines={lines} />;
  return renderLyricPreview(lines, playbackClock.getTime());
});

const MobileLyricsLive = memo(function MobileLyricsLive({
  lyric,
  loading,
  showTranslation,
  reducedMotion,
  onSeek,
  onTapStage,
}: {
  lyric: LyricDocument | null;
  loading: boolean;
  showTranslation: boolean;
  reducedMotion: boolean;
  onSeek: (ms: number) => void;
  onTapStage: () => void;
}) {
  const currentTimeMs = usePlaybackTimeMs();
  return (
    <DepthLyricsView
      lyric={lyric}
      loading={loading}
      currentTimeMs={currentTimeMs}
      showTranslation={showTranslation}
      reducedMotion={reducedMotion}
      onSeek={onSeek}
      tapToToggle
      onTapStage={onTapStage}
    />
  );
});

const MobileCommentButton = memo(function MobileCommentButton({
  track,
  onOpen,
}: {
  track: Track;
  onOpen: (track: Track) => void;
}) {
  const { commentsTrack } = useOverlay();
  const active = commentsTrack?.id === track.id;
  return (
    <button
      type="button"
      className={`m-imm-foot-btn${active ? ' on' : ''}`}
      aria-label="查看评论"
      title="查看评论"
      aria-pressed={active}
      onClick={() => onOpen(track)}
    >
      <MessageSquare size={19} />
    </button>
  );
});

const EMPTY_LINES: LyricLine[] = [];

function canStartSheetDrag(e: ReactPointerEvent<HTMLElement>): boolean {
  const target = e.target as HTMLElement;
  if (!target.closest('.m-imm-top, .m-cover-view')) return false;
  return !target.closest(
    'button, input, [role="slider"], .qmenu-wrap, .lyrics-scroll, .m-queue-list',
  );
}

export function MobileImmersive({ open }: { open: boolean }) {
  const { setImmersive, openDialog, openComments, immersiveOriginRef } = useUIActions();
  const { settings, reducedMotion, patchSettings } = useSettings();
  const {
    queue,
    currentTrack: track,
    payload,
    isPlaying,
    playbackMode,
    lyric,
    lyricLoading,
    liked,
    coverStyle,
    seekbarStyle,
  } = usePlaybackState();
  const {
    togglePlay,
    next,
    prev,
    seekTo,
    playQueueIndex,
    reorderQueueItems,
    removeQueueItem,
    cyclePlaybackMode,
    setCoverStyle,
    toggleLike,
  } = usePlaybackActions();

  const [sub, setSub] = useState<SubView>('cover');
  const [showTranslation, setShowTranslation] = useState(true);
  const bodyRef = useRef<HTMLDivElement>(null);
  const dragDismissYRef = useRef<number | null>(null);

  const closeImmersive = useCallback(() => setImmersive(false), [setImmersive]);
  const returnToCover = useCallback(() => setSub('cover'), []);
  const handleSelectQuality = useCallback(
    (q: AudioQuality) => patchSettings({ preferredQuality: q }),
    [patchSettings],
  );

  const { mounted, morphing, rootRef } = useImmersiveMorph({
    open,
    reducedMotion,
    originRef: immersiveOriginRef,
    variant: 'mobile',
    refs: { body: bodyRef },
    dragDismissYRef,
  });

  const drag = useSheetDragDismiss({
    targetRef: rootRef,
    dismissYRef: dragDismissYRef,
    enabled: open,
    onDismiss: closeImmersive,
    canStart: canStartSheetDrag,
    activationThreshold: 10,
    verticalRatio: 1.25,
    distanceThreshold: 96,
    velocityThreshold: 0.55,
    scaleDivisor: 2200,
    maxScaleDrop: 0.06,
    radiusFactor: 0.2,
    maxRadius: 28,
    snapBackMs: 340,
    trackDraggingState: false,
  });

  if (!track || !mounted) return null;

  const resolved = payload?.resolvedTrack ?? track;
  const cover = resolved.coverUrl ?? track.coverUrl;
  const isLiked = liked.has(resolved.id);
  const hasTranslation = Boolean(lyric?.hasTranslation);
  const upcoming = Math.max(0, queue.items.length - (queue.currentIndex ?? -1) - 1);
  const lines = lyric?.lines ?? EMPTY_LINES;

  const handleStageTap = () => {
    if (drag.consumeDragged()) return;
    setSub('lyrics');
  };

  const handleStageKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    handleStageTap();
  };

  const seekbar = (
    <MobileSeekbar
      active={open}
      playing={isPlaying && open}
      reducedMotion={reducedMotion}
      variant={seekbarStyle}
      seed={resolved.id}
      onSeek={seekTo}
    />
  );

  const mainPlay = (
    <button
      type="button"
      className="m-play main"
      aria-label={isPlaying ? '暂停' : '播放'}
      onClick={togglePlay}
    >
      <MorphToggleIcon
        active={isPlaying}
        activeIcon={<Pause size={34} fill="currentColor" />}
        inactiveIcon={<Play size={34} fill="currentColor" className="m-play-glyph" />}
      />
    </button>
  );

  return (
    <div
      ref={rootRef}
      className={`m-imm${open ? ' open' : ''}`}
      aria-hidden={!open}
      {...drag.handlers}
    >
      <FluidCoverCanvas
        coverUrl={cover}
        seed={track.id}
        reducedMotion={reducedMotion}
        playing={isPlaying}
        paused={morphing || !open}
      />

      <header className="m-imm-top">
        <button type="button" className="m-imm-btn" aria-label="收起" onClick={closeImmersive}>
          <ChevronDown size={22} />
        </button>
        {sub !== 'cover' ? (
          <button type="button" className="m-compact min0" onClick={returnToCover}>
            <Cover url={cover} className="m-compact-cover" iconSize={13} loading="eager" />
            <span className="min0 m-compact-text">
              <span className="m-compact-title ellipsis">{track.title}</span>
              <span className="m-compact-sub ellipsis">{artistNames(resolved)}</span>
            </span>
          </button>
        ) : (
          <div className="m-imm-pill" aria-hidden="true" />
        )}
        <div className="m-imm-acts">
          {sub === 'lyrics' && (
            <button
              type="button"
              className={`m-imm-btn text${showTranslation ? ' on' : ''}${hasTranslation ? '' : ' dim'}`}
              aria-label="切换译文"
              aria-pressed={showTranslation}
              onClick={() => setShowTranslation((v) => !v)}
            >
              译
            </button>
          )}
        </div>
      </header>

      <div ref={bodyRef} className="m-imm-body">
        {sub === 'cover' && (
          <div className="m-cover-view">
            <div
              className="m-stage-tap"
              role="button"
              tabIndex={0}
              aria-label="查看歌词"
              onClick={handleStageTap}
              onKeyDown={handleStageKey}
            >
              <div className={`m-cover-wrap${isPlaying ? ' playing' : ''}`}>
                <AlbumCoverStage
                  url={cover}
                  style={coverStyle}
                  playing={isPlaying && open}
                  reducedMotion={reducedMotion}
                  iconSize={46}
                  className="m-cover-stage"
                />
              </div>
              <MobileLyricPreview active={open} lines={lines} />
            </div>

            <div className="m-meta-row">
              <div className="m-meta min0">
                <h1 className="m-title ellipsis">{track.title}</h1>
                <p className="m-sub ellipsis">{artistNames(resolved)}</p>
              </div>
              <div className="m-meta-acts">
                <button
                  type="button"
                  className="m-meta-btn"
                  aria-label={isLiked ? '取消喜欢' : '喜欢'}
                  onClick={() => toggleLike(resolved)}
                >
                  <Heart size={20} className={isLiked ? 'liked' : ''} />
                </button>
                <button
                  type="button"
                  className="m-meta-btn"
                  aria-label="换源"
                  onClick={() => openDialog('fallback')}
                >
                  <ArrowLeftRight size={18} />
                </button>
              </div>
            </div>

            <div className="m-progress">
              {seekbar}
              <div className="m-times-bar tnum">
                <MobileElapsedTime />
                <QualityMenu
                  value={settings.preferredQuality}
                  actual={payload?.quality}
                  tone="dark"
                  reducedMotion={reducedMotion}
                  onSelect={handleSelectQuality}
                  buttonClassName="m-qual-pill"
                />
                <MobileRemainingTime />
              </div>
            </div>

            <div className="m-ctrls">
              <button
                type="button"
                className="m-play sub"
                aria-label={`播放模式：${PLAYBACK_MODE_LABEL[playbackMode]}`}
                title={PLAYBACK_MODE_LABEL[playbackMode]}
                onClick={cyclePlaybackMode}
              >
                <PlaybackModeIcon mode={playbackMode} size={19} />
              </button>
              <button type="button" className="m-play" aria-label="上一首" onClick={prev}>
                <SkipBack size={25} fill="currentColor" />
              </button>
              {mainPlay}
              <button type="button" className="m-play" aria-label="下一首" onClick={next}>
                <SkipForward size={25} fill="currentColor" />
              </button>
              <CoverStyleMenu
                value={coverStyle}
                reducedMotion={reducedMotion}
                onSelect={setCoverStyle}
                buttonClassName="m-play sub"
              />
            </div>
          </div>
        )}

        {sub === 'lyrics' && (
          <div className="m-lyrics-view">
            <div className="m-lyrics-wrap min0">
              {open ? (
                <MobileLyricsLive
                  lyric={lyric}
                  loading={lyricLoading}
                  showTranslation={showTranslation}
                  reducedMotion={reducedMotion}
                  onSeek={seekTo}
                  onTapStage={returnToCover}
                />
              ) : (
                <DepthLyricsView
                  lyric={lyric}
                  loading={lyricLoading}
                  currentTimeMs={playbackClock.getTime()}
                  showTranslation={showTranslation}
                  reducedMotion={reducedMotion}
                  onSeek={seekTo}
                  tapToToggle
                  onTapStage={returnToCover}
                />
              )}
            </div>
            <div className="m-lyrics-foot">
              <div className="m-progress">
                {seekbar}
                <div className="m-times tnum">
                  <MobileElapsedTime />
                  <MobileRemainingTime />
                </div>
              </div>
              <div className="m-ctrls sm">
                <button type="button" className="m-play" aria-label="上一首" onClick={prev}>
                  <SkipBack size={24} fill="currentColor" />
                </button>
                {mainPlay}
                <button type="button" className="m-play" aria-label="下一首" onClick={next}>
                  <SkipForward size={24} fill="currentColor" />
                </button>
              </div>
            </div>
          </div>
        )}

        {sub === 'queue' && (
          <div className="m-queue-view">
            <div className="m-queue-head">
              <h2 className="m-queue-title">
                接下来播放
                <span className="tnum m-queue-count">{upcoming}</span>
              </h2>
              <div className="m-queue-tools">
                <button
                  type="button"
                  className="m-imm-btn"
                  aria-label={`播放模式：${PLAYBACK_MODE_LABEL[playbackMode]}`}
                  title={PLAYBACK_MODE_LABEL[playbackMode]}
                  onClick={cyclePlaybackMode}
                >
                  <PlaybackModeIcon mode={playbackMode} size={17} />
                </button>
              </div>
            </div>
            <div className="m-queue-list scroll">
              {queue.items.length ? (
                <QueueList
                  queue={queue}
                  isPlaying={isPlaying}
                  tone="dark"
                  onPlay={playQueueIndex}
                  onRemove={removeQueueItem}
                  onReorder={reorderQueueItems}
                />
              ) : (
                <p className="qd-empty">队列是空的</p>
              )}
            </div>
            <div className="m-progress m-queue-progress">
              {seekbar}
              <div className="m-times tnum">
                <MobileElapsedTime />
                <MobileRemainingTime />
              </div>
            </div>
          </div>
        )}
      </div>

      <footer className="m-imm-foot">
        <button
          type="button"
          className={`m-imm-foot-btn${sub === 'lyrics' ? ' on' : ''}`}
          aria-label="歌词"
          aria-pressed={sub === 'lyrics'}
          onClick={() => setSub(sub === 'lyrics' ? 'cover' : 'lyrics')}
        >
          <Music2 size={19} />
        </button>
        <button
          type="button"
          className={`m-imm-foot-btn${sub === 'queue' ? ' on' : ''}`}
          aria-label="播放队列"
          aria-pressed={sub === 'queue'}
          onClick={() => setSub(sub === 'queue' ? 'cover' : 'queue')}
        >
          <ListMusic size={19} />
        </button>
        <MobileCommentButton track={resolved} onOpen={openComments} />
      </footer>
    </div>
  );
}
