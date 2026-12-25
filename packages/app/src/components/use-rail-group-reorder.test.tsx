// vitest/jsdom: the delegated drag and keyboard handlers against the real `@bilo-io/shell` rail markup.
// Drag is driven with synthetic DragEvents (jsdom has no layout, so the pointer's half is set by clientY
// against a stubbed rect); what a real pointer drag looks like is the verification screenshot's job.
import { AppFrame, type NavConfig } from '@bilo-io/shell';
import { ThemeProvider } from '@bilo-io/ui/theme';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useUiStore } from '../store/ui-store';
import { CORE_GROUP_KEY, normalizeRailGroupOrder, orderRailGroups } from './nav-groups';
import { railHeaderKey, useRailGroupReorder } from './use-rail-group-reorder';

function Rail({ empty = [] }: { empty?: readonly string[] }) {
  useRailGroupReorder();
  const order = useUiStore((s) => s.navGroupOrder);
  const nav: NavConfig = {
    sections: [
      { key: CORE_GROUP_KEY, title: 'Core', items: [{ href: '/dashboard', label: 'Dashboard' }] },
      ...orderRailGroups(order).filter((g) => !empty.includes(g.key)).map((g) => ({
        key: g.key,
        title: g.title,
        items: g.items.map((i) => ({ href: `/${i.view}/${i.label}`, label: i.label })),
      })),
    ],
  };
  return (
    <ThemeProvider>
      <AppFrame nav={nav} activePath="/dashboard" navMode="expanded" navLabel="Views">
        <div />
      </AppFrame>
    </ThemeProvider>
  );
}

const header = (key: string) =>
  document.querySelector<HTMLElement>(`nav[aria-label="Views"] [aria-controls="nav-section-${key}"]`)!;
const section = (key: string) => header(key).parentElement!;
const order = () => normalizeRailGroupOrder(useUiStore.getState().navGroupOrder);

function drag(type: string, target: Element, clientY = 0): void {
  const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(event, 'clientY', { value: clientY });
  Object.defineProperty(event, 'dataTransfer', {
    value: { setData: vi.fn(), effectAllowed: 'none', dropEffect: 'none' },
  });
  act(() => {
    target.dispatchEvent(event);
  });
}

beforeEach(() => {
  useUiStore.setState({ navGroupOrder: [], collapsedNavSections: [] });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    top: 0,
    height: 100,
    bottom: 100,
    left: 0,
    right: 100,
    width: 100,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useRailGroupReorder', () => {
  it("reads a section key off the shell's own header markup", () => {
    render(<Rail />);
    expect(railHeaderKey(header('git'))).toBe('git');
    expect(railHeaderKey(header('git').querySelector('span'))).toBe('git');
    expect(railHeaderKey(document.body)).toBeNull();
  });

  it('arms category headers as draggable, never Core', () => {
    render(<Rail />);
    fireEvent.pointerOver(header('media'));
    fireEvent.pointerOver(header(CORE_GROUP_KEY));
    expect(header('media').draggable).toBe(true);
    expect(header('media').getAttribute('aria-keyshortcuts')).toBe('Alt+ArrowUp Alt+ArrowDown');
    expect(header(CORE_GROUP_KEY).draggable).toBe(false);
  });

  it('drops a dragged group before the section in the upper half, after it in the lower half', () => {
    render(<Rail />);
    drag('dragstart', header('media'));
    drag('dragover', section('mind'), 10);
    expect(section('mind').getAttribute('data-rail-drop')).toBe('before');
    drag('drop', section('mind'), 10);
    expect(order().slice(0, 3)).toEqual(['workspace', 'media', 'mind']);
    expect(section('mind').hasAttribute('data-rail-drop')).toBe(false);

    drag('dragstart', header('workspace'));
    drag('drop', section('git').querySelector('a')!, 90);
    expect(order().slice(0, 5)).toEqual(['media', 'mind', 'agents', 'git', 'workspace']);
  });

  it('puts a group dropped on Core first, and Core stays at the top of the rail', () => {
    render(<Rail />);
    drag('dragstart', header('gamedev'));
    drag('drop', section(CORE_GROUP_KEY), 90);
    expect(order()[0]).toBe('gamedev');
    const keys = [...document.querySelectorAll('nav[aria-label="Views"] [aria-controls^="nav-section-"]')].map((el) =>
      railHeaderKey(el),
    );
    expect(keys.slice(0, 2)).toEqual([CORE_GROUP_KEY, 'gamedev']);
  });

  it('ignores a drag that did not start on a category header', () => {
    render(<Rail />);
    drag('dragstart', header(CORE_GROUP_KEY));
    drag('drop', section('git'), 10);
    expect(useUiStore.getState().navGroupOrder).toEqual([]);
  });

  it('moves the focused group one place with Alt+ArrowUp / Alt+ArrowDown, and leaves rows alone', () => {
    render(<Rail />);
    fireEvent.keyDown(header('git'), { key: 'ArrowUp', altKey: true });
    expect(order().slice(0, 4)).toEqual(['workspace', 'mind', 'git', 'agents']);
    fireEvent.keyDown(header('git'), { key: 'ArrowDown', altKey: true });
    expect(order().slice(0, 4)).toEqual(['workspace', 'mind', 'agents', 'git']);
    // No modifier, an edge, or Core: nothing moves.
    fireEvent.keyDown(header('git'), { key: 'ArrowUp' });
    fireEvent.keyDown(header('workspace'), { key: 'ArrowUp', altKey: true });
    fireEvent.keyDown(header(CORE_GROUP_KEY), { key: 'ArrowDown', altKey: true });
    expect(order().slice(0, 4)).toEqual(['workspace', 'mind', 'agents', 'git']);
  });

  it('steps over a group that is off the rail, which keeps its place', () => {
    render(<Rail empty={['mind']} />);
    fireEvent.keyDown(header('agents'), { key: 'ArrowUp', altKey: true });
    expect(order().slice(0, 3)).toEqual(['agents', 'workspace', 'mind']);
  });
});
