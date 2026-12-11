import { describe, expect, it } from 'vitest';

import { ALL_NAV_ITEMS } from './app';
import { railItemHref } from './components/nav-groups';
import { effectiveNavVisibility, isNavViewVisible } from './components/nav-visibility';
import { VIEW_COMPONENT } from './components/view-registry';
import { pathForView, useUiStore, viewForPath } from './store/ui-store';

describe('rail nav order', () => {
  it('opens with Dashboard at the top', () => {
    expect(ALL_NAV_ITEMS.slice(0, 1).map((item) => item.view)).toEqual(['dashboard']);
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
    ['Documents', 'media'],
    ['Images', 'media'],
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

// Twins of the deleted e2e `nav-shell.spec.ts` rail tests (Phase 116 Theme C wave C4). The rail's
// links are `pathForView(item.view)` over `ALL_NAV_ITEMS`, and the shell's own `aria-current` is
// `activePath === href`, so the table and the path round trip are what the DOM test was reading.
describe('the rail as the app\'s table of contents', () => {
  const railVisibility = () => effectiveNavVisibility(useUiStore.getState().navVisibility, []);

  it('carries every view, Dashboard first and ungrouped, in the order the user reads them', () => {
    // The rows on the rail by default: the store's own visibility filter, as `app.tsx` applies it.
    const hrefs = ALL_NAV_ITEMS.filter((item) => isNavViewVisible(railVisibility(), item.view)).map(railItemHref);
    expect(hrefs[0]).toBe('/dashboard');
    expect(hrefs).toEqual([
      // Pinned
      '/dashboard',
      // Workspace
      '/files',
      '/search',
      '/sessions',
      '/optimizer',
      '/monitor',
      '/vanguard',
      '/vault',
      // Mind
      '/notes',
      '/capture',
      '/knowledge',
      // Agents
      '/agents',
      '/councils',
      '/workflows',
      '/prompts',
      '/chats',
      '/models',
      // Git
      '/tasks',
      '/graph',
      '/actions',
      '/reviews',
      '/history',
      '/git-host',
      // Coder
      '/tests',
      '/database',
      '/apiClient',
      // Media: Library at top + four tabs of one view
      '/media/library',
      '/media/doc',
      '/media/image',
      '/media/audio',
      '/media/video',
      // Money (Books tabs)
      '/books/overview',
      '/books/journal',
      '/books/accounts',
      '/books/reports',
      '/books/tax',
      '/books/import',
      // Startup (tabs)
      '/startup/projections',
      '/startup/overview',
      '/startup/roadmap',
      '/startup/runway',
      '/startup/updates',
      '/startup/invoices',
      '/startup/vendors',
      // GameDev
      '/assets',
      '/environments',
      '/game-engine',
      // Science
      '/science/notebooks',
      '/science/templates',
      // Health
      '/health/today',
      '/health/biometrics',
      '/health/nutrition',
      '/health/workouts',
      '/health/progress',
      // Browser
      '/browser',
    ]);
  });

  it('labels the rows the user looks for, and keeps Settings and Lock screen off the workspace links', () => {
    const labels = ALL_NAV_ITEMS.map((item) => item.label);
    for (const label of [
      'Dashboard',
      'Journal',
      'Notes',
      'Chats',
      'Knowledge',
      'Explorer',
      'Search',
      'Monitor',
      'Vault',
      'Capture',
      'Guardian',
      'Tests',
      'Database',
      'API Client',
      'Tasks',
      'Timeline',
      'Actions',
      'Reviews',
      'History',
      'Councils',
      'Graphs',
      'Prompts',
      'Self-Hosted',
      'Documents',
      'Images',
      'Audio',
      'Video',
      'Sessions',
    ]) {
      expect(labels, label).toContain(label);
    }
    // Settings and Lock screen are footer buttons, not links in `nav`.
    expect(labels).not.toContain('Settings');
    expect(labels).not.toContain('Lock screen');
  });

  it('gives each view its own path, none of them answering as the graph except Timeline', () => {
    for (const label of ['Dashboard', 'Explorer', 'Actions', 'Tests', 'Reviews', 'Timeline']) {
      const item = ALL_NAV_ITEMS.find((i) => i.label === label);
      expect(item, label).toBeDefined();
      // The rail marks a row current by `activePath === pathForView(view)`; the round trip is what makes that reachable.
      expect(viewForPath(pathForView(item!.view)), label).toBe(item!.view);
      if (label !== 'Timeline') expect(item!.view, label).not.toBe('graph');
    }
  });
});

