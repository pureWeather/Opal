import { useCallback, useMemo, useRef, type CSSProperties } from 'react';
import { usePlaybackActions, useUIActions } from '../state/store';
import { usePalette } from '../hooks/usePalette';
import { WARM_PALETTE } from '../utils/color';
import type { HomeFeed, Playlist, Track } from '../types/music';

const EMPTY_TRACKS: Track[] = [];

export interface HeroData {
  daily: Track[];
  listeners: Track[];
  heroTracks: Track[];
  heroTitle: string;
  heroStyle: CSSProperties;
  showSkeleton: boolean;
}

/** 统一派生首页 / 每日推荐页的 Hero 曲目、标题、主色调与骨架屏状态。 */
export function useHeroTracks(
  feed: HomeFeed | null,
  feedLoading: boolean,
  feedRefreshing: boolean,
): HeroData {
  const daily = feed?.dailyTracks ?? EMPTY_TRACKS;
  const listeners = feed?.everyoneListening ?? EMPTY_TRACKS;
  const heroTracks = daily.length > 0 ? daily : listeners;
  const heroTitle = daily.length > 0 ? '每日推荐' : '今日精选';
  const palette = usePalette(heroTracks[0]?.coverUrl ?? null, WARM_PALETTE);
  const heroStyle = useMemo(
    () => ({ '--ha': palette[0], '--hb': palette[1], '--hc': palette[2] }) as CSSProperties,
    [palette],
  );
  const showSkeleton = feedRefreshing || (!feed && feedLoading);

  return { daily, listeners, heroTracks, heroTitle, heroStyle, showSkeleton };
}

/** 返回引用稳定的单曲播放回调，避免列表重渲染击穿 memoized TrackRow。 */
export function usePlayFromList(tracks: Track[]): (track: Track) => void {
  const { playTrack } = usePlaybackActions();
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;

  return useCallback(
    (track: Track) => {
      playTrack(track, tracksRef.current);
    },
    [playTrack],
  );
}

/** 返回引用稳定的歌单打开回调，配合 memoized PlaylistCard 使用。 */
export function useOpenPlaylistCard(): (playlist: Playlist) => void {
  const { openPlaylist } = useUIActions();

  return useCallback(
    (playlist: Playlist) => {
      openPlaylist(playlist.platform, playlist.rawId);
    },
    [openPlaylist],
  );
}
