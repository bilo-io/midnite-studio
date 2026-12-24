import { useEffect, useState, type RefObject } from 'react';

import { useFrameChrome } from '@midnite/studio-frame';
import type { PageWindowRole } from '@midnite/studio-shared';

/** The host's detach mark, resolved through the installed chrome (a host with no pop-outs draws its own). */
export function PageDetachMark({ role }: { role: PageWindowRole }) {
  const { PageDetachMark: Impl } = useFrameChrome();
  return <Impl role={role} />;
}

/** The focus ring every interactive element on this page wears. */
export const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background';

/** A secondary button. */
export const BUTTON = `inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs hover:bg-muted disabled:pointer-events-none disabled:opacity-50 ${FOCUS_RING}`;

/** A button that removes something: neutral at rest, red on hover. */
export const DANGER_BUTTON = `inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs text-rose-500 hover:border-rose-500/40 hover:bg-rose-500/10 disabled:pointer-events-none disabled:opacity-50 ${FOCUS_RING}`;

/** A text input. */
export const INPUT = `rounded-md border border-border bg-background px-2 py-1 text-xs ${FOCUS_RING}`;

/**
 * The controls of a scrolling tab, held at the top of the panel while its content scrolls under them.
 * The negative margins cover the panel's own padding, so nothing shows through above or beside the bar.
 */
export const STICKY_BAR = 'sticky top-0 z-10 -mx-4 -mt-4 border-b border-border bg-background px-4 py-3';

/**
 * The width of the element `ref` points at, kept current by a `ResizeObserver`. `Infinity` until
 * measured, and in jsdom where nothing has a size, so a test sees the widest layout.
 */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState<number>(Number.POSITIVE_INFINITY);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    setWidth(el.getBoundingClientRect().width || Number.POSITIVE_INFINITY);
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width;
      if (typeof next === 'number' && next > 0) setWidth(next);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}
