import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface Props {
  title: string;
  itemCount: number;
  resetKey?: string;
  reducedMotion?: boolean;
  children: ReactNode;
}

const TRACK_W = 36;

export function HorizontalShelf({ title, itemCount, resetKey, reducedMotion = false, children }: Props) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const thumbMetricsRef = useRef({ thumbW: TRACK_W, offsetX: 0 });
  const scrollRafRef = useRef<number | null>(null);
  const cleanupDragRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef(false);

  const [dragging, setDragging] = useState(false);
  const [nav, setNav] = useState({
    canPrev: false,
    canNext: false,
    showTrack: false,
  });

  const applyThumbStyle = useCallback(() => {
    const thumb = thumbRef.current;
    if (!thumb) return;
    const { thumbW, offsetX } = thumbMetricsRef.current;
    thumb.style.width = `${thumbW}px`;
    thumb.style.transform = `translate3d(${offsetX}px, 0, 0)`;
  }, []);

  const sync = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const canPrev = el.scrollLeft > 4;
    const canNext = el.scrollLeft < maxScroll - 4;
    const ratio = maxScroll > 4 ? Math.min(1, Math.max(0, el.scrollLeft / maxScroll)) : 0;
    const thumbRatio = el.scrollWidth > 0 ? Math.min(1, Math.max(0.26, el.clientWidth / el.scrollWidth)) : 1;
    const thumbW = Math.round(TRACK_W * thumbRatio);
    const offsetX = Number((ratio * (TRACK_W - thumbW)).toFixed(1));
    const showTrack = thumbW < TRACK_W - 1;

    thumbMetricsRef.current.thumbW = thumbW;
    thumbMetricsRef.current.offsetX = offsetX;
    applyThumbStyle();

    setNav((prev) =>
      prev.canPrev === canPrev && prev.canNext === canNext && prev.showTrack === showTrack
        ? prev
        : { canPrev, canNext, showTrack },
    );
  }, [applyThumbStyle]);

  const scheduleSync = useCallback(() => {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      sync();
    });
  }, [sync]);

  useLayoutEffect(() => {
    if (nav.showTrack) applyThumbStyle();
  }, [nav.showTrack, applyThumbStyle]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollLeft = 0;
    sync();
    const ro = new ResizeObserver(scheduleSync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [resetKey, sync, scheduleSync]);

  useEffect(() => {
    sync();
  }, [itemCount, sync]);

  useEffect(
    () => () => {
      cleanupDragRef.current?.();
      if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
    },
    [],
  );

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = scrollerRef.current;
    if (!el) return;
    cleanupDragRef.current?.();
    const startX = e.clientX;
    const startScroll = el.scrollLeft;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (!moved && Math.abs(dx) > 6) {
        moved = true;
        setDragging(true);
      }
      if (moved) el.scrollLeft = startScroll - dx;
    };

    const stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      cleanupDragRef.current = null;
      if (moved) {
        setDragging(false);
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 60);
      }
    };

    cleanupDragRef.current = stop;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  const onClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!suppressClickRef.current) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const stepBy = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const delta = Math.max(220, Math.round(el.clientWidth * 0.78)) * dir;
    el.scrollBy({ left: delta, behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  const fade =
    nav.canPrev && nav.canNext
      ? 'both'
      : nav.canNext
        ? 'right'
        : nav.canPrev
          ? 'left'
          : 'none';

  return (
    <section className="section shelf">
      <div className="section-head">
        <h2>{title}</h2>
        <div className="shelf-controls">
          {nav.showTrack && (
            <span className="shelf-track" aria-hidden="true">
              <span ref={thumbRef} className="shelf-thumb" />
            </span>
          )}
          <div className="pager">
            <button
              type="button"
              className="icon-btn sm"
              aria-label="向左浏览"
              disabled={!nav.canPrev}
              onClick={() => stepBy(-1)}
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              aria-label="向右浏览"
              disabled={!nav.canNext}
              onClick={() => stepBy(1)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className={`pl-row scroll-x${dragging ? ' is-dragging' : ''}`}
        data-fade={fade}
        onScroll={scheduleSync}
        onPointerDown={onPointerDown}
        onClickCapture={onClickCapture}
      >
        {children}
      </div>
    </section>
  );
}
