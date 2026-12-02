import { describe, expect, it } from 'vitest';

import { ALL_NAV_ITEMS } from './app';
import { effectiveNavVisibility, isNavViewVisible } from './components/nav-visibility';
import { VIEW_COMPONENT } from './components/view-registry';
import { useUiStore } from './store/ui-store';

describe('rail nav order', () => {
  it('places Chats directly above Sessions, and Knowledge directly under Sessions', () => {
    const views = ALL_NAV_ITEMS.map((item) => item.view);
    const chats = views.indexOf('chats');
    expect(chats).toBeGreaterThanOrEqual(0);
    expect(views.indexOf('sessions')).toBe(chats + 1);
    expect(views.indexOf('knowledge')).toBe(chats + 2);
  });

  it('keeps the six ungrouped rows before the Workspace section: Books, Notes, Chats, Sessions, Knowledge', () => {
    expect(ALL_NAV_ITEMS.slice(0, 6).map((item) => item.view)).toEqual([
      'dashboard',
      'books',
      'notes',
      'chats',
      'sessions',
      'knowledge',
    ]);
  });

  // Twin of the deleted e2e `sync-button.spec.ts` rail assertion (Phase 116 Theme C wave 2).
  it('names the file browser Explorer, not Files or Folder, and has no Changes row', () => {
    const labels = ALL_NAV_ITEMS.map((item) => item.label);
    expect(labels).toContain('Explorer');
    expect(labels).not.toContain('Files');
    expect(labels).not.toContain('Folder');
    // The Changes view folded into the graph's working-copy panel.
    expect(labels).not.toContain('Changes');
  });

  // Twins of the rail half of the deleted e2e smoke specs (history, sessions-view, api-client-nav,
  // api-client-tree, api-client-dirty-tab, video-studio): each rail row is there, visible by default,
  // and resolves to a registered view component; the view itself is mounted by its own bridge test.
  it.each([
    ['History', 'history'],
    ['Sessions', 'sessions'],
    ['API Client', 'apiClient'],
    ['Media', 'media'],
    // Wave 7: dashboard, projects, api-client-environments/scripts, database-query-flow rail halves.
    ['Dashboard', 'dashboard'],
    ['Tasks', 'tasks'],
    ['Database', 'database'],
    ['Timeline', 'graph'],
  ] as const)('the %s rail row reaches the %s view', (label, view) => {
    const item = ALL_NAV_ITEMS.find((i) => i.label === label);
    expect(item?.view).toBe(view);
    // The store's own default, through the same filter the rail applies (no feature switched off).
    const railVisibility = effectiveNavVisibility(useUiStore.getState().navVisibility, []);
    expect(isNavViewVisible(railVisibility, view)).toBe(true);
    expect(VIEW_COMPONENT[view].Component).toBeTruthy();
  });
});
