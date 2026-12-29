import { useEffect } from 'react';
import { History } from 'lucide-react';
import { useLibrary, usePlaybackActions, usePlaybackState } from '../state/store';
import { EmptyState } from '../components/Cover';
import { TrackRow } from '../components/TrackRow';
import { BackButton } from './BackButton';
import { usePlayFromList } from './useHeroTracks';

export function RecentPage() {
  const { recent, refreshRecent } = useLibrary();
  const { currentTrack, liked } = usePlaybackState();
  const { enqueueNextTrack, toggleLike } = usePlaybackActions();
  const handlePlay = usePlayFromList(recent);

  useEffect(() => {
    refreshRecent();
  }, [refreshRecent]);

  return (
    <div className="page">
      <div className="page-head">
        <BackButton />
        <h1 className="page-title">最近播放</h1>
        <span className="page-count tnum">{recent.length} 首</span>
      </div>
      {recent.length ? (
        <ul className="track-list">
          {recent.map((track, i) => (
            <TrackRow
              key={`${track.id}-${i}`}
              track={track}
              index={i + 1}
              active={currentTrack?.id === track.id}
              liked={liked.has(track.id)}
              onPlay={handlePlay}
              onNext={enqueueNextTrack}
              onLike={toggleLike}
            />
          ))}
        </ul>
      ) : (
        <EmptyState text="还没有播放记录" icon={<History size={20} />} />
      )}
    </div>
  );
}

export default RecentPage;
