import { useEffect, useState } from 'react';
import { Heart, Play, RefreshCw } from 'lucide-react';
import { useApp, type Filter } from '../state/store';
import { SegmentedControl } from '../components/SegmentedControl';
import { EmptyState } from '../components/Cover';
import { PlaylistCard } from '../components/PlaylistCard';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'netease', label: '网易云' },
  { key: 'qqmusic', label: 'QQ音乐' },
];

export function MyPlaylistsPage() {
  const app = useApp();
  const [filter, setFilter] = useState<Filter>(app.filter);

  useEffect(() => {
    setFilter(app.filter);
  }, [app.filter]);

  const logged = app.accounts.some((a) => a.isLoggedIn);
  const likedList = [...app.liked.values()];
  const filtered = filter === 'all' ? app.playlists : app.playlists.filter((p) => p.platform === filter);

  const playLiked = () => {
    if (!likedList.length) {
      app.showToast('还没有喜欢的歌曲');
      return;
    }
    app.playTrack(likedList[0], likedList);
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
            onClick={app.refreshPlaylists}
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
          onAction={() => app.openDialog('account')}
        />
      ) : filtered.length ? (
        <div key={filter} className="pl-grid stage-enter">
          {filtered.map((pl) => (
            <PlaylistCard
              key={pl.id}
              playlist={pl}
              showMeta
              onOpen={(p) => app.navigate({ kind: 'playlist', platform: p.platform, rawId: p.rawId })}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          text="还没有歌单"
          actionLabel={filter === 'all' ? '刷新' : undefined}
          onAction={filter === 'all' ? app.refreshPlaylists : undefined}
        />
      )}
    </div>
  );
}
