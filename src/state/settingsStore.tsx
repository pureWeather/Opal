import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import * as api from '../services/tauri';
import { usePrefersReducedMotion } from '../hooks/useMediaQuery';
import type { Settings } from '../types/music';
import { formatError } from '../utils/format';
import { useUIActions } from './uiStore';

export const DEFAULT_SETTINGS: Settings = {
  preferredQuality: 'high',
  cacheLimitMb: 512,
  volume: 0.8,
  reducedMotion: false,
  minimizeToTray: true,
};

export interface SettingsStore {
  settings: Settings;
  reducedMotion: boolean;
  patchSettings: (patch: Partial<Settings>) => void;
  patchSettingsDebounced: (patch: Partial<Settings>, delayMs?: number) => void;
  reloadSettings: () => void;
}

export interface UpdaterStore {
  appVersion: string;
  updateInfo: api.UpdateCheckResult | null;
  updateChecking: boolean;
  updateInstalling: boolean;
  updateProgress: api.UpdateProgress | null;
  updateReady: boolean;
  checkForUpdates: (manual?: boolean) => void;
  startUpdate: () => void;
  confirmUpdateRestart: () => void;
}

const SettingsContext = createContext<SettingsStore | null>(null);
const UpdaterContext = createContext<UpdaterStore | null>(null);

export function useSettings(): SettingsStore {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('应用状态未初始化');
  return ctx;
}

export function useUpdater(): UpdaterStore {
  const ctx = useContext(UpdaterContext);
  if (!ctx) throw new Error('应用状态未初始化');
  return ctx;
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const { showToast, openDialog } = useUIActions();

  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const settingsSeqRef = useRef(0);
  const debounceTimerRef = useRef<number | undefined>(undefined);
  const hasPendingDebouncedRef = useRef(false);

  const prefersReduced = usePrefersReducedMotion();
  const reducedMotion = settings.reducedMotion || prefersReduced;

  const commitSettings = useCallback((next: Settings) => {
    const seq = ++settingsSeqRef.current;
    api.updateSettings(next).then(
      (saved) => {
        if (seq !== settingsSeqRef.current) return;
        settingsRef.current = saved;
        setSettings(saved);
      },
      () => {},
    );
  }, []);

  const patchSettings = useCallback(
    (patch: Partial<Settings>) => {
      if (debounceTimerRef.current !== undefined) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = undefined;
        hasPendingDebouncedRef.current = false;
      }
      const next: Settings = { ...settingsRef.current, ...patch };
      settingsRef.current = next;
      setSettings(next);
      commitSettings(next);
    },
    [commitSettings],
  );

  const patchSettingsDebounced = useCallback(
    (patch: Partial<Settings>, delayMs = 400) => {
      const next: Settings = { ...settingsRef.current, ...patch };
      settingsRef.current = next;
      setSettings(next);
      hasPendingDebouncedRef.current = true;
      if (debounceTimerRef.current !== undefined) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = undefined;
        hasPendingDebouncedRef.current = false;
        commitSettings(settingsRef.current);
      }, delayMs);
    },
    [commitSettings],
  );

  const reloadSettings = useCallback(() => {
    const seq = ++settingsSeqRef.current;
    void api.getSettings().then(
      (loaded) => {
        if (seq !== settingsSeqRef.current) return;
        settingsRef.current = loaded;
        setSettings(loaded);
      },
      () => {},
    );
  }, []);

  useEffect(() => {
    reloadSettings();
    return () => {
      if (debounceTimerRef.current !== undefined) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = undefined;
        if (hasPendingDebouncedRef.current) {
          hasPendingDebouncedRef.current = false;
          void api.updateSettings(settingsRef.current).catch(() => {});
        }
      }
    };
  }, [reloadSettings]);

  // ---- 版本与更新 ----
  const [appVersion, setAppVersion] = useState('0.1.0');
  const [updateInfo, setUpdateInfo] = useState<api.UpdateCheckResult | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateInstalling, setUpdateInstalling] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<api.UpdateProgress | null>(null);
  const [updateReady, setUpdateReady] = useState(false);

  const updateBusyRef = useRef(false);
  const updateInstallingRef = useRef(updateInstalling);
  updateInstallingRef.current = updateInstalling;
  const updateInfoRef = useRef(updateInfo);
  updateInfoRef.current = updateInfo;
  const updateReadyRef = useRef(updateReady);
  updateReadyRef.current = updateReady;

  const checkForUpdates = useCallback(
    (manual = false) => {
      if (!isTauri()) {
        if (manual) showToast('请在客户端中检查更新');
        return;
      }
      if (updateBusyRef.current || updateInstallingRef.current) return;
      updateBusyRef.current = true;
      setUpdateChecking(true);
      api.checkAppUpdate().then(
        (res) => {
          updateBusyRef.current = false;
          setUpdateChecking(false);
          setUpdateInfo(res);
          if (!res.hasUpdate || res.latestVersion !== updateInfoRef.current?.latestVersion) {
            setUpdateReady(false);
          }
          if (res.hasUpdate) openDialog('update');
          else if (manual) showToast('已是最新版本');
        },
        (err) => {
          updateBusyRef.current = false;
          setUpdateChecking(false);
          if (manual) showToast(formatError(err, '检查更新失败'));
        },
      );
    },
    [showToast, openDialog],
  );

  const startUpdate = useCallback(() => {
    const info = updateInfoRef.current;
    if (!info?.hasUpdate || !info.downloadUrl || !info.sha256 || updateInstallingRef.current) return;
    setUpdateInstalling(true);
    setUpdateProgress({ downloaded: 0, total: null, percent: 0, stage: 'downloading' });
    api
      .installAppUpdate(info.downloadUrl, info.sha256, info.latestVersion, info.installKind)
      .then(
        (outcome) => {
          setUpdateInstalling(false);
          if (outcome.status === 'ready_to_restart') {
            setUpdateReady(true);
            setUpdateProgress((prev) => ({
              downloaded: prev?.downloaded ?? 0,
              total: prev?.total ?? null,
              percent: 100,
              stage: 'ready',
            }));
            openDialog('update');
          } else {
            showToast(outcome.message);
          }
        },
        (err) => {
          setUpdateInstalling(false);
          setUpdateProgress(null);
          showToast(formatError(err, '更新失败，请重试'));
        },
      );
  }, [showToast, openDialog]);

  const confirmUpdateRestart = useCallback(() => {
    const info = updateInfoRef.current;
    if (
      !info?.hasUpdate ||
      !info.sha256 ||
      !updateReadyRef.current ||
      updateInstallingRef.current
    ) {
      return;
    }
    setUpdateInstalling(true);
    setUpdateProgress((prev) => ({
      downloaded: prev?.downloaded ?? 0,
      total: prev?.total ?? null,
      percent: 100,
      stage: 'installing',
    }));
    api.applyAppUpdate(info.sha256, info.latestVersion, info.installKind).then(
      (outcome) => {
        showToast(outcome.message);
      },
      (err) => {
        setUpdateInstalling(false);
        setUpdateReady(false);
        setUpdateProgress(null);
        showToast(formatError(err, '启动更新失败，请重试'));
      },
    );
  }, [showToast]);

  useEffect(() => {
    void api.getAppVersion().then(setAppVersion, () => {});
    const timer = window.setTimeout(() => checkForUpdates(false), 3000);
    return () => window.clearTimeout(timer);
  }, [checkForUpdates]);

  useEffect(() => {
    if (!isTauri()) return;
    let alive = true;
    let stop: (() => void) | null = null;
    void listen<api.UpdateProgress>('update:progress', (e) => setUpdateProgress(e.payload)).then(
      (unlisten) => {
        if (alive) stop = unlisten;
        else unlisten();
      },
      () => {},
    );
    return () => {
      alive = false;
      stop?.();
    };
  }, []);

  const settingsValue = useMemo<SettingsStore>(
    () => ({
      settings,
      reducedMotion,
      patchSettings,
      patchSettingsDebounced,
      reloadSettings,
    }),
    [settings, reducedMotion, patchSettings, patchSettingsDebounced, reloadSettings],
  );

  const updaterValue = useMemo<UpdaterStore>(
    () => ({
      appVersion,
      updateInfo,
      updateChecking,
      updateInstalling,
      updateProgress,
      updateReady,
      checkForUpdates,
      startUpdate,
      confirmUpdateRestart,
    }),
    [
      appVersion,
      updateInfo,
      updateChecking,
      updateInstalling,
      updateProgress,
      updateReady,
      checkForUpdates,
      startUpdate,
      confirmUpdateRestart,
    ],
  );

  return (
    <SettingsContext.Provider value={settingsValue}>
      <UpdaterContext.Provider value={updaterValue}>{children}</UpdaterContext.Provider>
    </SettingsContext.Provider>
  );
}
