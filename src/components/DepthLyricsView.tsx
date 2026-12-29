import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { Play } from 'lucide-react';
import type { LyricDocument, LyricLine } from '../types/music';
import { formatTime } from '../utils/format';
import { LyricsSkeleton } from './Skeletons';

interface Props {
  lyric: LyricDocument | null;
  loading: boolean;
  currentTimeMs: number;
  showTranslation: boolean;
  reducedMotion: boolean;
  onSeek: (ms: number) => void;
  tapToToggle?: boolean;
  onTapStage?: () => void;
}

interface LineMetrics {
  clientHeight: number;
  tops: number[];
  heights: number[];
  mids: number[];
}

function findCurrentLine(lines: LyricLine[], timeMs: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (lines[mid].startMs <= timeMs) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

function findClosestIndex(mids: number[], anchor: number): number {
  const n = mids.length;
  if (n === 0) return -1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (mids[mid] < anchor) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(mids[lo - 1] - anchor) <= Math.abs(mids[lo] - anchor)) {
    return lo - 1;
  }
  return lo;
}

function renderWords(line: LyricLine, timeMs: number) {
  return line.words.map((w, idx) => {
    const sung = timeMs >= w.startMs;
    const activeWord = timeMs >= w.startMs && timeMs < w.startMs + Math.max(120, w.durationMs);
    return (
      <span
        key={`${idx}-${w.startMs}`}
        className={`lyric-word${sung ? ' sung' : ''}${activeWord ? ' now' : ''}`}
      >
        {w.text}
      </span>
    );
  });
}

interface LyricLineRowProps {
  line: LyricLine;
  index: number;
  active: boolean;
  opacity: number;
  delayMs: number;
  showTranslation: boolean;
  wordTimeMs: number | null;
  onSeekLine?: (ms: number) => void;
  registerRef: (index: number, el: HTMLDivElement | null) => void;
}

const LyricLineRow = memo(function LyricLineRow({
  line,
  index,
  active,
  opacity,
  delayMs,
  showTranslation,
  wordTimeMs,
  onSeekLine,
  registerRef,
}: LyricLineRowProps) {
  const refCallback = useCallback(
    (el: HTMLDivElement | null) => {
      registerRef(index, el);
    },
    [registerRef, index],
  );

  const style = useMemo<CSSProperties>(
    () => ({ opacity, transitionDelay: `${delayMs}ms` }),
    [opacity, delayMs],
  );

  return (
    <div
      ref={refCallback}
      className={`lyric-line${active ? ' active' : ''}`}
      style={style}
      onClick={onSeekLine ? () => onSeekLine(line.startMs) : undefined}
    >
      <span className="lyric-text">
        {wordTimeMs !== null ? renderWords(line, wordTimeMs) : line.text || '···'}
      </span>
      {showTranslation && line.translation && <span className="lyric-trans">{line.translation}</span>}
    </div>
  );
});

export function DepthLyricsView({
  lyric,
  loading,
  currentTimeMs,
  showTranslation,
  reducedMotion,
  onSeek,
  tapToToggle = false,
  onTapStage,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const metricsRef = useRef<LineMetrics>({ clientHeight: 0, tops: [], heights: [], mids: [] });
  const suppressRef = useRef(0);
  const programmaticRef = useRef(0);
  const scrubTimerRef = useRef<number | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const lastUserScrollRef = useRef(0);
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const [scrubShown, setScrubShown] = useState(false);
  const scrubIndexRef = useRef<number | null>(null);
  scrubIndexRef.current = scrubIndex;
  const scrubShownRef = useRef(false);
  scrubShownRef.current = scrubShown;

  const lines = lyric?.lines ?? [];
  const credits = lyric?.credits ?? [];
  const hasWordTiming = Boolean(lyric?.hasWordTiming);

  const registerRef = useCallback((index: number, el: HTMLDivElement | null) => {
    lineRefs.current[index] = el;
  }, []);

  const measureLines = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const count = lines.length;
    lineRefs.current.length = count;
    const tops = new Array<number>(count);
    const heights = new Array<number>(count);
    const mids = new Array<number>(count);
    let lastMid = 0;
    for (let i = 0; i < count; i += 1) {
      const el = lineRefs.current[i];
      if (el) {
        const top = el.offsetTop;
        const height = el.offsetHeight;
        tops[i] = top;
        heights[i] = height;
        lastMid = top + height / 2;
        mids[i] = lastMid;
      } else {
        tops[i] = lastMid;
        heights[i] = 0;
        mids[i] = lastMid;
      }
    }
    metricsRef.current = {
      clientHeight: container.clientHeight,
      tops,
      heights,
      mids,
    };
  }, [lines]);

  useLayoutEffect(() => {
    if (loading || !lines.length) return;
    measureLines();
    const container = containerRef.current;
    const inner = innerRef.current;
    if (!container) return;
    const ro = new ResizeObserver(measureLines);
    ro.observe(container);
    if (inner) ro.observe(inner);
    return () => ro.disconnect();
  }, [loading, lines, showTranslation, measureLines]);

  const current = useMemo(() => findCurrentLine(lines, currentTimeMs), [lines, currentTimeMs]);

  // 自动把当前行保持在 38% 黄金区；手动滚动后暂缓 3 秒
  useEffect(() => {
    if (current < 0) return;
    if (performance.now() < suppressRef.current) return;
    const container = containerRef.current;
    if (!container) return;
    const { tops, heights, clientHeight } = metricsRef.current;
    let lineTop = tops[current];
    let lineHeight = heights[current];
    let viewH = clientHeight;
    if (lineTop === undefined || viewH <= 0) {
      const el = lineRefs.current[current];
      if (!el) return;
      lineTop = el.offsetTop;
      lineHeight = el.offsetHeight;
      viewH = container.clientHeight;
    }
    const top = lineTop - viewH * 0.38 + lineHeight / 2;
    programmaticRef.current = performance.now() + 560;
    container.scrollTo({ top: Math.max(0, top), behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [current, reducedMotion]);

  useEffect(() => {
    scrubIndexRef.current = null;
    scrubShownRef.current = false;
    setScrubIndex(null);
    setScrubShown(false);
  }, [lyric]);

  useEffect(
    () => () => {
      if (scrubTimerRef.current !== null) window.clearTimeout(scrubTimerRef.current);
      if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
    },
    [],
  );

  const onScroll = useCallback(() => {
    const now = performance.now();
    if (now < programmaticRef.current) return;
    lastUserScrollRef.current = now;
    suppressRef.current = now + 3000;
    if (!tapToToggle) return;
    if (scrollRafRef.current !== null) return;

    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const container = containerRef.current;
      if (!container) return;
      const { mids, clientHeight } = metricsRef.current;
      if (!mids.length) return;
      const anchor = container.scrollTop + clientHeight * 0.42;
      const best = findClosestIndex(mids, anchor);
      if (best >= 0 && best !== scrubIndexRef.current) {
        scrubIndexRef.current = best;
        setScrubIndex(best);
      }
      if (!scrubShownRef.current) {
        scrubShownRef.current = true;
        setScrubShown(true);
      }
      if (scrubTimerRef.current !== null) window.clearTimeout(scrubTimerRef.current);
      scrubTimerRef.current = window.setTimeout(() => {
        scrubShownRef.current = false;
        setScrubShown(false);
      }, 2600);
    });
  }, [tapToToggle]);

  const handleStageClick = (e: ReactMouseEvent<HTMLElement>) => {
    if (!tapToToggle) return;
    if ((e.target as HTMLElement).closest('.lyrics-seek-bar')) return;
    if (performance.now() - lastUserScrollRef.current < 180) return;
    onTapStage?.();
  };

  const scrubLine = scrubIndex !== null ? (lines[scrubIndex] ?? null) : null;
  const onSeekLine = tapToToggle ? undefined : onSeek;

  if (loading) {
    return (
      <div className="lyrics-tap-box" style={{ height: '100%' }} onClick={tapToToggle ? handleStageClick : undefined}>
        <LyricsSkeleton />
      </div>
    );
  }
  if (!lines.length && !credits.length) {
    return (
      <div className="lyrics-empty" onClick={tapToToggle ? handleStageClick : undefined}>
        暂无歌词
      </div>
    );
  }

  return (
    <>
      <div
        ref={containerRef}
        className="lyrics-scroll"
        onScroll={onScroll}
        onClick={tapToToggle ? handleStageClick : undefined}
      >
        <div ref={innerRef} className="lyrics-inner">
          {credits.length > 0 && (
            <div className="lyric-credits">
              {credits.map((item, idx) => (
                <span key={idx} className="lyric-credit-item">
                  {item}
                </span>
              ))}
            </div>
          )}
          {lines.map((line, i) => {
            const active = i === current;
            const dist = current < 0 ? i : Math.abs(i - current);
            const opacity = active
              ? 1
              : dist === 1
                ? 0.56
                : dist === 2
                  ? 0.44
                  : Math.max(0.28, 0.44 - dist * 0.032);
            const delayMs = reducedMotion ? 0 : Math.min(dist * 20, 120);
            const wordTimeMs =
              active && hasWordTiming && line.words.length > 0 ? currentTimeMs : null;

            return (
              <LyricLineRow
                key={`${i}-${line.startMs}`}
                line={line}
                index={i}
                active={active}
                opacity={opacity}
                delayMs={delayMs}
                showTranslation={showTranslation}
                wordTimeMs={wordTimeMs}
                onSeekLine={onSeekLine}
                registerRef={registerRef}
              />
            );
          })}
        </div>
      </div>

      {tapToToggle && scrubLine && (
        <div className={`lyrics-seek-bar${scrubShown ? ' show' : ''}`}>
          <span className="lyrics-seek-time tnum">{formatTime(scrubLine.startMs)}</span>
          <span className="lyrics-seek-line" aria-hidden="true" />
          <button
            type="button"
            className="lyrics-seek-btn"
            aria-label="从此处播放"
            onClick={(e) => {
              e.stopPropagation();
              onSeek(scrubLine.startMs);
              scrubShownRef.current = false;
              scrubIndexRef.current = null;
              setScrubShown(false);
              setScrubIndex(null);
              suppressRef.current = 0;
            }}
          >
            <Play size={12} fill="currentColor" />
          </button>
        </div>
      )}
    </>
  );
}
