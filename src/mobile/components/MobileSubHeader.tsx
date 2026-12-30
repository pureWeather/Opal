import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { useUIActions } from '../../state/store';

export const MobileSubHeader = memo(function MobileSubHeader({
  title,
  right,
  showTitleWhenTop = true,
}: {
  title?: string;
  right?: ReactNode;
  showTitleWhenTop?: boolean;
}) {
  const { goBack } = useUIActions();
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    const root = sentinel.closest<HTMLElement>('.m-scroll');
    const io = new IntersectionObserver(
      ([entry]) => setStuck(!entry.isIntersecting),
      { root, threshold: 0 },
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, []);

  return (
    <>
      <div ref={sentinelRef} className="m-sentinel" aria-hidden="true" />
      <header className={`m-sub-nav${stuck ? ' stuck' : ''}`}>
        <button type="button" className="m-sub-back" aria-label="返回" onClick={goBack}>
          <ChevronLeft size={22} strokeWidth={2} />
        </button>
        <span
          className={`m-sub-title ellipsis${showTitleWhenTop || stuck ? ' show' : ''}`}
        >
          {title ?? ''}
        </span>
        <div className="m-sub-right">{right}</div>
      </header>
    </>
  );
});
