import { useEffect, useState } from 'react';
import { Play, Shuffle } from 'lucide-react';
import * as api from '../../services/tauri';
import { usePlaybackActions, usePlaybackState } from '../../state/store';
import type { Platform, Playlist, Track } from '../../types/music';
import { Cover, EmptyState, PlatformDot } from '../../components/Cover';
import { PlaylistSkeleton } from '../../components/Skeletons';
import { MobileSubHeader } from '../components/MobileSubHeader';
import { MobileTrackRow } from '../components/MobileTrackRow';
import { AsyncDedupeCache } from '../../utils/cache';
import { formatCount, platformName } from '../../utils/format';
import { usePlayFromList } from '../../pages/useHeroTracks';

const EMPTY_TRACKS: Track[] = [];
const playlistCache = new AsyncDedupeCache<string, [Playlist, Track[]]>(16);

export function MobilePlaylist({ platform, rawId }: { platform: Platform; rawId: string }) {
  const { currentTrack } = usePlaybackState();
  const { playTrack } = usePlaybackActions();
  const cacheKey = `${platform}:${rawId}`;
  const [data, setData] = useState<[Playlist, Track[]] | null>(
    () => playlistCache.peek(cacheKey) ?? null,
  );
  const [loading, setLoading] = useState(() => !playlistCache.has(cacheKey));

  const tracks = data?.[1] ?? EMPTY_TRACKS;
  const handlePlay = usePlayFromList(tracks);

  useEffect(() => {
    const cached = playlistCache.get(cacheKey);
    if (cached) {
      setData(cached);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setData(null);
    playlistCache
      .getOrLoad(cacheKey, () => api.getPlaylistDetail(platform, rawId))
      .then(
        (d) => {
          if (!alive) return;
          setData(d);
          setLoading(false);
        },
        () => {
          if (alive) setLoading(false);
        },
      );
    return () => {
      alive = false;
    };
  }, [cacheKey, platform, rawId]);

  const playShuffle = () => {
    if (!tracks.length) return;
    const shuffled = [...tracks];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    playTrack(shuffled[0], shuffled);
  };

  if (loading) {
    return (
      <div className="m-page m-sub-page">
        <MobileSubHeader showTitleWhenTop={false} />
        <PlaylistSkeleton />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="m-page m-sub-page">
        <MobileSubHeader showTitleWhenTop={false} />
        <EmptyState text="歌单加载失败" />
      </div>
    );
  }

  const [playlist] = data;

  return (
    <div className="m-page m-sub-page">
      <MobileSubHeader title={playlist.name} showTitleWhenTop={false} />

      <div key={cacheKey} className="stage-enter">
        <header className="m-pl-hero">
          <Cover url={playlist.coverUrl} className="m-pl-hero-cover" iconSize={40} loading="eager" />
          <h1 className="m-pl-hero-title clamp2">{playlist.name}</h1>
          <p className="m-pl-hero-meta ellipsis">
            <PlatformDot platform={playlist.platform} size={6} />
            <span>
              {playlist.creator || platformName(playlist.platform)} · {playlist.trackCount} 首
              {playlist.playCount > 0 ? ` · ${formatCount(playlist.playCount)} 播放` : ''}
            </span>
          </p>
        </header>

        <div className="m-action-pair">
          <button
            type="button"
            className="m-btn-primary"
            disabled={!tracks.length}
            onClick={() => tracks.length && playTrack(tracks[0], tracks)}
          >
            <Play size={15} fill="currentColor" className="m-mini-play-glyph" />
            播放全部
          </button>
          <button
            type="button"
            className="m-btn-soft"
            disabled={!tracks.length}
            onClick={playShuffle}
          >
            <Shuffle size={15} />
            随机播放
          </button>
        </div>

        {tracks.length ? (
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
        ) : (
          <EmptyState text="歌单里还没有歌曲" />
        )}
      </div>
    </div>
  );
}

export default MobilePlaylist;
