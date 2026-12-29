import { memo, useCallback, useRef, useState } from 'react';
import {
  ChevronDown,
  Heart,
  ListMusic,
  ListPlus,
  MessageSquare,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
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
import type { AudioQuality, LyricDocument, Track } from '../types/music';
import { AlbumCoverStage, CoverStyleMenu, PlaybackModeIcon } from './AlbumCoverStage';
import { FluidCoverCanvas } from './FluidCoverCanvas';
import { DepthLyricsView } from './DepthLyricsView';
import { QueueList } from './QueueList';
import { SquigglySeekbar } from './SquigglySeekbar';
import { BlurSwapText, MorphToggleIcon } from './MotionPrimitives';
import { QualityMenu } from './QualityMenu';
import { VolumeSlider } from './VolumeSlider';
import { artistNames, formatTime } from '../utils/format';
import '../styles/immersive.css';

const ImmersiveSeekbarLive = memo(function ImmersiveSeekbarLive({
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

const ImmersiveSeekbar = memo(function ImmersiveSeekbar({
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
      <ImmersiveSeekbarLive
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

const ImmersiveElapsedTime = memo(function ImmersiveElapsedTime() {
  const sec = usePlaybackSecond();
  return <span>{formatTime(sec * 1000)}</span>;
});

const ImmersiveRemainingTime = memo(function ImmersiveRemainingTime() {
  const sec = usePlaybackSecond();
  const durationMs = usePlaybackDurationMs();
  const restSec = Math.max(0, Math.floor(durationMs / 1000) - sec);
  return <span>-{formatTime(restSec * 1000)}</span>;
});

const ImmersiveLyricsLive = memo(function ImmersiveLyricsLive({
  lyric,
  loading,
  showTranslation,
  reducedMotion,
  onSeek,
}: {
  lyric: LyricDocument | null;
  loading: boolean;
  showTranslation: boolean;
  reducedMotion: boolean;
  onSeek: (ms: number) => void;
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
    />
  );
});

const ImmersiveCommentButton = memo(function ImmersiveCommentButton({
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
      className={`imm-tool-btn${active ? ' on' : ''}`}
      aria-label="查看评论"
      aria-pressed={active}
      title="查看评论"
      onClick={() => onOpen(track)}
    >
      <MessageSquare size={15} />
    </button>
  );
});

export function ImmersivePlayer({ open }: { open: boolean }) {
  const { setImmersive, openDialog, openComments, immersiveOriginRef } = useUIActions();
  const { settings, reducedMotion, patchSettings } = useSettings();
  const {
    queue,
    currentTrack: track,
    payload,
    isPlaying,
    playbackMode,
    volume,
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
    setVolume,
    playQueueIndex,
    reorderQueueItems,
    removeQueueItem,
    cyclePlaybackMode,
    setCoverStyle,
    toggleLike,
  } = usePlaybackActions();

  const [showTranslation, setShowTranslation] = useState(true);
  const [rightTab, setRightTab] = useState<'lyrics' | 'queue'>('lyrics');

  const topRef = useRef<HTMLElement>(null);
  const coverWrapRef = useRef<HTMLDivElement>(null);
  const lowerRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLElement>(null);

  const { mounted, morphing, rootRef } = useImmersiveMorph({
    open,
    reducedMotion,
    originRef: immersiveOriginRef,
    variant: 'desktop',
    refs: { top: topRef, cover: coverWrapRef, lower: lowerRef, right: rightRef },
  });

  const handleSelectQuality = useCallback(
    (q: AudioQuality) => patchSettings({ preferredQuality: q }),
    [patchSettings],
  );

  if (!track || !mounted) return null;

  const resolved = payload?.resolvedTrack ?? track;
  const cover = resolved.coverUrl ?? track.coverUrl;
  const isLiked = liked.has(resolved.id);
  const muted = volume <= 0.001;
  const hasTranslation = Boolean(lyric?.hasTranslation);

  return (
    <div ref={rootRef} className={`immersive${open ? ' open' : ''}`} aria-hidden={!open}>
      <FluidCoverCanvas
        coverUrl={cover}
        seed={track.id}
        reducedMotion={reducedMotion}
        playing={isPlaying}
        paused={morphing || !open}
      />

      <div className="imm-inner">
        <header ref={topRef} className="imm-top" data-tauri-drag-region>
          <button type="button" className="imm-btn" aria-label="收起" onClick={() => setImmersive(false)}>
            <ChevronDown size={20} />
          </button>
          <div className="imm-drag" data-tauri-drag-region />
        </header>

        <div className="imm-body">
          <section className="imm-left">
            <div ref={coverWrapRef} className={`imm-cover-wrap${isPlaying ? ' playing' : ''}`}>
              <AlbumCoverStage
                url={cover}
                style={coverStyle}
                playing={isPlaying && open}
                reducedMotion={reducedMotion}
                iconSize={44}
              />
            </div>

            <div ref={lowerRef} className="imm-left-lower">
              <div className="imm-meta">
                <div className="min0">
                  <BlurSwapText as="h1" swapKey={track.id} className="imm-title ellipsis">
                    {track.title}
                  </BlurSwapText>
                  <BlurSwapText as="p" swapKey={track.id} className="imm-sub ellipsis">
                    {artistNames(resolved)}
                    {resolved.album?.name ? ` — ${resolved.album.name}` : ''}
                  </BlurSwapText>
                </div>
                <div className="imm-acts">
                  <button
                    type="button"
                    className="imm-btn"
                    aria-label={isLiked ? '取消喜欢' : '喜欢'}
                    onClick={() => toggleLike(resolved)}
                  >
                    <Heart size={18} className={isLiked ? 'liked heart-pop' : ''} />
                  </button>
                  <button
                    type="button"
                    className="imm-btn"
                    aria-label="换源"
                    onClick={() => openDialog('fallback')}
                  >
                    <ListPlus size={18} />
                  </button>
                </div>
              </div>

              <div className="imm-progress">
                <ImmersiveSeekbar
                  active={open}
                  playing={isPlaying && open}
                  reducedMotion={reducedMotion}
                  variant={seekbarStyle}
                  seed={resolved.id}
                  onSeek={seekTo}
                />
                <div className="imm-times tnum">
                  <ImmersiveElapsedTime />
                  <QualityMenu
                    value={settings.preferredQuality}
                    actual={payload?.quality}
                    tone="dark"
                    reducedMotion={reducedMotion}
                    onSelect={handleSelectQuality}
                    buttonClassName="imm-chip"
                  />
                  <ImmersiveRemainingTime />
                </div>
              </div>

              <div className="imm-ctrls">
                <button
                  type="button"
                  className="imm-ctrl"
                  aria-label={`播放模式：${PLAYBACK_MODE_LABEL[playbackMode]}`}
                  title={PLAYBACK_MODE_LABEL[playbackMode]}
                  onClick={cyclePlaybackMode}
                >
                  <PlaybackModeIcon mode={playbackMode} size={18} />
                </button>
                <button type="button" className="imm-ctrl" aria-label="上一首" onClick={prev}>
                  <SkipBack size={23} fill="currentColor" />
                </button>
                <button
                  type="button"
                  className="imm-ctrl main"
                  aria-label={isPlaying ? '暂停' : '播放'}
                  onClick={togglePlay}
                >
                  <MorphToggleIcon
                    active={isPlaying}
                    activeIcon={<Pause size={30} fill="currentColor" />}
                    inactiveIcon={<Play size={30} fill="currentColor" />}
                  />
                </button>
                <button type="button" className="imm-ctrl" aria-label="下一首" onClick={next}>
                  <SkipForward size={23} fill="currentColor" />
                </button>
                <CoverStyleMenu
                  value={coverStyle}
                  reducedMotion={reducedMotion}
                  onSelect={setCoverStyle}
                />
              </div>

              <div className="imm-vol">
                <button
                  type="button"
                  className="imm-btn"
                  aria-label={muted ? '取消静音' : '静音'}
                  onClick={() => setVolume(muted ? 0.8 : 0)}
                >
                  <MorphToggleIcon
                    active={muted}
                    activeIcon={<VolumeX size={16} />}
                    inactiveIcon={<Volume2 size={16} />}
                  />
                </button>
                <VolumeSlider value={volume} onChange={setVolume} tone="dark" className="imm-vol-slider" />
              </div>
            </div>
          </section>

          <section ref={rightRef} className="imm-right">
            <div className="imm-lyrics-box">
              {rightTab === 'lyrics' ? (
                <div key="lyrics" className="imm-pane stage-enter">
                  {open ? (
                    <ImmersiveLyricsLive
                      lyric={lyric}
                      loading={lyricLoading}
                      showTranslation={showTranslation}
                      reducedMotion={reducedMotion}
                      onSeek={seekTo}
                    />
                  ) : (
                    <DepthLyricsView
                      lyric={lyric}
                      loading={lyricLoading}
                      currentTimeMs={playbackClock.getTime()}
                      showTranslation={showTranslation}
                      reducedMotion={reducedMotion}
                      onSeek={seekTo}
                    />
                  )}
                </div>
              ) : (
                <div key="queue" className="imm-pane imm-queue-pane stage-enter">
                  <div className="imm-queue-head">
                    <h2>接下来播放</h2>
                    <span className="imm-queue-count tnum">{queue.items.length} 首</span>
                  </div>
                  <div className="imm-queue-scroll scroll">
                    {queue.items.length > 0 ? (
                      <QueueList
                        queue={queue}
                        isPlaying={isPlaying}
                        tone="dark"
                        onPlay={playQueueIndex}
                        onRemove={removeQueueItem}
                        onReorder={reorderQueueItems}
                      />
                    ) : (
                      <p className="lyrics-empty">队列是空的</p>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div className="imm-lyric-tools">
              {hasTranslation && rightTab === 'lyrics' && (
                <button
                  type="button"
                  className={`imm-tool-btn text${showTranslation ? ' on' : ''}`}
                  aria-label="切换译文"
                  aria-pressed={showTranslation}
                  title={showTranslation ? '隐藏译文' : '显示译文'}
                  onClick={() => setShowTranslation((v) => !v)}
                >
                  译
                </button>
              )}
              <button
                type="button"
                className={`imm-tool-btn${rightTab === 'queue' ? ' on' : ''}`}
                aria-label={rightTab === 'queue' ? '返回歌词' : '播放队列'}
                aria-pressed={rightTab === 'queue'}
                title={rightTab === 'queue' ? '返回歌词' : '播放队列'}
                onClick={() => setRightTab((v) => (v === 'lyrics' ? 'queue' : 'lyrics'))}
              >
                <ListMusic size={15} />
              </button>
              <ImmersiveCommentButton track={resolved} onOpen={openComments} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
