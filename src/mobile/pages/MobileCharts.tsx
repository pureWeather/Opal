import { useEffect, useRef, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { useLibrary, useSettings, useUIActions } from '../../state/store';
import { EmptyState } from '../../components/Cover';
import { PlaylistGridSkeleton } from '../../components/Skeletons';
import { MobileFilterTrigger, MobilePlaylistCard } from '../components/MobilePrimitives';
import { useOpenPlaylistCard } from '../../pages/useHeroTracks';

export function MobileCharts() {
  const { feed, feedLoading, feedRefreshing, filter, setFilter } = useLibrary();
  const { reducedMotion } = useSettings();
  const { openDialog } = useUIActions();
  const handleOpenPlaylist = useOpenPlaylistCard();

  const charts = feed?.charts ?? [];
  const showSkeleton = feedRefreshing || (!charts.length && feedLoading);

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

  return (
    <div className="m-page">
      <div className={`m-sticky-bar${scrolled ? ' visible' : ''}`} aria-hidden={!scrolled}>
        <span className="m-sticky-title">排行榜</span>
        <div className="m-sticky-acts">
          <MobileFilterTrigger value={filter} reducedMotion={reducedMotion} onChange={setFilter} />
        </div>
      </div>

      <header className="m-home-head">
        <h1 className="m-greet">排行榜</h1>
        <div className="m-home-actions">
          <MobileFilterTrigger value={filter} reducedMotion={reducedMotion} onChange={setFilter} />
        </div>
      </header>
      <div ref={sentinelRef} className="m-sentinel" aria-hidden="true" />

      {showSkeleton ? (
        <PlaylistGridSkeleton count={8} />
      ) : charts.length ? (
        <div key={filter} className="m-pl-grid stage-enter">
          {charts.map((pl) => (
            <MobilePlaylistCard key={pl.id} playlist={pl} onOpen={handleOpenPlaylist} />
          ))}
        </div>
      ) : (
        <EmptyState
          text="暂无榜单"
          actionLabel="登录账号"
          onAction={() => openDialog('account')}
          icon={<BarChart3 size={20} />}
        />
      )}
    </div>
  );
}

export default MobileCharts;
