// vitest/jsdom: DOM roles, aria state and store transitions only.
import { useFeatureTogglesStore } from '@midnite/studio-frame';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { renderView } from '../../../../test-support/render';
import { ALL_RAIL_ITEMS, RAIL_GROUPS, railItemTab, type RailNavItem } from '../../../components/nav-groups';
import { useUiStore } from '../../../store/ui-store';
import { SidebarPage } from './sidebar-page';

const settingKey = (item: RailNavItem) => {
  const tab = railItemTab(item);
  return `navVisibility.${tab === undefined ? item.view : `${item.view}/${tab}`}`;
};
/** The switch of one sidenav row — by setting key, since Books and Startup both have an "Overview". */
const switchOf = (item: RailNavItem) =>
  document.querySelector<HTMLInputElement>(`[data-setting-key="${settingKey(item)}"] input`)!;
const rowFor = (label: string) => ALL_RAIL_ITEMS.find((i) => i.label === label)!;
const renderPage = () => renderView(<SidebarPage />);

afterEach(() => {
  cleanup();
  useFeatureTogglesStore.setState({ disabled: [] });
});
beforeEach(() => {
  useUiStore.setState({ collapsedAccordionSections: [], navVisibility: {}, navGroupOrder: [], optimizerEnabled: true });
});

describe('rail nav definitions', () => {
  it('describe every row', () => {
    for (const item of ALL_RAIL_ITEMS) expect(item.description.trim().length).toBeGreaterThan(0);
  });
});

describe('Settings > Sidebar rail destinations', () => {
  it('puts the Navigation group above the rail destinations', () => {
    renderPage();
    const nav = screen.getByRole('button', { name: /^Navigation/ });
    const sidenav = screen.getByRole('button', { name: /^Sidenav/ });
    const lock = screen.getByRole('radio', { name: 'Locked open' });
    const firstSwitch = screen.getAllByRole('switch')[0]!;
    const before = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(nav.compareDocumentPosition(sidenav) & before).toBeTruthy();
    expect(lock.compareDocumentPosition(firstSwitch) & before).toBeTruthy();
  });


  // The drift guard: a sidenav row without its own switch fails here.
  it('gives every sidenav item its own switch, with its label, description and icon', () => {
    renderPage();
    for (const group of RAIL_GROUPS) {
      expect(screen.getByRole('button', { name: new RegExp(`^${group.title}`) })).toBeTruthy();
    }
    for (const item of ALL_RAIL_ITEMS) {
      const sw = switchOf(item);
      expect(sw, settingKey(item)).toBeTruthy();
      expect(sw.getAttribute('aria-label')).toBe(item.label);
      const row = sw.closest('label') as HTMLElement;
      expect(within(row).getByText(item.description)).toBeTruthy();
      // The row's leading glyph is the rail's own component: same markup.
      const expected = document.createElement('div');
      render(<item.icon aria-hidden className="h-4 w-4 shrink-0" />, { container: expected });
      expect(row.querySelector('svg')?.outerHTML).toBe(expected.querySelector('svg')?.outerHTML);
    }
    expect(screen.getByTestId('rail-destinations').querySelectorAll('[role="switch"]')).toHaveLength(ALL_RAIL_ITEMS.length);
  });

  it('folds a group with aria-expanded and persists it', () => {
    renderPage();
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
    renderPage();
    fireEvent.click(screen.getByRole('switch', { name: 'Timeline' }));
    expect(useUiStore.getState().navVisibility.graph).toBe(false);
  });
});

describe('Settings > Sidebar follows the rail', () => {
  it('switches one Media row without touching the others', () => {
    renderPage();
    fireEvent.click(switchOf(rowFor('Images')));
    expect(useUiStore.getState().navVisibility).toEqual({ 'media/image': false });
    expect(switchOf(rowFor('Images')).checked).toBe(false);
    expect(switchOf(rowFor('Audio')).checked).toBe(true);
    expect(screen.queryByRole('switch', { name: 'Media' })).toBeNull();
  });

  it('shows every row of a saved "Media hidden" as off, and turning one on shows just that one', () => {
    useUiStore.setState({ navVisibility: { media: false } });
    renderPage();
    const media = ALL_RAIL_ITEMS.filter((i) => i.view === 'media');
    expect(media.map((i) => switchOf(i).checked)).toEqual([false, false, false, false, false]);
    fireEvent.click(switchOf(rowFor('Audio')));
    expect(media.filter((i) => switchOf(i).checked).map((i) => i.label)).toEqual(['Audio']);
  });

  it('counts hidden rows, and Show all destinations brings them back', () => {
    useUiStore.setState({ navVisibility: { media: false, tests: false } });
    renderPage();
    // Five Media rows and Tests.
    expect(screen.getByRole('button', { name: /^Sidenav/ }).textContent).toContain('6');
    fireEvent.click(screen.getByRole('button', { name: 'Show all destinations' }));
    expect(useUiStore.getState().navVisibility).toEqual({});
  });

  it('disables a row whose feature is off, says why, and keeps the choice', () => {
    useFeatureTogglesStore.setState({ disabled: ['tests'] });
    renderPage();
    const sw = switchOf(rowFor('Tests'));
    expect(sw.disabled).toBe(true);
    expect(sw.checked).toBe(true);
    expect(sw.closest('label')!.textContent).toContain('Switched off in Settings ▸ Features');
    expect(useUiStore.getState().navVisibility).toEqual({});
  });

  it('disables the Optimizer row until the Optimizer is switched on', () => {
    useUiStore.setState({ optimizerEnabled: false });
    renderPage();
    expect(switchOf(rowFor('Optimizer')).disabled).toBe(true);
  });

  it('lists the groups in the order dragged on the rail', () => {
    useUiStore.setState({ navGroupOrder: ['startup', 'git'] });
    const { container } = renderPage();
    const keys = [...container.querySelectorAll('[data-rail-group]')].map((el) => el.getAttribute('data-rail-group'));
    expect(keys.slice(0, 3)).toEqual(['startup', 'git', 'workspace']);
  });
});
