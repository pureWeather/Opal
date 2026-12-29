import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import * as api from '../services/tauri';
import { usePlaybackActions, usePlaybackState } from '../state/store';
import type { Platform, Playlist, Track } from '../types/music';
import { Cover, EmptyState, PlatformDot } from '../components/Cover';
import { PlaylistSkeleton } from '../components/Skeletons';
import { TrackRow } from '../components/TrackRow';
import { AsyncDedupeCache } from '../utils/cache';
import { formatCount, platformName } from '../utils/format';
import { BackButton } from './BackButton';
import { usePlayFromList } from './useHeroTracks';

const EMPTY_TRACKS: Track[] = [];
const playlistCache = new AsyncDedupeCache<string, [Playlist, Track[]]>(16);

export function PlaylistPage({ platform, rawId }: { platform: Platform; rawId: string }) {
  const { currentTrack, liked } = usePlaybackState();
  const { playTrack, enqueueNextTrack, toggleLike } = usePlaybackActions();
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

  if (loading) {
    return (
      <div className="page">
        <div className="page-head">
          <BackButton always />
        </div>
        <PlaylistSkeleton />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="page">
        <div className="page-head">
          <BackButton always />
        </div>
        <EmptyState text="歌单加载失败" />
      </div>
    );
  }

  const [playlist] = data;

  return (
    <div className="page playlist-page">
      <div className="page-head">
        <BackButton always />
      </div>

      <div key={cacheKey} className="stage-enter">
        <header className="pl-head">
          <Cover url={playlist.coverUrl} className="pl-head-cover" iconSize={36} loading="eager" />
          <div className="pl-head-text min0">
            <h1 className="pl-head-title clamp2">{playlist.name}</h1>
            <p className="pl-head-meta ellipsis">
              <PlatformDot platform={playlist.platform} size={6} />
              <span className="ellipsis">
                {playlist.creator || '未知'} · {platformName(playlist.platform)} · {playlist.trackCount} 首
              </span>
            </p>
            {playlist.description && <p className="pl-head-desc clamp2">{playlist.description}</p>}
            <div className="pl-head-actions">
              <button
                type="button"
                className="pill-btn"
                disabled={!tracks.length}
                onClick={() => tracks.length && playTrack(tracks[0], tracks)}
              >
                <Play size={12} fill="currentColor" />
                播放全部
              </button>
              {playlist.playCount > 0 && (
                <span className="pl-head-count tnum">{formatCount(playlist.playCount)} 次播放</span>
              )}
            </div>
          </div>
        </header>

        {tracks.length ? (
          <ul className="track-list">
            {tracks.map((track, i) => (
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
          <EmptyState text="歌单里还没有歌曲" />
        )}
      </div>
    </div>
  );
}

export default PlaylistPage;
