import { useEffect } from 'react';

/** Keys that scroll the page when focus is not in a control that handles them itself. */
const SCROLL_KEYS = new Set(['PageDown', 'PageUp', ' ', 'ArrowDown', 'ArrowUp', 'Home', 'End']);
/** How long after the last wheel or key input a settling scroll still counts as the user's. */
const INPUT_WINDOW_MS = 800;
/** Touch momentum can coast for a few seconds after the finger lifts. */
const TOUCH_WINDOW_MS = 3000;
/** Fallback for browsers without `scrollend`: the scroll is over after this much quiet. */
const SETTLE_MS = 140;
/** Inside a tall section, its edge ahead docks only within this share of the visible height. */
const EDGE_REACH = 0.3;
/** A section this many screens high has its bottom edge as a dock too. */
const TALL = 1.25;
/** Edges ahead in the scroll direction count as this much closer. */
const AHEAD_BIAS = 0.5;

/**
 * Ported from bilo.dev (`bilo-io/bilo`, `src/hooks/use-section-dock.ts`); keep the two in step.
 *
 * Docks the landing page's sections when a scroll the user made comes to rest: the nearest
 * section top settles under the nav bar (a tall section's bottom may settle on the screen's
 * bottom edge instead). Inside a tall section only a near edge ahead docks; nothing else moves,
 * under reduced motion, or after scrolls the page made itself (nav links, the section guide, focus).
 * No React state: listeners and one `scrollTo`.
 */
export function useSectionDock(selector: string) {
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let lastInput = 0;
    let inputWindow = INPUT_WINDOW_MS;
    let touching = false;
    let lastY = window.scrollY;
    let direction = 0;
    let settle = 0;
    let lastScrollAt = 0;

    const markInput = (windowMs: number) => {
      lastInput = performance.now();
      inputWindow = windowMs;
    };
    const onWheel = () => markInput(INPUT_WINDOW_MS);
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !SCROLL_KEYS.has(e.key)) return;
      const t = e.target as HTMLElement | null;
      // On a control the key is the control's (Space presses a button), not the page's.
      if (t && t !== document.body && t.closest('input, textarea, select, button, a, summary, [contenteditable], [role="slider"], [role="listbox"], [role="menu"], [role="tab"]')) return;
      markInput(INPUT_WINDOW_MS);
    };
    // Only a touch that scrolled counts: a tap on a link or the section guide is the page's scroll.
    let touchY = 0;
    let swiped = false;
    const onTouchStart = (e: TouchEvent) => {
      touching = true;
      swiped = false;
      touchY = e.touches[0]?.clientY ?? 0;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (Math.abs((e.touches[0]?.clientY ?? touchY) - touchY) > 10) swiped = true;
    };
    const onTouchEnd = () => {
      touching = false;
      if (swiped) markInput(TOUCH_WINDOW_MS);
    };

    const dock = () => {
      if (touching || reduced.matches) return;
      if (performance.now() - lastInput > inputWindow) return;
      // An earlier scroll's end arriving just after a key press: the key's own scroll has not
      // started yet, and docking now would cut it short. Its own scrollend comes later.
      if (lastInput > lastScrollAt) return;
      lastInput = 0; // one dock per gesture; the dock's own scroll must not trigger another

      const pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      const vh = window.innerHeight;
      const view = vh - pad;
      const rects = Array.from(document.querySelectorAll<HTMLElement>(selector), (el) => el.getBoundingClientRect());
      if (!rects.length) return;
      // Scrolled down past the last section, onto the footer: that is a resting place of its own.
      if (direction > 0 && rects[rects.length - 1]!.bottom < vh - 1) return;

      let best: number;
      // Inside a section taller than the screen: dock only to its edge ahead, and only when it is
      // close, so reading down (or up) through it in small steps is never pulled back.
      const tall = rects.find((r) => r.height > view * TALL && r.top < pad - 1 && r.bottom > vh + 1);
      if (tall) {
        if (direction === 0) return;
        best = direction > 0 ? tall.bottom - vh : tall.top - pad;
        if (Math.abs(best) > view * EDGE_REACH) return;
      } else {
        // Between sections: settle on the nearest dock, favouring the one ahead. The first
        // section docks at the very top of the page.
        best = 0;
        let bestScore = Infinity;
        const maxScroll = document.documentElement.scrollHeight - vh;
        // The very bottom (the footer after the last section) is a dock too.
        const bottom = maxScroll - window.scrollY;
        if (bottom > 0 && bottom < view) {
          bestScore = bottom * (direction > 0 ? AHEAD_BIAS : 1);
          best = bottom;
        }
        rects.forEach((r, i) => {
          const edges = [i === 0 ? -window.scrollY : r.top - pad];
          // A bottom edge is a dock only for a section clearly taller than the screen; one just
          // over (the hero) would dock with the next section's top on the screen's bottom edge.
          if (r.height > view * TALL) edges.push(r.bottom - vh);
          for (const delta of edges) {
            const ahead = direction !== 0 && Math.sign(delta) === direction;
            const score = Math.abs(delta) * (ahead ? AHEAD_BIAS : 1);
            if (score < bestScore) {
              bestScore = score;
              best = delta;
            }
          }
        });
      }
      const max = document.documentElement.scrollHeight - vh;
      const top = Math.min(max, Math.max(0, window.scrollY + best));
      if (Math.abs(top - window.scrollY) < 2) return;
      window.scrollTo({ top, behavior: 'smooth' });
    };

    const hasScrollEnd = 'onscrollend' in window;
    const onScroll = () => {
      lastScrollAt = performance.now();
      const y = window.scrollY;
      if (y !== lastY) direction = Math.sign(y - lastY);
      lastY = y;
      if (!hasScrollEnd) {
        window.clearTimeout(settle);
        settle = window.setTimeout(dock, SETTLE_MS);
      }
    };

    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('keydown', onKey);
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    if (hasScrollEnd) window.addEventListener('scrollend', dock);
    return () => {
      window.clearTimeout(settle);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('scrollend', dock);
    };
  }, [selector]);
}
