import { describe, expect, it, vi } from 'vitest';

import { GameLevelDiffInputSchema, GameLevelPinsInputSchema, ok, parseLevelNotes, type GameSummary, type LevelNotes } from '@midnite/studio-shared';

import { createGameMcpTools, type GameMcpDeps } from './game-mcp';

// vitest: game_level_history, game_level_diff and game_level_pins over a fake service — nothing real is touched.
const game = { gameId: 'g1', path: '/games/g1', name: 'g1' } as GameSummary;
const obj = (id: number, x: number) => ({ id, name: `o${id}`, type: 'crate', x, y: 0, width: 16, height: 16 });
const map = (objects: unknown[]) => ({
  type: 'map', infinite: false, orientation: 'orthogonal', width: 10, height: 10, tilewidth: 16, tileheight: 16, nextobjectid: 10, tilesets: [],
  layers: [{ id: 1, name: 'Entities', type: 'objectgroup', objects }],
});

function make(opts: { editor?: unknown; notes?: LevelNotes } = {}) {
  let notes = opts.notes ?? parseLevelNotes(null);
  const setNotes = vi.fn(async (req: { notes: LevelNotes }) => {
    notes = req.notes;
    return ok({ sha: 'nsha' });
  });
  // The write queue's read-modify-write: `change` sees the pins as they are when the queue runs, not what was read earlier.
  const updateNotes = vi.fn(async (_g: string, _s: string, change: (n: LevelNotes) => { ok: true; value: LevelNotes } | { ok: false; kind: 'error'; message: string }) => {
    const changed = change(notes);
    if (!changed.ok) return changed;
    notes = changed.value;
    return ok({ sha: 'nsha', notes });
  });
  const history = vi.fn(async () => ok({ commits: [{ sha: 'abc1234', author: 'a', email: 'a@b.c', date: '2026-12-01T00:00:00Z', subject: 'Edit' }], more: false }));
  const service = {
    resolve: async () => game,
    levels: {
      get: async () => ok({ level: map([obj(1, 0)]), issues: [], images: [] }),
      at: async () => ok({ sha: 'abc1234', level: map([obj(1, 0), obj(2, 5)]), issues: [] }),
      history,
      notes: async () => ok({ notes }),
      setNotes,
      updateNotes,
    },
    levelEditor: {
      request: async () => (opts.editor ? ok({ handled: true as const, value: { level: opts.editor, dirty: true } }) : ok({ handled: false as const, reason: 'not-open' as const })),
    },
  };
  return { tools: createGameMcpTools({ service: service as never, webContents: () => null } as GameMcpDeps), setNotes, history, updateNotes, setCurrent: (n: LevelNotes) => { notes = n; } };
}

describe('game_level_history', () => {
  it('lists commits', async () => {
    const { tools, history } = make();
    expect((await tools.game_level_history({ game: 'g1', scene: 'level', limit: 5 })).commits).toHaveLength(1);
    expect(history).toHaveBeenCalledWith({ gameId: 'g1', scene: 'level', limit: 5 });
  });
});

describe('game_level_diff', () => {
  const input = (from: string, to?: string) => GameLevelDiffInputSchema.parse({ game: 'g1', scene: 'level', from, ...(to ? { to } : {}) });

  it('H1: from saved with the editor open diffs against the unsaved state', async () => {
    const { tools } = make({ editor: map([obj(1, 0), obj(3, 9)]) });
    const out = await tools.game_level_diff(input('saved'));
    expect(out.source).toBe('editor');
    expect(out.objects.added).toHaveLength(1);
  });

  it('with no editor open, saved against current is no change', async () => {
    const out = await make().tools.game_level_diff(input('saved'));
    expect(out).toMatchObject({ source: 'file', summary: 'No changes' });
  });

  it('diffs a commit against the saved file', async () => {
    const out = await make().tools.game_level_diff(input('abc1234', 'saved'));
    expect(out.objects.removed).toHaveLength(1);
  });
});

describe('game_level_pins', () => {
  it('lists pins and hides resolved ones on request', async () => {
    const notes = parseLevelNotes({ version: 1, pins: [{ id: 'a', x: 1, y: 1, text: 't', author: 'x', createdAt: 'c' }, { id: 'b', x: 2, y: 2, text: 'u', author: 'x', createdAt: 'c', resolved: true }] });
    const { tools, setNotes } = make({ notes });
    expect((await tools.game_level_pins(GameLevelPinsInputSchema.parse({ game: 'g1', scene: 'level' }))).pins).toHaveLength(2);
    expect((await tools.game_level_pins(GameLevelPinsInputSchema.parse({ game: 'g1', scene: 'level', showResolved: false }))).pins).toHaveLength(1);
    expect(setNotes).not.toHaveBeenCalled();
  });

  it('adds, resolves and removes in one commit', async () => {
    const notes = parseLevelNotes({ version: 1, pins: [{ id: 'a', x: 1, y: 1, text: 't', author: 'x', createdAt: 'c' }, { id: 'b', x: 2, y: 2, text: 'u', author: 'x', createdAt: 'c' }] });
    const { tools, updateNotes } = make({ notes });
    const out = await tools.game_level_pins(GameLevelPinsInputSchema.parse({ game: 'g1', scene: 'level', add: [{ x: 3, y: 3, text: 'new' }], resolve: ['a'], remove: ['b'] }));
    expect(updateNotes).toHaveBeenCalledTimes(1);
    expect(out.sha).toBe('nsha');
    expect(out.pins.map((p) => [p.text, p.resolved ?? false])).toEqual([['t', true], ['new', false]]);
  });

  it('names an unknown pin id and writes nothing', async () => {
    const notes = parseLevelNotes({ version: 1, pins: [{ id: 'a', x: 1, y: 1, text: 't', author: 'x', createdAt: 'c' }] });
    const { tools, updateNotes } = make({ notes });
    await expect(tools.game_level_pins(GameLevelPinsInputSchema.parse({ game: 'g1', scene: 'level', resolve: ['a', 'p1x'], remove: ['zz'] }))).rejects.toThrow(/No pin with id p1x, zz/);
    expect(updateNotes.mock.results).toHaveLength(1);
    // The pins are unchanged: a re-list shows the one pin, unresolved.
    expect((await tools.game_level_pins(GameLevelPinsInputSchema.parse({ game: 'g1', scene: 'level' }))).pins.map((p) => p.resolved ?? false)).toEqual([false]);
  });

  it('applies the ops to the pins as they are inside the queue, not as first read', async () => {
    const { tools, setCurrent } = make({ notes: parseLevelNotes(null) });
    // A Pins-tab edit lands after the tool started: the fake queue runs `change` against the latest pins.
    setCurrent(parseLevelNotes({ version: 1, pins: [{ id: 'ui', x: 1, y: 1, text: 'from the tab', author: 'x', createdAt: 'c' }] }));
    const out = await tools.game_level_pins(GameLevelPinsInputSchema.parse({ game: 'g1', scene: 'level', add: [{ x: 2, y: 2, text: 'agent' }] }));
    expect(out.pins.map((p) => p.text)).toEqual(['from the tab', 'agent']);
  });
});
