import { useRef, useState } from 'react';
import { Download, Trash2, Upload } from 'lucide-react';
import * as api from '../services/tauri';
import {
  importLxSource,
  removeLxSource,
  setLxSourceEnabled,
  type LxSourceView,
} from '../services/lxSources';
import { useLxSources } from '../hooks/useLxSources';
import {
  SEEKBAR_STYLE_LABEL,
  useOverlay,
  usePlaybackActions,
  usePlaybackState,
  useReloadAll,
  useSettings,
  useUIActions,
  useUpdater,
  type SeekbarStyle,
} from '../state/store';
import type { AudioQuality } from '../types/music';
import { Modal } from '../components/Modal';
import { formatError, QUALITY_LABEL, QUALITY_ORDER } from '../utils/format';

const LX_PLATFORM_LABEL: Record<string, string> = {
  kw: '酷我',
  kg: '酷狗',
  tx: 'QQ',
  wy: '网易',
  mg: '咪咕',
  local: '本地',
};

const SEEKBAR_STYLES: SeekbarStyle[] = ['capsule', 'line', 'wave', 'bars'];

const PREVIEW_W = 156;
const PREVIEW_H = 18;
const PREVIEW_MID = PREVIEW_H / 2;
const PREVIEW_X = PREVIEW_W * 0.58;

const PREVIEW_WAVE = (() => {
  const points: string[] = [`M 0 ${PREVIEW_MID}`];
  for (let x = 2; x <= PREVIEW_X; x += 2) {
    const env = Math.max(0, Math.min(1, x / 10, (PREVIEW_X - x) / 10 + 0.15));
    const y = PREVIEW_MID + Math.sin((x / 25) * Math.PI * 2) * 2.35 * env;
    points.push(`L ${x} ${y.toFixed(2)}`);
  }
  points.push(`L ${PREVIEW_X.toFixed(1)} ${PREVIEW_MID}`);
  return points.join(' ');
})();

const PREVIEW_BARS = (() => {
  const count = 28;
  const pitch = PREVIEW_W / count;
  const barWidth = pitch * 0.56;
  let s = 7;
  const raw: number[] = [];
  for (let i = 0; i < count; i += 1) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    raw.push(s / 0x7fffffff);
  }
  const smooth = (src: number[]) =>
    src.map((v, i) => v * 0.6 + ((src[i - 1] ?? v) + (src[i + 1] ?? v)) * 0.2);
  const soft = smooth(smooth(raw));
  let min = Infinity;
  let max = -Infinity;
  for (const v of soft) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const span = max - min || 1;
  return soft.map((v, i) => {
    const h = (0.22 + ((v - min) / span) * 0.74) * PREVIEW_H;
    return {
      key: i,
      x: i * pitch + (pitch - barWidth) / 2,
      y: PREVIEW_MID - h / 2,
      width: barWidth,
      height: h,
    };
  });
})();

function SeekbarPreview({ variant }: { variant: SeekbarStyle }) {
  return (
    <svg
      className="set-seek-preview"
      width="100%"
      height="18"
      viewBox={`0 0 ${PREVIEW_W} ${PREVIEW_H}`}
      aria-hidden="true"
    >
      {variant === 'capsule' && (
        <>
          <rect x="0" y="7" width={PREVIEW_W} height="4" rx="2" fill="currentColor" fillOpacity="0.16" />
          <rect x="0" y="7" width={PREVIEW_X} height="4" rx="2" fill="currentColor" />
        </>
      )}
      {variant === 'line' && (
        <>
          <line
            x1="0"
            y1={PREVIEW_MID}
            x2={PREVIEW_W}
            y2={PREVIEW_MID}
            stroke="currentColor"
            strokeOpacity="0.16"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <line
            x1="0"
            y1={PREVIEW_MID}
            x2={PREVIEW_X}
            y2={PREVIEW_MID}
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx={PREVIEW_X} cy={PREVIEW_MID} r="3.4" fill="currentColor" />
        </>
      )}
      {variant === 'wave' && (
        <>
          <path
            d={`M ${PREVIEW_X.toFixed(1)} ${PREVIEW_MID} L ${PREVIEW_W} ${PREVIEW_MID}`}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.16"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <path
            d={PREVIEW_WAVE}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx={PREVIEW_X} cy={PREVIEW_MID} r="3.2" fill="currentColor" />
        </>
      )}
      {variant === 'bars' &&
        PREVIEW_BARS.map((b) => (
          <rect
            key={b.key}
            x={b.x}
            y={b.y}
            width={b.width}
            height={b.height}
            rx="1"
            fill="currentColor"
            fillOpacity={b.x + b.width / 2 <= PREVIEW_X ? 1 : 0.16}
          />
        ))}
    </svg>
  );
}

function lxStatusLabel(source: LxSourceView): string {
  if (!source.enabled) return '已停用';
  if (source.status === 'ready') return '已就绪';
  if (source.status === 'error') return source.error ?? '初始化失败';
  if (source.status === 'loading') return '初始化中…';
  return '未启动';
}

export function SettingsDialog() {
  const { dialog } = useOverlay();
  const { settings, patchSettings, patchSettingsDebounced } = useSettings();
  const {
    appVersion,
    updateInfo,
    updateChecking,
    updateInstalling,
    updateReady,
    checkForUpdates,
  } = useUpdater();
  const { seekbarStyle } = usePlaybackState();
  const { setSeekbarStyle } = usePlaybackActions();
  const { openDialog, closeDialog, showToast } = useUIActions();
  const reloadAll = useReloadAll();

  const open = dialog === 'settings';
  const fileRef = useRef<HTMLInputElement>(null);
  const jsFileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [lxBusy, setLxBusy] = useState(false);
  const lxSources = useLxSources(open);

  const doImportLx = (file: File) => {
    setLxBusy(true);
    void file.text().then(
      (text) => {
        importLxSource(text).then(
          (meta) => {
            setLxBusy(false);
            showToast(`已导入音源：${meta.name}`);
          },
          (err) => {
            setLxBusy(false);
            showToast(formatError(err, '导入音源失败'));
          },
        );
      },
      () => {
        setLxBusy(false);
        showToast('读取音源文件失败');
      },
    );
  };

  const doExport = () => {
    setBusy(true);
    api.exportBackup(false).then(
      (json) => {
        setBusy(false);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'opal-backup.json';
        a.click();
        URL.revokeObjectURL(url);
        showToast('备份已导出');
      },
      () => {
        setBusy(false);
        showToast('导出失败');
      },
    );
  };

  const doImport = (file: File) => {
    setBusy(true);
    void file.text().then((text) => {
      api.importBackup(text, false).then(
        () => {
          setBusy(false);
          showToast('备份已导入');
          reloadAll();
        },
        () => {
          setBusy(false);
          showToast('导入失败');
        },
      );
    });
  };

  return (
    <Modal open={open} title="设置" onClose={closeDialog} className="modal-narrow">
      <div className="set-row">
        <label htmlFor="settings-quality">默认音质</label>
        <select
          id="settings-quality"
          name="preferredQuality"
          className="set-select"
          value={settings.preferredQuality}
          onChange={(e) => patchSettings({ preferredQuality: e.target.value as AudioQuality })}
        >
          {QUALITY_ORDER.map((q) => (
            <option key={q} value={q}>
              {QUALITY_LABEL[q]}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="set-block set-seek-field">
        <legend className="set-legend">进度条样式</legend>
        <div className="set-seek-grid">
          {SEEKBAR_STYLES.map((id) => {
            const active = seekbarStyle === id;
            return (
              <label key={id} className={`set-seek-card${active ? ' active' : ''}`}>
                <input
                  type="radio"
                  name="seekbarStyle"
                  value={id}
                  checked={active}
                  onChange={() => setSeekbarStyle(id)}
                />
                <SeekbarPreview variant={id} />
                <span className="set-seek-name">{SEEKBAR_STYLE_LABEL[id]}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="set-block">
        <div className="set-row">
          <span>缓存上限</span>
          <span className="tnum">{settings.cacheLimitMb} MB</span>
        </div>
        <input
          type="range"
          min={64}
          max={4096}
          step={64}
          value={settings.cacheLimitMb}
          aria-label="缓存上限"
          onChange={(e) => patchSettingsDebounced({ cacheLimitMb: Number(e.target.value) })}
        />
      </div>

      <label className="set-row set-switch">
        <span>减弱动效</span>
        <input
          type="checkbox"
          checked={settings.reducedMotion}
          onChange={(e) => patchSettings({ reducedMotion: e.target.checked })}
        />
      </label>

      <label className="set-row set-switch">
        <span>关闭时最小化到托盘</span>
        <input
          type="checkbox"
          checked={settings.minimizeToTray}
          onChange={(e) => patchSettings({ minimizeToTray: e.target.checked })}
        />
      </label>

      <div className="set-block lx-block">
        <div className="set-row">
          <span>自定义音源</span>
          <button
            type="button"
            className="pill-btn ghost"
            disabled={lxBusy}
            onClick={() => jsFileRef.current?.click()}
          >
            <Upload size={14} />
            {lxBusy ? '导入中…' : '导入音源'}
          </button>
        </div>
        {lxSources.length === 0 ? (
          <p className="lx-hint">
            支持导入洛雪（LX Music）自定义源 .js 文件，仅用于解析网易云 / QQ 音乐的播放链接。
          </p>
        ) : (
          <ul className="lx-list">
            {lxSources.map((source) => (
              <li key={source.id} className="lx-item">
                <div className="lx-info">
                  <span className="lx-name">
                    {source.name}
                    {source.version ? ` v${source.version}` : ''}
                  </span>
                  <span className={`lx-status lx-status-${source.enabled ? source.status : 'off'}`}>
                    {lxStatusLabel(source)}
                  </span>
                  {Object.keys(source.platforms).length > 0 && (
                    <span className="lx-caps">
                      {Object.entries(source.platforms)
                        .map(
                          ([key, caps]) =>
                            `${LX_PLATFORM_LABEL[key] ?? key} ${caps.qualitys.join('/') || '—'}`,
                        )
                        .join(' · ')}
                    </span>
                  )}
                </div>
                <div className="lx-actions">
                  <input
                    type="checkbox"
                    aria-label={`启用 ${source.name}`}
                    checked={source.enabled}
                    onChange={(e) =>
                      void setLxSourceEnabled(source.id, e.target.checked).catch(() =>
                        showToast('操作失败'),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="lx-remove"
                    aria-label={`删除 ${source.name}`}
                    onClick={() =>
                      void removeLxSource(source.id).catch(() => showToast('删除失败'))
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <input
          ref={jsFileRef}
          type="file"
          accept=".js,text/javascript,application/javascript"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) doImportLx(file);
          }}
        />
      </div>

      <div className="set-backup">
        <button type="button" className="pill-btn ghost" disabled={busy} onClick={doExport}>
          <Download size={14} />
          导出备份
        </button>
        <button type="button" className="pill-btn ghost" disabled={busy} onClick={() => fileRef.current?.click()}>
          <Upload size={14} />
          导入备份
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) doImport(file);
          }}
        />
      </div>

      <div className="set-version">
        <span className="set-ver-label">
          Opal · 琉音 <span className="tnum">v{appVersion}</span>
          {updateInfo?.hasUpdate && <span className="set-ver-dot" aria-label="有新版本" />}
        </span>
        <button
          type="button"
          className="pill-btn ghost set-ver-btn"
          disabled={updateChecking || updateInstalling}
          onClick={() => (updateInfo?.hasUpdate ? openDialog('update') : checkForUpdates(true))}
        >
          {updateChecking
            ? '检查中...'
            : updateReady && updateInfo
              ? `重启更新 v${updateInfo.latestVersion}`
              : updateInfo?.hasUpdate
                ? `更新至 v${updateInfo.latestVersion}`
                : '检查更新'}
        </button>
      </div>
    </Modal>
  );
}

export default SettingsDialog;
