import { useEffect, useState } from 'react';
import { Heart, Play, RefreshCw } from 'lucide-react';
import {
  useLibrary,
  usePlaybackActions,
  usePlaybackState,
  useUIActions,
  type Filter,
} from '../state/store';
import { SegmentedControl } from '../components/SegmentedControl';
import { EmptyState } from '../components/Cover';
import { PlaylistCard } from '../components/PlaylistCard';
import { FILTERS } from '../utils/format';
import { useOpenPlaylistCard } from './useHeroTracks';

export function MyPlaylistsPage() {
  const { accounts, filter: globalFilter, playlists, ensurePlaylists, refreshPlaylists } = useLibrary();
  const { liked } = usePlaybackState();
  const { playTrack } = usePlaybackActions();
  const { openDialog, showToast } = useUIActions();
  const handleOpenPlaylist = useOpenPlaylistCard();
  const [filter, setFilter] = useState<Filter>(globalFilter);

  useEffect(() => {
    setFilter(globalFilter);
  }, [globalFilter]);

  useEffect(() => {
    ensurePlaylists();
  }, [ensurePlaylists]);

  const logged = accounts.some((a) => a.isLoggedIn);
  const likedList = [...liked.values()];
  const filtered = filter === 'all' ? playlists : playlists.filter((p) => p.platform === filter);

  const playLiked = () => {
    if (!likedList.length) {
      showToast('还没有喜欢的歌曲');
      return;
    }
    playTrack(likedList[0], likedList);
  };

  return (
    <div className="page my-pl-page">
      <div className="page-head">
        <h1 className="page-title">我的歌单</h1>
        <span className="my-pl-count tnum">{filtered.length} 个</span>
        <div className="my-pl-tools">
          <SegmentedControl options={FILTERS} value={filter} onChange={setFilter} ariaLabel="平台筛选" />
          <button
            type="button"
            className="icon-btn"
            aria-label="刷新歌单"
            title="刷新歌单"
            onClick={refreshPlaylists}
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      <button type="button" className="my-like-banner" onClick={playLiked}>
        <span className="my-like-tile" aria-hidden="true">
          <Heart size={17} fill="currentColor" />
        </span>
        <span className="my-like-text min0">
          <span className="my-like-title">我喜欢</span>
          <span className="my-like-sub ellipsis">
            {likedList.length ? `${likedList.length} 首单曲` : '还没有歌曲'}
          </span>
        </span>
        <span className="my-like-play" aria-hidden="true">
          <Play size={13} fill="currentColor" />
        </span>
      </button>

      {!logged ? (
        <EmptyState
          text="登录后查看你的歌单"
          actionLabel="登录账号"
          onAction={() => openDialog('account')}
        />
      ) : filtered.length ? (
        <div key={filter} className="pl-grid stage-enter">
          {filtered.map((pl) => (
            <PlaylistCard key={pl.id} playlist={pl} showMeta onOpen={handleOpenPlaylist} />
          ))}
        </div>
      ) : (
        <EmptyState
          text="还没有歌单"
          actionLabel={filter === 'all' ? '刷新' : undefined}
          onAction={filter === 'all' ? refreshPlaylists : undefined}
        />
      )}
    </div>
  );
}

export default MyPlaylistsPage;
