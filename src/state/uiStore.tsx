import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import type { Platform, Track } from '../types/music';

declare global {
  interface Window {
    __musicpeHandleBack?: () => boolean;
  }
}

export type PageKind =
  | 'home'
  | 'search'
  | 'charts'
  | 'playlists'
  | 'recent'
  | 'cache'
  | 'my'
  | 'playlist'
  | 'daily';

export type DialogName = 'account' | 'fallback' | 'settings' | 'update';

export interface ImmersiveOrigin {
  capsule: DOMRect;
  cover: DOMRect | null;
}

export interface Page {
  kind: PageKind;
  platform?: Platform;
  rawId?: string;
}

export interface TrackMenuState {
  track: Track;
  x: number;
  y: number;
  onPlay?: () => void;
}

export interface NavState {
  page: Page;
}

export interface OverlayState {
  immersive: boolean;
  queueOpen: boolean;
  commentsTrack: Track | null;
  trackMenu: TrackMenuState | null;
  dialog: DialogName | null;
}

export interface UIActions {
  navigate: (p: Page) => void;
  goBack: () => void;
  openPlaylist: (platform: Platform, rawId: string) => void;
  setImmersive: (v: boolean) => void;
  openImmersiveFrom: (capsuleEl?: HTMLElement | null, coverEl?: HTMLElement | null) => void;
  immersiveOriginRef: RefObject<ImmersiveOrigin | null>;
  setQueueOpen: (v: boolean) => void;
  openComments: (track: Track) => void;
  closeComments: () => void;
  openTrackMenu: (track: Track, x: number, y: number, onPlay?: () => void) => void;
  closeTrackMenu: () => void;
  openDialog: (d: DialogName) => void;
  closeDialog: () => void;
  showToast: (msg: string) => void;
}

const MAX_BACK_STACK = 16;

const NavContext = createContext<NavState | null>(null);
const OverlayContext = createContext<OverlayState | null>(null);
const ToastContext = createContext<string | null>(null);
const UIActionsContext = createContext<UIActions | null>(null);

export function useNav(): NavState {
  const ctx = useContext(NavContext);
  if (!ctx) throw new Error('应用状态未初始化');
  return ctx;
}

export function useOverlay(): OverlayState {
  const ctx = useContext(OverlayContext);
  if (!ctx) throw new Error('应用状态未初始化');
  return ctx;
}

export function useToast(): string {
  const ctx = useContext(ToastContext);
  if (ctx === null) throw new Error('应用状态未初始化');
  return ctx;
}

export function useUIActions(): UIActions {
  const ctx = useContext(UIActionsContext);
  if (!ctx) throw new Error('应用状态未初始化');
  return ctx;
}

export function UIProvider({ children }: { children: ReactNode }) {
  const [page, setPage] = useState<Page>({ kind: 'home' });
  const pageRef = useRef(page);
  pageRef.current = page;
  const historyRef = useRef<Page[]>([]);

  const [immersive, setImmersive] = useState(false);
  const immersiveOriginRef = useRef<ImmersiveOrigin | null>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const [commentsTrack, setCommentsTrack] = useState<Track | null>(null);
  const [trackMenu, setTrackMenu] = useState<TrackMenuState | null>(null);
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const [toast, setToast] = useState('');

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const navigate = useCallback((p: Page) => {
    const cur = pageRef.current;
    if (p.kind === 'daily' || p.kind === 'playlist') {
      if (cur.kind !== p.kind || cur.platform !== p.platform || cur.rawId !== p.rawId) {
        historyRef.current.push(cur);
        if (historyRef.current.length > MAX_BACK_STACK) historyRef.current.shift();
      }
    } else {
      historyRef.current = [];
    }
    setPage(p);
    setQueueOpen(false);
  }, []);

  const goBack = useCallback(() => {
    const prev = historyRef.current.pop();
    setPage(prev ?? { kind: 'home' });
  }, []);

  const openPlaylist = useCallback(
    (platform: Platform, rawId: string) => {
      navigate({ kind: 'playlist', platform, rawId });
    },
    [navigate],
  );

  const openImmersiveFrom = useCallback(
    (capsuleEl?: HTMLElement | null, coverEl?: HTMLElement | null) => {
      const cap = capsuleEl ?? document.querySelector<HTMLElement>('[data-player-capsule]');
      const cov = coverEl ?? document.querySelector<HTMLElement>('[data-player-cover]');
      if (cap) {
        immersiveOriginRef.current = {
          capsule: cap.getBoundingClientRect(),
          cover: cov ? cov.getBoundingClientRect() : null,
        };
      }
      setImmersive(true);
    },
    [],
  );

  const openComments = useCallback((track: Track) => {
    setQueueOpen(false);
    setTrackMenu(null);
    setCommentsTrack(track);
  }, []);

  const closeComments = useCallback(() => setCommentsTrack(null), []);

  const openTrackMenu = useCallback(
    (track: Track, x: number, y: number, onPlay?: () => void) => {
      setTrackMenu({ track, x, y, onPlay });
    },
    [],
  );

  const closeTrackMenu = useCallback(() => setTrackMenu(null), []);
  const openDialog = useCallback((d: DialogName) => setDialog(d), []);
  const closeDialog = useCallback(() => setDialog(null), []);
  const showToast = useCallback((msg: string) => setToast(msg), []);

  // Android 系统返回键：JS 返回 true 表示已消费，false 交回系统退到后台
  const backStateRef = useRef({ dialog, immersive, trackMenu, commentsTrack, pageKind: page.kind });
  backStateRef.current = { dialog, immersive, trackMenu, commentsTrack, pageKind: page.kind };

  useEffect(() => {
    window.__musicpeHandleBack = () => {
      const state = backStateRef.current;
      if (state.trackMenu) {
        setTrackMenu(null);
        return true;
      }
      if (state.commentsTrack) {
        setCommentsTrack(null);
        return true;
      }
      if (state.dialog !== null) {
        setDialog(null);
        return true;
      }
      if (state.immersive) {
        setImmersive(false);
        return true;
      }
      if (state.pageKind !== 'home') {
        goBack();
        return true;
      }
      return false;
    };
    return () => {
      delete window.__musicpeHandleBack;
    };
  }, [goBack]);

  const actions = useMemo<UIActions>(
    () => ({
      navigate,
      goBack,
      openPlaylist,
      setImmersive,
      openImmersiveFrom,
      immersiveOriginRef,
      setQueueOpen,
      openComments,
      closeComments,
      openTrackMenu,
      closeTrackMenu,
      openDialog,
      closeDialog,
      showToast,
    }),
    [
      navigate,
      goBack,
      openPlaylist,
      openImmersiveFrom,
      openComments,
      closeComments,
      openTrackMenu,
      closeTrackMenu,
      openDialog,
      closeDialog,
      showToast,
    ],
  );

  const navValue = useMemo<NavState>(() => ({ page }), [page]);
  const overlayValue = useMemo<OverlayState>(
    () => ({ immersive, queueOpen, commentsTrack, trackMenu, dialog }),
    [immersive, queueOpen, commentsTrack, trackMenu, dialog],
  );

  return (
    <UIActionsContext.Provider value={actions}>
      <NavContext.Provider value={navValue}>
        <OverlayContext.Provider value={overlayValue}>
          <ToastContext.Provider value={toast}>{children}</ToastContext.Provider>
        </OverlayContext.Provider>
      </NavContext.Provider>
    </UIActionsContext.Provider>
  );
}
