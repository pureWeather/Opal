import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { AppProvider, useApp } from './state/store';
import { useIsMobile } from './hooks/useMediaQuery';
import { usePalette } from './hooks/usePalette';
import { Sidebar } from './components/Sidebar';
import { PlayerCapsule } from './components/PlayerCapsule';
import { QueueDrawer } from './components/QueueDrawer';
import { ImmersivePlayer } from './components/ImmersivePlayer';
import { MobileShell } from './components/MobileShell';
import { MobileImmersive } from './components/MobileImmersive';
import { PageView } from './pages/PageView';
import { AccountDialog } from './dialogs/AccountDialog';
import { FallbackDialog } from './dialogs/FallbackDialog';
import { SettingsDialog } from './dialogs/SettingsDialog';
import { UpdateDialog } from './dialogs/UpdateDialog';
import { CommentsDrawer } from './components/CommentsDrawer';
import { TrackContextMenu } from './components/TrackContextMenu';

const SHELL_FALLBACK = ['#8aa6b8', '#b8c4d0', '#d8dee6', '#eef1f5'];

function DesktopShell() {
  const app = useApp();
  const pageKey = `${app.page.kind}:${app.page.platform ?? ''}:${app.page.rawId ?? ''}`;
  const activeCover = app.payload?.resolvedTrack?.coverUrl ?? app.currentTrack?.coverUrl ?? null;
  const ambient = usePalette(activeCover, SHELL_FALLBACK);
  const shellStyle = {
    '--ambient-a': ambient[0],
    '--ambient-b': ambient[1],
  } as CSSProperties;

  return (
    <div className="app" style={shellStyle}>
      <Sidebar />
      <div className="main-col">
        <div className="drag-strip" data-tauri-drag-region />
        <main className="main-scroll scroll" key={pageKey}>
          <PageView />
        </main>
      </div>
      <PlayerCapsule />
      <QueueDrawer open={app.queueOpen} />
    </div>
  );
}

function ToastLayer() {
  const { toast } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const [label, setLabel] = useState(toast);

  useLayoutEffect(() => {
    if (toast) setLabel(toast);
    const el = ref.current;
    if (!el || typeof el.showPopover !== 'function') return;
    if (toast) {
      try {
        if (el.matches(':popover-open')) el.hidePopover();
        el.showPopover();
      } catch {
        // 忽略重复切换或非活动文档异常
      }
    } else if (el.matches(':popover-open')) {
      try {
        el.hidePopover();
      } catch {
        // 忽略已关闭异常
      }
    }
  }, [toast]);

  return (
    <div role="region" aria-label="通知" className="toast-region">
      <div
        ref={ref}
        popover="manual"
        className={`toast${toast ? ' is-open' : ''}`}
        role="status"
        aria-live="polite"
      >
        {label}
      </div>
    </div>
  );
}

function Root() {
  const app = useApp();
  const isMobile = useIsMobile();

  return (
    <div className="app-root" data-reduced-motion={app.reducedMotion}>
      {isMobile ? <MobileShell /> : <DesktopShell />}
      {app.currentTrack &&
        (isMobile ? <MobileImmersive open={app.immersive} /> : <ImmersivePlayer open={app.immersive} />)}
      <AccountDialog />
      <FallbackDialog />
      <SettingsDialog />
      <UpdateDialog />
      <CommentsDrawer />
      <TrackContextMenu />
      <ToastLayer />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Root />
    </AppProvider>
  );
}
