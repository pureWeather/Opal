import { memo } from 'react';
import { Ellipsis } from 'lucide-react';
import type { Track } from '../../types/music';
import { useUIActions } from '../../state/store';
import { Cover, PlatformDot } from '../../components/Cover';
import { artistNames } from '../../utils/format';

export const MobileTrackRow = memo(function MobileTrackRow({
  track,
  index,
  active,
  onPlay,
}: {
  track: Track;
  index?: number;
  active: boolean;
  onPlay: (track: Track) => void;
}) {
  const { openTrackMenu } = useUIActions();
  const albumName = track.album?.name;

  return (
    <li className={`m-trk-row${active ? ' active' : ''}`}>
      <button type="button" className="m-trk-press min0" onClick={() => onPlay(track)}>
        {index !== undefined ? (
          <span className="m-trk-idx tnum">{index}</span>
        ) : null}
        <Cover url={track.coverUrl} className="m-trk-cover" iconSize={18} />
        <span className="m-trk-meta min0">
          <span className="m-trk-title ellipsis">{track.title}</span>
          <span className="m-trk-sub ellipsis">
            <PlatformDot platform={track.platform} size={5} />
            <span className="ellipsis">
              {artistNames(track)}
              {albumName ? ` · ${albumName}` : ''}
            </span>
          </span>
        </span>
      </button>
      <button
        type="button"
        className="m-trk-more"
        aria-label="更多操作"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          openTrackMenu(track, rect.left, rect.bottom, () => onPlay(track));
        }}
      >
        <Ellipsis size={17} />
      </button>
    </li>
  );
});
