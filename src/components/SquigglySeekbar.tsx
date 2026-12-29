import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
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
const WAVE_PAD = 5;
const DOT_BASE_R = 3.6;
const DOT_HOVER_SCALE = 1.42;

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

export const SquigglySeekbar = memo(function SquigglySeekbar({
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
  const waveCanvasRef = useRef<HTMLCanvasElement>(null);
  const waveCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const waveColorsRef = useRef({ played: '#111827', rest: 'rgba(15, 23, 42, 0.14)' });
  const barsClipRef = useRef<SVGRectElement>(null);
  const rawUid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const barsId = `seek-bars-${rawUid}`;
  const clipId = `seek-clip-${rawUid}`;

  const [width, setWidth] = useState(0);
  const [dragging, setDragging] = useState(false);

  const progressRef = useRef(progressMs);
  progressRef.current = progressMs;
  const durationRef = useRef(durationMs);
  durationRef.current = durationMs;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const variantRef = useRef(variant);
  variantRef.current = variant;

  const phaseRef = useRef(0);
  const ampRef = useRef(0);
  const dotScaleRef = useRef(1);
  const hoveredRef = useRef(false);
  const dragRef = useRef<number | null>(null);
  const dragRectRef = useRef<DOMRect | null>(null);
  const waveRafRef = useRef(0);
  const waveLastRef = useRef(0);

  const syncWaveColors = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const style = getComputedStyle(wrap);
    const played = style.getPropertyValue('--seek-played').trim() || '#111827';
    const rest = style.getPropertyValue('--seek-rest').trim() || 'rgba(15, 23, 42, 0.14)';
    waveColorsRef.current = { played, rest };
  }, []);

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

    wrap.style.setProperty('--seek-ratio', ratio.toFixed(4));
    wrap.style.setProperty('--seek-pct', `${(ratio * 100).toFixed(3)}%`);

    if (variant === 'bars') {
      const clipRect = barsClipRef.current;
      if (clipRect && width > 0) {
        clipRect.setAttribute('width', (ratio * width).toFixed(2));
      }
      return;
    }

    if (variant !== 'wave' || !width) return;
    const ctx = waveCtxRef.current;
    if (!ctx) return;

    const { played, rest } = waveColorsRef.current;
    const xMin = Math.min(WAVE_PAD, width * 0.25);
    const xMax = Math.max(xMin, width - xMin);
    const spanTotal = xMax - xMin;
    const xEnd = xMin + ratio * spanTotal;
    const spanPlayed = xEnd - xMin;

    ctx.clearRect(0, 0, width, HEIGHT);

    if (xEnd < xMax) {
      ctx.beginPath();
      ctx.moveTo(xEnd, MID);
      ctx.lineTo(xMax, MID);
      ctx.strokeStyle = rest;
      ctx.lineWidth = 1.75;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    const a = AMP * ampRef.current;
    ctx.beginPath();
    ctx.moveTo(xMin, MID);
    if (a < 0.05 || spanPlayed < 4) {
      ctx.lineTo(xEnd, MID);
    } else {
      const phase = phaseRef.current;
      for (let x = 2; x <= spanPlayed; x += 2) {
        const env = Math.max(0, Math.min(1, x / RAMP, (spanPlayed - x) / RAMP + 0.15));
        const y = MID + Math.sin((x / WAVELENGTH) * Math.PI * 2 + phase) * a * env;
        ctx.lineTo(xMin + x, y);
      }
      ctx.lineTo(xEnd, MID);
    }
    ctx.strokeStyle = played;
    ctx.lineWidth = 1.85;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    const dotR = DOT_BASE_R * dotScaleRef.current;
    ctx.fillStyle = played;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.arc(xEnd, MID, dotR + 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(xEnd, MID, dotR, 0, Math.PI * 2);
    ctx.fill();
  }, [variant, width]);

  useLayoutEffect(() => {
    if (variant !== 'wave') {
      waveCtxRef.current = null;
      return;
    }
    const canvas = waveCanvasRef.current;
    if (!canvas || width <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.max(1, Math.round(width * dpr));
    const ph = Math.round(HEIGHT * dpr);
    if (canvas.width !== pw) canvas.width = pw;
    if (canvas.height !== ph) canvas.height = ph;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    waveCtxRef.current = ctx;
    syncWaveColors();
    draw();
  }, [variant, width, className, syncWaveColors, draw]);

  const stopWaveLoop = useCallback(() => {
    if (!waveRafRef.current) return;
    cancelAnimationFrame(waveRafRef.current);
    waveRafRef.current = 0;
  }, []);

  const ensureWaveLoop = useCallback(() => {
    if (variantRef.current !== 'wave' || document.hidden) return;
    const running = playingRef.current && !reducedMotionRef.current;
    const targetDot = hoveredRef.current || dragRef.current !== null ? DOT_HOVER_SCALE : 1;

    if (reducedMotionRef.current) {
      stopWaveLoop();
      ampRef.current = 0;
      dotScaleRef.current = targetDot;
      draw();
      return;
    }

    if (waveRafRef.current) return;
    waveLastRef.current = performance.now();

    const tick = (now: number) => {
      waveRafRef.current = 0;
      if (variantRef.current !== 'wave' || document.hidden) return;
      const dt = Math.min(0.05, Math.max(0, (now - waveLastRef.current) / 1000));
      waveLastRef.current = now;

      const isRunning = playingRef.current && !reducedMotionRef.current;
      const ampTarget = isRunning ? 1 : 0;
      ampRef.current += (ampTarget - ampRef.current) * Math.min(1, dt * 8.5);
      if (Math.abs(ampTarget - ampRef.current) < 0.01) ampRef.current = ampTarget;

      const dotTarget = hoveredRef.current || dragRef.current !== null ? DOT_HOVER_SCALE : 1;
      dotScaleRef.current += (dotTarget - dotScaleRef.current) * Math.min(1, dt * 16);
      if (Math.abs(dotTarget - dotScaleRef.current) < 0.005) dotScaleRef.current = dotTarget;

      if (isRunning) phaseRef.current += dt * 3.0;
      draw();

      const settled =
        !isRunning &&
        ampRef.current === 0 &&
        dotScaleRef.current === dotTarget;
      if (!settled) {
        waveRafRef.current = requestAnimationFrame(tick);
      }
    };

    if (!running && ampRef.current === 0 && dotScaleRef.current === targetDot) {
      draw();
      return;
    }
    waveRafRef.current = requestAnimationFrame(tick);
  }, [draw, stopWaveLoop]);

  // 播放时柔和推进相位，暂停时弹性阻尼收敛为直线；页面后台时彻底停帧
  useEffect(() => {
    if (variant !== 'wave') {
      stopWaveLoop();
      return;
    }
    ensureWaveLoop();
    const onVisibilityChange = () => {
      if (document.hidden) stopWaveLoop();
      else ensureWaveLoop();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      stopWaveLoop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [variant, playing, reducedMotion, ensureWaveLoop, stopWaveLoop]);

  useLayoutEffect(() => {
    if (variant === 'wave' && waveRafRef.current) return;
    draw();
  }, [variant, draw, progressMs, durationMs]);

  const barCount =
    variant === 'bars' && width > 0 ? Math.max(26, Math.min(72, Math.floor(width / 5.5))) : 0;
  const barHeights = useMemo(
    () => (barCount > 0 ? buildBarHeights(seed, barCount) : []),
    [seed, barCount],
  );

  const ratioAt = (clientX: number) => {
    const el = wrapRef.current;
    if (!el) return 0;
    const rect = dragRectRef.current ?? el.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  };

  const onPointerEnter = () => {
    hoveredRef.current = true;
    if (variantRef.current === 'wave') ensureWaveLoop();
  };

  const onPointerLeave = () => {
    hoveredRef.current = false;
    if (variantRef.current === 'wave') ensureWaveLoop();
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (durationRef.current <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRectRef.current = wrapRef.current?.getBoundingClientRect() ?? null;
    dragRef.current = ratioAt(e.clientX);
    setDragging(true);
    draw();
    if (variantRef.current === 'wave') ensureWaveLoop();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current === null) return;
    dragRef.current = ratioAt(e.clientX);
    draw();
  };

  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = dragRef.current;
    dragRef.current = null;
    dragRectRef.current = null;
    setDragging(false);
    if (r === null) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const dur = durationRef.current;
    if (dur > 0) onSeek(Math.round(r * dur));
    draw();
    if (variantRef.current === 'wave') ensureWaveLoop();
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
  const ariaSecMs = Math.floor(progressMs / 1000) * 1000;
  const ariaDurMs = Math.floor(durationMs / 1000) * 1000;

  return (
    <div
      ref={wrapRef}
      className={`seekbar seekbar-${variant}${dragging ? ' dragging' : ''} ${className}`}
      role="slider"
      tabIndex={0}
      aria-label="播放进度"
      aria-valuemin={0}
      aria-valuemax={ariaDurMs}
      aria-valuenow={ariaSecMs}
      aria-valuetext={`${formatTime(ariaSecMs)} / ${formatTime(ariaDurMs)}`}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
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
          <span className="seek-line-dot-track" aria-hidden="true">
            <span className="seek-line-dot" />
          </span>
        </>
      )}

      {variant === 'bars' && (
        <div className="seek-bars">
          <svg
            className="seek-bars-layer"
            width="100%"
            height={HEIGHT}
            viewBox={viewBox}
            aria-hidden="true"
          >
            <defs>
              <g id={barsId}>{bars}</g>
              <clipPath id={clipId}>
                <rect ref={barsClipRef} x="0" y="0" width="0" height={HEIGHT} />
              </clipPath>
            </defs>
            <use href={`#${barsId}`} fill="var(--seek-rest)" />
            <use href={`#${barsId}`} fill="var(--seek-played)" clipPath={`url(#${clipId})`} />
          </svg>
        </div>
      )}

      {variant === 'wave' && (
        <canvas
          ref={waveCanvasRef}
          className="seek-wave-canvas"
          style={{ display: 'block', width: '100%', height: HEIGHT }}
          aria-hidden="true"
        />
      )}
    </div>
  );
});
