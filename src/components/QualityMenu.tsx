import { memo, useCallback, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { useAnimatedPopover } from '../hooks/useAnimatedPopover';
import type { AudioQuality } from '../types/music';
import { QUALITY_LABEL } from '../utils/format';
import '../styles/motion-controls.css';

interface Props {
  value: AudioQuality;
  actual?: AudioQuality;
  tone: 'light' | 'dark';
  reducedMotion: boolean;
  onSelect: (q: AudioQuality) => void;
  buttonClassName?: string;
}

const ITEMS: { key: AudioQuality; label: string; spec: string }[] = [
  { key: 'hiRes', label: 'Hi-Res', spec: '24bit' },
  { key: 'lossless', label: '无损', spec: 'FLAC' },
  { key: 'high', label: '高品', spec: '320k' },
  { key: 'standard', label: '标准', spec: '128k' },
];

export const QualityMenu = memo(function QualityMenu({
  value,
  actual,
  tone,
  reducedMotion,
  onSelect,
  buttonClassName = '',
}: Props) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const { mounted, panelRef } = useAnimatedPopover<HTMLDivElement>({
    open,
    onClose: close,
    reducedMotion,
    containerRef: wrapRef,
  });

  const activeQuality = actual ?? value;
  const activeLabel = QUALITY_LABEL[activeQuality];

  return (
    <div ref={wrapRef} className="qmenu-wrap">
      <button
        type="button"
        className={`qmenu-trigger ${buttonClassName}${open ? ' open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="选择音质"
        onClick={() => setOpen((v) => !v)}
      >
        {activeLabel}
      </button>

      {mounted && (
        <div
          ref={panelRef}
          className={`qmenu ${tone === 'dark' ? 'dark' : 'light glass'}`}
          role="menu"
          aria-label="音质选择"
        >
          {ITEMS.map((item) => {
            const selected = item.key === activeQuality;
            return (
              <button
                key={item.key}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                className={`qmenu-item${selected ? ' on' : ''}`}
                onClick={() => {
                  if (item.key !== activeQuality && item.key !== value) onSelect(item.key);
                  setOpen(false);
                }}
              >
                <span className="qmenu-label">{item.label}</span>
                <span className="qmenu-spec tnum">{item.spec}</span>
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
