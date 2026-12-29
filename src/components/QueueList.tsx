import { memo, useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Pause, Play, X } from 'lucide-react';
import type { QueueState, Track } from '../types/music';
import { useUIActions } from '../state/store';
import { Cover, PlatformDot } from './Cover';
import { artistNames, formatTime } from '../utils/format';

interface Props {
  queue: QueueState;
  isPlaying: boolean;
  tone?: 'light' | 'dark';
  onPlay: (index: number) => void;
  onRemove: (index: number) => void;
  onReorder: (from: number, to: number) => void;
}

interface DragSnapshot {
  from: number;
  to: number;
  rects: { top: number; bottom: number }[];
  scrollEl: HTMLElement | null;
  startScrollTop: number;
}

interface QueueRowProps {
  track: Track;
  index: number;
  current: boolean;
  isPlaying: boolean;
  isDragged: boolean;
  isTarget: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
  onPlay: (index: number) => void;
  onRemove: (index: number) => void;
  onOpenMenu: (track: Track, x: number, y: number, index: number) => void;
  onStartDrag: (e: ReactPointerEvent<HTMLButtonElement>, index: number) => void;
  onMoveDrag: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  onEndDrag: (e: ReactPointerEvent<HTMLButtonElement>) => void;
}

const QueueRow = memo(function QueueRow({
  track,
  index,
  current,
  isPlaying,
  isDragged,
  isTarget,
  shiftUp,
  shiftDown,
  onPlay,
  onRemove,
  onOpenMenu,
  onStartDrag,
  onMoveDrag,
  onEndDrag,
}: QueueRowProps) {
  return (
    <li
      className={`queue-row${current ? ' current' : ''}${isDragged ? ' dragged' : ''}${isTarget ? ' drop-target' : ''}${shiftUp ? ' shift-up' : ''}${shiftDown ? ' shift-down' : ''}`}
      onContextMenu={(e) => {
        e.preventDefault();
        onOpenMenu(track, e.clientX, e.clientY, index);
      }}
    >
      <button type="button" className="queue-press" onClick={() => onPlay(index)}>
        <Cover url={track.coverUrl} className="queue-cover" iconSize={16} />
        <span className="track-text min0">
          <span className="track-title ellipsis">
            {current && (isPlaying ? <Pause size={11} /> : <Play size={11} />)}
            {track.title}
          </span>
          <span className="track-sub ellipsis">
            <PlatformDot platform={track.platform} size={5} />
            <span className="ellipsis">{artistNames(track)}</span>
          </span>
        </span>
      </button>
      <span className="queue-dur tnum">{formatTime(track.durationMs)}</span>
      <button
        type="button"
        className="icon-btn sm queue-remove"
        aria-label="从队列移除"
        onClick={() => onRemove(index)}
      >
        <X size={14} />
      </button>
      <button
        type="button"
        className="queue-handle"
        aria-label="拖拽排序"
        onPointerDown={(e) => onStartDrag(e, index)}
        onPointerMove={onMoveDrag}
        onPointerUp={onEndDrag}
        onPointerCancel={onEndDrag}
      >
        <span className="handle-dots" aria-hidden="true" />
      </button>
    </li>
  );
});

export const QueueList = memo(function QueueList({
  queue,
  isPlaying,
  tone = 'light',
  onPlay,
  onRemove,
  onReorder,
}: Props) {
  const { openTrackMenu } = useUIActions();
  const listRef = useRef<HTMLUListElement>(null);
  const dragRef = useRef<DragSnapshot | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);

  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const handleOpenMenu = useCallback(
    (track: Track, x: number, y: number, index: number) => {
      openTrackMenu(track, x, y, () => onPlay(index));
    },
    [openTrackMenu, onPlay],
  );

  const startDrag = useCallback((e: ReactPointerEvent<HTMLButtonElement>, index: number) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const listEl = listRef.current;
    const scrollEl = listEl?.closest<HTMLElement>('.scroll') ?? null;
    const rects: { top: number; bottom: number }[] = [];
    const rows = listEl?.children;
    if (rows) {
      for (let i = 0; i < rows.length; i += 1) {
        const r = rows[i].getBoundingClientRect();
        rects.push({ top: r.top, bottom: r.bottom });
      }
    }
    dragRef.current = {
      from: index,
      to: index,
      rects,
      scrollEl,
      startScrollTop: scrollEl?.scrollTop ?? 0,
    };
    setDrag({ from: index, to: index });
  }, []);

  const moveDrag = useCallback((e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d || !d.rects.length) return;
    const scrollDelta = d.scrollEl ? d.scrollEl.scrollTop - d.startScrollTop : 0;
    const y = e.clientY + scrollDelta;
    for (let i = 0; i < d.rects.length; i += 1) {
      const rect = d.rects[i];
      if (y >= rect.top && y <= rect.bottom) {
        if (d.to !== i) {
          d.to = i;
          setDrag({ from: d.from, to: i });
        }
        break;
      }
    }
  }, []);

  const endDrag = useCallback((e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!d) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (d.from !== d.to) onReorderRef.current(d.from, d.to);
  }, []);

  return (
    <ul
      ref={listRef}
      className={`queue-list${tone === 'dark' ? ' dark' : ''}${drag ? ' dragging' : ''}`}
    >
      {queue.items.map((track, i) => {
        const current = i === queue.currentIndex;
        const isDragged = drag?.from === i;
        const isTarget = drag !== null && drag.to === i && drag.from !== i;
        const shiftUp = drag !== null && drag.from < drag.to && i > drag.from && i <= drag.to;
        const shiftDown = drag !== null && drag.from > drag.to && i >= drag.to && i < drag.from;
        return (
          <QueueRow
            key={`${track.id}-${i}`}
            track={track}
            index={i}
            current={current}
            isPlaying={current && isPlaying}
            isDragged={isDragged}
            isTarget={isTarget}
            shiftUp={shiftUp}
            shiftDown={shiftDown}
            onPlay={onPlay}
            onRemove={onRemove}
            onOpenMenu={handleOpenMenu}
            onStartDrag={startDrag}
            onMoveDrag={moveDrag}
            onEndDrag={endDrag}
          />
        );
      })}
    </ul>
  );
});
