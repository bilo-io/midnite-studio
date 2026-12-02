import { describe, expect, it, vi } from 'vitest';

import { GameTilesAutotileInputSchema, GameTilesFillInputSchema, GameTilesPaintInputSchema, ok, type GameSummary } from '@midnite/studio-shared';

import { createGameMcpTools, type GameMcpDeps } from './game-mcp';

// vitest: game_tiles_paint, game_tiles_fill and game_tiles_autotile over a fake service — nothing real is touched.
const game = { gameId: 'g1', path: '/games/g1', name: 'g1' } as GameSummary;
const set = {
  name: 'ground', type: 'corner', tile: -1,
  colors: [{ name: 'dirt', color: '#a', tile: 0, probability: 1 }, { name: 'grass', color: '#b', tile: 15, probability: 1 }],
  wangtiles: Array.from({ length: 16 }, (_, m) => {
    const c = (bit: number) => (m & bit ? 2 : 1);
    return { tileid: m, wangid: [0, c(2), 0, c(4), 0, c(8), 0, c(1)] };
  }),
};
const map = () => ({
  type: 'map', infinite: false, orientation: 'orthogonal', width: 5, height: 5, tilewidth: 16, tileheight: 16, nextobjectid: 1,
  tilesets: [{ firstgid: 1, name: 'ground', image: 'g.png', tilecount: 16, wangsets: [set] }],
  layers: [{ id: 1, name: 'ground', type: 'tilelayer', data: new Array(25).fill(1) }],
});

function make() {
  const sets = vi.fn(async () => ok({ sha: 'sha1' }));
  const service = {
    resolve: async () => game,
    manifestGet: async () => ({ manifest: null, issues: [] }),
    levels: { get: async () => ok({ level: map(), issues: [], images: [] }), set: sets, prefabs: { get: async () => ({ ok: false as const, kind: 'error' as const, message: 'x' }) } },
    levelEditor: { request: async () => ok({ handled: false as const, reason: 'not-open' as const }) },
  };
  return { tools: createGameMcpTools({ service: service as never, webContents: () => null } as GameMcpDeps), sets };
}
const written = (sets: ReturnType<typeof make>['sets']) => (sets.mock.calls[0] as unknown as [string, string, { layers: { data: number[] }[] }])[2].layers[0]!.data;

describe('game_tiles_*', () => {
  it('J1: paint of 3 cells writes exactly 3 and reports tilesChanged', async () => {
    const { tools, sets } = make();
    const out = await tools.game_tiles_paint(GameTilesPaintInputSchema.parse({ game: 'g1', scene: 'level', layer: 'ground', cells: [{ x: 0, y: 0, tile: 4 }, { x: 1, y: 0, tile: 4 }, { x: 2, y: 2, tile: null }] }));
    expect(out).toMatchObject({ applied: 'file', tilesChanged: 3, saved: true, sha: 'sha1' });
    expect(written(sets).filter((g) => g !== 1)).toHaveLength(3);
  });

  it('J1: an out-of-bounds cell is an error and writes nothing', async () => {
    const { tools, sets } = make();
    await expect(tools.game_tiles_paint(GameTilesPaintInputSchema.parse({ game: 'g1', scene: 'level', layer: 'ground', cells: [{ x: 5, y: 0, tile: 1 }] }))).rejects.toThrow(/outside/);
    expect(sets).not.toHaveBeenCalled();
  });

  it('a paint that changes nothing writes nothing', async () => {
    const { tools, sets } = make();
    const out = await tools.game_tiles_paint(GameTilesPaintInputSchema.parse({ game: 'g1', scene: 'level', layer: 'ground', cells: [{ x: 0, y: 0, tile: 0 }] }));
    expect(out.tilesChanged).toBe(0);
    expect(sets).not.toHaveBeenCalled();
  });

  it('fills a region', async () => {
    const { tools, sets } = make();
    const out = await tools.game_tiles_fill(GameTilesFillInputSchema.parse({ game: 'g1', scene: 'level', layer: 'ground', at: { x: 0, y: 0 }, tile: 7 }));
    expect(out.tilesChanged).toBe(25);
    expect(written(sets).every((g) => g === 8)).toBe(true);
  });

  it('J2: autotile over a rect changes the cells and their neighbours', async () => {
    const { tools, sets } = make();
    const out = await tools.game_tiles_autotile(GameTilesAutotileInputSchema.parse({ game: 'g1', scene: 'level', layer: 'ground', wangset: 'ground', color: 'grass', rect: { x: 1, y: 1, width: 2, height: 2 } }));
    expect(out.tilesChanged).toBeGreaterThanOrEqual(4);
    expect(written(sets)).not.toEqual(new Array(25).fill(1));
  });

  it('an unknown wangset is a tool error', async () => {
    const { tools } = make();
    await expect(tools.game_tiles_autotile(GameTilesAutotileInputSchema.parse({ game: 'g1', scene: 'level', layer: 'ground', wangset: 'nope', color: 'grass', cells: [{ x: 0, y: 0 }] }))).rejects.toThrow(/No wangset/);
  });
});
