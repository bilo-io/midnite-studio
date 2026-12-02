import { describe, expect, it, vi } from 'vitest';

import { GameTilesAutotileInputSchema, GameTilesFillInputSchema, GameTilesPaintInputSchema, applyLevelOps, failure, ok, type GameSummary, type LevelOp } from '@midnite/studio-shared';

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
const map = (data: number[] = new Array(25).fill(1)) => ({
  type: 'map', infinite: false, orientation: 'orthogonal', width: 5, height: 5, tilewidth: 16, tileheight: 16, nextobjectid: 1,
  tilesets: [{ firstgid: 1, name: 'ground', image: 'g.png', tilecount: 16, wangsets: [set] }],
  layers: [{ id: 1, name: 'ground', type: 'tilelayer', data }],
});
const dataOf = (level: unknown) => (level as { layers: { data: number[] }[] }).layers[0]!.data;
/** A concurrent writer's edits: two cells the tool never names. */
const concurrent = () => {
  const data = new Array(25).fill(1);
  data[0] = 9;
  data[24] = 9;
  return data;
};
const ctx = { unit: 'px' as const, entityTypes: [] };

/** The file path: `levels.get` answers a stale level first and a changed one after; `update` reads the latest, as the write queue does. */
function makeFile() {
  let reads = 0;
  let disk: unknown = map();
  const get = vi.fn(async () => ok({ level: reads++ === 0 ? map() : disk, issues: [], images: [] }));
  const sets = vi.fn(async (_g: string, _s: string, level: unknown) => { disk = level; return ok({ sha: 'sha1' }); });
  const update = vi.fn(async (_g: string, _s: string, change: (level: unknown) => unknown) => {
    disk = map(concurrent()); // a write lands before the queue runs this one
    const changed = (await change(disk)) as { ok: boolean; message?: string; value?: { level: unknown; result: unknown } };
    if (!changed.ok) return failure(changed.message ?? 'x');
    disk = changed.value!.level;
    return ok({ sha: 'sha1', result: changed.value!.result });
  });
  const service = {
    resolve: async () => game,
    manifestGet: async () => ({ manifest: null, issues: [] }),
    levels: { get, set: sets, update, prefabs: { get: async () => ({ ok: false as const, kind: 'error' as const, message: 'x' }) } },
    levelEditor: { request: async () => ok({ handled: false as const, reason: 'not-open' as const }) },
  };
  return { tools: createGameMcpTools({ service: service as never, webContents: () => null } as GameMcpDeps), get, sets, update, disk: () => disk };
}

/** The editor path: the renderer applies the ops to its live level, which holds the concurrent edits. */
function makeEditor() {
  let live: unknown = map(concurrent());
  const applied: LevelOp[][] = [];
  const get = vi.fn(async () => ok({ level: map(), issues: [], images: [] }));
  const request = vi.fn(async (req: { kind: string; ops?: LevelOp[] }) => {
    if (req.kind === 'apply') {
      applied.push(req.ops!);
      const result = applyLevelOps(live, req.ops!, ctx);
      if (!result.ok) return failure(result.errors.map((e) => e.message).join('; '));
      live = result.level;
      return ok({ handled: true as const, value: { changeSetId: 'c1', added: [], updated: [], deleted: [], refs: {}, tilesChanged: result.tilesChanged } });
    }
    return ok({ handled: true as const, value: { level: live, dirty: true } });
  });
  const service = {
    resolve: async () => game,
    manifestGet: async () => ({ manifest: null, issues: [] }),
    levels: { get, set: vi.fn(), prefabs: { get: async () => ({ ok: false as const, kind: 'error' as const, message: 'x' }) } },
    levelEditor: { request },
  };
  return { tools: createGameMcpTools({ service: service as never, webContents: () => null } as GameMcpDeps), get, applied, live: () => live };
}

describe('game_tiles_* on the file path', () => {
  it('J1: paint of 3 cells writes exactly 3 and reports tilesChanged', async () => {
    const { tools, disk } = makeFile();
    const out = await tools.game_tiles_paint(GameTilesPaintInputSchema.parse({ game: 'g1', scene: 'level', layer: 'ground', cells: [{ x: 1, y: 0, tile: 4 }, { x: 2, y: 0, tile: 4 }, { x: 2, y: 2, tile: null }] }));
    expect(out).toMatchObject({ applied: 'file', tilesChanged: 3, saved: true, sha: 'sha1' });
    expect(dataOf(disk()).filter((g, i) => g !== concurrent()[i])).toHaveLength(3);
  });

  it('J1: an out-of-bounds cell is an error and writes nothing', async () => {
    const { tools, sets, disk } = makeFile();
    await expect(tools.game_tiles_paint(GameTilesPaintInputSchema.parse({ game: 'g1', scene: 'level', layer: 'ground', cells: [{ x: 5, y: 0, tile: 1 }] }))).rejects.toThrow(/outside/);
    expect(sets).not.toHaveBeenCalled();
    expect(dataOf(disk())).toEqual(concurrent());
  });

  it('W1: fill compiles against the level the write sees and keeps a concurrent edit', async () => {
    const { tools, get, disk } = makeFile();
    const out = await tools.game_tiles_fill(GameTilesFillInputSchema.parse({ game: 'g1', scene: 'level', layer: 'ground', at: { x: 2, y: 2 }, tile: 4 }));
    expect(get).not.toHaveBeenCalled();
    const data = dataOf(disk());
    expect(data[0]).toBe(9);
    expect(data[24]).toBe(9);
    expect(data[1]).toBe(5);
    expect(out.tilesChanged).toBe(25 - 2);
  });

  it('W1: autotile keeps a concurrent edit to a neighbour', async () => {
    const { tools, disk } = makeFile();
    const out = await tools.game_tiles_autotile(GameTilesAutotileInputSchema.parse({ game: 'g1', scene: 'level', layer: 'ground', wangset: 'ground', color: 'grass', cells: [{ x: 2, y: 2 }] }));
    expect(out.tilesChanged).toBeGreaterThan(0);
    expect(dataOf(disk())[24]).toBe(9);
    expect(dataOf(disk())[0]).toBe(9);
  });

  it('J2: autotile over a rect changes the cells and their neighbours', async () => {
    const { tools } = makeFile();
    const out = await tools.game_tiles_autotile(GameTilesAutotileInputSchema.parse({ game: 'g1', scene: 'level', layer: 'ground', wangset: 'ground', color: 'grass', rect: { x: 1, y: 1, width: 2, height: 2 } }));
    expect(out.tilesChanged).toBeGreaterThanOrEqual(4);
  });

  it('an unknown wangset is a tool error', async () => {
    const { tools } = makeFile();
    await expect(tools.game_tiles_autotile(GameTilesAutotileInputSchema.parse({ game: 'g1', scene: 'level', layer: 'ground', wangset: 'nope', color: 'grass', cells: [{ x: 0, y: 0 }] }))).rejects.toThrow(/No wangset/);
  });
});

describe('game_tiles_* on the editor path', () => {
  it('W1: sends the intent, never cells computed from a read, and keeps the live edits', async () => {
    const { tools, get, applied, live } = makeEditor();
    const out = await tools.game_tiles_fill(GameTilesFillInputSchema.parse({ game: 'g1', scene: 'level', layer: 'ground', at: { x: 2, y: 2 }, tile: 4 }));
    expect(get).not.toHaveBeenCalled();
    expect(applied[0]![0]).toMatchObject({ op: 'tile-fill' });
    expect(out).toMatchObject({ applied: 'editor', tilesChanged: 23 });
    expect(dataOf(live())[0]).toBe(9);
    expect(dataOf(live())[24]).toBe(9);
  });

  it('W1: autotile keeps the live neighbour edit', async () => {
    const { tools, applied, live } = makeEditor();
    await tools.game_tiles_autotile(GameTilesAutotileInputSchema.parse({ game: 'g1', scene: 'level', layer: 'ground', wangset: 'ground', color: 'grass', cells: [{ x: 2, y: 2 }] }));
    expect(applied[0]![0]).toMatchObject({ op: 'tile-autotile' });
    expect(dataOf(live())[24]).toBe(9);
  });
});
