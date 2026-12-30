import { memo, useCallback, useRef, useState } from 'react';
import { Check, Play } from 'lucide-react';
import type { Platform, Playlist } from '../../types/music';
import { useAnimatedPopover } from '../../hooks/useAnimatedPopover';
import { Cover, PlatformDot } from '../../components/Cover';
import { FILTERS, formatCount } from '../../utils/format';

export type FilterValue = Platform | 'all';

const FILTER_SHORT_LABEL: Record<FilterValue, string> = {
  all: '全部',
  netease: '网易',
  qqmusic: 'QQ',
};

const FILTER_POP_OPEN: Keyframe[] = [
  { opacity: 0, transform: 'translate3d(0, -6px, 0) scale(0.92)' },
  { opacity: 1, transform: 'translate3d(0, 1px, 0) scale(1.012)', offset: 0.72 },
  { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
];

const FILTER_POP_CLOSE: Keyframe[] = [
  { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
  { opacity: 0, transform: 'translate3d(0, -5px, 0) scale(0.94)' },
];

export function FilterDots({ value }: { value: FilterValue }) {
  if (value === 'all') {
    return (
      <span className="m-filter-dots" aria-hidden="true">
        <PlatformDot platform="netease" size={6} />
        <PlatformDot platform="qqmusic" size={6} />
      </span>
    );
  }
  return <PlatformDot platform={value} size={6} />;
}

export const MobileFilterTrigger = memo(function MobileFilterTrigger({
  value,
  reducedMotion,
  onChange,
}: {
  value: FilterValue;
  reducedMotion: boolean;
  onChange: (next: FilterValue) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const { mounted, panelRef } = useAnimatedPopover({
    open,
    onClose: close,
    reducedMotion,
    openKeyframes: FILTER_POP_OPEN,
    closeKeyframes: FILTER_POP_CLOSE,
    containerRef: wrapRef,
  });

  return (
    <div ref={wrapRef} className="m-filter-wrap">
      <button
        type="button"
        className={`m-filter-pill${open ? ' open' : ''}`}
        aria-label={`切换平台：当前${FILTER_SHORT_LABEL[value]}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <FilterDots value={value} />
        <span>{FILTER_SHORT_LABEL[value]}</span>
      </button>

      {mounted && (
        <div ref={panelRef} className="m-filter-pop" role="menu" aria-label="选择平台">
          {FILTERS.map((opt) => {
            const active = opt.key === value;
            return (
              <button
                key={opt.key}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={`m-filter-opt${active ? ' on' : ''}`}
                onClick={() => {
                  onChange(opt.key);
                  setOpen(false);
                }}
              >
                <span className="m-filter-opt-main">
                  <FilterDots value={opt.key} />
                  <span>{opt.label}</span>
                </span>
                {active && <Check size={14} className="m-filter-check" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
});

export const MobilePlaylistCard = memo(function MobilePlaylistCard({
  playlist,
  onOpen,
  showMeta = false,
}: {
  playlist: Playlist;
  onOpen: (p: Playlist) => void;
  showMeta?: boolean;
}) {
  return (
    <button type="button" className="m-pl-card" onClick={() => onOpen(playlist)}>
      <div className="m-pl-art">
        <Cover url={playlist.coverUrl} className="m-pl-img" iconSize={26} />
        {playlist.playCount > 0 && (
          <span className="m-pl-pill tnum">
            <Play size={9} fill="currentColor" />
            {formatCount(playlist.playCount)}
          </span>
        )}
      </div>
      <span className="m-pl-name clamp2">{playlist.name}</span>
      {showMeta && (
        <span className="m-pl-meta tnum">
          <PlatformDot platform={playlist.platform} size={5} />
          {playlist.trackCount} 首
        </span>
      )}
    </button>
  );
});
