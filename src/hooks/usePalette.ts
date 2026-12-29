import { useEffect, useRef, useState } from 'react';
import { extractPalette, getCachedPalette } from '../utils/color';

/** 从封面提取 4 色主色；命中缓存时同步返回零闪烁，失败时使用兜底调色板。 */
export function usePalette(url: string | null | undefined, fallback: string[]): string[] {
  const cached = getCachedPalette(url);
  const [resolved, setResolved] = useState<{ url: string; palette: string[] } | null>(null);
  const fallbackRef = useRef(fallback);
  fallbackRef.current = fallback;

  useEffect(() => {
    if (!url || getCachedPalette(url)) return;
    let alive = true;
    void extractPalette(url, fallbackRef.current).then((palette) => {
      if (alive) setResolved({ url, palette });
    });
    return () => {
      alive = false;
    };
  }, [url]);

  if (!url) return fallback;
  if (cached) return cached;
  return resolved && resolved.url === url ? resolved.palette : fallback;
}
