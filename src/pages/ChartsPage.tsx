import { BarChart3 } from 'lucide-react';
import { useLibrary, useUIActions } from '../state/store';
import { EmptyState } from '../components/Cover';
import { PlaylistCard } from '../components/PlaylistCard';
import { PlaylistGridSkeleton } from '../components/Skeletons';
import { BackButton } from './BackButton';
import { useOpenPlaylistCard } from './useHeroTracks';

export function ChartsPage() {
  const { feed, feedLoading, feedRefreshing, filter } = useLibrary();
  const { openDialog } = useUIActions();
  const handleOpenPlaylist = useOpenPlaylistCard();
  const charts = feed?.charts ?? [];
  const showSkeleton = feedRefreshing || (!charts.length && feedLoading);

  return (
    <div className="page">
      <div className="page-head">
        <BackButton />
        <h1 className="page-title">排行榜</h1>
      </div>
      {showSkeleton ? (
        <PlaylistGridSkeleton count={10} />
      ) : charts.length ? (
        <div key={filter} className="pl-grid stage-enter">
          {charts.map((pl) => (
            <PlaylistCard key={pl.id} playlist={pl} onOpen={handleOpenPlaylist} />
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

export default ChartsPage;
