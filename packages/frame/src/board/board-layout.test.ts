import { describe, expect, it } from 'vitest';

import {
  addBoardWidget,
  moveBoardWidget,
  readBoardLayout,
  readingOrder,
  removeBoardWidget,
  resizeBoardWidget,
  sameBoardLayout,
  type BoardItem,
  type BoardWidgetSpec,
} from './board-layout';

type Id = 'a' | 'b' | 'c';
const spec = (id: Id): BoardWidgetSpec<Id> => ({ id, title: id, description: '', minW: 3, minH: 4, defaultSize: { w: 6, h: 5 } });
const SPECS: Record<Id, BoardWidgetSpec<Id>> = { a: spec('a'), b: spec('b'), c: spec('c') };
const LAYOUT: BoardItem<Id>[] = [
  { i: 'b', x: 8, y: 0, w: 4, h: 5 },
  { i: 'a', x: 0, y: 0, w: 8, h: 5 },
];
const at = (layout: BoardItem<Id>[], id: Id) => layout.find((item) => item.i === id);

describe('board layout', () => {
  it('reads top to bottom, then left to right', () => {
    expect(readingOrder([{ i: 'c', x: 0, y: 5, w: 3, h: 4 }, ...LAYOUT]).map((item) => item.i)).toEqual(['a', 'b', 'c']);
  });

  it('adds at the bottom once, and removes', () => {
    const added = addBoardWidget(LAYOUT, SPECS.c);
    expect(at(added, 'c')).toEqual({ i: 'c', x: 0, y: 5, w: 6, h: 5 });
    expect(addBoardWidget(added, SPECS.c)).toHaveLength(3);
    expect(removeBoardWidget(added, 'a').map((item) => item.i)).toEqual(['b', 'c']);
  });

  it('moves a tile by trading places, keeping the wider one on the board', () => {
    const moved = moveBoardWidget(LAYOUT, 'a', 1);
    expect(at(moved, 'a')).toMatchObject({ x: 4, y: 0 });
    expect(at(moved, 'b')).toMatchObject({ x: 0, y: 0 });
    expect(readingOrder(moved).map((item) => item.i)).toEqual(['b', 'a']);
  });

  it('leaves the first and last tiles where they are at the ends', () => {
    expect(sameBoardLayout(moveBoardWidget(LAYOUT, 'a', -1), LAYOUT)).toBe(true);
    expect(sameBoardLayout(moveBoardWidget(LAYOUT, 'b', 1), LAYOUT)).toBe(true);
  });

  it('resizes between the minimum and the right edge', () => {
    expect(at(resizeBoardWidget(LAYOUT, SPECS.b, { w: 1, h: 1 }), 'b')).toMatchObject({ w: 4, h: 6 });
    expect(at(resizeBoardWidget(LAYOUT, SPECS.b, { w: -9, h: -9 }), 'b')).toMatchObject({ w: 3, h: 4 });
  });

  it('reads a stored layout, dropping what it does not know and holding sizes to their limits', () => {
    expect(readBoardLayout('nope', SPECS)).toBeNull();
    expect(readBoardLayout(undefined, SPECS)).toBeNull();
    expect(readBoardLayout([], SPECS)).toEqual([]);
    expect(
      readBoardLayout(
        [
          { i: 'a', x: 11, y: 0, w: 1, h: 1 },
          { i: 'a', x: 0, y: 0, w: 4, h: 4 },
          { i: 'gone', x: 0, y: 0, w: 4, h: 4 },
          { i: 'toString', x: 0, y: 0, w: 4, h: 4 },
          { i: 'b', x: Number.NaN, y: 0, w: 4, h: 4 },
          null,
        ],
        SPECS,
      ),
    ).toEqual([{ i: 'a', x: 9, y: 0, w: 3, h: 4 }]);
  });
});
