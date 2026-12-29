import { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import * as api from '../services/tauri';
import { useReloadAll, useSettings, useUIActions } from '../state/store';
import type { CacheStats } from '../types/music';
import { useIsMobile } from '../hooks/useMediaQuery';
import { BackButton } from './BackButton';
import { formatBytes, formatError } from '../utils/format';

export function CachePage() {
  const { settings, patchSettingsDebounced } = useSettings();
  const { showToast } = useUIActions();
  const reloadAll = useReloadAll();
  const isMobile = useIsMobile();
  const [stats, setStats] = useState<CacheStats | null>(null);
  const [busy, setBusy] = useState(false);
  const [migrating, setMigrating] = useState(false);

  const load = useCallback(() => {
    api.getCacheStats().then(setStats, () => setStats(null));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const clearAll = () => {
    setBusy(true);
    api.clearCache().then(
      () => {
        setBusy(false);
        showToast('缓存已清空');
        load();
      },
      () => {
        setBusy(false);
        showToast('清空失败');
      },
    );
  };

  const changeDir = () => {
    api.pickCacheDir().then(
      (picked) => {
        if (!picked) return;
        setMigrating(true);
        api.setCacheDir(picked).then(
          (next) => {
            setMigrating(false);
            setStats(next);
            reloadAll();
            showToast('缓存目录已更新');
          },
          (err) => {
            setMigrating(false);
            showToast(`迁移失败：${formatError(err)}`);
          },
        );
      },
      () => showToast('选择目录失败'),
    );
  };

  const resetDir = () => {
    setMigrating(true);
    api.setCacheDir(null).then(
      (next) => {
        setMigrating(false);
        setStats(next);
        reloadAll();
        showToast('已恢复默认目录');
      },
      (err) => {
        setMigrating(false);
        showToast(`恢复失败：${formatError(err)}`);
      },
    );
  };

  const openDir = () => {
    api.openCacheDir().catch((err) => showToast(`打开目录失败：${formatError(err)}`));
  };

  const locked = busy || migrating;
  const limit = settings.cacheLimitMb;

  return (
    <div className="page cache-page">
      <div className="page-head">
        <BackButton />
        <h1 className="page-title">缓存管理</h1>
      </div>

      <div className="cache-card">
        <div className="cache-stat">
          <span className="cache-label">已用空间</span>
          <span className="cache-value tnum">{stats ? formatBytes(stats.sizeBytes) : '—'}</span>
        </div>
        <div className="cache-stat">
          <span className="cache-label">缓存歌曲</span>
          <span className="cache-value tnum">{stats ? `${stats.entryCount} 首` : '—'}</span>
        </div>
      </div>

      <div className="cache-limit">
        <div className="cache-limit-head">
          <span className="cache-label">缓存上限</span>
          <span className="cache-value tnum">{limit} MB</span>
        </div>
        <input
          type="range"
          min={64}
          max={4096}
          step={64}
          value={limit}
          aria-label="缓存上限"
          onChange={(e) => patchSettingsDebounced({ cacheLimitMb: Number(e.target.value) })}
        />
      </div>

      {!isMobile && (
        <div className="cache-dir-card">
          <div className="cache-dir-head">
            <span className="cache-label">缓存目录</span>
            <div className="cache-dir-actions">
              <button type="button" className="pill-btn ghost sm" disabled={locked} onClick={openDir}>
                打开目录
              </button>
              <button type="button" className="pill-btn ghost sm" disabled={locked} onClick={changeDir}>
                {migrating ? '迁移中...' : '更改目录'}
              </button>
              {stats?.isCustomDir && (
                <button type="button" className="pill-btn ghost sm" disabled={locked} onClick={resetDir}>
                  恢复默认
                </button>
              )}
            </div>
          </div>
          <div className="cache-dir-path" title={stats?.cacheDir ?? ''}>
            {stats?.cacheDir || '—'}
          </div>
        </div>
      )}

      <button type="button" className="pill-btn ghost cache-clear" disabled={locked} onClick={clearAll}>
        清空缓存
      </button>
      {stats && stats.entryCount === 0 && (
        <p className="page-hint">
          <Download size={14} />
          暂无缓存
        </p>
      )}
    </div>
  );
}

export default CachePage;
