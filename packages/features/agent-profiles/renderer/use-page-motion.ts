import { useLayoutEffect, useRef, type RefObject } from 'react';

import { isReducedMotion, REVEAL_MS } from '@midnite/studio-frame';

/** How far a page travels in, and how far apart its fields start. */
const SLIDE_PX = 24;
const CASCADE_STEP_MS = 35;
/** Fields past this one start together, so a long page is not slow to arrive. */
const CASCADE_MAX = 8;

/**
 * The wizard's page transition: the new page slides in from the side of the move and fades, then its
 * fields rise in a short cascade. Script-driven (Web Animations) so it works in every host that
 * mounts this feature; under reduced motion nothing moves. Nothing is left applied afterwards, and a
 * page replaced mid-flight takes its animations with it.
 */
export function usePageMotion(page: RefObject<HTMLElement | null>, key: string, direction: 1 | -1): void {
  const shown = useRef(key);
  useLayoutEffect(() => {
    if (shown.current === key) return;
    shown.current = key;
    const el = page.current;
    if (!el?.animate || isReducedMotion()) return;
    el.animate(
      [
        { opacity: 0, transform: `translateX(${SLIDE_PX * direction}px)` },
        { opacity: 1, transform: 'translateX(0)' },
      ],
      { duration: REVEAL_MS, easing: 'ease-out' },
    );
    el.querySelectorAll<HTMLElement>(':scope > section > *').forEach((field, index) => {
      field.animate(
        [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: REVEAL_MS, delay: Math.min(index, CASCADE_MAX) * CASCADE_STEP_MS, easing: 'ease-out', fill: 'backwards' },
      );
    });
  }, [page, key, direction]);
}
