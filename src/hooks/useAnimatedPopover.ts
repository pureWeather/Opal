import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

export const POPOVER_OPEN_KEYFRAMES: Keyframe[] = [
  { opacity: 0, transform: 'translate3d(-50%, 8px, 0) scale(0.92)' },
  { opacity: 1, transform: 'translate3d(-50%, -2px, 0) scale(1.015)', offset: 0.72 },
  { opacity: 1, transform: 'translate3d(-50%, 0, 0) scale(1)' },
];

export const POPOVER_CLOSE_KEYFRAMES: Keyframe[] = [
  { opacity: 1, transform: 'translate3d(-50%, 0, 0) scale(1)' },
  { opacity: 0, transform: 'translate3d(-50%, 6px, 0) scale(0.94)' },
];

export interface AnimatedPopoverOptions {
  open: boolean;
  onClose: () => void;
  reducedMotion: boolean;
  openKeyframes?: Keyframe[];
  closeKeyframes?: Keyframe[];
  openDuration?: number;
  closeDuration?: number;
  dismissOnOutsideClick?: boolean;
  dismissOnEscape?: boolean;
  containerRef?: RefObject<HTMLElement | null>;
}

export function useAnimatedPopover<T extends HTMLElement = HTMLDivElement>({
  open,
  onClose,
  reducedMotion,
  openKeyframes = POPOVER_OPEN_KEYFRAMES,
  closeKeyframes = POPOVER_CLOSE_KEYFRAMES,
  openDuration = 240,
  closeDuration = 150,
  dismissOnOutsideClick = true,
  dismissOnEscape = true,
  containerRef,
}: AnimatedPopoverOptions) {
  const [mounted, setMounted] = useState(open);
  const panelRef = useRef<T>(null);
  const animRef = useRef<Animation | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) {
      if (open) setMounted(true);
      return;
    }
    animRef.current?.cancel();
    animRef.current = null;

    if (reducedMotion) {
      setMounted(open);
      return;
    }

    if (open) {
      animRef.current = el.animate(openKeyframes, {
        duration: openDuration,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'backwards',
      });
      return;
    }

    const anim = el.animate(closeKeyframes, {
      duration: closeDuration,
      easing: 'cubic-bezier(0.4, 0, 1, 1)',
      fill: 'forwards',
    });
    animRef.current = anim;
    anim.onfinish = () => {
      if (!openRef.current) setMounted(false);
    };
  }, [open, mounted, reducedMotion, openKeyframes, closeKeyframes, openDuration, closeDuration]);

  useEffect(() => () => animRef.current?.cancel(), []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef?.current && !containerRef.current.contains(e.target as Node)) {
        onCloseRef.current();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    if (dismissOnOutsideClick && containerRef) {
      window.addEventListener('pointerdown', onPointerDown);
    }
    if (dismissOnEscape) {
      window.addEventListener('keydown', onKeyDown);
    }
    return () => {
      if (dismissOnOutsideClick && containerRef) {
        window.removeEventListener('pointerdown', onPointerDown);
      }
      if (dismissOnEscape) {
        window.removeEventListener('keydown', onKeyDown);
      }
    };
  }, [open, dismissOnOutsideClick, dismissOnEscape, containerRef]);

  return { mounted, panelRef };
}
