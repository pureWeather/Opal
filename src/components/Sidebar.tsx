import { memo, useMemo, useState } from 'react';
import {
  BarChart3,
  ChevronDown,
  Download,
  History,
  Home,
  ListMusic,
  Search,
  Settings,
} from 'lucide-react';
import { useLibrary, useNav, useUIActions, type PageKind } from '../state/store';
import { FILTERS } from '../utils/format';
import { Cover, PlatformDot } from './Cover';
import { SegmentedControl } from './SegmentedControl';
import { SidebarPlaylistsSkeleton } from './Skeletons';
import { WindowDots } from './WindowDots';

type IconComponent = typeof Home;

const NAV: { kind: PageKind; label: string; Icon: IconComponent }[] = [
  { kind: 'home', label: '首页', Icon: Home },
  { kind: 'search', label: '搜索', Icon: Search },
  { kind: 'charts', label: '排行榜', Icon: BarChart3 },
  { kind: 'playlists', label: '我的歌单', Icon: ListMusic },
  { kind: 'recent', label: '最近播放', Icon: History },
  { kind: 'cache', label: '缓存管理', Icon: Download },
];

export const Sidebar = memo(function Sidebar() {
  const { page } = useNav();
  const { navigate, openPlaylist, openDialog } = useUIActions();
  const { accounts, filter, setFilter, feed, feedLoading, feedRefreshing } = useLibrary();
  const [openFavs, setOpenFavs] = useState(true);

  const { account, hasNetease, hasQq } = useMemo(() => {
    let firstLogged: (typeof accounts)[number] | undefined;
    let netease = false;
    let qq = false;
    for (const a of accounts) {
      if (!a.isLoggedIn) continue;
      if (!firstLogged) firstLogged = a;
      if (a.platform === 'netease') netease = true;
      else if (a.platform === 'qqmusic') qq = true;
    }
    return { account: firstLogged, hasNetease: netease, hasQq: qq };
  }, [accounts]);

  const favs = useMemo(() => (feed?.recommendedPlaylists ?? []).slice(0, 6), [feed]);
  const activeNavIdx = NAV.findIndex((item) => item.kind === page.kind);

  return (
    <aside className="sidebar">
      <div className="side-top" data-tauri-drag-region>
        <WindowDots />
      </div>

      <SegmentedControl options={FILTERS} value={filter} onChange={setFilter} ariaLabel="数据源" />

      <nav className="side-nav">
        {activeNavIdx >= 0 && (
          <div
            className="nav-indicator"
            style={{ transform: `translateY(${activeNavIdx * 38}px)` }}
            aria-hidden="true"
          />
        )}
        {NAV.map(({ kind, label, Icon }) => (
          <button
            key={kind}
            type="button"
            className={`nav-item${page.kind === kind ? ' on' : ''}`}
            onClick={() => navigate({ kind })}
          >
            <Icon size={17} strokeWidth={1.85} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <div className="side-scroll scroll">
        {(favs.length > 0 || feedLoading) && (
          <section className="side-group">
            <div className="side-head">
              <button type="button" className="side-title" onClick={() => setOpenFavs((v) => !v)}>
                <span>精选歌单</span>
                <ChevronDown size={13} className={openFavs ? '' : 'rot'} />
              </button>
            </div>
            {openFavs &&
              (favs.length > 0 && !feedRefreshing ? (
                <ul key={filter} className="side-list stage-enter">
                  {favs.map((pl) => (
                    <li key={pl.id}>
                      <button
                        type="button"
                        className="side-item side-pl"
                        onClick={() => openPlaylist(pl.platform, pl.rawId)}
                      >
                        <Cover url={pl.coverUrl} className="side-thumb" iconSize={12} />
                        <span className="ellipsis">{pl.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <SidebarPlaylistsSkeleton count={5} />
              ))}
          </section>
        )}
      </div>

      <div className="side-foot">
        <button type="button" className="account-bar min0" onClick={() => openDialog('account')}>
          <Cover url={account?.avatarUrl ?? null} className="acc-avatar" iconSize={14} />
          <span className="acc-name ellipsis min0">{account?.nickname ?? '未登录'}</span>
          <span
            className="acc-dots"
            aria-label={`网易云${hasNetease ? '已登录' : '未登录'}，QQ音乐${hasQq ? '已登录' : '未登录'}`}
          >
            <PlatformDot platform="netease" size={7} dim={!hasNetease} />
            <PlatformDot platform="qqmusic" size={7} dim={!hasQq} />
          </span>
        </button>
        <button
          type="button"
          className="settings-pill"
          aria-label="设置"
          onClick={() => openDialog('settings')}
        >
          <Settings size={16} strokeWidth={1.85} className="settings-gear" />
          <span className="settings-label" aria-hidden="true">
            设置
          </span>
        </button>
      </div>
    </aside>
  );
});
