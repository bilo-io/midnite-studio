import { describe, expect, it } from 'vitest';

import { LEVEL_TILE_CELLS_MAX, autotileTileCells, fillTileCells, findTileset, gidInTilesets, paintTileCells, type TileLevel } from './game-level-tiles';
import { applyLevelOps, type LevelOp } from './game-level-ops';
import { GID_FLIP_H } from './game-level-stamp';
import { autotile, type WangSet } from './game-level-wang';

// vitest: the pure compilers behind game_tiles_* and the tile ops.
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
const run = (l: TestLevel, ops: LevelOp[]) => applyLevelOps(l, ops, ctx);
const ok = (r: ReturnType<typeof run>) => {
  if (!r.ok) throw new Error(r.errors.map((e) => e.message).join('; '));
  return r;
};
const dataOf = (r: ReturnType<typeof run>) => (ok(r).level.layers as { data: number[] }[])[0]!.data;

describe('tile-paint and the tiles op', () => {
  it('J1: painting 3 cells changes exactly 3 cells', () => {
    const l = level();
    const out = ok(run(l, [{ op: 'tile-paint', layer: 'ground', cells: [{ x: 0, y: 0, tile: 5 }, { x: 1, y: 0, tile: 5 }, { x: 2, y: 3, tile: null }] }]));
    expect(out.tilesChanged).toBe(3);
    const data = dataOf(out);
    expect(data.filter((g) => g !== 1)).toHaveLength(3);
    expect(data[0]).toBe(6);
    expect(data[3 * 6 + 2]).toBe(0);
    expect(l.layers[0]!.data).toEqual(new Array(36).fill(1));
  });

  it('J1: an out-of-bounds cell is an op error, for paint and for the raw op', () => {
    expect(paintTileCells(level(), undefined, [{ x: 6, y: 0, tile: 1 }])).toMatch(/outside/);
    for (const op of [{ op: 'tile-paint', layer: 'ground', cells: [{ x: 0, y: 6, tile: 1 }] }, { op: 'tiles', layer: 'ground', cells: [{ x: -1, y: 0, gid: 2 }] }] as LevelOp[]) {
      const out = run(level(), [op]);
      expect(out.ok).toBe(false);
      if (!out.ok) expect(out.errors[0]).toMatchObject({ op: op.op });
    }
  });

  it('flips and rotation set the gid flag bits; a tile past tilecount is refused', () => {
    expect((paintTileCells(level(), undefined, [{ x: 0, y: 0, tile: 2, flipX: true }]) as { gid: number }[])[0]!.gid).toBe((3 | GID_FLIP_H) >>> 0);
    expect(paintTileCells(level(), undefined, [{ x: 0, y: 0, tile: 16 }])).toMatch(/not in the tileset/);
    expect(paintTileCells(level(), 'nope', [{ x: 0, y: 0, tile: 1 }])).toMatch(/No tileset/);
  });

  it('an all-null erase needs no tileset', () => {
    const l = level();
    l.tilesets = [];
    expect(paintTileCells(l, undefined, [{ x: 0, y: 0, tile: null }])).toEqual([{ x: 0, y: 0, gid: 0 }]);
    expect(fillTileCells(l, 'ground', undefined, { x: 0, y: 0 }, { tile: null })).toHaveLength(36);
  });

  it('a position named twice takes the last gid and counts once', () => {
    const out = ok(run(level(), [{ op: 'tiles', layer: 'ground', cells: [{ x: 1, y: 1, gid: 3 }, { x: 1, y: 1, gid: 1 }, { x: 2, y: 2, gid: 4 }, { x: 2, y: 2, gid: 5 }] }]));
    expect(out.tilesChanged).toBe(1);
    expect(dataOf(out)[2 * 6 + 2]).toBe(5);
  });

  it('a non-tile layer is an op error', () => {
    const l = level();
    l.layers.push({ id: 2, type: 'objectgroup', name: 'objs' } as never);
    expect(run(l, [{ op: 'tiles', layer: 'objs', cells: [{ x: 0, y: 0, gid: 2 }] }]).ok).toBe(false);
  });

  it('a raw gid in no tileset is an op error; an empty gid and flip bits are fine', () => {
    expect(run(level(), [{ op: 'tiles', layer: 'ground', cells: [{ x: 0, y: 0, gid: 99 }] }]).ok).toBe(false);
    expect(gidInTilesets(level(), 0)).toBe(true);
    expect(gidInTilesets(level(), (5 | GID_FLIP_H) >>> 0)).toBe(true);
    expect(gidInTilesets(level(), 17)).toBe(false);
  });

  it('a batch is capped at LEVEL_TILE_CELLS_MAX cells across its ops', () => {
    const l = level();
    l.width = 400;
    l.height = 300;
    l.layers[0]!.data = new Array(120_000).fill(1);
    const half = (y0: number): LevelOp => ({ op: 'tiles', layer: 'ground', cells: Array.from({ length: 60_000 }, (_, i) => ({ x: i % 400, y: y0 + Math.floor(i / 400), gid: 2 })) });
    expect(run(l, [half(0)]).ok).toBe(true);
    const over = run(l, [half(0), half(150)]);
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.errors[0]).toMatchObject({ index: 1 });
    expect(run(l, [{ op: 'tile-fill', layer: 'ground', at: { x: 0, y: 0 }, tile: 3, mode: 'global' }]).ok).toBe(false);
  });
});

describe('external tilesets', () => {
  it('bound tiles by the next tileset and answer to the source file name', () => {
    const l = level();
    l.tilesets = [{ firstgid: 1, source: 'tiles/ground.tsx' }, { firstgid: 11, name: 'props', tilecount: 4 }];
    expect(findTileset(l, 'ground')).toMatchObject({ firstgid: 1, limit: 10 });
    expect(paintTileCells(l, 'ground', [{ x: 0, y: 0, tile: 10 }])).toMatch(/not in the tileset/);
    expect(paintTileCells(l, 'ground', [{ x: 0, y: 0, tile: 9 }])).toEqual([{ x: 0, y: 0, gid: 10 }]);
    expect(gidInTilesets(l, 11)).toBe(true);
    expect(gidInTilesets(l, 15)).toBe(false);
  });
});

describe('tile-fill', () => {
  it('fills a contiguous region, stopping at a different tile', () => {
    const l = level();
    for (let y = 0; y < 6; y++) l.layers[0]!.data[y * 6 + 3] = 9;
    const cells = fillTileCells(l, 'ground', undefined, { x: 0, y: 0 }, { tile: 4 }) as { x: number }[];
    expect(cells).toHaveLength(18);
    expect(cells.every((c) => c.x < 3)).toBe(true);
    expect(fillTileCells(l, 'ground', undefined, { x: 0, y: 0 }, { tile: 4 }, 'global')).toHaveLength(30);
    expect(fillTileCells(l, 'ground', undefined, { x: 0, y: 0 }, { tile: 0 })).toEqual([]);
  });

  it('is compiled against the level it is applied to, not an earlier one', () => {
    const l = level();
    l.layers[0]!.data[0] = 9; // a cell another writer already changed
    const out = ok(run(l, [{ op: 'tile-fill', layer: 'ground', at: { x: 5, y: 5 }, tile: 4, mode: 'contiguous' }]));
    expect(dataOf(out)[0]).toBe(9);
    expect(out.tilesChanged).toBe(35);
  });
});

describe('tile-autotile', () => {
  const cellsOf = (x: number, y: number, w: number, h: number) => {
    const cells = [];
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) cells.push({ x: i, y: j });
    return cells;
  };

  it('J2: a rect gives the cells the brush computes for the same cells', () => {
    const l = level();
    const cells = cellsOf(1, 1, 3, 2);
    const expected = autotile({ width: 6, height: 6, data: l.layers[0]!.data }, 1, set, cells, 2);
    expect(expected.length).toBeGreaterThan(0);
    expect(autotileTileCells(l, 'ground', { wangset: 'ground', color: 'grass', rect: { x: 1, y: 1, width: 3, height: 2 } })).toEqual(expected);
    expect(autotileTileCells(l, 'ground', { wangset: 'ground', color: '#4CAF50', cells })).toEqual(expected);
  });

  it('refuses an unknown wangset or colour, out-of-bounds cells and an empty request', () => {
    const l = level();
    expect(autotileTileCells(l, 'ground', { wangset: 'x', color: 'grass', cells: [{ x: 0, y: 0 }] })).toMatch(/No wangset/);
    expect(autotileTileCells(l, 'ground', { wangset: 'ground', color: 'lava', cells: [{ x: 0, y: 0 }] })).toMatch(/no colour/);
    expect(autotileTileCells(l, 'ground', { wangset: 'ground', color: 'grass', cells: [{ x: 9, y: 0 }] })).toMatch(/outside/);
    expect(autotileTileCells(l, 'ground', { wangset: 'ground', color: 'grass' })).toMatch(/Give/);
  });

  it('checks the size of cells plus rect together', () => {
    const cells = Array.from({ length: 10 }, (_, i) => ({ x: i % 6, y: 0 }));
    expect(autotileTileCells(level(), 'ground', { wangset: 'ground', color: 'grass', cells, rect: { x: 0, y: 0, width: 400, height: 400 } })).toMatch(/more than/);
  });
});
