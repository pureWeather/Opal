import { Suspense, lazy, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useNav, useOverlay, usePlaybackState } from '../state/store';
import { usePalette } from '../hooks/usePalette';
import { Sidebar } from '../components/Sidebar';
import { PlayerCapsule } from '../components/PlayerCapsule';
import { PageView } from './PageView';
import '../styles/shared-pages.css';
import '../styles/desktop.css';

const QueueDrawer = lazy(() =>
  import('../components/QueueDrawer').then((m) => ({ default: m.QueueDrawer })),
);

const SHELL_FALLBACK = ['#8aa6b8', '#b8c4d0', '#d8dee6', '#eef1f5'];

function AmbientShell({ children }: { children: ReactNode }) {
  const { currentTrack, payload } = usePlaybackState();
  const activeCover = payload?.resolvedTrack?.coverUrl ?? currentTrack?.coverUrl ?? null;
  const ambient = usePalette(activeCover, SHELL_FALLBACK);
  const shellStyle = useMemo(
    () => ({ '--ambient-a': ambient[0], '--ambient-b': ambient[1] }) as CSSProperties,
    [ambient],
  );

  return (
    <div className="app" style={shellStyle}>
      {children}
    </div>
  );
}

function MainContent() {
  const { page } = useNav();
  const pageKey = `${page.kind}:${page.platform ?? ''}:${page.rawId ?? ''}`;

  return (
    <main className="main-scroll scroll" key={pageKey}>
      <PageView />
    </main>
  );
}

function QueueDrawerLayer() {
  const { queueOpen } = useOverlay();
  const [everOpened, setEverOpened] = useState(false);

  useEffect(() => {
    if (queueOpen) setEverOpened(true);
  }, [queueOpen]);

  if (!queueOpen && !everOpened) return null;

  return (
    <Suspense fallback={null}>
      <QueueDrawer open={queueOpen} />
    </Suspense>
  );
}

export function DesktopShell() {
  return (
    <AmbientShell>
      <Sidebar />
      <div className="main-col">
        <div className="drag-strip" data-tauri-drag-region />
        <MainContent />
      </div>
      <PlayerCapsule />
      <QueueDrawerLayer />
    </AmbientShell>
  );
}

export default DesktopShell;
