import { useEffect } from 'react';
import { History, Play } from 'lucide-react';
import { useLibrary, usePlaybackActions, usePlaybackState } from '../../state/store';
import { EmptyState } from '../../components/Cover';
import { MobileSubHeader } from '../components/MobileSubHeader';
import { MobileTrackRow } from '../components/MobileTrackRow';
import { usePlayFromList } from '../../pages/useHeroTracks';

export function MobileRecent() {
  const { recent, refreshRecent } = useLibrary();
  const { currentTrack } = usePlaybackState();
  const { playTrack } = usePlaybackActions();
  const handlePlay = usePlayFromList(recent);

  useEffect(() => {
    refreshRecent();
  }, [refreshRecent]);

  return (
    <div className="m-page m-sub-page">
      <MobileSubHeader
        title="最近播放"
        right={
          recent.length ? (
            <button
              type="button"
              className="m-sub-text-btn"
              onClick={() => playTrack(recent[0], recent)}
            >
              <Play size={13} fill="currentColor" />
              全部播放
            </button>
          ) : null
        }
      />

      {recent.length ? (
        <ul className="m-trk-list stage-enter">
          {recent.map((track, i) => (
            <MobileTrackRow
              key={`${track.id}-${i}`}
              track={track}
              active={currentTrack?.id === track.id}
              onPlay={handlePlay}
            />
          ))}
        </ul>
      ) : (
        <EmptyState text="还没有播放记录" icon={<History size={20} />} />
      )}
    </div>
  );
}

export default MobileRecent;
