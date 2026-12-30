import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, Search, X } from 'lucide-react';
import * as api from '../../services/tauri';
import { useLibrary, usePlaybackState, useSettings, useUIActions } from '../../state/store';
import type { Platform, Playlist, SearchResult, Track } from '../../types/music';
import { EmptyState } from '../../components/Cover';
import { PlaylistGridSkeleton, TrackListSkeleton } from '../../components/Skeletons';
import { MobileFilterTrigger, MobilePlaylistCard } from '../components/MobilePrimitives';
import { MobileTrackRow } from '../components/MobileTrackRow';
import { AsyncDedupeCache } from '../../utils/cache';
import { mixLists } from '../../utils/format';
import { useOpenPlaylistCard, usePlayFromList } from '../../pages/useHeroTracks';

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

export function MobileSearch() {
  const { filter, setFilter } = useLibrary();
  const { reducedMotion } = useSettings();
  const { currentTrack } = usePlaybackState();
  const { goBack } = useUIActions();
  const handleOpenPlaylist = useOpenPlaylistCard();

  const [keyword, setKeyword] = useState('');
  const [tab, setTab] = useState<'tracks' | 'playlists'>('tracks');
  const [result, setResult] = useState<{ tracks: Track[]; playlists: Playlist[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const seqRef = useRef(0);
  const prevKwRef = useRef('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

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
    <div className="m-page m-search-page">
      <div className="m-search-sticky">
        <button type="button" className="m-sub-back" aria-label="返回" onClick={goBack}>
          <ChevronLeft size={22} strokeWidth={2} />
        </button>

        <div className="m-search-field min0">
          <Search size={16} className="m-home-search-icon" />
          <input
            ref={inputRef}
            className="m-search-input min0"
            value={keyword}
            placeholder="搜索歌曲、歌手或歌单"
            onChange={(e) => setKeyword(e.target.value)}
          />
          {keyword && (
            <button
              type="button"
              className="m-search-clear"
              aria-label="清空"
              onClick={() => setKeyword('')}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <MobileFilterTrigger value={filter} reducedMotion={reducedMotion} onChange={setFilter} />
      </div>

      <div className="m-search-tabs" role="tablist" aria-label="结果类型">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'tracks'}
          className={`m-search-tab${tab === 'tracks' ? ' on' : ''}`}
          onClick={() => setTab('tracks')}
        >
          单曲
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'playlists'}
          className={`m-search-tab${tab === 'playlists' ? ' on' : ''}`}
          onClick={() => setTab('playlists')}
        >
          歌单
        </button>
      </div>

      {loading ? (
        tab === 'tracks' ? <TrackListSkeleton count={7} /> : <PlaylistGridSkeleton count={6} />
      ) : !result ? (
        <EmptyState text="输入歌名、歌手或歌单名" icon={<Search size={20} />} />
      ) : tab === 'tracks' ? (
        tracks.length ? (
          <ul key={`${filter}:tracks`} className="m-trk-list stage-enter">
            {tracks.map((track, i) => (
              <MobileTrackRow
                key={`${track.id}-${i}`}
                track={track}
                active={currentTrack?.id === track.id}
                onPlay={handlePlay}
              />
            ))}
          </ul>
        ) : (
          <EmptyState text="没有找到相关歌曲" icon={<Search size={20} />} />
        )
      ) : playlists.length ? (
        <div key={`${filter}:playlists`} className="m-pl-grid stage-enter">
          {playlists.map((pl) => (
            <MobilePlaylistCard key={pl.id} playlist={pl} showMeta onOpen={handleOpenPlaylist} />
          ))}
        </div>
      ) : (
        <EmptyState text="没有找到相关歌单" icon={<Search size={20} />} />
      )}
    </div>
  );
}

export default MobileSearch;
