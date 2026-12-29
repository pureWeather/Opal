import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import type { SeekbarStyle } from '../state/store';
import { formatTime } from '../utils/format';

interface Props {
  progressMs: number;
  durationMs: number;
  playing: boolean;
  reducedMotion?: boolean;
  variant?: SeekbarStyle;
  seed?: string;
  onSeek: (ms: number) => void;
  className?: string;
}

const HEIGHT = 22;
const MID = HEIGHT / 2;
const AMP = 2.35;
const WAVELENGTH = 25;
const RAMP = 10;

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function buildBarHeights(seed: string, count: number): number[] {
  let s = hashSeed(seed) || 1;
  const rnd = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const raw: number[] = [];
  for (let i = 0; i < count; i += 1) raw.push(rnd());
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
  return soft.map((v) => 0.22 + ((v - min) / span) * 0.74);
}

export function SquigglySeekbar({
  progressMs,
  durationMs,
  playing,
  reducedMotion = false,
  variant = 'wave',
  seed = 'opal',
  onSeek,
  className = '',
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const playedRef = useRef<SVGPathElement>(null);
  const restRef = useRef<SVGPathElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);
  const [width, setWidth] = useState(0);
  const [dragging, setDragging] = useState(false);

  const progressRef = useRef(progressMs);
  progressRef.current = progressMs;
  const durationRef = useRef(durationMs);
  durationRef.current = durationMs;
  const phaseRef = useRef(0);
  const ampRef = useRef(0);
  const dragRef = useRef<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const apply = () => setWidth(el.clientWidth);
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const draw = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const dur = durationRef.current;
    const drag = dragRef.current;
    const ratio =
      drag !== null ? drag : dur > 0 ? Math.min(1, Math.max(0, progressRef.current / dur)) : 0;
    wrap.style.setProperty('--seek-pct', `${(ratio * 100).toFixed(3)}%`);

    if (variant !== 'wave' || !width) return;
    const played = playedRef.current;
    const rest = restRef.current;
    const dot = dotRef.current;
    if (!played || !rest || !dot) return;

    const xEnd = Math.max(0, Math.min(width, ratio * width));
    rest.setAttribute('d', `M ${xEnd.toFixed(1)} ${MID} L ${width} ${MID}`);
    dot.setAttribute('cx', xEnd.toFixed(1));

    const a = AMP * ampRef.current;
    if (a < 0.05 || xEnd < 4) {
      played.setAttribute('d', `M 0 ${MID} L ${xEnd.toFixed(1)} ${MID}`);
      return;
    }
    const phase = phaseRef.current;
    const points: string[] = [`M 0 ${MID}`];
    for (let x = 2; x <= xEnd; x += 2) {
      const env = Math.max(0, Math.min(1, x / RAMP, (xEnd - x) / RAMP + 0.15));
      const y = MID + Math.sin((x / WAVELENGTH) * Math.PI * 2 + phase) * a * env;
      points.push(`L ${x.toFixed(0)} ${y.toFixed(2)}`);
    }
    points.push(`L ${xEnd.toFixed(1)} ${MID}`);
    played.setAttribute('d', points.join(' '));
  }, [variant, width]);

  // 播放时柔和推进相位，暂停时弹性阻尼收敛为直线（仅波浪样式运行动画帧）
  useEffect(() => {
    if (variant !== 'wave') return;
    const running = playing && !reducedMotion;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const target = running ? 1 : 0;
      const diff = target - ampRef.current;
      ampRef.current += diff * Math.min(1, dt * 8.5);
      if (Math.abs(target - ampRef.current) < 0.01) ampRef.current = target;
      if (running) phaseRef.current += dt * 3.0;
      draw();
      if (target === 0 && ampRef.current === 0) return;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [variant, playing, reducedMotion, draw]);

  useEffect(() => {
    draw();
  }, [draw, progressMs, durationMs]);

  const barCount = variant === 'bars' && width > 0
    ? Math.max(26, Math.min(72, Math.floor(width / 5.5)))
    : 0;
  const barHeights = useMemo(
    () => (barCount > 0 ? buildBarHeights(seed, barCount) : []),
    [seed, barCount],
  );

  const ratioAt = (clientX: number) => {
    const el = wrapRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (durationRef.current <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = ratioAt(e.clientX);
    setDragging(true);
    draw();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current === null) return;
    dragRef.current = ratioAt(e.clientX);
    draw();
  };

  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = dragRef.current;
    if (r === null) return;
    dragRef.current = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const dur = durationRef.current;
    if (dur > 0) onSeek(Math.round(r * dur));
    draw();
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const dur = durationRef.current;
    if (dur <= 0) return;
    const step = e.shiftKey ? 2000 : 5000;
    const cur = progressRef.current;
    if (e.key === 'ArrowRight') onSeek(Math.min(dur, cur + step));
    else if (e.key === 'ArrowLeft') onSeek(Math.max(0, cur - step));
    else if (e.key === 'Home') onSeek(0);
    else if (e.key === 'End') onSeek(Math.max(0, dur - 1000));
    else return;
    e.preventDefault();
  };

  const bars = useMemo<ReactNode>(() => {
    if (barCount <= 0) return null;
    const pitch = width / barCount;
    const barWidth = Math.max(1.2, pitch * 0.56);
    const rx = Math.min(barWidth / 2, 2);
    const nodes: ReactNode[] = [];
    for (let i = 0; i < barCount; i += 1) {
      const h = 16 * barHeights[i];
      nodes.push(
        <rect
          key={i}
          x={(i * pitch + (pitch - barWidth) / 2).toFixed(2)}
          y={(MID - h / 2).toFixed(2)}
          width={barWidth.toFixed(2)}
          height={h.toFixed(2)}
          rx={rx.toFixed(2)}
        />,
      );
    }
    return nodes;
  }, [barCount, barHeights, width]);

  const viewBox = `0 0 ${Math.max(1, width)} ${HEIGHT}`;

  return (
    <div
      ref={wrapRef}
      className={`seekbar seekbar-${variant}${dragging ? ' dragging' : ''} ${className}`}
      role="slider"
      tabIndex={0}
      aria-label="播放进度"
      aria-valuemin={0}
      aria-valuemax={durationMs}
      aria-valuenow={progressMs}
      aria-valuetext={`${formatTime(progressMs)} / ${formatTime(durationMs)}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onKeyDown={onKeyDown}
    >
      {variant === 'capsule' && (
        <div className="seek-capsule-track">
          <div className="seek-capsule-fill" />
        </div>
      )}

      {variant === 'line' && (
        <>
          <div className="seek-line-track">
            <div className="seek-line-fill" />
          </div>
          <span className="seek-line-dot" />
        </>
      )}

      {variant === 'bars' && (
        <div className="seek-bars">
          <svg
            className="seek-bars-layer seek-bars-rest"
            width="100%"
            height={HEIGHT}
            viewBox={viewBox}
            aria-hidden="true"
          >
            {bars}
          </svg>
          <svg
            className="seek-bars-layer seek-bars-played"
            width="100%"
            height={HEIGHT}
            viewBox={viewBox}
            aria-hidden="true"
          >
            {bars}
          </svg>
        </div>
      )}

      {variant === 'wave' && (
        <svg width="100%" height={HEIGHT} viewBox={viewBox} aria-hidden="true">
          <path ref={restRef} className="seek-rest" />
          <path ref={playedRef} className="seek-played" />
          <circle ref={dotRef} className="seek-dot" cx="0" cy={MID} r="3.6" />
        </svg>
      )}
    </div>
  );
}
