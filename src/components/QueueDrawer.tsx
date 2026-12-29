import { memo, useCallback, type RefObject } from 'react';
import { X } from 'lucide-react';
import { useAnimatedPopover } from '../hooks/useAnimatedPopover';
import {
  usePlaybackActions,
  usePlaybackState,
  useSettings,
  useUIActions,
} from '../state/store';
import { QueueList } from './QueueList';

const OPEN_KEYFRAMES: Keyframe[] = [
  { opacity: 0, transform: 'translate3d(0, 14px, 0) scale(0.92)' },
  { opacity: 1, transform: 'translate3d(0, -2px, 0) scale(1.01)', offset: 0.72 },
  { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
];

const CLOSE_KEYFRAMES: Keyframe[] = [
  { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
  { opacity: 0, transform: 'translate3d(0, 10px, 0) scale(0.94)' },
];

function QueueDrawerPanel({
  panelRef,
  onClose,
}: {
  panelRef: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const { queue, isPlaying } = usePlaybackState();
  const { playQueueIndex, removeQueueItem, reorderQueueItems } = usePlaybackActions();

  return (
    <aside ref={panelRef} className="queue-drawer glass" aria-label="播放队列">
      <header className="qd-head">
        <h3>播放队列</h3>
        <span className="qd-count tnum">{queue.items.length} 首</span>
        <button type="button" className="icon-btn sm" aria-label="关闭队列" onClick={onClose}>
          <X size={15} />
        </button>
      </header>
      <div className="qd-body scroll">
        {queue.items.length > 0 ? (
          <QueueList
            queue={queue}
            isPlaying={isPlaying}
            onPlay={playQueueIndex}
            onRemove={removeQueueItem}
            onReorder={reorderQueueItems}
          />
        ) : (
          <p className="qd-empty">队列是空的</p>
        )}
      </div>
    </aside>
  );
}

export const QueueDrawer = memo(function QueueDrawer({ open }: { open: boolean }) {
  const { reducedMotion } = useSettings();
  const { setQueueOpen } = useUIActions();
  const close = useCallback(() => setQueueOpen(false), [setQueueOpen]);

  const { mounted, panelRef } = useAnimatedPopover<HTMLElement>({
    open,
    onClose: close,
    reducedMotion,
    openKeyframes: OPEN_KEYFRAMES,
    closeKeyframes: CLOSE_KEYFRAMES,
    openDuration: 340,
    closeDuration: 180,
    dismissOnOutsideClick: false,
    dismissOnEscape: true,
  });

  if (!mounted) return null;

  return <QueueDrawerPanel panelRef={panelRef} onClose={close} />;
});
