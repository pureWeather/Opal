import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Headphones, Heart, Play, RefreshCw } from 'lucide-react';
import {
  useLibrary,
  usePlaybackActions,
  usePlaybackState,
  useSettings,
  useUIActions,
} from '../state/store';
import { artistNames, formatDateLabel, greetingFor, heroArtists } from '../utils/format';
import type { Track } from '../types/music';
import { Cover, EmptyState, PlatformDot } from '../components/Cover';
import { HorizontalShelf } from '../components/HorizontalShelf';
import { PlaylistCard } from '../components/PlaylistCard';
import { HomeSkeleton } from '../components/Skeletons';
import { useHeroTracks, useOpenPlaylistCard } from './useHeroTracks';

function ListenLikeButton({ track }: { track: Track }) {
  const { liked } = usePlaybackState();
  const { toggleLike } = usePlaybackActions();
  const isLiked = liked.has(track.id);

  return (
    <button
      type="button"
      className={`icon-btn sm listen-like${isLiked ? ' is-liked' : ''}`}
      aria-label={isLiked ? '取消喜欢' : '喜欢'}
      onClick={() => toggleLike(track)}
    >
      <Heart size={14} className={isLiked ? 'liked' : ''} />
    </button>
  );
}

export function HomePage() {
  const { feed, feedLoading, feedRefreshing, filter, nickname, reloadFeed } = useLibrary();
  const { reducedMotion } = useSettings();
  const { playTrack } = usePlaybackActions();
  const { navigate, openDialog, openTrackMenu } = useUIActions();
  const handleOpenPlaylist = useOpenPlaylistCard();
  const [page, setPage] = useState(0);

  useEffect(() => {
    setPage(0);
  }, [filter]);

  const { listeners, heroTracks, heroTitle, heroStyle, showSkeleton } = useHeroTracks(
    feed,
    feedLoading,
    feedRefreshing,
  );
  const playlists = feed?.recommendedPlaylists ?? [];
  const pageCount = Math.max(1, Math.ceil(listeners.length / 6));
  const pageIndex = Math.min(page, pageCount - 1);
  const visible = listeners.slice(pageIndex * 6, pageIndex * 6 + 6);

  const greet = `${greetingFor()}${nickname ? `，${nickname}` : ''}`;

  const playDaily = () => {
    if (heroTracks.length) playTrack(heroTracks[0], heroTracks);
  };

  return (
    <div className="page home">
      <div className="home-head">
        <h1 className="greeting">{greet}</h1>
        <button type="button" className="icon-btn" aria-label="换一批" title="换一批" onClick={reloadFeed}>
          <RefreshCw size={17} className={feedLoading ? 'spin' : ''} />
        </button>
      </div>

      {showSkeleton ? (
        <HomeSkeleton />
      ) : !feed ? (
        <EmptyState
          text="登录后查看每日推荐"
          actionLabel="登录账号"
          onAction={() => openDialog('account')}
          icon={<Headphones size={22} />}
        />
      ) : (
        <div key={filter} className="stage-enter">
          {heroTracks.length > 0 && (
            <section
              className="hero is-clickable"
              style={heroStyle}
              role="button"
              tabIndex={0}
              onClick={() => navigate({ kind: 'daily' })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  navigate({ kind: 'daily' });
                }
              }}
            >
              {heroTracks[0]?.coverUrl && (
                <div className="hero-bg" aria-hidden="true">
                  <img
                    src={heroTracks[0].coverUrl}
                    alt=""
                    className="hero-bg-img"
                    draggable={false}
                    decoding="async"
                  />
                </div>
              )}
              <div className="hero-left min0">
                <div className="hero-title-row">
                  <h2>{heroTitle}</h2>
                  <span className="date-pill">{formatDateLabel()}</span>
                  <ChevronRight size={18} className="hero-arrow" />
                </div>
                <p className="hero-artists ellipsis">{heroArtists(heroTracks)}</p>
                <button
                  type="button"
                  className="hero-play"
                  onClick={(e) => {
                    e.stopPropagation();
                    playDaily();
                  }}
                >
                  <Play size={12} fill="currentColor" />
                  播放
                </button>
              </div>
              <div className="hero-art" aria-hidden="true">
                <div className="hero-vinyl" />
                <div className="hero-covers">
                  {heroTracks[1] && (
                    <Cover url={heroTracks[1].coverUrl} className="hero-cover c2" iconSize={20} loading="eager" />
                  )}
                  {heroTracks[0] && (
                    <Cover url={heroTracks[0].coverUrl} className="hero-cover c1" iconSize={20} loading="eager" />
                  )}
                </div>
              </div>
            </section>
          )}

          {playlists.length > 0 && (
            <HorizontalShelf
              title="今日为你推荐"
              itemCount={playlists.length}
              resetKey={filter}
              reducedMotion={reducedMotion}
            >
              {playlists.map((pl) => (
                <PlaylistCard key={pl.id} playlist={pl} onOpen={handleOpenPlaylist} />
              ))}
            </HorizontalShelf>
          )}

          {listeners.length > 0 && (
            <section className="section">
              <div className="section-head">
                <h2>大家都在听</h2>
                <div className="pager">
                  <button
                    type="button"
                    className="icon-btn sm"
                    aria-label="上一页"
                    disabled={pageIndex <= 0}
                    onClick={() => setPage(pageIndex - 1)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn sm"
                    aria-label="下一页"
                    disabled={pageIndex >= pageCount - 1}
                    onClick={() => setPage(pageIndex + 1)}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
              <div className="listen-grid">
                {visible.map((track: Track, i) => (
                  <div
                    key={`${track.id}-${i}`}
                    className="listen-item"
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openTrackMenu(track, e.clientX, e.clientY, () => playTrack(track, listeners));
                    }}
                  >
                    <button
                      type="button"
                      className="listen-press"
                      aria-label={`播放 ${track.title}`}
                      onClick={() => playTrack(track, listeners)}
                    >
                      <Cover url={track.coverUrl} className="listen-cover" iconSize={18} />
                      <span className="listen-play">
                        <Play size={15} fill="currentColor" />
                      </span>
                    </button>
                    <div className="listen-text min0">
                      <div className="listen-title ellipsis">{track.title}</div>
                      <div className="listen-artist ellipsis">
                        <PlatformDot platform={track.platform} size={5} />
                        <span className="ellipsis">{artistNames(track)}</span>
                      </div>
                    </div>
                    <ListenLikeButton track={track} />
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

export default HomePage;
