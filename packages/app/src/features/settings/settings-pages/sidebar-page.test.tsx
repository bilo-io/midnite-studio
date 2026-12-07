// vitest/jsdom: DOM roles, aria state and store transitions only.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CORE_NAV_ITEMS, RAIL_GROUPS } from '../../../components/nav-groups';
import { RAIL_VIEW_IDS } from '../../../components/nav-visibility';
import { useUiStore } from '../../../store/ui-store';
import { settingsRowsFor, SidebarPage } from './sidebar-page';

// One settings row per view: the four Media rows share one "Media" switch.
const ALL_ITEMS = [...CORE_NAV_ITEMS, ...RAIL_GROUPS.flatMap((g) => settingsRowsFor(g.items))];

afterEach(cleanup);
beforeEach(() => {
  useUiStore.setState({ collapsedAccordionSections: [], navVisibility: {}, navGroupOrder: [] });
});

describe('rail nav definitions', () => {
  it('cover exactly the visibility list, in order, each with a description', () => {
    expect(ALL_ITEMS.map((i) => i.view)).toEqual([...RAIL_VIEW_IDS]);
    for (const item of ALL_ITEMS) expect(item.description.trim().length).toBeGreaterThan(0);
  });
});

describe('Settings > Sidebar rail destinations', () => {
  it('puts the Navigation group above the rail destinations', () => {
    render(<SidebarPage />);
    const nav = screen.getByRole('button', { name: /^Navigation/ });
    const sidenav = screen.getByRole('button', { name: /^Sidenav/ });
    const lock = screen.getByRole('radio', { name: 'Locked open' });
    const firstSwitch = screen.getAllByRole('switch')[0]!;
    const before = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(nav.compareDocumentPosition(sidenav) & before).toBeTruthy();
    expect(lock.compareDocumentPosition(firstSwitch) & before).toBeTruthy();
  });


  it('lists every group and item with its description and the rail icon', () => {
    const { container } = render(<SidebarPage />);
    for (const group of RAIL_GROUPS) {
      expect(screen.getByRole('button', { name: new RegExp(`^${group.title}`) })).toBeTruthy();
    }
    for (const item of ALL_ITEMS) {
      const sw = screen.getByRole('switch', { name: item.label });
      const row = sw.closest('label') as HTMLElement;
      expect(within(row).getByText(item.description)).toBeTruthy();
      // The row's leading glyph is the rail's own component: same markup.
      const expected = document.createElement('div');
      render(<item.icon aria-hidden className="h-4 w-4 shrink-0" />, { container: expected });
      expect(row.querySelector('svg')?.outerHTML).toBe(expected.querySelector('svg')?.outerHTML);
    }
    expect(container).toBeTruthy();
  });

  it('folds a group with aria-expanded and persists it', () => {
    render(<SidebarPage />);
    const group = RAIL_GROUPS[2]!;
    const header = screen.getByRole('button', { name: new RegExp(`^${group.title}`) });
    expect(header.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(useUiStore.getState().collapsedAccordionSections).toContain(
      `settings-rail-groups:${group.key}`,
    );
    fireEvent.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('true');
  });

  it('still toggles visibility', () => {
    render(<SidebarPage />);
    fireEvent.click(screen.getByRole('switch', { name: 'Timeline' }));
    expect(useUiStore.getState().navVisibility.graph).toBe(false);
  });
});

describe('Settings > Sidebar follows the rail', () => {
  it('shows one Media switch for the four Media rows', () => {
    render(<SidebarPage />);
    expect(screen.getAllByRole('switch', { name: 'Media' })).toHaveLength(1);
    expect(screen.queryByRole('switch', { name: 'Documents' })).toBeNull();
  });

  it('lists the groups in the order dragged on the rail', () => {
    useUiStore.setState({ navGroupOrder: ['startup', 'git'] });
    const { container } = render(<SidebarPage />);
    const keys = [...container.querySelectorAll('[data-rail-group]')].map((el) => el.getAttribute('data-rail-group'));
    expect(keys.slice(0, 3)).toEqual(['startup', 'git', 'workspace']);
  });
});
