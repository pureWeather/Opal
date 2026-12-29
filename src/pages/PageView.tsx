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
const MobileHome = lazy(() => import('./MobileHome'));
const MyPage = lazy(() => import('./MyPage'));
const SearchPage = lazy(() => import('./SearchPage'));
const ChartsPage = lazy(() => import('./ChartsPage'));
const MyPlaylistsPage = lazy(() => import('./MyPlaylistsPage'));
const RecentPage = lazy(() => import('./RecentPage'));
const CachePage = lazy(() => import('./CachePage'));
const DailyPage = lazy(() => import('./DailyPage'));
const PlaylistPage = lazy(() => import('./PlaylistPage'));

function PageFallback({ kind, isMobile }: { kind: PageKind; isMobile: boolean }) {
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
        <div className="page">
          <PlaylistGridSkeleton count={8} />
        </div>
      );
    case 'playlist':
      return (
        <div className="page">
          <PlaylistSkeleton />
        </div>
      );
    case 'daily':
    case 'recent':
    case 'search':
      return (
        <div className="page">
          <TrackListSkeleton count={6} />
        </div>
      );
    default:
      return <div className={isMobile ? 'm-page' : 'page'} />;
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
      content = <MyPage />;
      break;
    case 'search':
      content = <SearchPage />;
      break;
    case 'charts':
      content = <ChartsPage />;
      break;
    case 'playlists':
      content = <MyPlaylistsPage />;
      break;
    case 'recent':
      content = <RecentPage />;
      break;
    case 'cache':
      content = <CachePage />;
      break;
    case 'daily':
      content = <DailyPage />;
      break;
    case 'playlist':
      content =
        page.platform && page.rawId ? (
          <PlaylistPage platform={page.platform} rawId={page.rawId} />
        ) : isMobile ? (
          <MobileHome />
        ) : (
          <HomePage />
        );
      break;
  }

  return <Suspense fallback={<PageFallback kind={page.kind} isMobile={isMobile} />}>{content}</Suspense>;
}
