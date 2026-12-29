import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import * as api from '../services/tauri';
import type { AuthAccount, HomeFeed, Platform, Playlist, Track } from '../types/music';
import { mixLists } from '../utils/format';
import { useNav } from './uiStore';

export type Filter = 'all' | Platform;

export interface LibraryStore {
  accounts: AuthAccount[];
  nickname: string;
  refreshAccounts: () => void;
  filter: Filter;
  setFilter: (f: Filter) => void;
  feed: HomeFeed | null;
  feedLoading: boolean;
  feedRefreshing: boolean;
  reloadFeed: () => void;
  playlists: Playlist[];
  ensurePlaylists: () => void;
  refreshPlaylists: () => void;
  recent: Track[];
  ensureRecent: () => void;
  refreshRecent: () => void;
  reloadLibrary: () => void;
}

const LibraryContext = createContext<LibraryStore | null>(null);

export function useLibrary(): LibraryStore {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error('应用状态未初始化');
  return ctx;
}

/** 根据当前路由按需触发歌单 / 最近播放加载，避免冷启动热路径多余 IPC。 */
function LibraryRouteLoader({
  ensurePlaylists,
  ensureRecent,
}: {
  ensurePlaylists: () => void;
  ensureRecent: () => void;
}) {
  const { page } = useNav();
  useEffect(() => {
    if (page.kind === 'my' || page.kind === 'playlists') ensurePlaylists();
    if (page.kind === 'my' || page.kind === 'recent') ensureRecent();
  }, [page.kind, ensurePlaylists, ensureRecent]);
  return null;
}

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [accounts, setAccounts] = useState<AuthAccount[]>([]);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [feedsByPlatform, setFeedsByPlatform] = useState<Partial<Record<Platform, HomeFeed>>>({});
  const [loadingPlatforms, setLoadingPlatforms] = useState<Record<Platform, boolean>>({
    netease: true,
    qqmusic: true,
  });
  const [feedRefreshing, setFeedRefreshing] = useState(false);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [recent, setRecent] = useState<Track[]>([]);

  const feedsByPlatformRef = useRef(feedsByPlatform);
  feedsByPlatformRef.current = feedsByPlatform;
  const platformSeqRef = useRef<Record<Platform, number>>({ netease: 0, qqmusic: 0 });
  const refreshSeqRef = useRef(0);
  const prevPlatformsKeyRef = useRef<string | null>(null);

  const playlistsRequestedRef = useRef(false);
  const playlistsLoadedForKeyRef = useRef<string | null>(null);
  const playlistsSeqRef = useRef(0);
  const recentLoadedRef = useRef(false);

  const loggedPlatforms = useMemo(
    () => accounts.filter((a) => a.isLoggedIn).map((a) => a.platform),
    [accounts],
  );
  const platformsKey = loggedPlatforms.join(',');
  const platformsKeyRef = useRef(platformsKey);
  platformsKeyRef.current = platformsKey;
  const accountsLoadedRef = useRef(accountsLoaded);
  accountsLoadedRef.current = accountsLoaded;

  const nickname = useMemo(() => accounts.find((a) => a.isLoggedIn)?.nickname ?? '', [accounts]);

  const refreshAccounts = useCallback(() => {
    api.getAccounts().then(
      (list) => {
        setAccounts(list);
        setAccountsLoaded(true);
      },
      () => {
        setAccountsLoaded(true);
      },
    );
  }, []);

  const fetchPlaylistsForKey = useCallback((key: string) => {
    playlistsLoadedForKeyRef.current = key;
    const seq = ++playlistsSeqRef.current;
    const targets = key ? (key.split(',') as Platform[]) : [];
    if (!targets.length) {
      setPlaylists([]);
      return;
    }
    void Promise.allSettled(targets.map((p) => api.getUserPlaylists(p))).then((results) => {
      if (seq !== playlistsSeqRef.current) return;
      setPlaylists(results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])));
    });
  }, []);

  const refreshPlaylists = useCallback(() => {
    playlistsRequestedRef.current = true;
    fetchPlaylistsForKey(platformsKeyRef.current);
  }, [fetchPlaylistsForKey]);

  const ensurePlaylists = useCallback(() => {
    playlistsRequestedRef.current = true;
    if (!accountsLoadedRef.current) return;
    if (playlistsLoadedForKeyRef.current === platformsKeyRef.current) return;
    fetchPlaylistsForKey(platformsKeyRef.current);
  }, [fetchPlaylistsForKey]);

  const refreshRecent = useCallback(() => {
    recentLoadedRef.current = true;
    api.getRecentTracks().then(setRecent, () => setRecent([]));
  }, []);

  const ensureRecent = useCallback(() => {
    if (recentLoadedRef.current) return;
    refreshRecent();
  }, [refreshRecent]);

  // 首页数据源（按平台分片缓存：已加载平台 0ms 瞬切，未加载或手动刷新显示骨架等待态）
  const fetchPlatforms = useCallback((targets: Platform[], force = false) => {
    const toFetch = force ? targets : targets.filter((p) => !feedsByPlatformRef.current[p]);
    if (!toFetch.length) return;
    let rSeq = 0;
    if (force) {
      rSeq = ++refreshSeqRef.current;
      setFeedRefreshing(true);
    }
    setLoadingPlatforms((prev) => {
      const next = { ...prev };
      for (const p of toFetch) next[p] = true;
      return next;
    });

    const jobs = toFetch.map((p) => {
      const seq = ++platformSeqRef.current[p];
      return api.getHomeFeed(p).then(
        (data) => {
          if (seq !== platformSeqRef.current[p]) return;
          setFeedsByPlatform((prev) => ({ ...prev, [p]: data }));
          setLoadingPlatforms((prev) => ({ ...prev, [p]: false }));
        },
        () => {
          if (seq !== platformSeqRef.current[p]) return;
          setLoadingPlatforms((prev) => ({ ...prev, [p]: false }));
        },
      );
    });

    if (force) {
      void Promise.allSettled(jobs).then(() => {
        if (rSeq === refreshSeqRef.current) setFeedRefreshing(false);
      });
    }
  }, []);

  const feed = useMemo<HomeFeed | null>(() => {
    if (filter === 'all') {
      const list = (['netease', 'qqmusic'] as Platform[])
        .map((p) => feedsByPlatform[p])
        .filter((x): x is HomeFeed => Boolean(x));
      if (!list.length) return null;
      return {
        platform: list[0].platform,
        dailyTracks: mixLists(list.map((x) => x.dailyTracks)).slice(0, 30),
        everyoneListening: mixLists(list.map((x) => x.everyoneListening)).slice(0, 12),
        recommendedPlaylists: mixLists(list.map((x) => x.recommendedPlaylists)).slice(0, 16),
        charts: mixLists(list.map((x) => x.charts)),
      };
    }
    return feedsByPlatform[filter] ?? null;
  }, [filter, feedsByPlatform]);

  const feedLoading = useMemo(() => {
    if (filter === 'all') return loadingPlatforms.netease || loadingPlatforms.qqmusic;
    return loadingPlatforms[filter];
  }, [filter, loadingPlatforms]);

  const reloadFeed = useCallback(() => {
    const targets: Platform[] = filter === 'all' ? ['netease', 'qqmusic'] : [filter];
    fetchPlatforms(targets, true);
  }, [filter, fetchPlatforms]);

  const reloadLibrary = useCallback(() => {
    refreshAccounts();
    if (recentLoadedRef.current) refreshRecent();
    if (playlistsRequestedRef.current) {
      playlistsLoadedForKeyRef.current = null;
      fetchPlaylistsForKey(platformsKeyRef.current);
    }
  }, [refreshAccounts, refreshRecent, fetchPlaylistsForKey]);

  // 启动仅加载账号；recent 与 playlists 延后至访问对应页面时按需加载
  useEffect(() => {
    refreshAccounts();
  }, [refreshAccounts]);

  useEffect(() => {
    const targets: Platform[] = filter === 'all' ? ['netease', 'qqmusic'] : [filter];
    fetchPlatforms(targets, false);
  }, [filter, fetchPlatforms]);

  // 仅在首次 getAccounts 完成后记录基线，彻底避免冷启动双倍 getHomeFeed 刷新与骨架闪烁
  useEffect(() => {
    if (!accountsLoaded) return;
    if (prevPlatformsKeyRef.current === null) {
      prevPlatformsKeyRef.current = platformsKey;
      if (playlistsRequestedRef.current && playlistsLoadedForKeyRef.current !== platformsKey) {
        fetchPlaylistsForKey(platformsKey);
      }
      return;
    }
    if (prevPlatformsKeyRef.current !== platformsKey) {
      prevPlatformsKeyRef.current = platformsKey;
      playlistsLoadedForKeyRef.current = null;
      if (playlistsRequestedRef.current) fetchPlaylistsForKey(platformsKey);
      fetchPlatforms(['netease', 'qqmusic'], true);
    }
  }, [accountsLoaded, platformsKey, fetchPlaylistsForKey, fetchPlatforms]);

  const value = useMemo<LibraryStore>(
    () => ({
      accounts,
      nickname,
      refreshAccounts,
      filter,
      setFilter,
      feed,
      feedLoading,
      feedRefreshing,
      reloadFeed,
      playlists,
      ensurePlaylists,
      refreshPlaylists,
      recent,
      ensureRecent,
      refreshRecent,
      reloadLibrary,
    }),
    [
      accounts,
      nickname,
      refreshAccounts,
      filter,
      feed,
      feedLoading,
      feedRefreshing,
      reloadFeed,
      playlists,
      ensurePlaylists,
      refreshPlaylists,
      recent,
      ensureRecent,
      refreshRecent,
      reloadLibrary,
    ],
  );

  return (
    <LibraryContext.Provider value={value}>
      <LibraryRouteLoader ensurePlaylists={ensurePlaylists} ensureRecent={ensureRecent} />
      {children}
    </LibraryContext.Provider>
  );
}
