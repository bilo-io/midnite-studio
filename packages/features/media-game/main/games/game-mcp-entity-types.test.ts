import { describe, expect, it, vi } from 'vitest';

import { failure, ok, parseGameManifest, type GameSummary } from '@midnite/studio-shared';

import { createGameMcpTools, type GameMcpDeps } from './game-mcp';

// vitest: game_entity_types and game_entity_types_set over a fake service (Phase 142 Theme H).
const game = { gameId: 'g1', path: '/games/g1', name: 'g1' } as GameSummary;
const door = { type: 'door', dimension: 'both' as const, fields: [{ kind: 'link' as const, name: 'opens', required: false }] };
const baseManifest = { version: 1, name: 'g1', engine: 'phaser', dimension: '2d', perspective: 'top-down', genre: null, starter: 'blank', kitVersion: '0.17.0' };

function make(extra: Record<string, unknown> = {}) {
  let disk: Record<string, unknown> = { ...baseManifest, ...extra };
  const update = vi.fn(async (_g: string, change: (current: Record<string, unknown>) => Record<string, unknown> | string) => {
    disk = { ...disk, starter: 'edited-meanwhile' }; // a concurrent manifest edit lands before this write runs
    const next = change(disk);
    if (typeof next === 'string') return failure(next);
    const parsed = parseGameManifest(next);
    if (!parsed.ok) return failure(parsed.issues[0]?.message ?? 'invalid');
    disk = next;
    return ok();
  });
  const service = {
    resolve: async () => game,
    manifestGet: async () => {
      const parsed = parseGameManifest(disk);
      return parsed.ok ? { manifest: parsed.manifest, issues: [] } : { manifest: null, issues: parsed.issues };
    },
    manifestUpdate: update,
    levels: {},
    levelEditor: {},
  };
  return { tools: createGameMcpTools({ service: service as never, webContents: () => null } as GameMcpDeps), update, disk: () => disk };
}

describe('game_entity_types', () => {
  it('H1: lists defaults as default and the manifest\'s own (and overrides) as manifest', async () => {
    const { tools } = make({ entityTypes: [door, { type: 'enemy', dimension: 'both', fields: [] }] });
    const out = await tools.game_entity_types({ game: 'g1' });
    const by = Object.fromEntries(out.types.map((t) => [t.type, t.source]));
    expect(by).toMatchObject({ spawn: 'default', spawner: 'default', door: 'manifest', enemy: 'manifest' });
    expect(out.types.find((t) => t.type === 'enemy')!.fields).toEqual([]);
    expect(out.types.filter((t) => t.type === 'enemy')).toHaveLength(1);
  });

  it('filters by dimension', async () => {
    const { tools } = make();
    const types = (await tools.game_entity_types({ game: 'g1', dimension: '2d' })).types.map((t) => t.type);
    expect(types).toContain('hazard');
    expect(types).not.toContain('prop');
  });
});

describe('game_entity_types_set', () => {
  it('adds and replaces inside the manifest update and keeps a concurrent manifest edit', async () => {
    const { tools, update, disk } = make({ entityTypes: [door] });
    const out = await tools.game_entity_types_set({ game: 'g1', types: [{ ...door, label: 'Door' }, { type: 'switch', dimension: 'both', fields: [] }] });
    expect(update).toHaveBeenCalledTimes(1);
    expect(out).toMatchObject({ declared: ['door', 'switch'], added: ['switch'], replaced: ['door'], removed: [] });
    expect(disk().starter).toBe('edited-meanwhile');
    expect((disk().entityTypes as Array<{ label?: string }>)[0]!.label).toBe('Door');
  });

  it('removes a manifest type so the default applies again, and drops the key when none are left', async () => {
    const { tools, disk } = make({ entityTypes: [{ type: 'enemy', dimension: 'both', fields: [] }] });
    const out = await tools.game_entity_types_set({ game: 'g1', remove: ['enemy'] });
    expect(out).toMatchObject({ removed: ['enemy'], declared: [] });
    expect(Object.hasOwn(disk(), 'entityTypes')).toBe(false);
    expect((await tools.game_entity_types({ game: 'g1' })).types.find((t) => t.type === 'enemy')!.source).toBe('default');
  });

  it('refuses removing an undeclared or built-in type, writing nothing', async () => {
    const { tools, disk } = make();
    await expect(tools.game_entity_types_set({ game: 'g1', remove: ['enemy'] })).rejects.toThrow(/built-in/);
    await expect(tools.game_entity_types_set({ game: 'g1', remove: ['nope'] })).rejects.toThrow(/declares no type/);
    expect(Object.hasOwn(disk(), 'entityTypes')).toBe(false);
  });

  it('refuses duplicate types, duplicate or prototype-named fields and prototype-named types', async () => {
    const { tools } = make();
    await expect(tools.game_entity_types_set({ game: 'g1', types: [door, door] })).rejects.toThrow(/once/);
    await expect(tools.game_entity_types_set({ game: 'g1', types: [{ ...door, fields: [...door.fields, ...door.fields] }] })).rejects.toThrow(/twice/);
    await expect(tools.game_entity_types_set({ game: 'g1', types: [{ ...door, fields: [{ kind: 'bool', name: 'constructor' }] }] })).rejects.toThrow(/not a usable field name/);
    await expect(tools.game_entity_types_set({ game: 'g1', types: [{ type: 'constructor', dimension: 'both', fields: [] }] })).rejects.toThrow(/not a usable type name/);
  });

  it('an empty call is a read and does not touch the manifest', async () => {
    const { tools, update } = make({ entityTypes: [door] });
    expect(await tools.game_entity_types_set({ game: 'g1' })).toMatchObject({ declared: ['door'], added: [] });
    expect(update).not.toHaveBeenCalled();
  });
});
