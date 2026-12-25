import { isReducedMotion } from '@midnite/studio-frame';

/** The tab panel an element lives in: the one element this page is allowed to scroll. */
export const panelOf = (el: Element | null): HTMLElement | null => el?.closest<HTMLElement>('[role="tabpanel"]') ?? null;

/**
 * Bring `target` to the top of its tab panel. Never `scrollIntoView`: that scrolls every scrollable
 * ancestor, `overflow: hidden` ones included, and takes the page header and status bar with it.
 */
export function scrollPanelTo(target: HTMLElement, offset = 8): void {
  const panel = panelOf(target);
  if (!panel) return;
  const top = panel.scrollTop + target.getBoundingClientRect().top - panel.getBoundingClientRect().top - offset;
  panel.scrollTo?.({ top, behavior: isReducedMotion() ? 'auto' : 'smooth' });
}
