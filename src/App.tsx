import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  AppProvider,
  useOverlay,
  usePlaybackState,
  useSettings,
  useToast,
} from './state/store';
import { useIsMobile } from './hooks/useMediaQuery';
import { TrackContextMenu } from './components/TrackContextMenu';

const DesktopShell = lazy(() => {
  void import('./pages/HomePage');
  return import('./pages/DesktopShell');
});
const MobileShell = lazy(() => {
  void import('./mobile/pages/MobileHome');
  return import('./mobile/MobileShell');
});
const ImmersivePlayer = lazy(() =>
  import('./components/ImmersivePlayer').then((m) => ({ default: m.ImmersivePlayer })),
);
const MobileImmersive = lazy(() => import('./mobile/components/MobileImmersive'));
const MobileTrackSheet = lazy(() => import('./mobile/components/MobileTrackSheet'));
const CommentsDrawer = lazy(() =>
  import('./components/CommentsDrawer').then((m) => ({ default: m.CommentsDrawer })),
);
const AccountDialog = lazy(() => import('./dialogs/AccountDialog'));
const FallbackDialog = lazy(() => import('./dialogs/FallbackDialog'));
const SettingsDialog = lazy(() => import('./dialogs/SettingsDialog'));
const UpdateDialog = lazy(() => import('./dialogs/UpdateDialog'));

function ToastLayer() {
  const toast = useToast();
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

function ImmersiveLayer({ isMobile }: { isMobile: boolean }) {
  const { immersive } = useOverlay();
  const { currentTrack } = usePlaybackState();
  const [openedDesktop, setOpenedDesktop] = useState(false);
  const [openedMobile, setOpenedMobile] = useState(false);

  useEffect(() => {
    if (!immersive) return;
    if (isMobile) setOpenedMobile(true);
    else setOpenedDesktop(true);
  }, [immersive, isMobile]);

  if (!currentTrack) return null;
  const shouldMount = isMobile ? immersive || openedMobile : immersive || openedDesktop;
  if (!shouldMount) return null;

  return (
    <Suspense fallback={null}>
      {isMobile ? <MobileImmersive open={immersive} /> : <ImmersivePlayer open={immersive} />}
    </Suspense>
  );
}

function OverlayLayers() {
  const { dialog, commentsTrack, trackMenu } = useOverlay();
  const isMobile = useIsMobile();

  return (
    <>
      <Suspense fallback={null}>
        {dialog === 'account' && <AccountDialog />}
        {dialog === 'fallback' && <FallbackDialog />}
        {dialog === 'settings' && <SettingsDialog />}
        {dialog === 'update' && <UpdateDialog />}
        {commentsTrack && <CommentsDrawer />}
        {trackMenu && isMobile && <MobileTrackSheet />}
      </Suspense>
      {trackMenu && !isMobile && <TrackContextMenu />}
    </>
  );
}

function ShellSwitch() {
  const isMobile = useIsMobile();

  return (
    <>
      <Suspense fallback={null}>{isMobile ? <MobileShell /> : <DesktopShell />}</Suspense>
      <ImmersiveLayer isMobile={isMobile} />
    </>
  );
}

function AppRoot({ children }: { children: ReactNode }) {
  const { reducedMotion } = useSettings();
  const isMobile = useIsMobile();
  const shell = isMobile ? 'mobile' : 'desktop';

  useLayoutEffect(() => {
    document.documentElement.dataset.shell = shell;
  }, [shell]);

  return (
    <div className="app-root" data-shell={shell} data-reduced-motion={reducedMotion}>
      {children}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppRoot>
        <ShellSwitch />
        <OverlayLayers />
        <ToastLayer />
      </AppRoot>
    </AppProvider>
  );
}
