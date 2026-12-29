import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  startT: number;
  dy: number;
  active: boolean;
}

export interface SheetDragDismissOptions {
  targetRef: RefObject<HTMLElement | null>;
  dismissYRef?: RefObject<number | null>;
  enabled?: boolean;
  onDismiss: () => void;
  canStart?: (e: ReactPointerEvent<HTMLElement>) => boolean;
  activationThreshold?: number;
  verticalRatio?: number;
  distanceThreshold?: number;
  velocityThreshold?: number;
  scaleDivisor?: number;
  maxScaleDrop?: number;
  radiusFactor?: number;
  maxRadius?: number;
  snapBackMs?: number;
  trackDraggingState?: boolean;
}

export function useSheetDragDismiss({
  targetRef,
  dismissYRef: externalDismissYRef,
  enabled = true,
  onDismiss,
  canStart,
  activationThreshold = 0,
  verticalRatio = 1.25,
  distanceThreshold = 72,
  velocityThreshold = Number.POSITIVE_INFINITY,
  scaleDivisor = 0,
  maxScaleDrop = 0,
  radiusFactor = 0,
  maxRadius = 0,
  snapBackMs = 260,
  trackDraggingState = false,
}: SheetDragDismissOptions) {
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<DragState | null>(null);
  const draggedRef = useRef(false);
  const internalDismissYRef = useRef<number | null>(null);
  const dismissYRef = externalDismissYRef ?? internalDismissYRef;
  const resetTimerRef = useRef<number | null>(null);

  const optsRef = useRef({
    targetRef,
    enabled,
    onDismiss,
    canStart,
    activationThreshold,
    verticalRatio,
    distanceThreshold,
    velocityThreshold,
    scaleDivisor,
    maxScaleDrop,
    radiusFactor,
    maxRadius,
    snapBackMs,
    trackDraggingState,
  });
  optsRef.current = {
    targetRef,
    enabled,
    onDismiss,
    canStart,
    activationThreshold,
    verticalRatio,
    distanceThreshold,
    velocityThreshold,
    scaleDivisor,
    maxScaleDrop,
    radiusFactor,
    maxRadius,
    snapBackMs,
    trackDraggingState,
  };

  const clearTimer = useCallback(() => {
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  }, []);

  const clearStyles = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    el.style.transition = '';
    el.style.transform = '';
    if (optsRef.current.radiusFactor > 0) el.style.borderRadius = '';
  }, []);

  const reset = useCallback(() => {
    clearTimer();
    dragRef.current = null;
    draggedRef.current = false;
    clearStyles(optsRef.current.targetRef.current);
    if (optsRef.current.trackDraggingState) setDragging(false);
  }, [clearTimer, clearStyles]);

  const consumeDragged = useCallback(() => {
    if (!draggedRef.current) return false;
    draggedRef.current = false;
    return true;
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const opts = optsRef.current;
      if (!opts.enabled) return;
      if (opts.canStart && !opts.canStart(e)) return;
      clearTimer();
      const immediate = opts.activationThreshold <= 0;
      draggedRef.current = false;
      dragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startT: performance.now(),
        dy: 0,
        active: immediate,
      };
      if (immediate) {
        if (opts.trackDraggingState) setDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // 忽略非活动指针捕获
        }
      }
    },
    [clearTimer],
  );

  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const opts = optsRef.current;
    const st = dragRef.current;
    const el = opts.targetRef.current;
    if (!st || !el || st.pointerId !== e.pointerId) return;

    const rawDy = e.clientY - st.startY;
    const dx = e.clientX - st.startX;
    if (!st.active) {
      if (rawDy <= opts.activationThreshold || rawDy <= Math.abs(dx) * opts.verticalRatio) return;
      st.active = true;
      draggedRef.current = true;
      if (opts.trackDraggingState) setDragging(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 忽略非活动指针捕获
      }
    }

    const dy = Math.max(0, rawDy);
    st.dy = dy;
    el.style.transition = 'none';
    if (opts.scaleDivisor > 0 && opts.maxScaleDrop > 0) {
      const scale = 1 - Math.min(dy / opts.scaleDivisor, opts.maxScaleDrop);
      el.style.transform = `translate3d(0, ${dy}px, 0) scale(${scale})`;
    } else {
      el.style.transform = `translate3d(0, ${dy}px, 0)`;
    }
    if (opts.radiusFactor > 0) {
      el.style.borderRadius = `${Math.min(dy * opts.radiusFactor, opts.maxRadius)}px`;
    }
  }, []);

  const onPointerEnd = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const opts = optsRef.current;
      const st = dragRef.current;
      dragRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // 忽略已释放指针
        }
      }
      if (!st || !st.active) {
        draggedRef.current = false;
        if (opts.trackDraggingState) setDragging(false);
        return;
      }

      const el = opts.targetRef.current;
      if (!el) {
        if (opts.trackDraggingState) setDragging(false);
        return;
      }

      const velocity = st.dy / Math.max(1, performance.now() - st.startT);
      if (st.dy > opts.distanceThreshold || velocity > opts.velocityThreshold) {
        dismissYRef.current = st.dy;
        clearStyles(el);
        draggedRef.current = false;
        if (opts.trackDraggingState) setDragging(false);
        opts.onDismiss();
        return;
      }

      const durSec = (opts.snapBackMs / 1000).toFixed(2);
      const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
      if (opts.radiusFactor > 0) {
        el.style.transition = `transform ${durSec}s ${ease}, border-radius ${durSec}s ${ease}`;
        el.style.transform = 'translate3d(0, 0, 0) scale(1)';
        el.style.borderRadius = '0';
      } else {
        el.style.transition = `transform ${durSec}s ${ease}`;
        el.style.transform = 'translate3d(0, 0, 0)';
      }

      resetTimerRef.current = window.setTimeout(() => {
        resetTimerRef.current = null;
        clearStyles(optsRef.current.targetRef.current);
        draggedRef.current = false;
      }, opts.snapBackMs + 20);

      if (opts.trackDraggingState) setDragging(false);
    },
    [clearStyles],
  );

  const handlers = useMemo(
    () => ({
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
    }),
    [onPointerDown, onPointerMove, onPointerEnd],
  );

  return { dragging, dismissYRef, consumeDragged, reset, handlers };
}
