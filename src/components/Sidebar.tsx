import { useState } from 'react';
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
import { useApp, type PageKind } from '../state/store';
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

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'netease', label: '网易云' },
  { key: 'qqmusic', label: 'QQ音乐' },
] as const;

export function Sidebar() {
  const app = useApp();
  const [openFavs, setOpenFavs] = useState(true);

  const account = app.accounts.find((a) => a.isLoggedIn);
  const logged = new Set(app.accounts.filter((a) => a.isLoggedIn).map((a) => a.platform));
  const favs = (app.feed?.recommendedPlaylists ?? []).slice(0, 6);

  return (
    <aside className="sidebar">
      <div className="side-top" data-tauri-drag-region>
        <WindowDots />
      </div>

      <SegmentedControl
        options={FILTERS}
        value={app.filter}
        onChange={app.setFilter}
        ariaLabel="数据源"
      />

      <nav className="side-nav">
        {NAV.some((item) => item.kind === app.page.kind) && (
          <div
            className="nav-indicator"
            style={{
              transform: `translateY(${NAV.findIndex((item) => item.kind === app.page.kind) * 38}px)`,
            }}
            aria-hidden="true"
          />
        )}
        {NAV.map(({ kind, label, Icon }) => (
          <button
            key={kind}
            type="button"
            className={`nav-item${app.page.kind === kind ? ' on' : ''}`}
            onClick={() => app.navigate({ kind })}
          >
            <Icon size={17} strokeWidth={1.85} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <div className="side-scroll scroll">
        {(favs.length > 0 || app.feedLoading) && (
          <section className="side-group">
            <div className="side-head">
              <button type="button" className="side-title" onClick={() => setOpenFavs((v) => !v)}>
                <span>精选歌单</span>
                <ChevronDown size={13} className={openFavs ? '' : 'rot'} />
              </button>
            </div>
            {openFavs &&
              (favs.length > 0 && !app.feedRefreshing ? (
                <ul key={app.filter} className="side-list stage-enter">
                  {favs.map((pl) => (
                    <li key={pl.id}>
                      <button
                        type="button"
                        className="side-item side-pl"
                        onClick={() => app.navigate({ kind: 'playlist', platform: pl.platform, rawId: pl.rawId })}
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
        <button type="button" className="account-bar min0" onClick={() => app.openDialog('account')}>
          <Cover url={account?.avatarUrl ?? null} className="acc-avatar" iconSize={14} />
          <span className="acc-name ellipsis min0">{account?.nickname ?? '未登录'}</span>
          <span className="acc-dots" aria-label={`网易云${logged.has('netease') ? '已登录' : '未登录'}，QQ音乐${logged.has('qqmusic') ? '已登录' : '未登录'}`}>
            <PlatformDot platform="netease" size={7} dim={!logged.has('netease')} />
            <PlatformDot platform="qqmusic" size={7} dim={!logged.has('qqmusic')} />
          </span>
        </button>
        <button
          type="button"
          className="settings-pill"
          aria-label="设置"
          onClick={() => app.openDialog('settings')}
        >
          <Settings size={16} strokeWidth={1.85} className="settings-gear" />
          <span className="settings-label" aria-hidden="true">设置</span>
        </button>
      </div>
    </aside>
  );
}
