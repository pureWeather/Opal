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
  const [mounted, setMounted] = useState(open);
  const [morphing, setMorphing] = useState(() => open && !reducedMotion);
  const rootRef = useRef<HTMLDivElement>(null);
  const animsRef = useRef<Animation[]>([]);
  const genRef = useRef(0);
  const openRef = useRef(open);
  openRef.current = open;
  const refsRef = useRef(refs);
  refsRef.current = refs;
  const dragDismissRef = useRef(dragDismissYRef);
  dragDismissRef.current = dragDismissYRef;

  useLayoutEffect(() => {
    if (open) {
      setMounted(true);
      if (!reducedMotion) setMorphing(true);
    }
  }, [open, reducedMotion]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!mounted || !root) {
      if (!open) {
        setMounted(false);
        setMorphing(false);
      }
      return;
    }

    const gen = ++genRef.current;
    animsRef.current.forEach((a) => a.cancel());
    animsRef.current = [];

    if (reducedMotion) {
      setMorphing(false);
      if (!open) setMounted(false);
      return;
    }

    const w = Math.max(1, root.clientWidth || window.innerWidth);
    const h = Math.max(1, root.clientHeight || window.innerHeight);
    const { capsule: capRect, cover: fromCoverRect } = resolveOriginRects(open, originRef.current);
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

      if (open) {
        anims.push(
          root.animate(
            [
              { clipPath: collapsedClip, opacity: 0.72 },
              { clipPath: EXPANDED_CLIP, opacity: 1 },
            ],
            { duration: 480, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'both' },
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
              { duration: 620, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' },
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
              { duration: 540, delay: 70, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' },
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
              { duration: 580, delay: 95, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' },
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
                fill: 'both',
              },
            ),
          );
        }
      } else {
        const sheetAnim = root.animate(
          [
            { clipPath: EXPANDED_CLIP, opacity: 1 },
            { clipPath: collapsedClip, opacity: 0.88, offset: 0.78 },
            { clipPath: collapsedClip, opacity: 0 },
          ],
          { duration: 380, easing: 'cubic-bezier(0.32, 0.08, 0.24, 1)', fill: 'forwards' },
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

        animsRef.current = anims;
        void sheetAnim.finished.then(
          () => {
            if (gen !== genRef.current) return;
            setMorphing(false);
            if (!openRef.current) setMounted(false);
          },
          () => {},
        );
        return;
      }
    } else {
      const bodyEl = refsRef.current?.body?.current ?? null;
      if (open) {
        anims.push(
          root.animate(
            [
              { clipPath: collapsedClip, opacity: 0.72 },
              { clipPath: EXPANDED_CLIP, opacity: 1 },
            ],
            { duration: 460, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'both' },
          ),
        );
        if (bodyEl) {
          anims.push(
            bodyEl.animate(
              [
                { transform: 'translate3d(0, 34px, 0) scale(0.94)', opacity: 0.35 },
                { transform: 'translate3d(0, -4px, 0) scale(1.015)', opacity: 1, offset: 0.7 },
                { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
              ],
              { duration: 540, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' },
            ),
          );
        }
      } else {
        const dragRef = dragDismissRef.current;
        const dragY = dragRef?.current ?? null;
        if (dragRef) dragRef.current = null;
        const sheetAnim =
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
                { duration: 260, easing: 'cubic-bezier(0.32, 0.08, 0.24, 1)', fill: 'forwards' },
              )
            : root.animate(
                [
                  { clipPath: EXPANDED_CLIP, opacity: 1 },
                  { clipPath: collapsedClip, opacity: 0.85, offset: 0.78 },
                  { clipPath: collapsedClip, opacity: 0 },
                ],
                { duration: 340, easing: 'cubic-bezier(0.32, 0.08, 0.24, 1)', fill: 'forwards' },
              );
        anims.push(sheetAnim);
        animsRef.current = anims;
        void sheetAnim.finished.then(
          () => {
            if (gen !== genRef.current) return;
            setMorphing(false);
            if (!openRef.current) setMounted(false);
          },
          () => {},
        );
        return;
      }
    }

    animsRef.current = anims;
    void Promise.allSettled(anims.map((a) => a.finished)).then(() => {
      if (gen === genRef.current) setMorphing(false);
    });
  }, [open, mounted, reducedMotion, originRef, variant]);

  useEffect(
    () => () => {
      animsRef.current.forEach((a) => a.cancel());
      animsRef.current = [];
    },
    [],
  );

  return { mounted, morphing, rootRef };
}
