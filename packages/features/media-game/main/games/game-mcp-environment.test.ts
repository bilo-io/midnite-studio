import { describe, expect, it, vi } from 'vitest';

import { applyLevelOps, failure, levelProperties, ok, type GameSummary, type LevelOp } from '@midnite/studio-shared';

import { createGameMcpTools, type GameMcpDeps } from './game-mcp';

// vitest: game_level_environment over a fake service. Phase 144 Theme J — the read, and the set on both write paths.
const game = { gameId: 'g1', path: '/games/g1', name: 'g1' } as GameSummary;
const map = (data: number[] = new Array(4).fill(1), properties: unknown[] = [{ name: 'midnite.sky', type: 'string', value: 'day' }]) => ({
  type: 'map', infinite: false, orientation: 'orthogonal', width: 2, height: 2, tilewidth: 16, tileheight: 16, nextobjectid: 1,
  tilesets: [], layers: [{ id: 1, name: 'ground', type: 'tilelayer', data }], properties,
});
const dataOf = (level: unknown) => (level as { layers: { data: number[] }[] }).layers[0]!.data;
const ctx = { unit: 'px' as const, entityTypes: [] };

function makeFile() {
  let disk: unknown = map();
  const get = vi.fn(async () => ok({ level: disk, issues: [], images: [] }));
  const sets = vi.fn(async (_g: string, _s: string, level: unknown) => { disk = level; return ok({ sha: 'sha1' }); });
  const update = vi.fn(async (_g: string, _s: string, change: (level: unknown) => unknown) => {
    disk = map([9, 1, 1, 9]); // a write lands before the queue runs this one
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
  return { tools: createGameMcpTools({ service: service as never, webContents: () => null } as GameMcpDeps), sets, update, disk: () => disk };
}

function makeEditor() {
  let live: unknown = map([9, 1, 1, 9]);
  const applied: LevelOp[][] = [];
  const request = vi.fn(async (req: { kind: string; ops?: LevelOp[] }) => {
    if (req.kind === 'apply') {
      applied.push(req.ops!);
      const result = applyLevelOps(live, req.ops!, ctx);
      if (!result.ok) return failure(result.errors.map((e) => e.message).join('; '));
      live = result.level;
      return ok({ handled: true as const, value: { changeSetId: 'c1', added: [], updated: [], deleted: [], refs: {}, tilesChanged: 0 } });
    }
    return ok({ handled: true as const, value: { level: live, dirty: true } });
  });
  const service = {
    resolve: async () => game,
    manifestGet: async () => ({ manifest: null, issues: [] }),
    levels: { get: vi.fn(async () => ok({ level: map(), issues: [], images: [] })), set: vi.fn(), prefabs: { get: async () => ({ ok: false as const, kind: 'error' as const, message: 'x' }) } },
    levelEditor: { request },
  };
  return { tools: createGameMcpTools({ service: service as never, webContents: () => null } as GameMcpDeps), applied, live: () => live };
}

describe('game_level_environment', () => {
  it('reads the environment without writing', async () => {
    const { tools, sets, update } = makeFile();
    const out = await tools.game_level_environment({ game: 'g1', scene: 'level' });
    expect(out).toMatchObject({ environment: { sky: 'day', weather: 'auto', timeOfDay: null }, issues: [], source: 'file', dirty: false });
    expect(out.applied).toBeUndefined();
    expect(sets).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('file path: the set lands on the latest file inside the write queue and keeps a concurrent edit', async () => {
    const { tools, update, sets, disk } = makeFile();
    const out = await tools.game_level_environment({ game: 'g1', scene: 'level', set: { timeOfDay: 18, sky: null, fog: true } });
    expect(update).toHaveBeenCalledTimes(1);
    expect(sets).not.toHaveBeenCalled();
    expect(dataOf(disk())).toEqual([9, 1, 1, 9]);
    expect(levelProperties(disk() as never)).toEqual({ 'midnite.timeOfDay': 18, 'midnite.fog': true });
    expect(out).toMatchObject({ applied: 'file', saved: true, sha: 'sha1', environment: { timeOfDay: 18, sky: null, fog: true } });
  });

  it('editor path: the op carries the patch and the live edits survive', async () => {
    const { tools, applied, live } = makeEditor();
    const out = await tools.game_level_environment({ game: 'g1', scene: 'level', set: { timeOfDay: 6, weather: 'rain' } });
    expect(applied[0]).toEqual([{ op: 'map', set: { 'midnite.timeOfDay': 6, 'midnite.weather': 'rain' }, unset: [] }]);
    expect(dataOf(live())).toEqual([9, 1, 1, 9]);
    expect(out).toMatchObject({ applied: 'editor', source: 'editor', dirty: true, environment: { timeOfDay: 6, weather: 'rain', sky: 'day' } });
  });

  it('J1: an out-of-range value fails the call and writes nothing', async () => {
    const { tools, disk } = makeFile();
    await expect(tools.game_level_environment({ game: 'g1', scene: 'level', set: { timeOfDay: 30 } })).rejects.toThrow(/midnite\.timeOfDay: 30 is outside 0 to 24/);
    expect(levelProperties(disk() as never)).toEqual({ 'midnite.sky': 'day' });
  });

  it('an empty set is a read and writes nothing', async () => {
    const { tools, sets, update } = makeFile();
    const out = await tools.game_level_environment({ game: 'g1', scene: 'level', set: {} });
    expect(out.applied).toBeUndefined();
    expect(sets).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});
