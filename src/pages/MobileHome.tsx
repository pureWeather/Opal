import { BarChart3, ChevronRight, Headphones, Play, RefreshCw } from 'lucide-react';
import { useLibrary, usePlaybackActions, useUIActions } from '../state/store';
import { SegmentedControl } from '../components/SegmentedControl';
import { artistNames, FILTERS, formatDateLabel, greetingFor, heroArtists } from '../utils/format';
import { Cover, EmptyState, PlatformDot } from '../components/Cover';
import { PlaylistCard } from '../components/PlaylistCard';
import { MobileHomeSkeleton } from '../components/Skeletons';
import { useHeroTracks, useOpenPlaylistCard } from './useHeroTracks';

export function MobileHome() {
  const { feed, feedLoading, feedRefreshing, filter, nickname, reloadFeed, setFilter } = useLibrary();
  const { playTrack } = usePlaybackActions();
  const { navigate, openDialog } = useUIActions();
  const handleOpenPlaylist = useOpenPlaylistCard();

  const { listeners, heroTracks, heroTitle, heroStyle, showSkeleton } = useHeroTracks(
    feed,
    feedLoading,
    feedRefreshing,
  );
  const playlists = feed?.recommendedPlaylists ?? [];
  const charts = feed?.charts ?? [];

  const greet = `${greetingFor()}${nickname ? `，${nickname}` : ''}`;

  return (
    <div className="m-page">
      <div className="m-home-head">
        <h1 className="m-greet">{greet}</h1>
        <button type="button" className="icon-btn" aria-label="换一批" onClick={reloadFeed}>
          <RefreshCw size={17} className={feedLoading ? 'spin' : ''} />
        </button>
      </div>

      <div className="m-home-seg">
        <SegmentedControl options={FILTERS} value={filter} onChange={setFilter} ariaLabel="平台筛选" />
      </div>

      {showSkeleton ? (
        <MobileHomeSkeleton />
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
              className="m-hero is-clickable"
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
                <div className="m-hero-bg" aria-hidden="true">
                  <img
                    src={heroTracks[0].coverUrl}
                    alt=""
                    className="m-hero-bg-img"
                    draggable={false}
                    decoding="async"
                  />
                </div>
              )}
              <div className="m-hero-body min0">
                <div className="m-hero-title-row">
                  <h2 className="m-hero-title">{heroTitle}</h2>
                  <span className="m-hero-date">{formatDateLabel()}</span>
                  <ChevronRight size={16} className="m-hero-arrow" />
                </div>
                <p className="m-hero-sub ellipsis">{heroArtists(heroTracks)}</p>
                <button
                  type="button"
                  className="m-hero-play"
                  onClick={(e) => {
                    e.stopPropagation();
                    playTrack(heroTracks[0], heroTracks);
                  }}
                >
                  <Play size={12} fill="currentColor" />
                  播放
                </button>
              </div>
              <div className="m-hero-art" aria-hidden="true">
                <div className="m-hero-vinyl" />
                <div className="m-hero-covers">
                  {heroTracks[1] && (
                    <Cover url={heroTracks[1].coverUrl} className="m-hero-cover c2" iconSize={16} loading="eager" />
                  )}
                  {heroTracks[0] && (
                    <Cover url={heroTracks[0].coverUrl} className="m-hero-cover c1" iconSize={16} loading="eager" />
                  )}
                </div>
              </div>
            </section>
          )}

          <button type="button" className="m-chart-bar" onClick={() => navigate({ kind: 'charts' })}>
            <span className="m-chart-badge">
              <BarChart3 size={15} />
            </span>
            <span className="m-chart-text min0">
              <span className="m-chart-title">排行榜</span>
              <span className="m-chart-sub ellipsis">{charts.length ? `${charts.length} 个榜单` : '查看榜单'}</span>
            </span>
            <ChevronRight size={16} className="m-chart-arrow" />
          </button>

          {playlists.length > 0 && (
            <section className="m-section">
              <h2 className="m-h2">推荐歌单</h2>
              <div className="m-pl-grid">
                {playlists.map((pl) => (
                  <PlaylistCard key={pl.id} playlist={pl} onOpen={handleOpenPlaylist} />
                ))}
              </div>
            </section>
          )}

          {listeners.length > 0 && (
            <section className="m-section">
              <h2 className="m-h2">大家都在听</h2>
              <div className="m-listen-row scroll-x">
                {listeners.map((track, i) => (
                  <button
                    key={`${track.id}-${i}`}
                    type="button"
                    className="m-listen-card"
                    onClick={() => playTrack(track, listeners)}
                  >
                    <Cover url={track.coverUrl} className="m-listen-cover" iconSize={22} />
                    <span className="m-listen-title ellipsis">{track.title}</span>
                    <span className="m-listen-artist ellipsis">
                      <PlatformDot platform={track.platform} size={5} />
                      <span className="ellipsis">{artistNames(track)}</span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

export default MobileHome;
