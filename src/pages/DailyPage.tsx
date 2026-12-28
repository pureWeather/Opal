import type { CSSProperties } from 'react';
import { Play, RefreshCw, Shuffle } from 'lucide-react';
import { useApp } from '../state/store';
import { usePalette } from '../hooks/usePalette';
import { WARM_PALETTE } from '../utils/color';
import { formatDateLabel } from '../utils/format';
import { Cover, EmptyState } from '../components/Cover';
import { TrackListSkeleton } from '../components/Skeletons';
import { TrackRow } from '../components/TrackRow';
import { BackButton } from './BackButton';

export function DailyPage() {
  const app = useApp();
  const daily = app.feed?.dailyTracks ?? [];
  const tracks = daily.length > 0 ? daily : (app.feed?.everyoneListening ?? []);
  const title = daily.length > 0 ? '每日推荐' : '今日精选';
  const palette = usePalette(tracks[0]?.coverUrl ?? null, WARM_PALETTE);
  const loading = app.feedRefreshing || (!app.feed && app.feedLoading);

  const heroStyle = {
    '--ha': palette[0],
    '--hb': palette[1],
    '--hc': palette[2],
  } as CSSProperties;

  const playAll = () => {
    if (tracks.length) app.playTrack(tracks[0], tracks);
  };

  const playShuffle = () => {
    if (!tracks.length) return;
    const shuffled = [...tracks];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    app.playTrack(shuffled[0], shuffled);
  };

  return (
    <div className="page daily-page">
      <div className="page-head">
        <BackButton always />
        <button
          type="button"
          className="icon-btn daily-refresh"
          aria-label="刷新"
          title="刷新"
          onClick={app.reloadFeed}
        >
          <RefreshCw size={17} className={app.feedLoading ? 'spin' : ''} />
        </button>
      </div>

      {loading ? (
        <TrackListSkeleton count={8} />
      ) : tracks.length ? (
        <div key={app.filter} className="stage-enter">
          <header className="daily-hero" style={heroStyle}>
            {tracks[0]?.coverUrl && (
              <div className="daily-hero-bg" aria-hidden="true">
                <img src={tracks[0].coverUrl} alt="" className="daily-hero-bg-img" draggable={false} />
              </div>
            )}
            <div className="daily-hero-art" aria-hidden="true">
              <div className="daily-covers">
                {tracks[1] && <Cover url={tracks[1].coverUrl} className="daily-cover c2" iconSize={20} />}
                {tracks[0] && <Cover url={tracks[0].coverUrl} className="daily-cover c1" iconSize={20} />}
              </div>
            </div>
            <div className="daily-hero-text min0">
              <div className="daily-hero-title-row">
                <h1 className="daily-hero-title">{title}</h1>
                <span className="date-pill">{formatDateLabel()}</span>
              </div>
              <p className="daily-hero-count tnum">{tracks.length} 首</p>
              <div className="daily-hero-actions">
                <button type="button" className="daily-play" onClick={playAll}>
                  <Play size={12} fill="currentColor" />
                  播放全部
                </button>
                <button type="button" className="daily-shuffle" onClick={playShuffle}>
                  <Shuffle size={13} />
                  随机播放
                </button>
              </div>
            </div>
          </header>

          <ul className="track-list">
            {tracks.map((track, i) => (
              <TrackRow
                key={`${track.id}-${i}`}
                track={track}
                index={i + 1}
                active={app.currentTrack?.id === track.id}
                liked={app.liked.has(track.id)}
                onPlay={(t) => app.playTrack(t, tracks)}
                onNext={app.enqueueNextTrack}
                onLike={app.toggleLike}
              />
            ))}
          </ul>
        </div>
      ) : (
        <EmptyState text="还没有推荐歌曲" />
      )}
    </div>
  );
}
