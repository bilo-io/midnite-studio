/**
 * The pure half of a re-arrangeable widget board: every edit is layout in, layout out, so a board's store and
 * its tests need no grid. Coordinates are grid units on {@link BOARD_COLS} columns, as `react-grid-layout` has them.
 */
export const BOARD_COLS = 12;
export const BOARD_ROW_HEIGHT = 28;
export const BOARD_MARGIN: readonly [number, number] = [12, 12];

export type BoardItem<Id extends string = string> = { i: Id; x: number; y: number; w: number; h: number };

export type BoardWidgetSpec<Id extends string = string> = {
  id: Id;
  title: string;
  description: string;
  minW: number;
  minH: number;
  defaultSize: { w: number; h: number };
};

/** Top to bottom, then left to right: the order a reader (and the arrow keys) goes through the tiles. */
export function readingOrder<Id extends string>(layout: readonly BoardItem<Id>[]): BoardItem<Id>[] {
  return [...layout].sort((a, b) => a.y - b.y || a.x - b.x);
}

/** Adds a widget at its default size on a new row at the bottom; a widget already there is left alone. */
export function addBoardWidget<Id extends string>(layout: readonly BoardItem<Id>[], spec: BoardWidgetSpec<Id>): BoardItem<Id>[] {
  if (layout.some((item) => item.i === spec.id)) return [...layout];
  const bottom = layout.reduce((max, item) => Math.max(max, item.y + item.h), 0);
  return [...layout, { i: spec.id, x: 0, y: bottom, w: spec.defaultSize.w, h: spec.defaultSize.h }];
}

export function removeBoardWidget<Id extends string>(layout: readonly BoardItem<Id>[], id: Id): BoardItem<Id>[] {
  return layout.filter((item) => item.i !== id);
}

/**
 * Swaps a tile with its neighbour in reading order (the move that needs no pointer). The two trade positions, not
 * places in the array: the grid compacts by coordinates, so a splice would be undone at once. `x` is pulled back
 * where the wider tile would hang off the right edge. At either end nothing moves.
 */
export function moveBoardWidget<Id extends string>(layout: readonly BoardItem<Id>[], id: Id, direction: -1 | 1): BoardItem<Id>[] {
  const ordered = readingOrder(layout);
  const index = ordered.findIndex((item) => item.i === id);
  const a = ordered[index];
  const b = ordered[index + direction];
  if (index === -1 || a === undefined || b === undefined) return [...layout];
  const at = (item: BoardItem<Id>, x: number, y: number): BoardItem<Id> => ({ ...item, x: Math.min(x, BOARD_COLS - item.w), y });
  return layout.map((item) => (item.i === a.i ? at(item, b.x, b.y) : item.i === b.i ? at(item, a.x, a.y) : item));
}

/** Grows or shrinks a tile by grid units, held between its minimum size and the board's right edge. */
export function resizeBoardWidget<Id extends string>(layout: readonly BoardItem<Id>[], spec: BoardWidgetSpec<Id>, by: { w: number; h: number }): BoardItem<Id>[] {
  return layout.map((item) =>
    item.i !== spec.id
      ? item
      : {
          ...item,
          w: Math.max(spec.minW, Math.min(BOARD_COLS - item.x, item.w + by.w)),
          h: Math.max(spec.minH, item.h + by.h),
        },
  );
}

export function sameBoardLayout(a: readonly BoardItem[], b: readonly BoardItem[]): boolean {
  if (a.length !== b.length) return false;
  const byId = new Map(b.map((item) => [item.i, item]));
  return a.every((item) => {
    const other = byId.get(item.i);
    return other !== undefined && other.x === item.x && other.y === item.y && other.w === item.w && other.h === item.h;
  });
}

const unit = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/**
 * A layout read back from storage, or `null` when it is not one. Unknown widgets (an id a later build dropped),
 * duplicates and malformed rows are left out; an empty board is a valid choice and stays empty.
 */
export function readBoardLayout<Id extends string>(raw: unknown, specs: Readonly<Record<Id, BoardWidgetSpec<Id>>>): BoardItem<Id>[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const layout: BoardItem<Id>[] = [];
  for (const row of raw as unknown[]) {
    if (typeof row !== 'object' || row === null) continue;
    const { i, x, y, w, h } = row as Record<string, unknown>;
    if (typeof i !== 'string' || !Object.hasOwn(specs, i) || seen.has(i)) continue;
    if (!unit(x) || !unit(y) || !unit(w) || !unit(h)) continue;
    const spec = specs[i as Id];
    const width = Math.min(BOARD_COLS, Math.max(spec.minW, w));
    seen.add(i);
    layout.push({ i: i as Id, x: Math.min(x, BOARD_COLS - width), y, w: width, h: Math.max(spec.minH, h) });
  }
  return layout;
}
