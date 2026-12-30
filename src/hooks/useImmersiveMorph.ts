import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { ImmersiveOrigin } from '../state/store';

interface MorphRects {
  capsule: DOMRect | null;
  cover: DOMRect | null;
}

export interface ImmersiveMorphRefs {
  top?: RefObject<HTMLElement | null>;
  cover?: RefObject<HTMLElement | null>;
  lower?: RefObject<HTMLElement | null>;
  right?: RefObject<HTMLElement | null>;
  body?: RefObject<HTMLElement | null>;
}

export interface ImmersiveMorphOptions {
  open: boolean;
  reducedMotion: boolean;
  originRef: RefObject<ImmersiveOrigin | null>;
  variant: 'desktop' | 'mobile';
  refs?: ImmersiveMorphRefs;
  dragDismissYRef?: RefObject<number | null>;
}

const EXPANDED_CLIP = 'inset(0px 0px 0px 0px round 0px)';

function resolveOriginRects(open: boolean, stored: MorphRects | null): MorphRects {
  if (open && stored?.capsule && stored.capsule.width > 0) {
    return stored;
  }
  const liveCap = document.querySelector<HTMLElement>('[data-player-capsule]');
  const liveCov = document.querySelector<HTMLElement>('[data-player-cover]');
  return {
    capsule: liveCap ? liveCap.getBoundingClientRect() : (stored?.capsule ?? null),
    cover: liveCov ? liveCov.getBoundingClientRect() : (stored?.cover ?? null),
  };
}

function capsuleClipInset(
  rect: DOMRect | null,
  w: number,
  h: number,
  variant: 'desktop' | 'mobile',
): string {
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    if (variant === 'mobile') {
      return `inset(${Math.max(0, h - 76)}px 12px 12px 12px round 28px)`;
    }
    const top = Math.max(0, h - 84);
    const side = Math.round(w * 0.18);
    return `inset(${top}px ${side}px 16px ${side}px round 34px)`;
  }
  const top = Math.max(0, rect.top);
  const right = Math.max(0, w - rect.right);
  const bottom = Math.max(0, h - rect.bottom);
  const left = Math.max(0, rect.left);
  const radius = Math.round(rect.height / 2);
  return `inset(${top.toFixed(1)}px ${right.toFixed(1)}px ${bottom.toFixed(1)}px ${left.toFixed(1)}px round ${radius}px)`;
}

export function useImmersiveMorph({
  open,
  reducedMotion,
  originRef,
  variant,
  refs,
  dragDismissYRef,
}: ImmersiveMorphOptions) {
  // open 为 true 时在渲染期立即同步 mounted，保证二次展开无空帧、收起时节点留存到退场动画结束
  const [mounted, setMounted] = useState(open);
  const [morphing, setMorphing] = useState(() => open && !reducedMotion);
  if (open && !mounted) {
    setMounted(true);
  }

  const rootRef = useRef<HTMLDivElement>(null);
  const animsRef = useRef<Animation[]>([]);
  const closeTimerRef = useRef<number | null>(null);
  const prevOpenRef = useRef(false);
  const genRef = useRef(0);
  const openRef = useRef(open);
  openRef.current = open;
  const refsRef = useRef(refs);
  refsRef.current = refs;
  const dragDismissRef = useRef(dragDismissYRef);
  dragDismissRef.current = dragDismissYRef;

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
    animsRef.current.forEach((a) => a.cancel());
    animsRef.current = [];

    const root = rootRef.current;

    if (!open) {
      if (!wasOpen || !root || reducedMotion) {
        setMounted(false);
        setMorphing(false);
        return;
      }

      setMorphing(true);

      const w = Math.max(1, root.clientWidth || window.innerWidth);
      const h = Math.max(1, root.clientHeight || window.innerHeight);
      const { capsule: capRect, cover: fromCoverRect } = resolveOriginRects(
        false,
        originRef.current,
      );
      const collapsedClip = capsuleClipInset(capRect, w, h, variant);
      const anims: Animation[] = [];
      let closeDuration = 340;
      let sheetAnim: Animation;

      if (variant === 'desktop') {
        closeDuration = 380;
        const coverEl = refsRef.current?.cover?.current ?? null;
        const lowerEl = refsRef.current?.lower?.current ?? null;
        const rightEl = refsRef.current?.right?.current ?? null;
        const topEl = refsRef.current?.top?.current ?? null;

        let coverDelta: { dx: number; dy: number; scale: number } | null = null;
        if (coverEl && fromCoverRect && fromCoverRect.width > 0) {
          const targetRect = coverEl.getBoundingClientRect();
          if (targetRect.width > 0) {
            coverDelta = {
              dx:
                fromCoverRect.left +
                fromCoverRect.width / 2 -
                (targetRect.left + targetRect.width / 2),
              dy:
                fromCoverRect.top +
                fromCoverRect.height / 2 -
                (targetRect.top + targetRect.height / 2),
              scale: Math.max(0.1, Math.min(1, fromCoverRect.width / targetRect.width)),
            };
          }
        }

        sheetAnim = root.animate(
          [
            { clipPath: EXPANDED_CLIP, opacity: 1 },
            { clipPath: collapsedClip, opacity: 0.88, offset: 0.78 },
            { clipPath: collapsedClip, opacity: 0 },
          ],
          { duration: closeDuration, easing: 'cubic-bezier(0.32, 0.08, 0.24, 1)', fill: 'forwards' },
        );
        anims.push(sheetAnim);

        if (coverEl && coverDelta) {
          anims.push(
            coverEl.animate(
              [
                { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
                {
                  transform: `translate3d(${coverDelta.dx.toFixed(1)}px, ${coverDelta.dy.toFixed(1)}px, 0) scale(${coverDelta.scale.toFixed(3)})`,
                  opacity: 0.9,
                },
              ],
              { duration: 340, easing: 'cubic-bezier(0.32, 0.08, 0.24, 1)', fill: 'forwards' },
            ),
          );
        }

        if (lowerEl) {
          anims.push(
            lowerEl.animate(
              [
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                { opacity: 0, transform: 'translate3d(0, 14px, 0)' },
              ],
              { duration: 180, easing: 'ease-out', fill: 'forwards' },
            ),
          );
        }

        if (rightEl) {
          anims.push(
            rightEl.animate(
              [
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                { opacity: 0, transform: 'translate3d(0, 16px, 0)' },
              ],
              { duration: 180, easing: 'ease-out', fill: 'forwards' },
            ),
          );
        }

        if (topEl) {
          anims.push(
            topEl.animate([{ opacity: 1 }, { opacity: 0 }], {
              duration: 140,
              easing: 'ease-out',
              fill: 'forwards',
            }),
          );
        }
      } else {
        const dragRef = dragDismissRef.current;
        const dragY = dragRef?.current ?? null;
        if (dragRef) dragRef.current = null;
        closeDuration = dragY !== null ? 260 : 320;
        sheetAnim =
          dragY !== null
            ? root.animate(
                [
                  {
                    transform: `translate3d(0, ${dragY.toFixed(1)}px, 0) scale(${(1 - Math.min(dragY / 2200, 0.06)).toFixed(4)})`,
                    borderRadius: `${Math.min(dragY * 0.2, 28).toFixed(1)}px`,
                    opacity: 1,
                  },
                  {
                    transform: `translate3d(0, ${Math.max(h, dragY + 260).toFixed(1)}px, 0) scale(0.92)`,
                    borderRadius: '28px',
                    opacity: 0.2,
                  },
                ],
                { duration: closeDuration, easing: 'cubic-bezier(0.32, 0.08, 0.24, 1)', fill: 'forwards' },
              )
            : root.animate(
                [
                  { clipPath: EXPANDED_CLIP, opacity: 1 },
                  { clipPath: collapsedClip, opacity: 0.85, offset: 0.78 },
                  { clipPath: collapsedClip, opacity: 0 },
                ],
                { duration: closeDuration, easing: 'cubic-bezier(0.32, 0.08, 0.24, 1)', fill: 'forwards' },
              );
        anims.push(sheetAnim);
      }

      animsRef.current = anims;

      const finishClose = () => {
        if (gen !== genRef.current) return;
        clearCloseTimer();
        animsRef.current.forEach((a) => a.cancel());
        animsRef.current = [];
        setMorphing(false);
        if (!openRef.current) setMounted(false);
      };

      // 兜底定时器：防止 Android WebView 动画被系统打断或降帧时残留透明遮罩
      closeTimerRef.current = window.setTimeout(finishClose, closeDuration + 90);
      void sheetAnim.finished.then(finishClose, finishClose);
      return;
    }

    // open === true
    if (!root || reducedMotion) {
      setMorphing(false);
      return;
    }

    const w = Math.max(1, root.clientWidth || window.innerWidth);
    const h = Math.max(1, root.clientHeight || window.innerHeight);
    const { capsule: capRect, cover: fromCoverRect } = resolveOriginRects(true, originRef.current);
    const collapsedClip = capsuleClipInset(capRect, w, h, variant);

    const anims: Animation[] = [];
    setMorphing(true);

    if (variant === 'desktop') {
      const coverEl = refsRef.current?.cover?.current ?? null;
      const lowerEl = refsRef.current?.lower?.current ?? null;
      const rightEl = refsRef.current?.right?.current ?? null;
      const topEl = refsRef.current?.top?.current ?? null;

      let coverDelta: { dx: number; dy: number; scale: number } | null = null;
      if (coverEl && fromCoverRect && fromCoverRect.width > 0) {
        const targetRect = coverEl.getBoundingClientRect();
        if (targetRect.width > 0) {
          coverDelta = {
            dx:
              fromCoverRect.left +
              fromCoverRect.width / 2 -
              (targetRect.left + targetRect.width / 2),
            dy:
              fromCoverRect.top +
              fromCoverRect.height / 2 -
              (targetRect.top + targetRect.height / 2),
            scale: Math.max(0.1, Math.min(1, fromCoverRect.width / targetRect.width)),
          };
        }
      }

      anims.push(
        root.animate(
          [
            { clipPath: collapsedClip, opacity: 0.72 },
            { clipPath: EXPANDED_CLIP, opacity: 1 },
          ],
          { duration: 480, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' },
        ),
      );

      if (coverEl) {
        const startTransform = coverDelta
          ? `translate3d(${coverDelta.dx.toFixed(1)}px, ${coverDelta.dy.toFixed(1)}px, 0) scale(${coverDelta.scale.toFixed(3)})`
          : 'translate3d(0, 36px, 0) scale(0.74)';
        const overshootX = coverDelta ? (-coverDelta.dx * 0.025).toFixed(1) : '0';
        anims.push(
          coverEl.animate(
            [
              { transform: startTransform, opacity: 0.85 },
              {
                transform: `translate3d(${overshootX}px, -6px, 0) scale(1.032)`,
                opacity: 1,
                offset: 0.68,
              },
              { transform: 'translate3d(0, 1px, 0) scale(0.996)', opacity: 1, offset: 0.86 },
              { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
            ],
            { duration: 620, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
          ),
        );
      }

      if (lowerEl) {
        anims.push(
          lowerEl.animate(
            [
              { opacity: 0, transform: 'translate3d(0, 26px, 0) scale(0.96)' },
              { opacity: 1, transform: 'translate3d(0, -3px, 0) scale(1.008)', offset: 0.72 },
              { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
            ],
            { duration: 540, delay: 70, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
          ),
        );
      }

      if (rightEl) {
        anims.push(
          rightEl.animate(
            [
              { opacity: 0, transform: 'translate3d(0, 32px, 0)' },
              { opacity: 1, transform: 'translate3d(0, -3px, 0)', offset: 0.74 },
              { opacity: 1, transform: 'translate3d(0, 0, 0)' },
            ],
            { duration: 580, delay: 95, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
          ),
        );
      }

      if (topEl) {
        anims.push(
          topEl.animate(
            [
              { opacity: 0, transform: 'translate3d(0, -8px, 0)' },
              { opacity: 1, transform: 'translate3d(0, 0, 0)' },
            ],
            {
              duration: 360,
              delay: 120,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              fill: 'backwards',
            },
          ),
        );
      }
    } else {
      const bodyEl = refsRef.current?.body?.current ?? null;
      anims.push(
        root.animate(
          [
            { clipPath: collapsedClip, opacity: 0.72 },
            { clipPath: EXPANDED_CLIP, opacity: 1 },
          ],
          { duration: 420, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' },
        ),
      );
      if (bodyEl) {
        anims.push(
          bodyEl.animate(
            [
              { transform: 'translate3d(0, 30px, 0) scale(0.95)', opacity: 0.35 },
              { transform: 'translate3d(0, -3px, 0) scale(1.012)', opacity: 1, offset: 0.72 },
              { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
            ],
            { duration: 480, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
          ),
        );
      }
    }

    animsRef.current = anims;
    void Promise.allSettled(anims.map((a) => a.finished)).then(() => {
      if (gen !== genRef.current) return;
      animsRef.current = [];
      setMorphing(false);
    });
  }, [open, reducedMotion, originRef, variant]);

  useEffect(
    () => () => {
      clearCloseTimer();
      animsRef.current.forEach((a) => a.cancel());
      animsRef.current = [];
    },
    [],
  );

  return { mounted, morphing, rootRef };
}
