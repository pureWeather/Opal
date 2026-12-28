import { useApp } from '../state/store';
import { Modal } from '../components/Modal';

const formatMb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export function UpdateDialog() {
  const app = useApp();
  const info = app.updateInfo;
  const progress = app.updateProgress;
  const installing = app.updateInstalling;

  if (!info) return null;

  const indeterminate = progress?.stage === 'downloading' && progress.total === null;
  const connecting = indeterminate && progress.downloaded === 0;
  let stageLabel = '';
  let detailLabel = '';
  if (installing && progress) {
    if (connecting) {
      stageLabel = '正在连接下载...';
      detailLabel = '';
    } else if (progress.stage === 'downloading') {
      stageLabel = progress.total ? `下载中 ${progress.percent}%` : '下载中...';
      detailLabel = progress.total
        ? `${formatMb(progress.downloaded)} / ${formatMb(progress.total)}`
        : formatMb(progress.downloaded);
    } else if (progress.stage === 'verifying') {
      stageLabel = '校验安装包...';
      detailLabel = '100%';
    } else {
      stageLabel = '正在安装并重启...';
      detailLabel = '100%';
    }
  }

  return (
    <Modal
      open={app.dialog === 'update'}
      title="发现新版本"
      onClose={() => {
        if (!installing) app.closeDialog();
      }}
      className="modal-narrow"
    >
      <div className="upd-ver">
        <span className="tnum">v{info.currentVersion}</span>
        <span aria-hidden="true">→</span>
        <span className="upd-badge tnum">v{info.latestVersion}</span>
        {info.publishedAt && <span className="upd-date tnum">{info.publishedAt.slice(0, 10)}</span>}
      </div>

      {info.notes.trim() !== '' && <div className="upd-notes">{info.notes}</div>}

      {installing && progress && (
        <div className="upd-progress">
          <div className="upd-progress-row" role="status" aria-live="polite">
            <span>{stageLabel}</span>
            {detailLabel && <span className="tnum">{detailLabel}</span>}
          </div>
          <progress
            className="upd-bar"
            aria-label="更新进度"
            max={100}
            value={indeterminate ? undefined : progress.percent}
          />
        </div>
      )}

      <div className="upd-acts">
        <button type="button" className="pill-btn ghost" disabled={installing} onClick={app.closeDialog}>
          稍后
        </button>
        <button type="button" className="pill-btn" disabled={installing} onClick={app.startUpdate}>
          {installing ? '更新中...' : '立即更新'}
        </button>
      </div>
    </Modal>
  );
}
