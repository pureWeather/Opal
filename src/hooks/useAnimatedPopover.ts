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
  if (open && !mounted) {
    setMounted(true);
  }

  const panelRef = useRef<T>(null);
  const animRef = useRef<Animation | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const prevOpenRef = useRef(false);
  const genRef = useRef(0);
  const openRef = useRef(open);
  openRef.current = open;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useLayoutEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;

    clearCloseTimer();
    const gen = ++genRef.current;
    animRef.current?.cancel();
    animRef.current = null;

    const el = panelRef.current;

    if (!open) {
      if (!wasOpen || !el || reducedMotion) {
        setMounted(false);
        return;
      }

      el.style.pointerEvents = 'none';

      const anim = el.animate(closeKeyframes, {
        duration: closeDuration,
        easing: 'cubic-bezier(0.4, 0, 1, 1)',
        fill: 'forwards',
      });
      animRef.current = anim;

      const finishClose = () => {
        if (gen !== genRef.current) return;
        clearCloseTimer();
        animRef.current?.cancel();
        animRef.current = null;
        if (!openRef.current) setMounted(false);
      };

      closeTimerRef.current = window.setTimeout(finishClose, closeDuration + 80);
      void anim.finished.then(finishClose, finishClose);
      return;
    }

    if (!el) return;
    el.style.pointerEvents = '';
    if (reducedMotion) return;

    const anim = el.animate(openKeyframes, {
      duration: openDuration,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'backwards',
    });
    animRef.current = anim;
    void anim.finished.then(
      () => {
        if (gen === genRef.current) animRef.current = null;
      },
      () => {},
    );
  }, [open, reducedMotion, openKeyframes, closeKeyframes, openDuration, closeDuration]);

  useEffect(
    () => () => {
      clearCloseTimer();
      animRef.current?.cancel();
      animRef.current = null;
    },
    [],
  );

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
