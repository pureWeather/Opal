import { useEffect, useState } from 'react';
import { ChevronRight, Download, Heart, Play, RefreshCw, Settings, User } from 'lucide-react';
import {
  useLibrary,
  usePlaybackActions,
  usePlaybackState,
  useSettings,
  useUIActions,
  type Filter,
} from '../../state/store';
import { Cover, EmptyState, PlatformDot } from '../../components/Cover';
import { MobileFilterTrigger, MobilePlaylistCard } from '../components/MobilePrimitives';
import { formatCount, platformName } from '../../utils/format';
import { useOpenPlaylistCard } from '../../pages/useHeroTracks';

export function MobileMy() {
  const {
    accounts,
    filter: globalFilter,
    playlists,
    recent,
    ensurePlaylists,
    refreshPlaylists,
    ensureRecent,
  } = useLibrary();
  const { reducedMotion } = useSettings();
  const { liked } = usePlaybackState();
  const { playTrack } = usePlaybackActions();
  const { navigate, openDialog, showToast } = useUIActions();
  const handleOpenPlaylist = useOpenPlaylistCard();

  const [plFilter, setPlFilter] = useState<Filter>(globalFilter);

  useEffect(() => {
    setPlFilter(globalFilter);
  }, [globalFilter]);

  useEffect(() => {
    ensurePlaylists();
    ensureRecent();
  }, [ensurePlaylists, ensureRecent]);

  const logged = accounts.filter((a) => a.isLoggedIn);
  const main = logged[0];
  const likedList = [...liked.values()];
  const filteredPlaylists =
    plFilter === 'all' ? playlists : playlists.filter((p) => p.platform === plFilter);

  const playLiked = () => {
    if (likedList.length) playTrack(likedList[0], likedList);
    else showToast('还没有喜欢的歌曲');
  };

  return (
    <div className="m-page m-my-page">
      <header className="m-my-head">
        <button type="button" className="m-my-profile min0" onClick={() => openDialog('account')}>
          <Cover url={main?.avatarUrl ?? null} className="m-my-avatar" iconSize={24} />
          <span className="min0">
            <span className="m-my-name ellipsis">{main?.nickname ?? '未登录'}</span>
            <span className="m-badges">
              {logged.length > 0 ? (
                logged.map((a) => (
                  <span key={a.platform} className="m-badge">
                    <PlatformDot platform={a.platform} size={6} />
                    {a.vipLabel ?? platformName(a.platform)}
                  </span>
                ))
              ) : (
                <span className="m-badge as-link">
                  <User size={11} />
                  登录账号
                </span>
              )}
            </span>
          </span>
        </button>
        <button
          type="button"
          className="m-flat-orb"
          aria-label="设置"
          onClick={() => openDialog('settings')}
        >
          <Settings size={18} />
        </button>
      </header>

      <div className="m-duo">
        <button type="button" className="m-stat-card m-like-card" onClick={playLiked}>
          <span className="m-stat-top">
            <span className="m-like-tile">
              <Heart size={16} fill="currentColor" />
            </span>
            <span className="m-like-play">
              <Play size={12} fill="currentColor" className="m-mini-play-glyph" />
            </span>
          </span>
          <span className="m-card-meta min0">
            <span className="m-card-title">我喜欢</span>
            <span className="m-card-sub ellipsis tnum">
              {likedList.length ? `${formatCount(likedList.length)} 首单曲` : '还没有歌曲'}
            </span>
          </span>
        </button>

        <button
          type="button"
          className="m-stat-card m-recent-card"
          onClick={() => navigate({ kind: 'recent' })}
        >
          <span className="m-recent-covers">
            {recent.slice(0, 3).map((t, i) => (
              <Cover key={`${t.id}-${i}`} url={t.coverUrl} className="m-recent-thumb" iconSize={12} />
            ))}
          </span>
          <span className="m-card-meta min0">
            <span className="m-card-title">最近播放</span>
            <span className="m-card-sub ellipsis tnum">
              {recent.length ? `${recent.length} 首记录` : '还没有记录'}
            </span>
          </span>
        </button>
      </div>

      <button type="button" className="m-row-link" onClick={() => navigate({ kind: 'cache' })}>
        <span className="m-row-icon">
          <Download size={16} />
        </span>
        <span className="m-row-label min0">本地缓存</span>
        <ChevronRight size={16} className="m-row-arrow" />
      </button>

      <section className="m-section">
        <div className="m-section-head">
          <h2 className="m-h2">
            我的歌单
            <span className="m-h2-count tnum">{filteredPlaylists.length}</span>
          </h2>
          <div className="m-home-actions">
            <MobileFilterTrigger
              value={plFilter}
              reducedMotion={reducedMotion}
              onChange={setPlFilter}
            />
            <button
              type="button"
              className="m-flat-orb sm"
              aria-label="刷新歌单"
              onClick={refreshPlaylists}
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </div>

        {filteredPlaylists.length ? (
          <div key={plFilter} className="m-pl-grid stage-enter">
            {filteredPlaylists.map((pl) => (
              <MobilePlaylistCard
                key={pl.id}
                playlist={pl}
                showMeta
                onOpen={handleOpenPlaylist}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            text={logged.length ? '还没有歌单' : '登录后查看你的歌单'}
            actionLabel={logged.length ? undefined : '登录账号'}
            onAction={() => openDialog('account')}
            icon={<Heart size={20} />}
          />
        )}
      </section>
    </div>
  );
}

export default MobileMy;
