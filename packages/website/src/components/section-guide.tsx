import { useEffect, useRef, useState } from 'react';
import { LuChevronDown, LuChevronUp } from 'react-icons/lu';

import { useReducedMotion } from '../hooks/use-reduced-motion';

export type GuideStop = { id: string; label: string };

/** Seconds on one section with no scrolling before the guide starts bobbing: a hint to keep going. */
const NUDGE_AFTER_MS = 12_000;

/**
 * The landing page's paginated-scroll guide, after bilo.dev's: a dot rail on
 * the right edge (desktop) with one dot per section, and a pill at the bottom
 * left naming the section in view that jumps to the next one (back to the top
 * from the last). The pill springs with scroll momentum and, after twelve idle
 * seconds, bobs downwards. Docking itself lives in `useSectionDock`. Both are
 * tablet-and-up: on a phone the page is swiped through natively, and the pill
 * would sit on top of the suite carousel's controls.
 *
 * Ported from `bilo-io/bilo`, `src/components/cv/SectionGuide.tsx`; the stops
 * come from the section registry rather than a list of their own.
 */
export const SectionGuide = ({ stops }: { stops: readonly GuideStop[] }) => {
  const reducedMotion = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [nudge, setNudge] = useState(false);
  const orbWrapRef = useRef<HTMLDivElement>(null);

  // Which section is in the middle band of the screen.
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const els = stops.map((s) => document.getElementById(s.id)).filter((el): el is HTMLElement => !!el);
    if (!els.length) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const idx = stops.findIndex((s) => s.id === entry.target.id);
          if (idx !== -1) setActiveIndex(idx);
        }
      },
      { rootMargin: '-40% 0px -45% 0px', threshold: 0 },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [stops]);

  // Scroll-momentum spring for the pill (a CSS variable only, no React state per frame).
  useEffect(() => {
    const el = orbWrapRef.current;
    if (!el || reducedMotion) return;
    let lastY = window.scrollY;
    let offset = 0;
    let velocity = 0;
    let raf: number | null = null;
    const tick = () => {
      velocity = (velocity - offset * 0.14) * 0.78;
      offset += velocity;
      if (Math.abs(offset) < 0.08 && Math.abs(velocity) < 0.08) {
        offset = 0;
        velocity = 0;
        el.style.setProperty('--orb-y', '0px');
        raf = null;
        return;
      }
      el.style.setProperty('--orb-y', `${offset.toFixed(2)}px`);
      raf = requestAnimationFrame(tick);
    };
    const onScroll = () => {
      const y = window.scrollY;
      const delta = Math.max(-28, Math.min(28, y - lastY));
      lastY = y;
      velocity += delta * 0.22;
      offset = Math.max(-14, Math.min(14, offset));
      if (raf === null && !document.hidden) raf = requestAnimationFrame(tick);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf !== null) cancelAnimationFrame(raf);
      el.style.removeProperty('--orb-y');
    };
  }, [reducedMotion]);

  // Twelve idle seconds on one section: nudge. Scrolling, a new section or a hidden tab restarts
  // the wait; never at the end of the page. A ref timestamp and a once-a-second check.
  const lastActivity = useRef(Date.now());
  useEffect(() => {
    lastActivity.current = Date.now();
    setNudge(false);
    if (reducedMotion) return;
    const touch = () => {
      lastActivity.current = Date.now();
    };
    const check = () => {
      if (document.hidden) touch();
      const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      const idle = Date.now() - lastActivity.current >= NUDGE_AFTER_MS;
      setNudge(idle && !atEnd && activeIndex < stops.length - 1);
    };
    const id = window.setInterval(check, 1000);
    window.addEventListener('scroll', touch, { passive: true });
    document.addEventListener('visibilitychange', touch);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('scroll', touch);
      document.removeEventListener('visibilitychange', touch);
    };
  }, [activeIndex, reducedMotion, stops.length]);

  const scrollTo = (idx: number) => {
    const target = stops[idx];
    if (!target) return;
    document.getElementById(target.id)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
  };

  if (!stops.length) return null;
  const isLast = activeIndex >= stops.length - 1;
  const nextIndex = isLast ? 0 : activeIndex + 1;
  const active = stops[activeIndex] ?? stops[0]!;

  return (
    <>
      <div
        ref={orbWrapRef}
        className="ws-guide-wrap pointer-events-none fixed bottom-5 left-6 z-40 hidden md:block"
        data-nudge={nudge ? '' : undefined}
      >
        <button
          type="button"
          onClick={() => scrollTo(nextIndex)}
          aria-label={isLast ? 'Back to the top' : `Next section: ${stops[nextIndex]!.label}`}
          className="group pointer-events-auto flex items-center gap-2 rounded-full border border-line/70 bg-bg-elevated/75 px-3 py-1.5 text-xs text-fg-muted shadow-lg backdrop-blur-md transition-colors hover:border-fg/30 hover:text-fg"
        >
          <span className="ws-guide-orb h-4 w-4 shrink-0 rounded-full transition-transform duration-base group-hover:scale-110" aria-hidden="true" />
          <span className="max-w-[calc(100vw-11rem)] truncate font-mono text-[0.68rem] tracking-wide">{active.label}</span>
          {isLast ? (
            <LuChevronUp className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
          ) : (
            <LuChevronDown className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
          )}
        </button>
      </div>

      <nav aria-label="Page sections" className="fixed right-4 top-1/2 z-40 hidden -translate-y-1/2 flex-col items-center gap-2 md:flex">
        {stops.map((s, i) => {
          const current = i === activeIndex;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => scrollTo(i)}
              aria-label={`Jump to ${s.label}`}
              aria-current={current ? 'location' : undefined}
              title={s.label}
              className="group flex h-4 w-4 items-center justify-center rounded-full"
            >
              <span className={`ws-guide-dot${current ? ' ws-guide-dot--on' : ''}`} />
            </button>
          );
        })}
      </nav>
    </>
  );
};
