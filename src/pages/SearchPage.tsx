import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import * as api from '../services/tauri';
import { useLibrary, usePlaybackActions, usePlaybackState } from '../state/store';
import type { Platform, Playlist, SearchResult, Track } from '../types/music';
import { EmptyState } from '../components/Cover';
import { SegmentedControl } from '../components/SegmentedControl';
import { PlaylistGridSkeleton, TrackListSkeleton } from '../components/Skeletons';
import { TrackRow } from '../components/TrackRow';
import { PlaylistCard } from '../components/PlaylistCard';
import { AsyncDedupeCache } from '../utils/cache';
import { FILTERS, mixLists } from '../utils/format';
import { useOpenPlaylistCard, usePlayFromList } from './useHeroTracks';

const EMPTY_TRACKS: Track[] = [];
const searchCache = new AsyncDedupeCache<string, SearchResult>(32);

function mergeSearch(targets: Platform[], kw: string): { tracks: Track[]; playlists: Playlist[] } | null {
  const hits: SearchResult[] = [];
  for (const p of targets) {
    const item = searchCache.get(`${p}:${kw}`);
    if (!item) return null;
    hits.push(item);
  }
  return {
    tracks: mixLists(hits.map((x) => x.tracks)),
    playlists: mixLists(hits.map((x) => x.playlists)),
  };
}

export function SearchPage() {
  const { filter, setFilter } = useLibrary();
  const { currentTrack, liked } = usePlaybackState();
  const { enqueueNextTrack, toggleLike } = usePlaybackActions();
  const handleOpenPlaylist = useOpenPlaylistCard();

  const [keyword, setKeyword] = useState('');
  const [tab, setTab] = useState<'tracks' | 'playlists'>('tracks');
  const [result, setResult] = useState<{ tracks: Track[]; playlists: Playlist[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const seqRef = useRef(0);
  const prevKwRef = useRef('');

  useEffect(() => {
    const kw = keyword.trim();
    const kwChanged = kw !== prevKwRef.current;
    prevKwRef.current = kw;

    if (!kw) {
      seqRef.current += 1;
      setResult(null);
      setLoading(false);
      return;
    }

    const targets: Platform[] = filter === 'all' ? ['netease', 'qqmusic'] : [filter];
    const cached = mergeSearch(targets, kw);
    if (cached) {
      seqRef.current += 1;
      setResult(cached);
      setLoading(false);
      return;
    }

    setResult(null);
    setLoading(true);
    const seq = ++seqRef.current;

    const run = () => {
      void Promise.allSettled(
        targets.map((p) => searchCache.getOrLoad(`${p}:${kw}`, () => api.searchMusic(p, kw, 24))),
      ).then(() => {
        if (seq !== seqRef.current) return;
        const ok = targets
          .map((p) => searchCache.get(`${p}:${kw}`))
          .filter((x): x is SearchResult => Boolean(x));
        setResult({
          tracks: mixLists(ok.map((x) => x.tracks)),
          playlists: mixLists(ok.map((x) => x.playlists)),
        });
        setLoading(false);
      });
    };

    if (!kwChanged) {
      run();
      return;
    }
    const timer = window.setTimeout(run, 280);
    return () => window.clearTimeout(timer);
  }, [keyword, filter]);

  const tracks = result?.tracks ?? EMPTY_TRACKS;
  const playlists = result?.playlists ?? [];
  const handlePlay = usePlayFromList(tracks);

  return (
    <div className="page search-page">
      <div className="search-bar">
        <Search size={17} />
        <input
          className="search-input min0"
          value={keyword}
          placeholder="搜索歌曲、歌手、歌单"
          onChange={(e) => setKeyword(e.target.value)}
        />
        {keyword && (
          <button type="button" className="icon-btn sm" aria-label="清空" onClick={() => setKeyword('')}>
            <X size={15} />
          </button>
        )}
      </div>

      <div className="search-tools">
        <SegmentedControl
          options={FILTERS}
          value={filter}
          onChange={setFilter}
          ariaLabel="平台筛选"
        />
        <div className="search-tabs">
          <button type="button" className={tab === 'tracks' ? 'on' : ''} onClick={() => setTab('tracks')}>
            单曲
          </button>
          <button type="button" className={tab === 'playlists' ? 'on' : ''} onClick={() => setTab('playlists')}>
            歌单
          </button>
        </div>
      </div>

      {loading ? (
        tab === 'tracks' ? <TrackListSkeleton count={8} /> : <PlaylistGridSkeleton count={8} />
      ) : !result ? (
        <EmptyState text="搜索歌曲、歌手、歌单" icon={<Search size={20} />} />
      ) : tab === 'tracks' ? (
        tracks.length ? (
          <ul key={`${filter}:tracks`} className="track-list stage-enter">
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
          <EmptyState text="没有找到相关歌曲" icon={<Search size={20} />} />
        )
      ) : playlists.length ? (
        <div key={`${filter}:playlists`} className="pl-grid stage-enter">
          {playlists.map((pl) => (
            <PlaylistCard key={pl.id} playlist={pl} onOpen={handleOpenPlaylist} />
          ))}
        </div>
      ) : (
        <EmptyState text="没有找到相关歌单" icon={<Search size={20} />} />
      )}
    </div>
  );
}

export default SearchPage;
