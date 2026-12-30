import { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import * as api from '../../services/tauri';
import { useSettings, useUIActions } from '../../state/store';
import type { CacheStats } from '../../types/music';
import { MobileSubHeader } from '../components/MobileSubHeader';
import { formatBytes } from '../../utils/format';

export function MobileCache() {
  const { settings, patchSettingsDebounced } = useSettings();
  const { showToast } = useUIActions();
  const [stats, setStats] = useState<CacheStats | null>(null);
  const [busy, setBusy] = useState(false);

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

  const limit = settings.cacheLimitMb;

  return (
    <div className="m-page m-sub-page">
      <MobileSubHeader title="本地缓存" />

      <div className="m-cache-grid stage-enter">
        <div className="m-cache-tile">
          <span className="m-cache-label">已用空间</span>
          <span className="m-cache-val tnum">{stats ? formatBytes(stats.sizeBytes) : '—'}</span>
        </div>
        <div className="m-cache-tile">
          <span className="m-cache-label">缓存曲目</span>
          <span className="m-cache-val tnum">{stats ? `${stats.entryCount} 首` : '—'}</span>
        </div>
      </div>

      <div className="m-cache-panel">
        <div className="m-cache-panel-head">
          <span className="m-cache-label">缓存上限</span>
          <span className="m-cache-limit-val tnum">{limit} MB</span>
        </div>
        <input
          type="range"
          className="m-range"
          min={64}
          max={4096}
          step={64}
          value={limit}
          aria-label="缓存上限"
          onChange={(e) => patchSettingsDebounced({ cacheLimitMb: Number(e.target.value) })}
        />
      </div>

      <button
        type="button"
        className="m-btn-soft m-cache-clear-btn"
        disabled={busy || (stats !== null && stats.entryCount === 0)}
        onClick={clearAll}
      >
        {busy ? '清理中...' : '清空全部缓存'}
      </button>

      {stats && stats.entryCount === 0 && (
        <p className="m-cache-empty">
          <Download size={14} />
          当前没有本地音频缓存
        </p>
      )}
    </div>
  );
}

export default MobileCache;
