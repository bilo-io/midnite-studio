// vitest: pure edit-model transitions for the bucket fill (Phase 143 Theme E); no browser capability needed.
import { describe, expect, it } from 'vitest';

import { GID_FLIP_H } from '@midnite/studio-shared';

import { createEditState, floodFill, undo, type EditLevel } from './level-edit-model';
import { buildBlankLevel } from './new-scene-model';

const make = (w: number, h: number, data?: number[]): EditLevel => {
  const base = buildBlankLevel({ width: w, height: h, tilewidth: 16, tileheight: 16, orientation: 'orthogonal', baseLayer: 'ground' });
  return { ...base, layers: base.layers.map((l) => (l.type === 'tilelayer' ? { ...l, data: data ?? new Array(w * h).fill(0) } : l)) };
};
const lid = (s: ReturnType<typeof createEditState>) => s.level.layers.find((l) => l.type === 'tilelayer')!.id!;
const data = (s: ReturnType<typeof createEditState>) => s.level.layers.find((l) => l.type === 'tilelayer')!.data!;
const one = (gid: number) => ({ width: 1, height: 1, cells: [gid] });

describe('floodFill', () => {
  // 4x3: a wall of 5s splits the empty cells into a left pocket and a right pocket.
  const grid = [0, 5, 0, 0, 0, 5, 0, 0, 0, 5, 0, 0];

  it('E1: a contiguous fill stops at different tiles; a global fill changes every match', () => {
    const s0 = createEditState(make(4, 3, grid));
    const contiguous = floodFill(s0, lid(s0), { x: 0, y: 0 }, one(7));
    expect(data(contiguous)).toEqual([7, 5, 0, 0, 7, 5, 0, 0, 7, 5, 0, 0]);
    const everywhere = floodFill(s0, lid(s0), { x: 0, y: 0 }, one(7), true);
    expect(data(everywhere)).toEqual([7, 5, 7, 7, 7, 5, 7, 7, 7, 5, 7, 7]);
    expect(undo(contiguous).level).toBe(s0.level);
  });

  it('is 4-connected: a diagonal neighbour is not reached', () => {
    const s0 = createEditState(make(2, 2, [0, 1, 1, 0]));
    expect(data(floodFill(s0, lid(s0), { x: 0, y: 0 }, one(9)))).toEqual([9, 1, 1, 0]);
  });

  it('E2: a 2,000 x 2,000 empty layer fills without overflowing the stack', () => {
    const s0 = createEditState(make(2000, 2000));
    const s1 = floodFill(s0, lid(s0), { x: 1000, y: 1000 }, one(3));
    const d = data(s1);
    expect(d[0]).toBe(3);
    expect(d[d.length - 1]).toBe(3);
    expect(d.every((g) => g === 3)).toBe(true);
  });

  it('E3: a 2x1 pattern tiles across the region from the origin, and 0 cells keep what was there', () => {
    const s0 = createEditState(make(5, 1));
    const s1 = floodFill(s0, lid(s0), { x: 1, y: 0 }, { width: 2, height: 1, cells: [1, 2] });
    expect(data(s1)).toEqual([2, 1, 2, 1, 2]);
    const s2 = floodFill(s0, lid(s0), { x: 0, y: 0 }, { width: 2, height: 1, cells: [4, 0] });
    expect(data(s2)).toEqual([4, 0, 4, 0, 4]);
  });

  it('flip bits make a different tile, and a no-op or bad input changes nothing', () => {
    const flipped = (5 | GID_FLIP_H) >>> 0;
    const s0 = createEditState(make(3, 1, [5, flipped, 5]));
    expect(data(floodFill(s0, lid(s0), { x: 0, y: 0 }, one(8)))).toEqual([8, flipped, 5]);
    expect(floodFill(s0, lid(s0), { x: 0, y: 0 }, one(5))).toBe(s0);
    expect(floodFill(s0, lid(s0), { x: 9, y: 0 }, one(1))).toBe(s0);
    expect(floodFill(s0, 999, { x: 0, y: 0 }, one(1))).toBe(s0);
  });
});
