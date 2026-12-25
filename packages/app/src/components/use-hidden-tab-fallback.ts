import { useEffect } from 'react';

import { useBooksUi } from '../compose/books/books-ui-store';
import { useHealthUi } from '../features/health/health-ui-store';
import { useScienceUi } from '../features/science/science-ui-store';
import { useStartupUi } from '../features/startup/startup-ui-store';
import { useUiStore } from '../store/ui-store';
import { RAIL_GROUPS, railItemTab } from './nav-groups';
import { isNavItemVisible, type NavVisibility } from './nav-visibility';

/**
 * The tab to move to when the remembered one has been switched off in Settings ▸ Sidebar: the view's first shown
 * row. `null` leaves it alone — it is shown, it has no rail row (Media's Maps), or the whole view is hidden.
 */
export function fallbackTab(navVisibility: NavVisibility, view: string, current: string): string | null {
  const rows = RAIL_GROUPS.flatMap((group) => group.items).filter((item) => item.view === view);
  const row = rows.find((item) => railItemTab(item) === current);
  if (row === undefined || isNavItemVisible(navVisibility, row.view, current)) return null;
  const next = rows.find((item) => isNavItemVisible(navVisibility, item.view, railItemTab(item)));
  return next ? railItemTab(next)! : null;
}

/**
 * A tabbed view comes back on the tab it was last on. When that row is switched off, move to one that is still on,
 * so the view doesn't open on a page the sidenav no longer lists. Runs when the switches change (and at launch),
 * never on a tab change: a link or command that names a hidden tab still opens it.
 */
export function useHiddenTabFallback(): void {
  const navVisibility = useUiStore((s) => s.navVisibility);
  useEffect(() => {
    const move = <T extends string>(view: string, current: T, set: (tab: T) => void) => {
      const next = fallbackTab(navVisibility, view, current);
      if (next !== null) set(next as T);
    };
    move('media', useUiStore.getState().mediaTab, useUiStore.getState().setMediaTab);
    move('books', useBooksUi.getState().tab, useBooksUi.getState().setTab);
    move('startup', useStartupUi.getState().tab, useStartupUi.getState().setTab);
    // `setScienceView`, not `setTab`: the latter would also pull the user out of the Simulator section.
    move('science', useScienceUi.getState().scienceView, useScienceUi.getState().setScienceView);
    move('health', useHealthUi.getState().tab, useHealthUi.getState().setTab);
  }, [navVisibility]);
}
