import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { usePalette } from '../hooks/usePalette';
import { fallbackPalette, loadCorsCover, withAlpha } from '../utils/color';

interface Props {
  coverUrl: string | null | undefined;
  seed: string;
  reducedMotion: boolean;
  playing?: boolean;
  paused?: boolean;
}

const SIZE = 128;
const WORK_SIZE = 96;
const FALLBACK_BLUR_SIZE = 20;
const BLEED = 14;
const BLUR_FILTER = 'blur(9px) saturate(155%) brightness(1.06)';
const FRAME_INTERVAL = 1 / 30;

const IMAGE_LAYERS = [
  { scale: 1.55, speed: 0.055, ox: 0.14, oy: 0.12, alpha: 0.86, dir: 1 },
  { scale: 1.85, speed: -0.042, ox: -0.18, oy: 0.15, alpha: 0.5, dir: -1 },
  { scale: 1.4, speed: 0.032, ox: 0.1, oy: -0.16, alpha: 0.42, dir: 1 },
] as const;

interface PreparedPalette {
  washes: readonly [readonly [string, string], readonly [string, string]];
  fallback: readonly (readonly [string, string, string])[];
}

function supportsCanvasFilter(ctx: CanvasRenderingContext2D): boolean {
  return typeof (ctx as { filter?: unknown }).filter === 'string';
}

/** 极暗封面提亮为低饱和暮色，避免全黑封面让背景塌陷成死黑 */
function liftDarkHex(hex: string, fallbackHex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return fallbackHex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return fallbackHex;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (lum >= 62) return hex;
  if (Math.max(r, g, b) - Math.min(r, g, b) < 12) return fallbackHex;
  const boost = 68 / Math.max(lum, 18);
  const clamp = (n: number) => Math.min(180, Math.round(n * boost + 14));
  return `#${[clamp(r), clamp(g), clamp(b)].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

export const FluidCoverCanvas = memo(function FluidCoverCanvas({
  coverUrl,
  seed,
  reducedMotion,
  playing = true,
  paused = false,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const blurCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const blurCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const timeRef = useRef(0);

  const fallback = useMemo(() => fallbackPalette(seed), [seed]);
  const colors = usePalette(coverUrl, fallback);

  const prepared = useMemo<PreparedPalette>(() => {
    const glowA = liftDarkHex(colors[0] ?? '#3b4a66', '#3a4a63');
    const glowB = liftDarkHex(colors[1] ?? '#2a3548', '#2a394e');
    const fb: (readonly [string, string, string])[] = [];
    for (let i = 0; i < 4; i += 1) {
      const col = colors[i % colors.length] ?? '#3b4a66';
      fb.push([withAlpha(col, 0.72), withAlpha(col, 0.24), withAlpha(col, 0)]);
    }
    return {
      washes: [
        [withAlpha(glowA, 0.28), withAlpha(glowA, 0)],
        [withAlpha(glowB, 0.24), withAlpha(glowB, 0)],
      ],
      fallback: fb,
    };
  }, [colors]);

  const preparedRef = useRef(prepared);
  preparedRef.current = prepared;

  const drawFrame = useCallback((t: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = ctxRef.current ?? (ctxRef.current = canvas.getContext('2d', { alpha: false }));
    if (!ctx) return;

    let workCanvas = workCanvasRef.current;
    let workCtx = workCtxRef.current;
    if (!workCanvas || !workCtx) {
      workCanvas = document.createElement('canvas');
      workCanvas.width = WORK_SIZE;
      workCanvas.height = WORK_SIZE;
      workCtx = workCanvas.getContext('2d', { alpha: false });
      if (!workCtx) return;
      workCanvasRef.current = workCanvas;
      workCtxRef.current = workCtx;
    }

    const pal = preparedRef.current;

    workCtx.globalCompositeOperation = 'source-over';
    workCtx.globalAlpha = 1;
    workCtx.fillStyle = '#12151e';
    workCtx.fillRect(0, 0, WORK_SIZE, WORK_SIZE);

    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      for (let i = 0; i < IMAGE_LAYERS.length; i += 1) {
        const l = IMAGE_LAYERS[i];
        workCtx.save();
        const dx = WORK_SIZE * (0.5 + l.ox * Math.sin(t * 0.18 + i * 2.1));
        const dy = WORK_SIZE * (0.5 + l.oy * Math.cos(t * 0.15 + i * 1.7));
        workCtx.translate(dx, dy);
        workCtx.rotate(t * l.speed + i * 1.1 * l.dir);
        workCtx.globalAlpha = l.alpha;
        const dim = WORK_SIZE * l.scale;
        workCtx.drawImage(img, -dim / 2, -dim / 2, dim, dim);
        workCtx.restore();
      }

      workCtx.globalCompositeOperation = 'screen';
      workCtx.globalAlpha = 1;
      const wx0 = WORK_SIZE * (0.28 + 0.18 * Math.sin(t * 0.13));
      const wy0 = WORK_SIZE * (0.3 + 0.15 * Math.cos(t * 0.11));
      const g0 = workCtx.createRadialGradient(wx0, wy0, 0, wx0, wy0, WORK_SIZE * 0.68);
      g0.addColorStop(0, pal.washes[0][0]);
      g0.addColorStop(1, pal.washes[0][1]);
      workCtx.fillStyle = g0;
      workCtx.fillRect(0, 0, WORK_SIZE, WORK_SIZE);

      const wx1 = WORK_SIZE * (0.72 + 0.16 * Math.cos(t * 0.1));
      const wy1 = WORK_SIZE * (0.68 + 0.16 * Math.sin(t * 0.12));
      const g1 = workCtx.createRadialGradient(wx1, wy1, 0, wx1, wy1, WORK_SIZE * 0.68);
      g1.addColorStop(0, pal.washes[1][0]);
      g1.addColorStop(1, pal.washes[1][1]);
      workCtx.fillStyle = g1;
      workCtx.fillRect(0, 0, WORK_SIZE, WORK_SIZE);
      workCtx.globalCompositeOperation = 'source-over';
    } else {
      for (let i = 0; i < 4; i += 1) {
        const phase = i * 1.65 + 0.5;
        const speed = 0.09 + i * 0.015;
        const cx = WORK_SIZE * (0.5 + 0.32 * Math.sin(t * speed + phase));
        const cy = WORK_SIZE * (0.5 + 0.3 * Math.cos(t * (speed - 0.02) + phase * 1.3));
        const r = WORK_SIZE * (0.48 + 0.08 * Math.sin(t * 0.12 + i * 1.8));
        const stops = pal.fallback[i];
        const grad = workCtx.createRadialGradient(cx, cy, 0, cx, cy, r);
        grad.addColorStop(0, stops[0]);
        grad.addColorStop(0.6, stops[1]);
        grad.addColorStop(1, stops[2]);
        workCtx.fillStyle = grad;
        workCtx.fillRect(0, 0, WORK_SIZE, WORK_SIZE);
      }
    }

    // 在小尺寸画布内部完成柔焦与饱和度烘焙，避免全屏 CSS blur 逐帧重绘
    if (supportsCanvasFilter(ctx)) {
      ctx.filter = 'none';
      ctx.fillStyle = '#12151e';
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.filter = BLUR_FILTER;
      ctx.drawImage(workCanvas, -BLEED, -BLEED, SIZE + BLEED * 2, SIZE + BLEED * 2);
      ctx.filter = 'none';
      return;
    }

    let blurCanvas = blurCanvasRef.current;
    let blurCtx = blurCtxRef.current;
    if (!blurCanvas || !blurCtx) {
      blurCanvas = document.createElement('canvas');
      blurCanvas.width = FALLBACK_BLUR_SIZE;
      blurCanvas.height = FALLBACK_BLUR_SIZE;
      blurCtx = blurCanvas.getContext('2d', { alpha: false });
      blurCanvasRef.current = blurCanvas;
      blurCtxRef.current = blurCtx;
    }
    if (blurCtx) {
      blurCtx.imageSmoothingEnabled = true;
      blurCtx.imageSmoothingQuality = 'high';
      blurCtx.drawImage(workCanvas, 0, 0, FALLBACK_BLUR_SIZE, FALLBACK_BLUR_SIZE);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(blurCanvas, 0, 0, SIZE, SIZE);
    } else {
      ctx.drawImage(workCanvas, 0, 0, SIZE, SIZE);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    imgRef.current = null;
    if (coverUrl) {
      loadCorsCover(coverUrl).then(
        (img) => {
          if (!alive) return;
          imgRef.current = img;
          drawFrame(timeRef.current);
        },
        () => {},
      );
    }
    return () => {
      alive = false;
    };
  }, [coverUrl, drawFrame]);

  useEffect(() => {
    drawFrame(timeRef.current);
  }, [prepared, drawFrame]);

  const shouldAnimate = !reducedMotion && playing && !paused;

  // 约 30fps 慢速漂移；暂停、减弱动效、转场暂停或页面隐藏时彻底停帧
  useEffect(() => {
    if (!shouldAnimate) {
      drawFrame(timeRef.current);
      return;
    }

    let raf = 0;
    let last = performance.now();
    let acc = 0;

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      acc += dt;
      if (acc < FRAME_INTERVAL) return;
      timeRef.current += acc;
      acc = 0;
      drawFrame(timeRef.current);
    };

    const start = () => {
      if (raf || document.hidden) return;
      last = performance.now();
      acc = 0;
      raf = requestAnimationFrame(tick);
    };

    const stop = () => {
      if (!raf) return;
      cancelAnimationFrame(raf);
      raf = 0;
    };

    const onVisibilityChange = () => {
      if (document.hidden) stop();
      else start();
    };

    start();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [shouldAnimate, drawFrame]);

  useEffect(
    () => () => {
      if (workCanvasRef.current) {
        workCanvasRef.current.width = 0;
        workCanvasRef.current.height = 0;
        workCanvasRef.current = null;
        workCtxRef.current = null;
      }
      if (blurCanvasRef.current) {
        blurCanvasRef.current.width = 0;
        blurCanvasRef.current.height = 0;
        blurCanvasRef.current = null;
        blurCtxRef.current = null;
      }
      ctxRef.current = null;
    },
    [],
  );

  return (
    <div className="fluid-bg" aria-hidden="true">
      <canvas ref={canvasRef} width={SIZE} height={SIZE} className="fluid-canvas" />
      <div className="fluid-veil" />
    </div>
  );
});
