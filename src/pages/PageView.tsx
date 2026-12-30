import { Suspense, lazy } from 'react';
import { useNav, type PageKind } from '../state/store';
import { useIsMobile } from '../hooks/useMediaQuery';
import {
  HomeSkeleton,
  MobileHomeSkeleton,
  PlaylistGridSkeleton,
  PlaylistSkeleton,
  TrackListSkeleton,
} from '../components/Skeletons';

const HomePage = lazy(() => import('./HomePage'));
const MyPage = lazy(() => import('./MyPage'));
const SearchPage = lazy(() => import('./SearchPage'));
const ChartsPage = lazy(() => import('./ChartsPage'));
const MyPlaylistsPage = lazy(() => import('./MyPlaylistsPage'));
const RecentPage = lazy(() => import('./RecentPage'));
const CachePage = lazy(() => import('./CachePage'));
const DailyPage = lazy(() => import('./DailyPage'));
const PlaylistPage = lazy(() => import('./PlaylistPage'));

const MobileHome = lazy(() => import('../mobile/pages/MobileHome'));
const MobileCharts = lazy(() => import('../mobile/pages/MobileCharts'));
const MobileMy = lazy(() => import('../mobile/pages/MobileMy'));
const MobileSearch = lazy(() => import('../mobile/pages/MobileSearch'));
const MobileDaily = lazy(() => import('../mobile/pages/MobileDaily'));
const MobilePlaylist = lazy(() => import('../mobile/pages/MobilePlaylist'));
const MobileRecent = lazy(() => import('../mobile/pages/MobileRecent'));
const MobileCache = lazy(() => import('../mobile/pages/MobileCache'));

function PageFallback({ kind, isMobile }: { kind: PageKind; isMobile: boolean }) {
  const wrapClass = isMobile ? 'm-page' : 'page';
  switch (kind) {
    case 'home':
      return isMobile ? (
        <div className="m-page">
          <MobileHomeSkeleton />
        </div>
      ) : (
        <div className="page home">
          <HomeSkeleton />
        </div>
      );
    case 'charts':
    case 'playlists':
      return (
        <div className={wrapClass}>
          <PlaylistGridSkeleton count={8} />
        </div>
      );
    case 'playlist':
      return (
        <div className={wrapClass}>
          <PlaylistSkeleton />
        </div>
      );
    case 'daily':
    case 'recent':
    case 'search':
      return (
        <div className={wrapClass}>
          <TrackListSkeleton count={6} />
        </div>
      );
    default:
      return <div className={wrapClass} />;
  }
}

export function PageView() {
  const { page } = useNav();
  const isMobile = useIsMobile();

  let content;
  switch (page.kind) {
    case 'home':
      content = isMobile ? <MobileHome /> : <HomePage />;
      break;
    case 'my':
      content = isMobile ? <MobileMy /> : <MyPage />;
      break;
    case 'search':
      content = isMobile ? <MobileSearch /> : <SearchPage />;
      break;
    case 'charts':
      content = isMobile ? <MobileCharts /> : <ChartsPage />;
      break;
    case 'playlists':
      content = isMobile ? <MobileMy /> : <MyPlaylistsPage />;
      break;
    case 'recent':
      content = isMobile ? <MobileRecent /> : <RecentPage />;
      break;
    case 'cache':
      content = isMobile ? <MobileCache /> : <CachePage />;
      break;
    case 'daily':
      content = isMobile ? <MobileDaily /> : <DailyPage />;
      break;
    case 'playlist':
      content =
        page.platform && page.rawId ? (
          isMobile ? (
            <MobilePlaylist platform={page.platform} rawId={page.rawId} />
          ) : (
            <PlaylistPage platform={page.platform} rawId={page.rawId} />
          )
        ) : isMobile ? (
          <MobileHome />
        ) : (
          <HomePage />
        );
      break;
  }

  return (
    <Suspense fallback={<PageFallback kind={page.kind} isMobile={isMobile} />}>{content}</Suspense>
  );
}
