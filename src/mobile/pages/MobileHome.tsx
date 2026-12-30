import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Ellipsis, Headphones, Play, RefreshCw, Search, User } from 'lucide-react';
import {
  useLibrary,
  usePlaybackActions,
  usePlaybackState,
  useSettings,
  useUIActions,
} from '../../state/store';
import type { Track } from '../../types/music';
import { Cover, EmptyState, PlatformDot } from '../../components/Cover';
import { MobileHomeSkeleton } from '../../components/Skeletons';
import { MobileFilterTrigger, MobilePlaylistCard } from '../components/MobilePrimitives';
import { useHeroTracks, useOpenPlaylistCard } from '../../pages/useHeroTracks';
import { artistNames, formatDateLabel, greetingFor, heroArtists } from '../../utils/format';

const MobileListenRow = memo(function MobileListenRow({
  track,
  active,
  onPlay,
  onMore,
}: {
  track: Track;
  active: boolean;
  onPlay: () => void;
  onMore: (x: number, y: number) => void;
}) {
  return (
    <div className={`m-song-row${active ? ' active' : ''}`}>
      <button
        type="button"
        className="m-song-press min0"
        onClick={onPlay}
      >
        <Cover url={track.coverUrl} className="m-song-cover" iconSize={20} />
        <span className="m-song-meta min0">
          <span className="m-song-title ellipsis">{track.title}</span>
          <span className="m-song-sub ellipsis">
            <PlatformDot platform={track.platform} size={5} />
            <span className="ellipsis">{artistNames(track)}</span>
          </span>
        </span>
      </button>
      <button
        type="button"
        className="m-song-more"
        aria-label="更多操作"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          onMore(rect.left, rect.bottom + 6);
        }}
      >
        <Ellipsis size={17} />
      </button>
    </div>
  );
});

function chunkTracks(tracks: Track[], size: number): Track[][] {
  const cols: Track[][] = [];
  for (let i = 0; i < tracks.length; i += size) {
    cols.push(tracks.slice(i, i + size));
  }
  return cols;
}

export function MobileHome() {
  const { accounts, feed, feedLoading, feedRefreshing, filter, nickname, reloadFeed, setFilter } =
    useLibrary();
  const { reducedMotion } = useSettings();
  const { currentTrack } = usePlaybackState();
  const { playTrack } = usePlaybackActions();
  const { navigate, openDialog, openTrackMenu } = useUIActions();
  const handleOpenPlaylist = useOpenPlaylistCard();

  const { listeners, heroTracks, heroTitle, heroStyle, showSkeleton } = useHeroTracks(
    feed,
    feedLoading,
    feedRefreshing,
  );
  const playlists = feed?.recommendedPlaylists ?? [];
  const listenColumns = useMemo(() => chunkTracks(listeners.slice(0, 12), 3), [listeners]);

  const primaryAccount = useMemo(() => accounts.find((a) => a.isLoggedIn) ?? null, [accounts]);
  const greet = `${greetingFor()}${nickname ? `，${nickname}` : ''}`;

  const sentinelRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    const root = sentinel.closest<HTMLElement>('.m-scroll');
    const io = new IntersectionObserver(
      ([entry]) => setScrolled(!entry.isIntersecting),
      { root, threshold: 0 },
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, []);

  const avatarNode = primaryAccount?.avatarUrl ? (
    <Cover url={primaryAccount.avatarUrl} className="m-glass-avatar" iconSize={16} />
  ) : (
    <User size={18} />
  );

  return (
    <div className="m-page m-home">
      <div className={`m-sticky-bar${scrolled ? ' visible' : ''}`} aria-hidden={!scrolled}>
        <span className="m-sticky-title ellipsis">{greet}</span>
        <div className="m-sticky-acts">
          <button
            type="button"
            className="m-glass-orb sm m-lg"
            aria-label="搜索"
            tabIndex={scrolled ? 0 : -1}
            onClick={() => navigate({ kind: 'search' })}
          >
            <Search size={15} />
          </button>
          <button
            type="button"
            className="m-glass-orb sm m-lg"
            aria-label="换一批"
            tabIndex={scrolled ? 0 : -1}
            onClick={reloadFeed}
          >
            <RefreshCw size={15} className={feedLoading ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="m-glass-orb sm m-lg"
            aria-label="账号管理"
            tabIndex={scrolled ? 0 : -1}
            onClick={() => openDialog('account')}
          >
            {avatarNode}
          </button>
        </div>
      </div>

      <header className="m-home-head">
        <h1 className="m-greet ellipsis">{greet}</h1>
        <div className="m-home-actions">
          <MobileFilterTrigger
            value={filter}
            reducedMotion={reducedMotion}
            onChange={setFilter}
          />
          <button
            type="button"
            className="m-flat-orb"
            aria-label="换一批"
            onClick={reloadFeed}
          >
            <RefreshCw size={17} className={feedLoading ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="m-flat-orb"
            aria-label="账号管理"
            onClick={() => openDialog('account')}
          >
            {avatarNode}
          </button>
        </div>
      </header>
      <div ref={sentinelRef} className="m-sentinel" aria-hidden="true" />

      <button
        type="button"
        className="m-home-search"
        onClick={() => navigate({ kind: 'search' })}
      >
        <Search size={16} className="m-home-search-icon" />
        <span className="m-home-search-placeholder ellipsis">搜索歌曲、歌手或歌单</span>
      </button>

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
              className="m-daily-card"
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
                <img
                  src={heroTracks[0].coverUrl}
                  alt=""
                  className="m-daily-art-full"
                  draggable={false}
                  decoding="async"
                />
              )}
              <div className="m-daily-top">
                <span className="m-daily-kicker">{formatDateLabel()}</span>
              </div>
              <div className="m-daily-blur" aria-hidden="true" />
              <div className="m-daily-foot">
                <div className="m-daily-copy min0">
                  <h2 className="m-daily-title ellipsis">{heroTitle}</h2>
                  <p className="m-daily-artists ellipsis">{heroArtists(heroTracks)}</p>
                </div>
                <button
                  type="button"
                  className="m-daily-play-orb m-lg-dark"
                  aria-label="播放每日推荐"
                  onClick={(e) => {
                    e.stopPropagation();
                    playTrack(heroTracks[0], heroTracks);
                  }}
                >
                  <Play size={16} fill="currentColor" className="m-mini-play-glyph" />
                </button>
              </div>
            </section>
          )}

          {listenColumns.length > 0 && (
            <section className="m-section">
              <div className="m-section-head">
                <h2 className="m-h2">大家都在听</h2>
              </div>
              <div
                className="m-listen-columns scroll-x"
                role="region"
                aria-label="大家都在听"
              >
                {listenColumns.map((col, colIdx) => (
                  <div key={colIdx} className="m-listen-col">
                    {col.map((track, rowIdx) => (
                      <MobileListenRow
                        key={`${track.id}-${colIdx}-${rowIdx}`}
                        track={track}
                        active={currentTrack?.id === track.id}
                        onPlay={() => playTrack(track, listeners)}
                        onMore={(x, y) => openTrackMenu(track, x, y, () => playTrack(track, listeners))}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </section>
          )}

          {playlists.length > 0 && (
            <section className="m-section">
              <div className="m-section-head">
                <h2 className="m-h2">推荐歌单</h2>
                <button
                  type="button"
                  className="m-section-more"
                  onClick={() => navigate({ kind: 'charts' })}
                >
                  榜单
                  <ChevronRight size={15} />
                </button>
              </div>
              <div className="m-pl-grid">
                {playlists.map((pl) => (
                  <MobilePlaylistCard key={pl.id} playlist={pl} onOpen={handleOpenPlaylist} />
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
