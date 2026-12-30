import { memo, useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Pause, Play, X } from 'lucide-react';
import type { QueueState, Track } from '../../types/music';
import { Cover, PlatformDot } from '../../components/Cover';
import { artistNames } from '../../utils/format';

interface Props {
  queue: QueueState;
  isPlaying: boolean;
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

const MobileQueueRow = memo(function MobileQueueRow({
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
  onStartDrag,
  onMoveDrag,
  onEndDrag,
}: {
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
  onStartDrag: (e: ReactPointerEvent<HTMLButtonElement>, index: number) => void;
  onMoveDrag: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  onEndDrag: (e: ReactPointerEvent<HTMLButtonElement>) => void;
}) {
  return (
    <li
      className={`m-q-row${current ? ' current' : ''}${isDragged ? ' dragged' : ''}${isTarget ? ' drop-target' : ''}${shiftUp ? ' shift-up' : ''}${shiftDown ? ' shift-down' : ''}`}
    >
      <button type="button" className="m-q-press min0" onClick={() => onPlay(index)}>
        <div className="m-q-cover-wrap">
          <Cover url={track.coverUrl} className="m-q-cover" iconSize={16} />
          {current && (
            <span className="m-q-now-badge" aria-hidden="true">
              {isPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
            </span>
          )}
        </div>
        <span className="m-q-meta min0">
          <span className="m-q-title ellipsis">{track.title}</span>
          <span className="m-q-sub ellipsis">
            <PlatformDot platform={track.platform} size={5} />
            <span className="ellipsis">{artistNames(track)}</span>
          </span>
        </span>
      </button>

      <button
        type="button"
        className="m-q-remove"
        aria-label="从队列移除"
        onClick={() => onRemove(index)}
      >
        <X size={15} />
      </button>

      <button
        type="button"
        className="m-q-handle"
        aria-label="拖拽排序"
        onPointerDown={(e) => onStartDrag(e, index)}
        onPointerMove={onMoveDrag}
        onPointerUp={onEndDrag}
        onPointerCancel={onEndDrag}
      >
        <span className="m-q-bars" aria-hidden="true" />
      </button>
    </li>
  );
});

export const MobileQueueList = memo(function MobileQueueList({
  queue,
  isPlaying,
  onPlay,
  onRemove,
  onReorder,
}: Props) {
  const listRef = useRef<HTMLUListElement>(null);
  const dragRef = useRef<DragSnapshot | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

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
    <ul ref={listRef} className={`m-q-ul${drag ? ' dragging' : ''}`}>
      {queue.items.map((track, i) => {
        const current = i === queue.currentIndex;
        const isDragged = drag?.from === i;
        const isTarget = drag !== null && drag.to === i && drag.from !== i;
        const shiftUp = drag !== null && drag.from < drag.to && i > drag.from && i <= drag.to;
        const shiftDown = drag !== null && drag.from > drag.to && i >= drag.to && i < drag.from;
        return (
          <MobileQueueRow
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
            onStartDrag={startDrag}
            onMoveDrag={moveDrag}
            onEndDrag={endDrag}
          />
        );
      })}
    </ul>
  );
});
