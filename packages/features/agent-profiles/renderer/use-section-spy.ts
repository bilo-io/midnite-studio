import { useEffect, useRef, useState } from 'react';

import { panelOf, scrollPanelTo } from './panel-scroll';

/** A section counts as reached once its heading is within this many pixels of the panel's top. */
const REACHED_PX = 48;

/**
 * Which section the panel is showing, and a `select` that scrolls the panel to one. A clicked entry
 * stays highlighted until the user scrolls themselves, because a last short section can never reach
 * the top of the panel.
 */
export function useSectionSpy(ids: readonly string[], offset: number): { current: string; select: (id: string) => void } {
  const [current, setCurrent] = useState(ids[0]!);
  const held = useRef(false);

  useEffect(() => {
    const panel = panelOf(document.getElementById(ids[0]!));
    if (!panel) return undefined;
    const onScroll = (): void => {
      if (held.current) return;
      const top = panel.getBoundingClientRect().top;
      let next = ids[0]!;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top - top <= REACHED_PX) next = id;
      }
      if (panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1 && panel.scrollTop > 0) next = ids[ids.length - 1]!;
      setCurrent(next);
    };
    const release = (): void => {
      held.current = false;
    };
    const inputs = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
    panel.addEventListener('scroll', onScroll, { passive: true });
    for (const type of inputs) panel.addEventListener(type, release, { passive: true });
    return () => {
      panel.removeEventListener('scroll', onScroll);
      for (const type of inputs) panel.removeEventListener(type, release);
    };
  }, [ids]);

  const select = (id: string): void => {
    const el = document.getElementById(id);
    if (!el) return;
    held.current = true;
    setCurrent(id);
    el.focus({ preventScroll: true });
    scrollPanelTo(el, offset);
  };

  return { current, select };
}
