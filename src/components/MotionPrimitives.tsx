import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Cover } from './Cover';
import '../styles/motion-controls.css';

export const CrossfadeCover = memo(function CrossfadeCover({
  url,
  alt = '',
  className = '',
  iconSize = 18,
  reducedMotion = false,
}: {
  url: string | null | undefined;
  alt?: string;
  className?: string;
  iconSize?: number;
  reducedMotion?: boolean;
}) {
  const [prevUrl, setPrevUrl] = useState<string | null | undefined>(undefined);
  const [hasPrev, setHasPrev] = useState(false);
  const lastRef = useRef(url);

  useLayoutEffect(() => {
    if (lastRef.current === url) return;
    const prev = lastRef.current;
    lastRef.current = url;
    if (reducedMotion) {
      setHasPrev(false);
      setPrevUrl(undefined);
      return;
    }
    setPrevUrl(prev);
    setHasPrev(true);
    const timer = window.setTimeout(() => {
      setHasPrev(false);
      setPrevUrl(undefined);
    }, 340);
    return () => window.clearTimeout(timer);
  }, [url, reducedMotion]);

  return (
    <div className={`cf-cover ${className}`} data-reduced-motion={reducedMotion ? 'true' : undefined}>
      {hasPrev && <Cover url={prevUrl} alt={alt} iconSize={iconSize} loading="eager" className="cf-prev" />}
      <Cover
        key={url ?? '__none'}
        url={url}
        alt={alt}
        iconSize={iconSize}
        loading="eager"
        className={`cf-top${hasPrev ? ' cf-entering' : ''}`}
      />
    </div>
  );
});

export const BlurSwapText = memo(function BlurSwapText({
  swapKey,
  as: Tag = 'div',
  className = '',
  children,
}: {
  swapKey: string;
  as?: 'div' | 'h1' | 'p' | 'span';
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tag key={swapKey} className={`blur-swap ${className}`}>
      {children}
    </Tag>
  );
});

export const MorphToggleIcon = memo(function MorphToggleIcon({
  active,
  activeIcon,
  inactiveIcon,
  className = '',
}: {
  active: boolean;
  activeIcon: ReactNode;
  inactiveIcon: ReactNode;
  className?: string;
}) {
  return (
    <span className={`morph-icon ${className}`} aria-hidden="true">
      <span className={`morph-layer${active ? ' on' : ''}`}>{activeIcon}</span>
      <span className={`morph-layer${!active ? ' on' : ''}`}>{inactiveIcon}</span>
    </span>
  );
});
