import { describe, expect, it } from 'vitest';
import { GameLevelSchema } from './game-level';
import { autotile, readWangSets, type WangSet } from './game-level-wang';

// Hand-built fixtures (Tiled's own 16-tile blob layout): tile id = bitmask of grass corners
// (TL 1, TR 2, BR 4, BL 8) with colour 1 = dirt, 2 = grass; for edges (top 1, right 2, bottom 4, left 8).
const colors = [
  { name: 'dirt', color: '#a1887f', tile: 0, probability: 1 },
  { name: 'grass', color: '#4caf50', tile: 15, probability: 1 },
];
const cornerSet: WangSet = {
  name: 'ground',
  type: 'corner',
  tile: -1,
  colors,
  wangtiles: Array.from({ length: 16 }, (_, m) => {
    const c = (bit: number) => (m & bit ? 2 : 1);
    return { tileid: m, wangid: [0, c(2), 0, c(4), 0, c(8), 0, c(1)] };
  }),
};
const edgeSet: WangSet = {
  name: 'path',
  type: 'edge',
  tile: -1,
  colors,
  wangtiles: Array.from({ length: 16 }, (_, m) => {
    const c = (bit: number) => (m & bit ? 2 : 1);
    return { tileid: m, wangid: [c(1), 0, c(2), 0, c(4), 0, c(8), 0] };
  }),
};

const field = (w: number, h: number, gid: number) => ({ width: w, height: h, data: new Uint32Array(w * h).fill(gid) });
const apply = (g: { width: number; data: Uint32Array }, changes: { x: number; y: number; gid: number }[]) => {
  for (const c of changes) g.data[c.y * g.width + c.x] = c.gid;
};
const block = (g: { width: number; data: Uint32Array }, x: number, y: number, w: number, h: number, firstgid: number) =>
  Array.from({ length: h }, (_, j) => Array.from({ length: w }, (_, i) => g.data[(y + j) * g.width + x + i]! - firstgid));

describe('wangsets in the model', () => {
  const tileset = { firstgid: 1, name: 'ground', image: 'g.png', wangsets: [cornerSet], tiles: [{ id: 0 }] };
  const level = {
    type: 'map', orientation: 'orthogonal', infinite: false, width: 2, height: 2, tilewidth: 16, tileheight: 16,
    layers: [{ type: 'tilelayer', name: 'g', data: [1, 1, 1, 1] }],
    tilesets: [tileset],
  };

  it('A1: a tileset with a corner wangset round-trips unchanged', () => {
    const parsed = GameLevelSchema.parse(level);
    expect(parsed).toEqual(level);
    expect(parsed.tilesets[0]!.wangsets).toEqual(tileset.wangsets);
    expect(readWangSets(parsed.tilesets[0])).toEqual([cornerSet]);
  });

  it('a tileset without wangsets reads as none, and malformed sets are skipped', () => {
    expect(readWangSets({})).toEqual([]);
    expect(readWangSets({ wangsets: [{ type: 'bogus' }, cornerSet] })).toEqual([cornerSet]);
    expect(readWangSets(undefined)).toEqual([]);
  });

  it('A2: one grass cell in a dirt field yields the 3x3 blob block', () => {
    const g = field(5, 5, 1);
    apply(g, autotile(g, 1, cornerSet, [{ x: 2, y: 2 }], 2));
    expect(block(g, 1, 1, 3, 3, 1)).toEqual([
      [4, 12, 8],
      [6, 15, 9],
      [2, 3, 1],
    ]);
    expect(g.data[0]).toBe(1);
    expect(g.data[24]).toBe(1);
  });

  it('keeps the flip bits out of the tile lookup', () => {
    const g = field(3, 3, 1);
    g.data[0] = 1 | 0x80000000;
    expect(autotile(g, 1, cornerSet, [{ x: 1, y: 1 }], 2).length).toBeGreaterThan(0);
  });

  it('A3: an edge set resolves straight runs and T-junctions', () => {
    const g = field(7, 5, 1);
    apply(g, autotile(g, 1, edgeSet, [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }], 2));
    // the run itself is solid; the row above shows its bottom edge, below its top edge, the ends its side edge
    expect(block(g, 2, 2, 3, 1, 1)).toEqual([[15, 15, 15]]);
    expect(block(g, 2, 1, 3, 1, 1)).toEqual([[4, 4, 4]]);
    expect(block(g, 2, 3, 3, 1, 1)).toEqual([[1, 1, 1]]);
    expect([g.data[2 * 7 + 1]! - 1, g.data[2 * 7 + 5]! - 1]).toEqual([2, 8]);
    // a stem down from the middle makes a T: the cells beside the stem see its edge plus the run's bottom edge
    apply(g, autotile(g, 1, edgeSet, [{ x: 3, y: 3 }], 2));
    expect(g.data[3 * 7 + 2]! - 1).toBe(3);
    expect(g.data[3 * 7 + 4]! - 1).toBe(9);
    expect(g.data[4 * 7 + 3]! - 1).toBe(1);
  });

  it('A4: a missing combination picks the closest tile and never throws', () => {
    const sparse: WangSet = { ...cornerSet, wangtiles: cornerSet.wangtiles.filter((t) => t.tileid === 0 || t.tileid === 15) };
    const g = field(5, 5, 1);
    const changes = autotile(g, 1, sparse, [{ x: 2, y: 2 }], 2);
    expect(changes.length).toBeGreaterThan(0);
    for (const c of changes) expect([1, 16]).toContain(c.gid);
    expect(autotile(g, 1, { ...cornerSet, wangtiles: [] }, [{ x: 2, y: 2 }], 2)).toEqual([]);
    expect(() => autotile(g, 1, cornerSet, [{ x: -4, y: 99 }], 7)).not.toThrow();
  });

  it('leaves a neighbouring tile from outside the set alone', () => {
    const g = field(5, 5, 1);
    g.data[1 * 5 + 2] = 99; // another tileset's tile above the painted cell
    const changes = autotile(g, 1, cornerSet, [{ x: 2, y: 2 }], 2);
    expect(changes.some((c) => c.x === 2 && c.y === 1)).toBe(false);
  });

  it('a stroke is stable for a given seed', () => {
    const dup: WangSet = { ...cornerSet, wangtiles: [...cornerSet.wangtiles, { tileid: 20, wangid: cornerSet.wangtiles[15]!.wangid }] };
    const a = autotile(field(5, 5, 1), 1, dup, [{ x: 2, y: 2 }], 2, 7);
    const b = autotile(field(5, 5, 1), 1, dup, [{ x: 2, y: 2 }], 2, 7);
    expect(a).toEqual(b);
  });
});

import { addWangColor, assignWangSlot, newWangSet, removeWangColor, wangSlotsOf } from './game-level-wang';

describe('wangset editing (Phase 143 C)', () => {
  it('assigning a corner writes the right wangid slot and clearing the last one drops the tile', () => {
    let s = newWangSet('t', 'corner');
    s = assignWangSlot(s, 4, 1, 1);
    expect(s.wangtiles).toEqual([{ tileid: 4, wangid: [0, 1, 0, 0, 0, 0, 0, 0] }]);
    expect(assignWangSlot(s, 4, 0, 1)).toBe(s); // edge slot on a corner set
    s = assignWangSlot(s, 4, 7, 1);
    expect(s.wangtiles[0]!.wangid).toEqual([0, 1, 0, 0, 0, 0, 0, 1]);
    s = assignWangSlot(assignWangSlot(s, 4, 1, 0), 4, 7, 0);
    expect(s.wangtiles).toEqual([]);
    expect(wangSlotsOf('edge')).toEqual([0, 2, 4, 6]);
  });
  it('rejects a colour out of range, and removing a colour shifts the higher ones', () => {
    let s = addWangColor(newWangSet('t', 'mixed'));
    expect(assignWangSlot(s, 1, 0, 3)).toBe(s);
    s = assignWangSlot(assignWangSlot(s, 1, 0, 1), 1, 2, 2);
    s = removeWangColor(s, 1);
    expect(s.colors).toHaveLength(1);
    expect(s.wangtiles).toEqual([{ tileid: 1, wangid: [0, 0, 1, 0, 0, 0, 0, 0] }]);
  });
});
