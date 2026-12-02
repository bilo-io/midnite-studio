import { describe, expect, it } from 'vitest';

import { applyLevelOps } from './game-level-ops';
import { GID_FLIP_H } from './game-level-stamp';
import { autotileTileCells, changedTileCells, fillTileCells, paintTileCells, type TileLevel } from './game-level-tiles';
import { autotile, type WangSet } from './game-level-wang';

// vitest: the pure compilers behind game_tiles_* and the `tiles` op.
const colors = [
  { name: 'dirt', color: '#a1887f', tile: 0, probability: 1 },
  { name: 'grass', color: '#4caf50', tile: 15, probability: 1 },
];
const set: WangSet = {
  name: 'ground',
  type: 'corner',
  tile: -1,
  colors,
  wangtiles: Array.from({ length: 16 }, (_, m) => {
    const c = (bit: number) => (m & bit ? 2 : 1);
    return { tileid: m, wangid: [0, c(2), 0, c(4), 0, c(8), 0, c(1)] };
  }),
};
type TestLevel = TileLevel & { layers: { data: number[] }[]; [key: string]: unknown };
const level = (): TestLevel => ({
  type: 'map', orientation: 'orthogonal', infinite: false, width: 6, height: 6, tilewidth: 16, tileheight: 16, nextobjectid: 1,
  layers: [{ id: 1, type: 'tilelayer', name: 'ground', data: new Array(36).fill(1) }],
  tilesets: [{ firstgid: 1, name: 'ground', image: 'g.png', tilecount: 16, wangsets: [set] }],
});
const ctx = { unit: 'px' as const, entityTypes: [] };
const run = (l: ReturnType<typeof level>, cells: { x: number; y: number; gid: number }[]) => applyLevelOps(l, [{ op: 'tiles', layer: 'ground', cells }], ctx);

describe('tiles op and game_tiles_paint', () => {
  it('J1: painting 3 cells changes exactly 3 cells', () => {
    const l = level();
    const cells = paintTileCells(l, undefined, [{ x: 0, y: 0, tile: 5 }, { x: 1, y: 0, tile: 5 }, { x: 2, y: 3, tile: null }]);
    expect(Array.isArray(cells)).toBe(true);
    const out = run(l, cells as never);
    if (!out.ok) throw new Error('failed');
    expect(out.tilesChanged).toBe(3);
    const data = (out.level.layers as { data: number[] }[])[0]!.data;
    expect(data.filter((g, i) => g !== l.layers[0]!.data[i]).length).toBe(3);
    expect(data[0]).toBe(6);
    expect(data[3 * 6 + 2]).toBe(0);
    expect(l.layers[0]!.data).toEqual(new Array(36).fill(1));
  });

  it('J1: an out-of-bounds cell is an error, in the compiler and in the op', () => {
    expect(paintTileCells(level(), undefined, [{ x: 6, y: 0, tile: 1 }])).toMatch(/outside/);
    const out = run(level(), [{ x: -1, y: 0, gid: 2 }]);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.errors[0]).toMatchObject({ op: 'tiles' });
  });

  it('flips and rotation set the gid flag bits; a tile past tilecount is refused', () => {
    expect((paintTileCells(level(), undefined, [{ x: 0, y: 0, tile: 2, flipX: true }]) as { gid: number }[])[0]!.gid).toBe(((3 | GID_FLIP_H) >>> 0));
    expect(paintTileCells(level(), undefined, [{ x: 0, y: 0, tile: 16 }])).toMatch(/not in the tileset/);
    expect(paintTileCells(level(), 'nope', [{ x: 0, y: 0, tile: 1 }])).toMatch(/No tileset/);
  });

  it('a non-tile layer is an op error', () => {
    const l = level();
    l.layers.push({ id: 2, type: 'objectgroup', name: 'objs' } as never);
    const out = applyLevelOps(l, [{ op: 'tiles', layer: 'objs', cells: [{ x: 0, y: 0, gid: 2 }] }], ctx);
    expect(out.ok).toBe(false);
  });

  it('changedTileCells drops cells that already hold the gid', () => {
    expect(changedTileCells(level(), 'ground', [{ x: 0, y: 0, gid: 1 }, { x: 1, y: 0, gid: 2 }])).toEqual([{ x: 1, y: 0, gid: 2 }]);
  });
});

describe('game_tiles_fill', () => {
  it('fills a contiguous region, stopping at a different tile', () => {
    const l = level();
    for (let y = 0; y < 6; y++) l.layers[0]!.data[y * 6 + 3] = 9; // a wall at x = 3
    const cells = fillTileCells(l, 'ground', undefined, { x: 0, y: 0 }, { tile: 4 }) as { x: number }[];
    expect(cells).toHaveLength(18);
    expect(cells.every((c) => c.x < 3)).toBe(true);
    expect(fillTileCells(l, 'ground', undefined, { x: 0, y: 0 }, { tile: 4 }, 'global')).toHaveLength(30);
    expect(fillTileCells(l, 'ground', undefined, { x: 0, y: 0 }, { tile: 0 })).toEqual([]);
  });
});

describe('game_tiles_autotile', () => {
  it('J2: a rect gives the cells the brush computes for the same cells', () => {
    const l = level();
    const rect = { x: 1, y: 1, width: 3, height: 2 };
    const cells = [];
    for (let y = 1; y < 3; y++) for (let x = 1; x < 4; x++) cells.push({ x, y });
    const expected = autotile({ width: 6, height: 6, data: l.layers[0]!.data }, 1, set, cells, 2);
    expect(expected.length).toBeGreaterThan(0);
    expect(autotileTileCells(l, 'ground', { wangset: 'ground', color: 'grass', rect })).toEqual(expected);
    expect(autotileTileCells(l, 'ground', { wangset: 'ground', color: '#4CAF50', cells })).toEqual(expected);
  });

  it('refuses an unknown wangset or colour and out-of-bounds cells', () => {
    const l = level();
    expect(autotileTileCells(l, 'ground', { wangset: 'x', color: 'grass', cells: [{ x: 0, y: 0 }] })).toMatch(/No wangset/);
    expect(autotileTileCells(l, 'ground', { wangset: 'ground', color: 'lava', cells: [{ x: 0, y: 0 }] })).toMatch(/no colour/);
    expect(autotileTileCells(l, 'ground', { wangset: 'ground', color: 'grass', cells: [{ x: 9, y: 0 }] })).toMatch(/outside/);
    expect(autotileTileCells(l, 'ground', { wangset: 'ground', color: 'grass' })).toMatch(/Give/);
  });
});
