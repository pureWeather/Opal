import { memo } from 'react';
import { Play } from 'lucide-react';
import type { Playlist } from '../types/music';
import { Cover, PlatformDot } from './Cover';
import { formatCount } from '../utils/format';

export const PlaylistCard = memo(function PlaylistCard({
  playlist,
  onOpen,
  showMeta = false,
}: {
  playlist: Playlist;
  onOpen: (p: Playlist) => void;
  showMeta?: boolean;
}) {
  return (
    <button type="button" className="pl-card" onClick={() => onOpen(playlist)}>
      <div className="pl-cover">
        <Cover url={playlist.coverUrl} className="pl-img" iconSize={28} />
        {playlist.playCount > 0 && (
          <span className="pl-badge tnum">
            <Play size={9} fill="currentColor" />
            {formatCount(playlist.playCount)}
          </span>
        )}
        <span className="pl-hover-play" aria-hidden="true">
          <Play size={14} fill="currentColor" />
        </span>
      </div>
      <span className="pl-name clamp2">{playlist.name}</span>
      {showMeta && (
        <span className="pl-meta tnum">
          <PlatformDot platform={playlist.platform} size={5} />
          {playlist.trackCount} 首
        </span>
      )}
    </button>
  );
});
