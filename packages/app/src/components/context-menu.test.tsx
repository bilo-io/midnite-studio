import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ContextMenu, filterMenuItems, type MenuItem } from './context-menu';
import { useUiStore } from '../store/ui-store';

/**
 * A loaded browser tab's page is an Electron `WebContentsView` — an
 * OS-composited layer that paints above the whole renderer window regardless
 * of DOM `z-index`. The only way a portalled overlay like `ContextMenu` can
 * appear above it is by registering as an occluder, which hides that native
 * view for as long as the overlay is open (see `use-browser-bounds.ts`).
 */
describe('ContextMenu occluder registration', () => {
  afterEach(cleanup);

  it('increments occluders on mount and decrements on unmount', () => {
    expect(useUiStore.getState().occluders).toBe(0);

    const { unmount } = render(
      <ContextMenu
        position={{ x: 0, y: 0 }}
        items={[{ label: 'Reload', onSelect: () => {} }]}
        onClose={() => {}}
      />,
    );

    expect(useUiStore.getState().occluders).toBe(1);

    unmount();

    expect(useUiStore.getState().occluders).toBe(0);
  });
});

/**
 * Phase 62 Theme B — Escape is delivered by the shared dismissal stack, and the
 * menu's own callback holds the two-step rule: an open submenu is a surface of
 * its own, so it closes first and the menu survives the keypress.
 */
describe('ContextMenu Escape', () => {
  afterEach(cleanup);

  const items = [
    { label: 'Copy', onSelect: () => {} },
    { label: 'Open with', submenu: [{ label: 'Editor', onSelect: () => {} }] },
  ];

  it('closes an open submenu first, and the menu only once there is none', () => {
    const onClose = vi.fn();
    render(<ContextMenu position={{ x: 0, y: 0 }} items={items} onClose={onClose} />);

    // Hover is what opens a submenu here — there is no click affordance.
    fireEvent.mouseEnter(screen.getByText('Open with').closest('div.relative')!);
    expect(screen.queryByText('Editor')).not.toBeNull();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('Editor')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

/**
 * Phase 68 Theme C — the menu has always declared `role="menu"` and
 * `role="menuitem"`; these are the keyboard half of that contract, which it
 * advertised for its whole life and did not implement.
 */
describe('ContextMenu keyboard navigation', () => {
  afterEach(cleanup);

  /*
    Indices matter to every assertion below, so they are named once:
    0 Copy · 1 Paste (disabled) · 2 separator · 3 Open with (submenu) · 4 Delete.
    Two unselectable rows back to back is the case a naive `index ± 1` gets
    wrong, which is why the separator sits directly after the disabled row.
  */
  const items: MenuItem[] = [
    { label: 'Copy', onSelect: () => {} },
    { label: 'Paste', disabled: true, onSelect: () => {} },
    { type: 'separator' },
    {
      label: 'Open with',
      submenu: [
        { label: 'Editor', onSelect: () => {} },
        { label: 'Terminal', onSelect: () => {} },
      ],
    },
    { label: 'Delete', danger: true, onSelect: () => {} },
  ];

  const item = (name: string) => screen.getByRole('menuitem', { name });
  /** Keystrokes are aimed at whatever holds focus, as a real one would be. */
  const press = (key: string) =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key });

  function open(onClose: () => void = () => {}) {
    render(<ContextMenu position={{ x: 0, y: 0 }} items={items} onClose={onClose} />);
  }

  it('focuses the first selectable item on open', () => {
    open();
    expect(document.activeElement).toBe(item('Copy'));
    expect(item('Copy').tabIndex).toBe(0);
    expect(item('Delete').tabIndex).toBe(-1);
  });

  it('skips disabled items and separators, and wraps at both ends', () => {
    open();

    press('ArrowDown');
    expect(document.activeElement).toBe(item('Open with'));

    press('ArrowDown');
    expect(document.activeElement).toBe(item('Delete'));

    // Past the end, back to the top.
    press('ArrowDown');
    expect(document.activeElement).toBe(item('Copy'));

    // And past the top, back to the end.
    press('ArrowUp');
    expect(document.activeElement).toBe(item('Delete'));
  });

  it('jumps to either end with Home and End', () => {
    open();

    press('End');
    expect(document.activeElement).toBe(item('Delete'));

    press('Home');
    expect(document.activeElement).toBe(item('Copy'));
  });

  it('enters a submenu with ArrowRight and leaves it with ArrowLeft', () => {
    open();

    press('ArrowDown');
    expect(item('Open with').getAttribute('aria-expanded')).toBe('false');

    press('ArrowRight');
    expect(document.activeElement).toBe(item('Editor'));
    expect(item('Open with').getAttribute('aria-expanded')).toBe('true');

    // The submenu navigates on its own indices, not the parent's.
    press('ArrowDown');
    expect(document.activeElement).toBe(item('Terminal'));

    press('ArrowLeft');
    expect(screen.queryByText('Terminal')).toBeNull();
    expect(document.activeElement).toBe(item('Open with'));
  });

  it('does not move the keyboard into a submenu the pointer opened', () => {
    open();

    fireEvent.mouseEnter(screen.getByText('Open with').closest('div.relative')!);
    expect(screen.queryByText('Editor')).not.toBeNull();
    // Hover opened the surface; focus stayed where the keyboard left it.
    expect(document.activeElement).toBe(item('Copy'));
  });

  it('returns focus to the row that opened it (Theme A, through the trap)', () => {
    function Harness() {
      const [shown, setShown] = useState(false);
      return (
        <>
          <button type="button" data-testid="row" onClick={() => setShown(true)}>
            Row
          </button>
          {shown ? (
            <ContextMenu position={{ x: 0, y: 0 }} items={items} onClose={() => setShown(false)} />
          ) : null}
        </>
      );
    }

    render(<Harness />);
    const row = screen.getByTestId('row');
    row.focus();
    fireEvent.click(row);

    expect(document.activeElement).toBe(item('Copy'));

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(row);
  });
});

/**
 * Ad hoc: the breadcrumb's repo switcher (`title-bar-nav.tsx`) is the first
 * `filterable` menu. Default off, and gated on `filterThreshold` besides — a
 * search box over a handful of rows is one more thing to read before the eye
 * finds the one it wanted, so it only renders once the list is actually long
 * enough to need it (default threshold: 6 selectable rows).
 */
describe('ContextMenu filterable', () => {
  afterEach(cleanup);

  const many: MenuItem[] = [
    { label: 'alpha', onSelect: () => {} },
    { label: 'bravo', onSelect: () => {} },
    { label: 'charlie', onSelect: () => {} },
    { label: 'delta', onSelect: () => {} },
    { label: 'echo', onSelect: () => {} },
    { label: 'foxtrot', onSelect: () => {} },
    { label: 'golf', onSelect: () => {}, keywords: '/repos/special-path' },
  ];

  const item = (name: string) => screen.getByRole('menuitem', { name });

  it('is off by default, even with a long list', () => {
    render(<ContextMenu position={{ x: 0, y: 0 }} items={many} onClose={() => {}} />);
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('stays hidden at or under the threshold', () => {
    render(
      <ContextMenu
        position={{ x: 0, y: 0 }}
        items={many.slice(0, 6)}
        onClose={() => {}}
        filterable
      />,
    );
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('shows above the threshold, autofocused', () => {
    render(<ContextMenu position={{ x: 0, y: 0 }} items={many} onClose={() => {}} filterable />);
    const box = screen.getByRole('textbox');
    expect(document.activeElement).toBe(box);
  });

  it('filters case-insensitively on the label as you type', () => {
    render(<ContextMenu position={{ x: 0, y: 0 }} items={many} onClose={() => {}} filterable />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'BRAVO' } });
    expect(item('bravo')).toBeDefined();
    expect(screen.queryByRole('menuitem', { name: 'alpha' })).toBeNull();
  });

  it('also matches keywords, for text that never appears in the label', () => {
    render(<ContextMenu position={{ x: 0, y: 0 }} items={many} onClose={() => {}} filterable />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'special-path' } });
    expect(item('golf')).toBeDefined();
    expect(screen.queryByRole('menuitem', { name: 'alpha' })).toBeNull();
  });

  it('shows an honest empty state instead of a blank box', () => {
    render(<ContextMenu position={{ x: 0, y: 0 }} items={many} onClose={() => {}} filterable />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'zzz' } });
    expect(screen.getByText('No matches for "zzz".')).toBeDefined();
  });

  it('navigates the filtered set with arrow keys and selects with Return, without ever moving focus off the box', () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const items: MenuItem[] = [
      { label: 'alpha', onSelect: () => {} },
      { label: 'alpaca', onSelect },
      { label: 'bravo', onSelect: () => {} },
      { label: 'charlie', onSelect: () => {} },
      { label: 'delta', onSelect: () => {} },
      { label: 'echo', onSelect: () => {} },
      { label: 'foxtrot', onSelect: () => {} },
    ];
    render(<ContextMenu position={{ x: 0, y: 0 }} items={items} onClose={onClose} filterable />);

    const box = screen.getByRole('textbox');
    // Narrows to "alpha" and "alpaca" — typing itself must reach the box
    // rather than being swallowed by the menu's own key handling.
    fireEvent.change(box, { target: { value: 'al' } });
    expect((box as HTMLInputElement).value).toBe('al');

    fireEvent.keyDown(box, { key: 'ArrowDown' }); // alpha (first match) -> alpaca
    expect(document.activeElement).toBe(box);

    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Escape clears a non-empty query before it closes the menu', () => {
    const onClose = vi.fn();
    render(<ContextMenu position={{ x: 0, y: 0 }} items={many} onClose={onClose} filterable />);
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: 'bravo' } });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect((box as HTMLInputElement).value).toBe('');
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('filterMenuItems', () => {
  const noop = () => {};
  const items: MenuItem[] = [
    { type: 'header', label: 'Favourites' },
    { label: 'alpha', onSelect: noop },
    { type: 'header', label: 'Platform' },
    { label: 'beta', onSelect: noop },
    { label: 'gamma', keywords: '/src/alphabet', onSelect: noop },
    { type: 'separator' },
    { label: 'Add a repository…', onSelect: noop },
  ];
  const labels = (needle: string) => filterMenuItems(items, needle).map((i) => ('label' in i ? i.label : '—'));

  it('keeps a header only while a row under it matches', () => {
    expect(labels('alpha')).toEqual(['Favourites', 'alpha', 'Platform', 'gamma']);
    expect(labels('beta')).toEqual(['Platform', 'beta']);
  });

  it('never carries a header past a separator', () => {
    expect(labels('add')).toEqual(['Add a repository…']);
  });

  it('renders headers as non-interactive rows', () => {
    render(<ContextMenu position={{ x: 0, y: 0 }} items={items} onClose={() => {}} />);
    expect(screen.getByText('Favourites').closest('[data-menu-header]')).not.toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Favourites' })).toBeNull();
  });
});
