import { useOverlay, useUIActions, useUpdater } from '../state/store';
import { Modal } from '../components/Modal';
import { formatBytes } from '../utils/format';

export function UpdateDialog() {
  const { dialog } = useOverlay();
  const {
    updateInfo: info,
    updateProgress: progress,
    updateInstalling: installing,
    updateReady: ready,
    startUpdate,
    confirmUpdateRestart,
  } = useUpdater();
  const { closeDialog } = useUIActions();

  if (!info) return null;

  const showProgress = (installing || ready) && progress;
  const indeterminate = progress?.stage === 'downloading' && progress.total === null;
  const connecting = indeterminate && progress.downloaded === 0;
  let stageLabel = '';
  let detailLabel = '';
  if (progress && (progress.stage === 'ready' || (ready && !installing))) {
    stageLabel = '下载完成，重启后生效';
    detailLabel = '100%';
  } else if (installing && progress) {
    if (connecting) {
      stageLabel = '正在连接下载...';
      detailLabel = '';
    } else if (progress.stage === 'downloading') {
      stageLabel = progress.total ? `下载中 ${progress.percent}%` : '下载中...';
      detailLabel = progress.total
        ? `${formatBytes(progress.downloaded)} / ${formatBytes(progress.total)}`
        : formatBytes(progress.downloaded);
    } else if (progress.stage === 'verifying') {
      stageLabel = '校验安装包...';
      detailLabel = '100%';
    } else {
      stageLabel = '正在重启并安装...';
      detailLabel = '100%';
    }
  }

  return (
    <Modal
      open={dialog === 'update'}
      title={ready && !installing ? '更新已就绪' : '发现新版本'}
      onClose={() => {
        if (!installing) closeDialog();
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

      {showProgress && (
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
        {ready ? (
          <>
            <button
              type="button"
              className="pill-btn ghost"
              disabled={installing}
              onClick={closeDialog}
            >
              稍后重启
            </button>
            <button
              type="button"
              className="pill-btn"
              disabled={installing}
              onClick={confirmUpdateRestart}
              autoFocus
            >
              {installing ? '重启中...' : '立即重启'}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="pill-btn ghost"
              disabled={installing}
              onClick={closeDialog}
            >
              稍后
            </button>
            <button type="button" className="pill-btn" disabled={installing} onClick={startUpdate}>
              {installing ? '更新中...' : '立即更新'}
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}

export default UpdateDialog;
