import { Play, RefreshCw, Shuffle } from 'lucide-react';
import { useLibrary, usePlaybackActions, usePlaybackState } from '../../state/store';
import { formatDateLabel } from '../../utils/format';
import { EmptyState } from '../../components/Cover';
import { TrackListSkeleton } from '../../components/Skeletons';
import { MobileSubHeader } from '../components/MobileSubHeader';
import { MobileTrackRow } from '../components/MobileTrackRow';
import { useHeroTracks, usePlayFromList } from '../../pages/useHeroTracks';

export function MobileDaily() {
  const { feed, feedLoading, feedRefreshing, filter, reloadFeed } = useLibrary();
  const { currentTrack } = usePlaybackState();
  const { playTrack } = usePlaybackActions();

  const {
    heroTracks: tracks,
    heroTitle: title,
    heroStyle,
    showSkeleton: loading,
  } = useHeroTracks(feed, feedLoading, feedRefreshing);
  const handlePlay = usePlayFromList(tracks);

  const playAll = () => {
    if (tracks.length) playTrack(tracks[0], tracks);
  };

  const playShuffle = () => {
    if (!tracks.length) return;
    const shuffled = [...tracks];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    playTrack(shuffled[0], shuffled);
  };

  return (
    <div className="m-page m-sub-page">
      <MobileSubHeader
        title={title}
        showTitleWhenTop={false}
        right={
          <button
            type="button"
            className="m-flat-orb sm"
            aria-label="刷新"
            onClick={reloadFeed}
          >
            <RefreshCw size={15} className={feedLoading ? 'spin' : ''} />
          </button>
        }
      />

      {loading ? (
        <TrackListSkeleton count={8} />
      ) : tracks.length ? (
        <div key={filter} className="stage-enter">
          <div className="m-detail-banner" style={heroStyle}>
            {tracks[0]?.coverUrl && (
              <img
                src={tracks[0].coverUrl}
                alt=""
                className="m-daily-art-full"
                draggable={false}
                decoding="async"
              />
            )}
            <div className="m-daily-top">
              <span className="m-daily-kicker">{formatDateLabel()}</span>
            </div>
            <div className="m-daily-blur" aria-hidden="true" />
            <div className="m-daily-foot">
              <div className="m-daily-copy min0">
                <h1 className="m-daily-title ellipsis">{title}</h1>
                <p className="m-daily-artists tnum">{tracks.length} 首精选</p>
              </div>
            </div>
          </div>

          <div className="m-action-pair">
            <button type="button" className="m-btn-primary" onClick={playAll}>
              <Play size={15} fill="currentColor" className="m-mini-play-glyph" />
              播放全部
            </button>
            <button type="button" className="m-btn-soft" onClick={playShuffle}>
              <Shuffle size={15} />
              随机播放
            </button>
          </div>

          <ul className="m-trk-list">
            {tracks.map((track, i) => (
              <MobileTrackRow
                key={`${track.id}-${i}`}
                track={track}
                index={i + 1}
                active={currentTrack?.id === track.id}
                onPlay={handlePlay}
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

export default MobileDaily;
