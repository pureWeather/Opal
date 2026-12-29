import { memo, useEffect, type CSSProperties } from 'react';
import { Home, Pause, Play, Search, SkipForward, User } from 'lucide-react';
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
import { PageView } from '../pages/PageView';
import { Cover } from './Cover';
import { artistNames } from '../utils/format';
import * as api from '../services/tauri';
import '../styles/mobile.css';

type IconComponent = typeof Home;

const NAV: { kind: PageKind; label: string; Icon: IconComponent }[] = [
  { kind: 'home', label: '首页', Icon: Home },
  { kind: 'search', label: '搜索', Icon: Search },
  { kind: 'my', label: '我的', Icon: User },
];

function progressFillStyle(ratio: number): CSSProperties {
  const clamped = ratio.toFixed(4);
  return {
    '--mini-progress': clamped,
    transform: `scaleX(${clamped})`,
    transformOrigin: 'left center',
  } as CSSProperties;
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
    <div className="m-mini glass" data-player-capsule>
      <button
        type="button"
        className="m-mini-main min0"
        onClick={(e) => {
          const cap = e.currentTarget.closest<HTMLElement>('[data-player-capsule]');
          const cov = e.currentTarget.querySelector<HTMLElement>('[data-player-cover]');
          openImmersiveFrom(cap, cov);
        }}
      >
        <div data-player-cover>
          <Cover url={cover} className="m-mini-cover" iconSize={16} loading="eager" />
        </div>
        <div className="m-mini-info min0">
          <span className="m-mini-title ellipsis">{currentTrack.title}</span>
          <span className="m-mini-artist ellipsis">{artistNames(resolved)}</span>
        </div>
      </button>
      <div className="m-mini-ctrls">
        <button
          type="button"
          className="m-mini-btn"
          aria-label={isPlaying ? '暂停' : '播放'}
          onClick={togglePlay}
        >
          {isPlaying ? (
            <Pause size={16} fill="currentColor" />
          ) : (
            <Play size={16} fill="currentColor" className="m-mini-play-glyph" />
          )}
        </button>
        <button type="button" className="m-mini-btn" aria-label="下一首" onClick={next}>
          <SkipForward size={16} fill="currentColor" />
        </button>
      </div>
      <MobileMiniProgress active={!immersive} />
    </div>
  );
});

export function MobileShell() {
  const { page } = useNav();
  const { immersive } = useOverlay();
  const { navigate } = useUIActions();

  const pageKey = `${page.kind}:${page.rawId ?? ''}`;
  const activeIdx =
    page.kind === 'home' || page.kind === 'charts'
      ? 0
      : page.kind === 'search'
        ? 1
        : page.kind === 'my' || page.kind === 'recent' || page.kind === 'cache'
          ? 2
          : -1;

  useEffect(() => {
    void api.nativeSetStatusBarStyle(immersive);
    return () => {
      void api.nativeSetStatusBarStyle(false);
    };
  }, [immersive]);

  return (
    <div className="m-shell">
      <main className="m-scroll scroll" key={pageKey}>
        <PageView />
      </main>

      <div className="m-dock-stack">
        <MiniPlayer />
        <nav className="m-tabbar" aria-label="主导航">
          <span
            className="m-tab-thumb"
            aria-hidden="true"
            style={{
              opacity: activeIdx >= 0 ? 1 : 0,
              transform: `translate3d(${Math.max(0, activeIdx) * 100}%, 0, 0)`,
            }}
          />
          {NAV.map(({ kind, label, Icon }, idx) => {
            const active = activeIdx === idx;
            return (
              <button
                key={kind}
                type="button"
                className={`m-tab${active ? ' on' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => navigate({ kind })}
              >
                <Icon size={18} strokeWidth={active ? 2.2 : 1.8} />
                <span className="m-tab-label">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
