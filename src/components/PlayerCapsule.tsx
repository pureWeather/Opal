import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Heart,
  ListMusic,
  Maximize2,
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
import type { AudioQuality } from '../types/music';
import { usePalette } from '../hooks/usePalette';
import { PlaybackModeIcon } from './AlbumCoverStage';
import { SquigglySeekbar } from './SquigglySeekbar';
import { BlurSwapText, CrossfadeCover, MorphToggleIcon } from './MotionPrimitives';
import { QualityMenu } from './QualityMenu';
import { VolumeSlider } from './VolumeSlider';
import { artistNames, formatTime } from '../utils/format';

const DOCK_FALLBACK = ['#5c7cfa', '#495057', '#212529', '#12141a'];

const SHEEN_SPOT_STYLE: CSSProperties = {
  position: 'absolute',
  top: '50%',
  left: '38%',
  width: 480,
  height: 220,
  marginTop: -110,
  marginLeft: -240,
  background: 'radial-gradient(240px 110px at 50% 50%, rgba(164, 214, 210, 0.18), transparent 72%)',
  pointerEvents: 'none',
  transform: 'translate3d(0, 0, 0)',
};

const CapsuleCurrentTime = memo(function CapsuleCurrentTime() {
  const sec = usePlaybackSecond();
  return <span className="time tnum">{formatTime(sec * 1000)}</span>;
});

const CapsuleDuration = memo(function CapsuleDuration() {
  const durationMs = usePlaybackDurationMs();
  return <span className="time tnum">{formatTime(durationMs)}</span>;
});

const CapsuleSeekbar = memo(function CapsuleSeekbar({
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

const CapsuleProgress = memo(function CapsuleProgress({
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
  if (!active) {
    const snapTime = playbackClock.getTime();
    const snapDuration = playbackClock.getDuration();
    return (
      <div className="cap-progress">
        <span className="time tnum">{formatTime(snapTime)}</span>
        <SquigglySeekbar
          progressMs={snapTime}
          durationMs={snapDuration}
          playing={false}
          reducedMotion={reducedMotion}
          variant={variant}
          seed={seed}
          onSeek={onSeek}
        />
        <span className="time tnum">{formatTime(snapDuration)}</span>
      </div>
    );
  }

  return (
    <div className="cap-progress">
      <CapsuleCurrentTime />
      <CapsuleSeekbar
        playing={playing}
        reducedMotion={reducedMotion}
        variant={variant}
        seed={seed}
        onSeek={onSeek}
      />
      <CapsuleDuration />
    </div>
  );
});

export const PlayerCapsule = memo(function PlayerCapsule() {
  const { immersive, queueOpen } = useOverlay();
  const { openImmersiveFrom, openDialog, setQueueOpen } = useUIActions();
  const { settings, reducedMotion, patchSettings } = useSettings();
  const { currentTrack, payload, isPlaying, playbackMode, volume, liked, seekbarStyle } =
    usePlaybackState();
  const { togglePlay, next, prev, seekTo, setVolume, cyclePlaybackMode, toggleLike } =
    usePlaybackActions();

  const capsuleRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const sheenRef = useRef<HTMLSpanElement>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const sheenRafRef = useRef<number | null>(null);
  const pointerXRef = useRef(0);

  const resolved = payload?.resolvedTrack ?? currentTrack;
  const coverUrl = resolved?.coverUrl ?? currentTrack?.coverUrl ?? null;
  const dockPalette = usePalette(coverUrl, DOCK_FALLBACK);

  useEffect(
    () => () => {
      if (sheenRafRef.current !== null) cancelAnimationFrame(sheenRafRef.current);
    },
    [],
  );

  const openFromCapsule = useCallback(() => {
    openImmersiveFrom(capsuleRef.current, coverRef.current);
  }, [openImmersiveFrom]);

  const handleSelectQuality = useCallback(
    (q: AudioQuality) => patchSettings({ preferredQuality: q }),
    [patchSettings],
  );

  const onPointerEnter = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    rectRef.current = e.currentTarget.getBoundingClientRect();
  }, []);

  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    pointerXRef.current = e.clientX;
    if (sheenRafRef.current !== null) return;
    sheenRafRef.current = requestAnimationFrame(() => {
      sheenRafRef.current = null;
      const cap = capsuleRef.current;
      const sheen = sheenRef.current;
      if (!cap || !sheen) return;
      const r = rectRef.current ?? (rectRef.current = cap.getBoundingClientRect());
      const dx = pointerXRef.current - (r.left + r.width * 0.38);
      sheen.style.transform = `translate3d(${dx.toFixed(1)}px, 0, 0)`;
    });
  }, []);

  const onPointerLeave = useCallback(() => {
    if (sheenRafRef.current !== null) {
      cancelAnimationFrame(sheenRafRef.current);
      sheenRafRef.current = null;
    }
    rectRef.current = null;
  }, []);

  const dockStyle = useMemo(
    () => ({ '--cap-glow': dockPalette[0], '--mx': '-999px' }) as CSSProperties,
    [dockPalette],
  );

  if (!currentTrack || !resolved) return null;

  const needFallback = Boolean(payload?.fallbackMatch) || !currentTrack.playable;
  const isLiked = liked.has(resolved.id);
  const muted = volume <= 0.001;

  return (
    <div className={`capsule-wrap${immersive ? ' is-hidden' : ''}`}>
      <div
        ref={capsuleRef}
        data-player-capsule
        className="capsule glass"
        style={dockStyle}
        role="region"
        aria-label="播放控制"
        onPointerEnter={onPointerEnter}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
      >
        <div className="cap-sheen" aria-hidden="true">
          <span ref={sheenRef} style={SHEEN_SPOT_STYLE} />
        </div>

        <div className="cap-left min0">
          <button
            type="button"
            className="cap-open-hit min0"
            aria-label="展开播放页"
            onClick={openFromCapsule}
          >
            <div ref={coverRef} data-player-cover className="cap-cover-holder">
              <CrossfadeCover
                url={coverUrl}
                className="cap-cover"
                iconSize={16}
                reducedMotion={reducedMotion}
              />
            </div>
            <div className="cap-meta min0">
              <BlurSwapText swapKey={currentTrack.id} className="cap-title ellipsis">
                {currentTrack.title}
              </BlurSwapText>
              <BlurSwapText swapKey={currentTrack.id} className="cap-artist ellipsis">
                {artistNames(resolved)}
              </BlurSwapText>
            </div>
          </button>
          <button
            type="button"
            className="icon-btn sm cap-like"
            aria-label={isLiked ? '取消喜欢' : '喜欢'}
            onClick={() => toggleLike(resolved)}
          >
            <Heart size={15} className={isLiked ? 'liked heart-pop' : ''} />
          </button>
          {needFallback && (
            <button type="button" className="chip" onClick={() => openDialog('fallback')}>
              替补
            </button>
          )}
        </div>

        <div className="cap-mid">
          <div className="cap-ctrls">
            <button type="button" className="ctrl-btn" aria-label="上一首" onClick={prev}>
              <SkipBack size={16} fill="currentColor" />
            </button>
            <button
              type="button"
              className="ctrl-btn play"
              aria-label={isPlaying ? '暂停' : '播放'}
              onClick={togglePlay}
            >
              <MorphToggleIcon
                active={isPlaying}
                activeIcon={<Pause size={19} fill="currentColor" />}
                inactiveIcon={<Play size={19} fill="currentColor" />}
              />
            </button>
            <button type="button" className="ctrl-btn" aria-label="下一首" onClick={next}>
              <SkipForward size={16} fill="currentColor" />
            </button>
          </div>
          <CapsuleProgress
            active={!immersive}
            playing={isPlaying}
            reducedMotion={reducedMotion}
            variant={seekbarStyle}
            seed={resolved.id}
            onSeek={seekTo}
          />
        </div>

        <div className="cap-right">
          <QualityMenu
            value={settings.preferredQuality}
            actual={payload?.quality}
            tone="light"
            reducedMotion={reducedMotion}
            onSelect={handleSelectQuality}
            buttonClassName="cap-qbtn"
          />
          <div className="cap-vol-group">
            <button
              type="button"
              className="icon-btn sm"
              aria-label={muted ? '取消静音' : '静音'}
              onClick={() => setVolume(muted ? 0.8 : 0)}
            >
              <MorphToggleIcon
                active={muted}
                activeIcon={<VolumeX size={15} />}
                inactiveIcon={<Volume2 size={15} />}
              />
            </button>
            <VolumeSlider value={volume} onChange={setVolume} tone="light" className="cap-vol" />
          </div>
          <div className="cap-tool-group">
            <button
              type="button"
              className="icon-btn sm"
              aria-label={`播放模式：${PLAYBACK_MODE_LABEL[playbackMode]}`}
              title={PLAYBACK_MODE_LABEL[playbackMode]}
              onClick={cyclePlaybackMode}
            >
              <PlaybackModeIcon mode={playbackMode} size={14} />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              aria-label="播放队列"
              aria-expanded={queueOpen}
              onClick={() => setQueueOpen(!queueOpen)}
            >
              <ListMusic size={15} />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              aria-label="展开播放页"
              onClick={openFromCapsule}
            >
              <Maximize2 size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
