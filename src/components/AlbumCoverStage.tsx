import {
  memo,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Check, Disc, Disc3, Repeat, Repeat1, Shuffle, Square } from 'lucide-react';
import { useAnimatedPopover } from '../hooks/useAnimatedPopover';
import type { CoverStyle, PlaybackMode } from '../state/store';
import { CrossfadeCover } from './MotionPrimitives';
import '../styles/motion-controls.css';

interface StageProps {
  url: string | null | undefined;
  style: CoverStyle;
  playing: boolean;
  reducedMotion: boolean;
  iconSize?: number;
  className?: string;
}

export const AlbumCoverStage = memo(function AlbumCoverStage({
  url,
  style,
  playing,
  reducedMotion,
  iconSize = 44,
  className = '',
}: StageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const tiltRafRef = useRef<number | null>(null);
  const pointerPosRef = useRef({ x: 0, y: 0 });
  const armGradId = useId();

  useEffect(
    () => () => {
      if (tiltRafRef.current !== null) cancelAnimationFrame(tiltRafRef.current);
    },
    [],
  );

  const onPointerEnter = () => {
    if (reducedMotion || style !== 'square') return;
    const el = stageRef.current;
    if (el) rectRef.current = el.getBoundingClientRect();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (reducedMotion || style !== 'square') return;
    pointerPosRef.current.x = e.clientX;
    pointerPosRef.current.y = e.clientY;
    if (tiltRafRef.current !== null) return;
    tiltRafRef.current = requestAnimationFrame(() => {
      tiltRafRef.current = null;
      const el = stageRef.current;
      if (!el) return;
      const r = rectRef.current ?? (rectRef.current = el.getBoundingClientRect());
      const nx = (pointerPosRef.current.x - r.left) / Math.max(1, r.width) - 0.5;
      const ny = (pointerPosRef.current.y - r.top) / Math.max(1, r.height) - 0.5;
      el.style.setProperty('--rx', `${(-ny * 9).toFixed(2)}deg`);
      el.style.setProperty('--ry', `${(nx * 9).toFixed(2)}deg`);
      el.style.setProperty('--gx', `${((nx + 0.5) * 100).toFixed(1)}%`);
      el.style.setProperty('--gy', `${((ny + 0.5) * 100).toFixed(1)}%`);
    });
  };

  const onPointerLeave = () => {
    if (tiltRafRef.current !== null) {
      cancelAnimationFrame(tiltRafRef.current);
      tiltRafRef.current = null;
    }
    rectRef.current = null;
    const el = stageRef.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--gx', '50%');
    el.style.setProperty('--gy', '20%');
  };

  return (
    <div
      ref={stageRef}
      className={`cover-stage mode-${style}${playing ? ' playing' : ''}${className ? ` ${className}` : ''}`}
      onPointerEnter={onPointerEnter}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
    >
      {style === 'square' && (
        <div className="stage-square">
          <CrossfadeCover url={url} className="imm-cover" iconSize={iconSize} reducedMotion={reducedMotion} />
          <span className="stage-glare" aria-hidden="true" />
        </div>
      )}

      {style === 'vinyl' && (
        <div className="stage-vinyl">
          <div className="vinyl-platter">
            <div className="vinyl-grooves" aria-hidden="true" />
            <div className="vinyl-art-ring">
              <CrossfadeCover
                url={url}
                className="vinyl-art"
                iconSize={Math.round(iconSize * 0.72)}
                reducedMotion={reducedMotion}
              />
            </div>
            <span className="vinyl-spindle" aria-hidden="true" />
          </div>
          <div className="vinyl-arm" aria-hidden="true">
            <svg viewBox="0 0 120 156" className="vinyl-arm-svg">
              <defs>
                <linearGradient id={armGradId} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#f3f4f6" />
                  <stop offset="50%" stopColor="#cbd5e1" />
                  <stop offset="100%" stopColor="#64748b" />
                </linearGradient>
              </defs>
              <circle
                cx="88"
                cy="24"
                r="15"
                fill="rgba(15, 23, 42, 0.72)"
                stroke="rgba(255, 255, 255, 0.24)"
                strokeWidth="1.5"
              />
              <circle cx="88" cy="24" r="7.5" fill={`url(#${armGradId})`} />
              <path
                d="M86 30 L74 98 Q72 108 63 116 L46 130"
                fill="none"
                stroke={`url(#${armGradId})`}
                strokeWidth="4.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <rect
                x="35"
                y="124"
                width="17"
                height="10"
                rx="3"
                transform="rotate(-38 43 129)"
                fill="#e2e8f0"
                stroke="rgba(15, 23, 42, 0.55)"
                strokeWidth="1.2"
              />
            </svg>
          </div>
        </div>
      )}

      {style === 'disc' && (
        <div className="stage-disc">
          <div className="disc-platter">
            <CrossfadeCover url={url} className="disc-art" iconSize={iconSize} reducedMotion={reducedMotion} />
            <span className="disc-rim" aria-hidden="true" />
            <span className="disc-hub" aria-hidden="true" />
          </div>
        </div>
      )}
    </div>
  );
});

const STYLE_ITEMS: { key: CoverStyle; label: string; Icon: typeof Square }[] = [
  { key: 'square', label: '经典方封', Icon: Square },
  { key: 'vinyl', label: '黑胶唱片', Icon: Disc3 },
  { key: 'disc', label: '旋转光碟', Icon: Disc },
];

export const CoverStyleMenu = memo(function CoverStyleMenu({
  value,
  reducedMotion,
  onSelect,
  buttonClassName = 'imm-ctrl',
}: {
  value: CoverStyle;
  reducedMotion: boolean;
  onSelect: (style: CoverStyle) => void;
  buttonClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const { mounted, panelRef } = useAnimatedPopover<HTMLDivElement>({
    open,
    onClose: close,
    reducedMotion,
    containerRef: wrapRef,
  });

  const ActiveIcon = value === 'vinyl' ? Disc3 : value === 'disc' ? Disc : Square;

  return (
    <div ref={wrapRef} className="qmenu-wrap">
      <button
        type="button"
        className={`${buttonClassName}${open ? ' on' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="切换唱片形态"
        title="唱片形态"
        onClick={() => setOpen((v) => !v)}
      >
        <span key={value} className="mode-glyph">
          <ActiveIcon size={18} />
        </span>
      </button>

      {mounted && (
        <div ref={panelRef} className="qmenu dark style-menu" role="menu" aria-label="唱片形态">
          {STYLE_ITEMS.map(({ key, label, Icon }) => {
            const selected = key === value;
            return (
              <button
                key={key}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                className={`qmenu-item style-item${selected ? ' on' : ''}`}
                onClick={() => {
                  onSelect(key);
                  setOpen(false);
                }}
              >
                <span className="style-item-main">
                  <Icon size={14} />
                  <span>{label}</span>
                </span>
                <span className="qmenu-check" aria-hidden="true">
                  {selected && <Check size={13} strokeWidth={2.4} />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
});

export const PlaybackModeIcon = memo(function PlaybackModeIcon({
  mode,
  size = 16,
}: {
  mode: PlaybackMode;
  size?: number;
}) {
  return (
    <span key={mode} className="mode-glyph" aria-hidden="true">
      {mode === 'single' ? <Repeat1 size={size} /> : mode === 'shuffle' ? <Shuffle size={size} /> : <Repeat size={size} />}
    </span>
  );
});
