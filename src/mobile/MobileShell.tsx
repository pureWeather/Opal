import { memo, useEffect, useMemo, type CSSProperties } from 'react';
import { Pause, Play, SkipForward } from 'lucide-react';
import {
  playbackClock,
  useNav,
  useOverlay,
  usePlaybackActions,
  usePlaybackDurationMs,
  usePlaybackState,
  usePlaybackTimeMs,
  useUIActions,
  type PageKind,
} from '../state/store';
import { usePalette } from '../hooks/usePalette';
import { PageView } from '../pages/PageView';
import { Cover } from '../components/Cover';
import { MorphToggleIcon } from '../components/MotionPrimitives';
import { ChartsTabIcon, HomeTabIcon, MyTabIcon } from './components/TabIcons';
import { artistNames } from '../utils/format';
import * as api from '../services/tauri';
import './styles/mobile.css';

type TabIconComponent = typeof HomeTabIcon;

const SHELL_FALLBACK = ['#e11d48', '#fb923c', '#94a3b8', '#eef1f5'];

const PRIMARY_TABS: { kind: PageKind; label: string; Icon: TabIconComponent }[] = [
  { kind: 'home', label: '首页', Icon: HomeTabIcon },
  { kind: 'charts', label: '榜单', Icon: ChartsTabIcon },
  { kind: 'my', label: '我的', Icon: MyTabIcon },
];

function progressFillStyle(ratio: number): CSSProperties {
  return { '--mini-progress': ratio.toFixed(4) } as CSSProperties;
}

const MobileMiniProgressLive = memo(function MobileMiniProgressLive() {
  const currentTimeMs = usePlaybackTimeMs();
  const durationMs = usePlaybackDurationMs();
  const ratio = durationMs > 0 ? Math.min(1, Math.max(0, currentTimeMs / durationMs)) : 0;
  return (
    <div className="m-mini-progress" aria-hidden="true">
      <span className="m-mini-progress-fill" style={progressFillStyle(ratio)} />
    </div>
  );
});

const MobileMiniProgress = memo(function MobileMiniProgress({ active }: { active: boolean }) {
  if (active) return <MobileMiniProgressLive />;
  const snapDuration = playbackClock.getDuration();
  const ratio =
    snapDuration > 0 ? Math.min(1, Math.max(0, playbackClock.getTime() / snapDuration)) : 0;
  return (
    <div className="m-mini-progress" aria-hidden="true">
      <span className="m-mini-progress-fill" style={progressFillStyle(ratio)} />
    </div>
  );
});

const MiniPlayer = memo(function MiniPlayer() {
  const { currentTrack, payload, isPlaying } = usePlaybackState();
  const { togglePlay, next } = usePlaybackActions();
  const { openImmersiveFrom } = useUIActions();
  const { immersive } = useOverlay();

  if (!currentTrack) return null;
  const resolved = payload?.resolvedTrack ?? currentTrack;
  const cover = resolved.coverUrl ?? currentTrack.coverUrl;

  return (
    <div
      className="m-mini m-lg"
      data-player-capsule
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('.m-mini-ctrls')) return;
        const cap = e.currentTarget;
        const cov = cap.querySelector<HTMLElement>('[data-player-cover]');
        openImmersiveFrom(cap, cov);
      }}
    >
      <button
        type="button"
        className="m-mini-main min0"
        aria-label={`展开播放页：${currentTrack.title}`}
      >
        <div className="m-mini-cover-holder" data-player-cover>
          <Cover url={cover} className="m-mini-cover" iconSize={16} loading="eager" />
        </div>
        <div className="m-mini-info min0">
          <span className="m-mini-title ellipsis">{currentTrack.title}</span>
          <span className="m-mini-artist ellipsis">{artistNames(resolved)}</span>
        </div>
      </button>
      <div className="m-mini-ctrls" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="m-mini-btn"
          aria-label={isPlaying ? '暂停' : '播放'}
          onClick={togglePlay}
        >
          <MorphToggleIcon
            active={isPlaying}
            activeIcon={<Pause size={18} fill="currentColor" />}
            inactiveIcon={<Play size={18} fill="currentColor" className="m-mini-play-glyph" />}
          />
        </button>
        <button type="button" className="m-mini-btn" aria-label="下一首" onClick={next}>
          <SkipForward size={18} fill="currentColor" />
        </button>
      </div>
      <MobileMiniProgress active={!immersive} />
    </div>
  );
});

const MobileAmbientGlow = memo(function MobileAmbientGlow() {
  const { currentTrack, payload } = usePlaybackState();
  const activeCover = payload?.resolvedTrack?.coverUrl ?? currentTrack?.coverUrl ?? null;
  const ambient = usePalette(activeCover, SHELL_FALLBACK);
  const style = useMemo(
    () => ({ '--m-amb-a': ambient[0], '--m-amb-b': ambient[1] }) as CSSProperties,
    [ambient],
  );
  return <div className="m-shell-ambient" style={style} aria-hidden="true" />;
});

export function MobileShell() {
  const { page } = useNav();
  const { immersive } = useOverlay();
  const { navigate } = useUIActions();

  const pageKey = `${page.kind}:${page.platform ?? ''}:${page.rawId ?? ''}`;
  const activeIdx =
    page.kind === 'home' || page.kind === 'daily' || page.kind === 'search'
      ? 0
      : page.kind === 'charts'
        ? 1
        : page.kind === 'my' || page.kind === 'playlists' || page.kind === 'recent' || page.kind === 'cache'
          ? 2
          : -1;

  useEffect(() => {
    void api.nativeSetStatusBarStyle(immersive);
  }, [immersive]);

  useEffect(
    () => () => {
      void api.nativeSetStatusBarStyle(false);
    },
    [],
  );

  return (
    <div className="m-shell">
      <MobileAmbientGlow />
      <div className="m-status-veil" aria-hidden="true" />

      <main className="m-scroll scroll" key={pageKey}>
        <PageView />
      </main>

      <div className="m-dock-stack">
        <MiniPlayer />

        <nav className="m-tabbar m-lg" aria-label="主导航">
          <span
            className="m-tab-thumb"
            aria-hidden="true"
            style={{
              opacity: activeIdx >= 0 ? 1 : 0,
              transform: `translate3d(${Math.max(0, activeIdx) * 100}%, 0, 0)`,
            }}
          />
          {PRIMARY_TABS.map(({ kind, label, Icon }, idx) => {
            const active = activeIdx === idx;
            return (
              <button
                key={kind}
                type="button"
                className={`m-tab${active ? ' on' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => navigate({ kind })}
              >
                <Icon size={21} active={active} />
                <span className="m-tab-label">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

export default MobileShell;
