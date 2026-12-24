// vitest/jsdom: the board's keyboard path, edit gating and picker. Resizing drives
// react-grid-layout's own handlers; dragging needs an `offsetParent`, which jsdom has none of.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { readingOrder, type BoardItem, type BoardWidgetSpec } from './board-layout';
import { WidgetBoard } from './widget-board';
import { WidgetPicker } from './widget-picker';

type Id = 'a' | 'b';
const spec = (id: Id, title: string): BoardWidgetSpec<Id> => ({ id, title, description: `${title} text`, minW: 3, minH: 4, defaultSize: { w: 6, h: 5 } });
const SPECS: Record<Id, BoardWidgetSpec<Id>> = { a: spec('a', 'Alpha'), b: spec('b', 'Beta') };

const changed = vi.fn();
function Board({ editing = true }: { editing?: boolean }) {
  const [layout, setLayout] = useState<BoardItem<Id>[]>([
    { i: 'a', x: 0, y: 0, w: 6, h: 5 },
    { i: 'b', x: 6, y: 0, w: 6, h: 5 },
  ]);
  return (
    <WidgetBoard
      layout={layout}
      specs={SPECS}
      editing={editing}
      onLayoutChange={(next) => {
        changed(next);
        setLayout(next);
      }}
      renderWidget={(id) => <p>body {id}</p>}
    />
  );
}
const last = (): BoardItem<Id>[] => changed.mock.lastCall?.[0] as BoardItem<Id>[];

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('WidgetBoard', () => {
  it('names each tile and offers no editing until asked', () => {
    render(<Board editing={false} />);
    expect(screen.getByRole('region', { name: 'Alpha' }).textContent).toContain('body a');
    expect(screen.queryByRole('button', { name: 'Move Alpha' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove Alpha' })).toBeNull();
    expect(changed).not.toHaveBeenCalled();
  });

  it('moves with the arrow keys and says where the tile landed', () => {
    render(<Board />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Alpha' }), { key: 'ArrowRight' });
    expect(readingOrder(last()).map((item) => item.i)).toEqual(['b', 'a']);
    expect(screen.getByRole('status').textContent).toBe('Alpha: position 2 of 2');
  });

  it('resizes with Shift and the arrow keys', () => {
    render(<Board />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Alpha' }), { key: 'ArrowDown', shiftKey: true });
    expect(last().find((item) => item.i === 'a')).toMatchObject({ w: 6, h: 6 });
    expect(screen.getByRole('status').textContent).toBe('Alpha: 6 columns by 6 rows');
  });

  it('resizes from the corner', () => {
    render(<Board />);
    const corner = screen.getByRole('region', { name: 'Alpha' }).parentElement?.querySelector('[data-testid="widget-board-resize"]');
    if (!corner) throw new Error('no resize corner');
    fireEvent.mouseDown(corner, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.mouseMove(document, { clientX: 10, clientY: 50 });
    fireEvent.mouseMove(document, { clientX: 10, clientY: 90 });
    fireEvent.mouseUp(document, { clientX: 10, clientY: 90 });
    expect(last().find((item) => item.i === 'a')).toMatchObject({ w: 6, h: 7 });
  });

  it('removes a tile', () => {
    render(<Board />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Beta' }));
    expect(screen.queryByRole('region', { name: 'Beta' })).toBeNull();
  });
});

describe('WidgetPicker', () => {
  it('filters, marks what is on the board, and adds the rest', () => {
    const onAdd = vi.fn();
    render(<WidgetPicker groups={[{ key: 'g', label: 'Group', specs: [SPECS.a, SPECS.b] }]} onBoard={new Set<Id>(['a'])} onAdd={onAdd} onClose={() => undefined} />);
    expect((screen.getByRole('button', { name: /Alpha/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Beta/ }));
    expect(onAdd).toHaveBeenCalledWith('b');
    fireEvent.change(screen.getByLabelText('Filter widgets'), { target: { value: 'zzz' } });
    expect(screen.getByText('No widget matches.')).toBeDefined();
  });
});
