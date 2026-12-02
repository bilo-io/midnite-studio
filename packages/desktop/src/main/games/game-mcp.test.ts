import { EVENT_CHANNELS, GAMES_OFF_MESSAGE, GAMES_OLLAMA_WARNING, MCP_TOOLS, type GameLogEntry, type GameSummary } from '@midnite/studio-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dispatchMcpCall } from '../mcp/dispatch';
import { setGameTools } from '../mcp/game-tools';
import { resetMcpAllowUiStateForTests, setMcpAllowGamesState } from '../mcp/ui-gate';
import {
  createGameMcpTools,
  toInputEvent,
  type GameImage,
  type GamePageContents as GameWebContents,
} from '@midnite/studio-feature-media-game/main';

/**
 * The `game_*` tools (now the games feature's, Phase 113 Theme S slice 3) behind Studio's consent gate
 * (`mcp/game-tools.ts`) and its global dispatcher — so this file stays with the gate, in the desktop.
 */

/** vitest: the game_* tools through the real dispatcher, with a fake service and a fake `webContents`. */

const GAME: GameSummary = {
  gameId: 'gabc',
  name: 'Demo',
  path: '/games/demo',
  engine: 'phaser',
  dimension: '2d',
  starter: 'blank',
  dirty: false,
  valid: true,
  issue: null,
  status: 'warn',
  findingCount: 1,
};

const DIAGNOSIS = {
  path: '/games/demo',
  hasManifest: true,
  findings: [{ rule: 'kit.outdated' as const, level: 'warn' as const, area: 'kit' as const, message: 'Kit 0.1.0 is older.', path: 'kit', fixId: 'upgrade-kit' as const }],
  counts: { error: 0, warn: 1, info: 0 },
  status: 'warn' as const,
};

function fakeImage(width = 800, height = 600): GameImage {
  return {
    getSize: () => ({ width, height }),
    resize: ({ width: w, height: h }) => fakeImage(w, h),
    toPNG: () => Buffer.from(`png-${width}x${height}`),
  };
}

function fakeWebContents(executeJavaScript: GameWebContents['executeJavaScript'] = async () => 'null'): GameWebContents & {
  sent: Array<Parameters<GameWebContents['sendInputEvent']>[0]>;
} {
  const sent: Array<Parameters<GameWebContents['sendInputEvent']>[0]> = [];
  return {
    sent,
    capturePage: vi.fn(async () => fakeImage()),
    sendInputEvent: (event) => void sent.push(event),
    executeJavaScript: vi.fn(executeJavaScript),
    focus: vi.fn(),
  };
}

const notStubbed = (): never => {
  throw new Error('not stubbed in this test');
};

function setup(
  wc: GameWebContents | null,
  opts: {
    logs?: GameLogEntry[];
    manifest?: Record<string, unknown>;
    importAsset?: Parameters<typeof createGameMcpTools>[0]['importAsset'];
    playtests?: Parameters<typeof createGameMcpTools>[0]['playtests'];
    levels?: Partial<Parameters<typeof createGameMcpTools>[0]['service']['levels']>;
    goto?: Parameters<typeof createGameMcpTools>[0]['service']['goto'];
    levelEditor?: Parameters<typeof createGameMcpTools>[0]['service']['levelEditor'];
  } = {},
) {
  const baseGet = async () => ({ ok: true as const, value: { level: { type: 'map' }, issues: [], images: [{ path: 't.png', dataUrl: 'data:image/png;base64,AAAA' }] } });
  const baseSet = async (_g?: string, _s?: string, _l?: unknown) => ({ ok: true as const, value: { sha: 'abc123' } });
  const emitted: Array<[string, unknown]> = [];
  const manifestSet = vi.fn(async () => ({ ok: true as const }));
  const manifestUpdate = vi.fn(async (_g: string, change: (current: Record<string, unknown>) => Record<string, unknown> | string) => {
    const next = change({ ...(opts.manifest ?? {}) });
    return typeof next === 'string' ? { ok: false as const, kind: 'error' as const, message: next } : { ok: true as const };
  });
  const tools = createGameMcpTools({
    service: {
      resolve: async (target) => (target === GAME.gameId || target === GAME.path ? GAME : null),
      list: async () => [GAME],
      levels: {
        list: async () => ({ ok: true as const, value: { scenes: [{ scene: 'level', bytes: 9, dimension: '2d' as const, issue: null }], start: 'level', readsLevels: true } }),
        get: baseGet,
        set: baseSet,
        // The write queue's read-modify-write over whichever get and set this test stubs.
        update: (async (g: string, sc: string, change: (level: unknown) => unknown) => {
          const read = await (opts.levels?.get ?? baseGet)(g, sc);
          if (!read.ok) return read;
          const changed = (await change(read.value.level)) as { ok: true; value: { level: unknown; result: unknown } } | { ok: false };
          if (!changed.ok) return changed;
          const wrote = await (opts.levels?.set ?? baseSet)(g, sc, changed.value.level);
          return wrote.ok ? { ok: true as const, value: { sha: wrote.value.sha, result: changed.value.result } } : wrote;
        }) as never,
        mapAsset: async () => ({ ok: true as const, value: { level: { type: 'map' }, issues: [] } }),
        // The levels surface no game_* tool here reaches: a call means a test needs its own stub.
        model: notStubbed,
        prefabs: { list: notStubbed, get: notStubbed, set: notStubbed, delete: notStubbed },
        assetThumb: notStubbed,
        notes: notStubbed,
        setNotes: notStubbed,
        updateNotes: notStubbed,
        history: notStubbed,
        at: notStubbed,
        terrainDetail: notStubbed,
        preview: notStubbed,
        previewEnd: notStubbed,
        ...opts.levels,
      },
      levelEditor: opts.levelEditor ?? { request: async () => ({ ok: true as const, value: { handled: false as const, reason: 'not-open' as const } }), resolve: () => undefined, setOpen: () => undefined, open: () => null },
      goto: opts.goto ?? (async () => ({ ok: true as const, value: { via: 'hook' as const } })),
      entities: { get: notStubbed, watch: notStubbed },
      debug: notStubbed,
      doctor: async (req) => (req.gameId === GAME.gameId || req.path === GAME.path ? { ok: true as const, value: DIAGNOSIS } : { ok: false as const, kind: 'error' as const, message: 'That game was not found.' }),
      doctorFix: async (req) =>
        req.path === GAME.path ? { ok: true as const, value: { commit: 'abc1234', diagnosis: DIAGNOSIS } } : { ok: false as const, kind: 'error' as const, message: 'That game was not found.' },
      create: async () => ({ ok: true as const, value: { path: '/games/new', gameId: 'gnew' } }),
      manifestGet: async () => ({ manifest: (opts.manifest ?? { kitVersion: '0.1.0', vendored: { phaser: '3.80.1' }, assets: [] }) as never, issues: [] }),
      manifestSet,
      manifestUpdate,
      run: async () => ({ ok: true as const, value: { runId: 'r1' } }),
      stop: () => ({ ok: true as const }),
      reload: () => ({ ok: true as const }),
      logs: (_id, since = 0) => ({ runId: 'r1', entries: (opts.logs ?? []).filter((entry) => entry.seq > since) }),
      emit: (channel, payload) => void emitted.push([channel, payload]),
      isRunning: () => wc !== null,
    },
    webContents: () => wc,
    importAsset: opts.importAsset,
    playtests: opts.playtests,
  });
  setGameTools(tools);
  return { emitted, manifestSet, manifestUpdate };
}

const entry = (seq: number, level: GameLogEntry['level'] = 'log'): GameLogEntry => ({ seq, at: seq, level, text: `line ${seq}` });

describe('game_import_asset', () => {
  beforeEach(() => resetMcpAllowUiStateForTests());
  afterEach(() => setGameTools(null));

  it('imports into the resolved game once the switch is on, and answers the import with the gameId', async () => {
    const importAsset = vi.fn(async (req: { gameId: string }) => ({
      ok: true as const,
      value: { name: 'hero', kind: 'sprite' as const, path: 'assets/sprite/hero', sha256: 'abc', commit: 'sha1', entry: req.gameId && 'atlas.json' },
    }));
    setup(null, { importAsset });
    setMcpAllowGamesState(true);
    const result = await dispatchMcpCall('game_import_asset', { game: GAME.path, source: { tab: 'sprite', repoPath: '/r', path: 'characters/hero' }, name: 'hero' });
    expect(result).toMatchObject({ ok: true, value: { gameId: 'gabc', name: 'hero', path: 'assets/sprite/hero', commit: 'sha1' } });
    expect(importAsset).toHaveBeenCalledWith({ gameId: 'gabc', source: { tab: 'sprite', repoPath: '/r', path: 'characters/hero' }, name: 'hero' });
  });

  it('answers a failed import with its message, and rejects a bad name or an unknown game', async () => {
    setup(null, { importAsset: async () => ({ ok: false as const, kind: 'error', message: 'That item was not found.' }) });
    setMcpAllowGamesState(true);
    expect(await dispatchMcpCall('game_import_asset', { game: 'gabc', source: { packPath: '/p' } })).toMatchObject({ ok: false, message: 'That item was not found.' });
    expect(MCP_TOOLS.game_import_asset.input.safeParse({ game: 'gabc', source: { packPath: '/p' }, name: '../x' }).success).toBe(false);
    expect(await dispatchMcpCall('game_import_asset', { game: 'nope', source: { packPath: '/p' } })).toMatchObject({ ok: false, kind: 'not-found' });
  });
});

describe('play-test tools (Theme O)', () => {
  beforeEach(() => resetMcpAllowUiStateForTests());
  afterEach(() => setGameTools(null));

  it('answers game_playtest as a JSON block plus failure images, and game_assert_frame with the frame and its diff', async () => {
    const playtests = {
      run: vi.fn(async () => ({ gameId: 'gabc', passed: false, runs: [], failures: [Buffer.from('shot')] })),
      assertFrame: vi.fn(async () => ({
        gameId: 'gabc',
        ok: false,
        status: 'fail' as const,
        message: '3.00% of pixels changed',
        baseline: 'playtests/baselines/end@60.png',
        changedFraction: 0.03,
        png: Buffer.from('frame'),
        diffPng: Buffer.from('diff'),
      })),
    } as unknown as NonNullable<Parameters<typeof createGameMcpTools>[0]['playtests']>;
    setup(fakeWebContents(), { playtests });
    setMcpAllowGamesState(true);
    const run = await dispatchMcpCall('game_playtest', { game: 'gabc', name: 'smoke' });
    expect(playtests.run).toHaveBeenCalledWith('gabc', { names: ['smoke'] });
    expect(run).toEqual({
      ok: true,
      value: {
        _content: [
          { type: 'text', text: JSON.stringify({ gameId: 'gabc', passed: false, runs: [] }) },
          { type: 'image', data: Buffer.from('shot').toString('base64'), mimeType: 'image/png' },
        ],
      },
    });
    const frame = (await dispatchMcpCall('game_assert_frame', { game: 'gabc', frame: 60, name: 'end' })) as { ok: true; value: { _content: { type: string }[] } };
    expect(playtests.assertFrame).toHaveBeenCalledWith('gabc', { frame: 60, name: 'end', tolerance: 0.01 });
    expect(frame.value._content.map((b) => b.type)).toEqual(['text', 'text', 'image', 'text', 'image']);
  });
});

describe('game_* over the global MCP dispatcher', () => {
  beforeEach(() => resetMcpAllowUiStateForTests());
  afterEach(() => {
    setGameTools(null);
    vi.useRealTimers();
  });

  it('registers every tool with an input that rejects a missing game', () => {
    for (const id of ['game_open', 'game_run', 'game_state', 'game_screenshot']) {
      expect(MCP_TOOLS[id as 'game_open'].input.safeParse({}).success, id).toBe(false);
    }
  });

  it('game_create carries the Ollama warning when the writer is an Ollama engine, and none for an agent', async () => {
    setup(null);
    setMcpAllowGamesState(true);
    const base = { name: 'X', engine: 'phaser', perspective: 'top-down' };
    expect(await dispatchMcpCall('game_create', { ...base, writer: { kind: 'ollama', model: 'qwen2.5-coder:7b' } })).toEqual({
      ok: true,
      value: { path: '/games/new', gameId: 'gnew', warnings: [GAMES_OLLAMA_WARNING] },
    });
    expect(await dispatchMcpCall('game_create', { ...base, writer: { kind: 'agent', agentId: 'claude' } })).toEqual({
      ok: true,
      value: { path: '/games/new', gameId: 'gnew', warnings: [] },
    });
  });

  it('refuses every write tool with the named reason while the switch is off, touching nothing', async () => {
    const wc = fakeWebContents();
    const { manifestSet, manifestUpdate, emitted } = setup(wc);
    for (const [tool, input] of [
      ['game_create', { name: 'X', engine: 'phaser', perspective: 'top-down' }],
      ['game_open', { game: 'gabc' }],
      ['game_set_manifest', { game: 'gabc', patch: { network: 'on' } }],
      ['game_run', { game: 'gabc' }],
      ['game_stop', { game: 'gabc' }],
      ['game_reload', { game: 'gabc' }],
      ['game_input', { game: 'gabc', events: [{ t: 0, type: 'keyDown', key: 'a' }] }],
      ['game_import_asset', { game: 'gabc', source: { packPath: '/tmp/p' } }],
      ['game_replay_record', { game: 'gabc', action: 'start' }],
      ['game_replay_play', { game: 'gabc', replay: 'playtests/replays/a.replay.json' }],
      ['game_assert_state', { game: 'gabc', frame: 1, path: '$.scene', op: 'exists' }],
      ['game_assert_frame', { game: 'gabc', frame: 1, name: 'start' }],
      ['game_playtest', { game: 'gabc' }],
      ['game_level_set', { game: 'gabc', scene: 'level', level: {} }],
      ['game_entity_batch', { game: 'gabc', scene: 'level', ops: [{ op: 'delete', id: 1 }] }],
      ['game_entity_add', { game: 'gabc', scene: 'level', entities: [{ type: 'pickup', x: 1, y: 1 }] }],
      ['game_entity_update', { game: 'gabc', scene: 'level', updates: [{ id: 1, set: { x: 2 } }] }],
      ['game_entity_delete', { game: 'gabc', scene: 'level', ids: [1] }],
      ['game_goto', { game: 'gabc', scene: 'level' }],
      ['game_prefab_save', { game: 'gabc', name: 'hut', dimension: '2d', objects: [{ type: 'prop', x: 1, y: 1 }] }],
      ['game_tiles_paint', { game: 'gabc', scene: 'level', layer: 'ground', cells: [{ x: 0, y: 0, tile: 1 }] }],
      ['game_tiles_fill', { game: 'gabc', scene: 'level', layer: 'ground', at: { x: 0, y: 0 }, tile: 1 }],
      ['game_tiles_autotile', { game: 'gabc', scene: 'level', layer: 'ground', wangset: 'w', color: 'c', cells: [{ x: 0, y: 0 }] }],
      ['game_level_environment', { game: 'gabc', scene: 'level', set: { timeOfDay: 18 } }],
      ['game_entity_types_set', { game: 'gabc', types: [{ type: 'door', fields: [] }] }],
      ['game_level_pins', { game: 'gabc', scene: 'level', add: [{ x: 1, y: 2, text: 'look here' }] }],
      ['game_level_scatter', { game: 'gabc', scene: 'level', area: { cx: 50, cy: 50, radius: 40 }, options: { sources: [{ kind: 'type', type: 'crate' }], radius: 40, density: 1, spacing: 8, seed: 1 } }],
    ] as const) {
      expect(await dispatchMcpCall(tool, input), tool).toEqual({ ok: false, kind: 'refused', message: GAMES_OFF_MESSAGE });
    }
    expect(manifestSet).not.toHaveBeenCalled();
    expect(manifestUpdate).not.toHaveBeenCalled();
    expect(emitted).toEqual([]);
    expect(wc.sent).toEqual([]);
  });

  it('answers the read tools with the switch off', async () => {
    setup(fakeWebContents(), { logs: [entry(1), entry(2)] });
    expect(await dispatchMcpCall('game_list', {})).toMatchObject({ ok: true, value: { games: [{ gameId: 'gabc' }] } });
    expect(await dispatchMcpCall('game_get_manifest', { game: 'gabc' })).toMatchObject({ ok: true });
    expect(await dispatchMcpCall('game_logs', { game: 'gabc' })).toMatchObject({ ok: true, value: { next: 2 } });
  });

  it('H2: game_level_pins lists with the switch off and refuses an add', async () => {
    const notes = vi.fn(async () => ({ ok: true as const, value: { notes: { version: 1 as const, pins: [] } } }));
    setup(fakeWebContents(), { levels: { notes } });
    expect(await dispatchMcpCall('game_level_pins', { game: 'gabc', scene: 'level' })).toMatchObject({ ok: true, value: { pins: [] } });
    expect(await dispatchMcpCall('game_level_pins', { game: 'gabc', scene: 'level', add: [{ x: 1, y: 2, text: 'x' }] })).toEqual({ ok: false, kind: 'refused', message: GAMES_OFF_MESSAGE });
  });

  it('J2: game_level_environment reads with the switch off and refuses a set', async () => {
    const level = { type: 'map', orientation: 'orthogonal', infinite: false, width: 2, height: 2, tilewidth: 16, tileheight: 16, layers: [], tilesets: [], properties: [{ name: 'midnite.timeOfDay', type: 'float', value: 18 }] };
    const get = vi.fn(async () => ({ ok: true as const, value: { level, issues: [], images: [], sha: null } }));
    setup(fakeWebContents(), { levels: { get } });
    expect(await dispatchMcpCall('game_level_environment', { game: 'gabc', scene: 'level' })).toMatchObject({ ok: true, value: { environment: { timeOfDay: 18, weather: 'auto' }, source: 'file' } });
    expect(await dispatchMcpCall('game_level_environment', { game: 'gabc', scene: 'level', set: { timeOfDay: 6 } })).toEqual({ ok: false, kind: 'refused', message: GAMES_OFF_MESSAGE });
  });

  it('H3: game_entity_types reads with the switch off; game_entity_types_set refuses off and commits once on', async () => {
    const { manifestUpdate } = setup(fakeWebContents(), { manifest: { kitVersion: '0.1.0', assets: [], entityTypes: [] } });
    expect(await dispatchMcpCall('game_entity_types', { game: 'gabc' })).toMatchObject({ ok: true, value: { gameId: 'gabc', types: expect.arrayContaining([expect.objectContaining({ type: 'spawn', source: 'default' })]) } });
    expect(await dispatchMcpCall('game_entity_types_set', { game: 'gabc', types: [{ type: 'door', fields: [] }] })).toEqual({ ok: false, kind: 'refused', message: GAMES_OFF_MESSAGE });
    expect(manifestUpdate).not.toHaveBeenCalled();
    setMcpAllowGamesState(true);
    expect(await dispatchMcpCall('game_entity_types_set', { game: 'gabc', types: [{ type: 'door', fields: [] }] })).toMatchObject({ ok: true, value: { added: ['door'], declared: ['door'] } });
    expect(manifestUpdate).toHaveBeenCalledTimes(1);
  });

  it('runs, reloads and stops with the switch on, and opens through the window event', async () => {
    setMcpAllowGamesState(true);
    const { emitted } = setup(fakeWebContents());
    expect(await dispatchMcpCall('game_run', { game: 'gabc' })).toEqual({ ok: true, value: { gameId: 'gabc', runId: 'r1' } });
    expect(await dispatchMcpCall('game_reload', { game: '/games/demo' })).toMatchObject({ ok: true });
    expect(await dispatchMcpCall('game_stop', { game: 'gabc' })).toMatchObject({ ok: true });
    expect(await dispatchMcpCall('game_open', { game: 'gabc' })).toMatchObject({ ok: true, value: { opened: true } });
    expect(emitted).toEqual([[EVENT_CHANNELS.gamesOpen, { gameId: 'gabc' }]]);
  });

  it('refuses a path that is not a game, and an unknown id, as not-found', async () => {
    setMcpAllowGamesState(true);
    setup(fakeWebContents());
    expect(await dispatchMcpCall('game_run', { game: '/etc' })).toEqual({ ok: false, kind: 'not-found', message: 'That folder is not a Midnite game.' });
    expect(await dispatchMcpCall('game_run', { game: 'gnope' })).toMatchObject({ ok: false, kind: 'not-found' });
  });

  it('game_set_manifest merges a patch but refuses to change vendored or kitVersion', async () => {
    setMcpAllowGamesState(true);
    const { manifestSet } = setup(fakeWebContents());
    expect(await dispatchMcpCall('game_set_manifest', { game: 'gabc', patch: { vendored: { phaser: '9.9.9' } } })).toMatchObject({
      ok: false,
      kind: 'refused',
      message: expect.stringContaining('vendored'),
    });
    expect(await dispatchMcpCall('game_set_manifest', { game: 'gabc', patch: { kitVersion: '9.0.0' } })).toMatchObject({ ok: false, kind: 'refused' });
    expect(manifestSet).not.toHaveBeenCalled();
    // An unchanged value is not a change.
    expect(await dispatchMcpCall('game_set_manifest', { game: 'gabc', patch: { kitVersion: '0.1.0', network: 'on' } })).toMatchObject({ ok: true });
    expect(manifestSet).toHaveBeenCalledWith('gabc', { kitVersion: '0.1.0', network: 'on' });
  });

  it('game_screenshot needs a running game, downscales, and returns PNG blocks', async () => {
    setup(null);
    expect(await dispatchMcpCall('game_screenshot', { game: 'gabc' })).toEqual({ ok: false, kind: 'error', message: 'Run the game first.' });
    const wc = fakeWebContents();
    setup(wc);
    vi.useFakeTimers();
    const pending = dispatchMcpCall('game_screenshot', { game: 'gabc', count: 2, intervalMs: 100, scale: 0.5 });
    await vi.advanceTimersByTimeAsync(100);
    const result = (await pending) as { ok: true; value: { _content: Array<{ type: string; data?: string; mimeType?: string }> } };
    const images = result.value._content.filter((block) => block.type === 'image');
    expect(images).toHaveLength(2);
    expect(images[0]).toMatchObject({ mimeType: 'image/png', data: Buffer.from('png-400x300').toString('base64') });
    expect(wc.capturePage).toHaveBeenCalledTimes(2);
  });

  it('game_logs filters by level and advances the cursor only past what it returned', async () => {
    setup(fakeWebContents(), { logs: [entry(1), entry(2, 'error'), entry(3), entry(4, 'error')] });
    expect(await dispatchMcpCall('game_logs', { game: 'gabc', levels: ['error'] })).toMatchObject({
      value: { entries: [{ seq: 2 }, { seq: 4 }], next: 4 },
    });
    expect(await dispatchMcpCall('game_logs', { game: 'gabc', limit: 2 })).toMatchObject({ value: { entries: [{ seq: 1 }, { seq: 2 }], next: 2 } });
    expect(await dispatchMcpCall('game_logs', { game: 'gabc', since: 4 })).toMatchObject({ value: { entries: [], next: 4 } });
  });

  describe('game_state treats the page as hostile', () => {
    const state = async (answer: unknown) => {
      setup(fakeWebContents(async () => answer));
      return dispatchMcpCall('game_state', { game: 'gabc' });
    };

    it('returns a valid object as data', async () => {
      expect(await state(JSON.stringify({ score: 3, entities: [{ x: 1 }] }))).toEqual({ ok: true, value: { state: { score: 3, entities: [{ x: 1 }] } } });
      // Theme E: the kit's common keys are typed when present.
      expect(await state(JSON.stringify({ version: 1, scene: 'level-1', frame: 4, time: 66, player: { position: [1, 2] } }))).toMatchObject({ ok: true });
      expect(await state(JSON.stringify({ player: { position: ['x', 2] } }))).toMatchObject({
        ok: false,
        message: expect.stringContaining('getState() returned a bad player.position.0'),
      });
    });

    it('bounds a 300 KB answer', async () => {
      expect(await state(JSON.stringify({ big: 'x'.repeat(300 * 1024) }))).toEqual({
        ok: false,
        kind: 'error',
        message: 'getState() returned more than 256 KB.',
      });
    });

    it('turns a thrown or cyclic getState into a bounded error', async () => {
      const result = await state(JSON.stringify({ __error: `TypeError: ${'cyclic '.repeat(200)}` }));
      expect(result).toMatchObject({ ok: false, kind: 'error' });
      expect((result as { message: string }).message.length).toBeLessThanOrEqual(330);
    });

    it('rejects non-JSON, non-string and non-object answers', async () => {
      expect(await state('not json')).toMatchObject({ ok: false, message: 'getState() did not return valid JSON.' });
      expect(await state({ evil: 'object' })).toMatchObject({ ok: false, message: 'getState() did not return JSON.' });
      expect(await state('[1,2]')).toMatchObject({ ok: false, message: 'getState() must return an object.' });
      expect(await state('null')).toMatchObject({ ok: false, message: expect.stringContaining('no state hook') });
    });

    it('rejects a 40-deep object', async () => {
      let deep: unknown = 1;
      for (let i = 0; i < 40; i += 1) deep = { d: deep };
      expect(await state(JSON.stringify(deep))).toMatchObject({ ok: false, message: expect.stringContaining('deeper than 32') });
    });

    it('gives up on a getState that never answers', async () => {
      setup(fakeWebContents(() => new Promise(() => undefined)));
      vi.useFakeTimers();
      const pending = dispatchMcpCall('game_state', { game: 'gabc' });
      await vi.advanceTimersByTimeAsync(2100);
      expect(await pending).toMatchObject({ ok: false, message: 'getState() did not answer within 2 s.' });
    });
  });

  describe('game_input', () => {
    it('sends a keyDown/keyUp pair as two ordered sendInputEvent calls at their offsets', async () => {
      setMcpAllowGamesState(true);
      const wc = fakeWebContents();
      setup(wc);
      vi.useFakeTimers();
      const pending = dispatchMcpCall('game_input', {
        game: 'gabc',
        // Out of order on purpose: the call orders by `t`.
        events: [
          { t: 50, type: 'keyUp', key: 'ArrowLeft' },
          { t: 0, type: 'keyDown', key: 'ArrowLeft' },
        ],
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(wc.sent).toEqual([{ type: 'keyDown', keyCode: 'ArrowLeft' }]);
      await vi.advanceTimersByTimeAsync(50);
      expect(wc.sent).toEqual([
        { type: 'keyDown', keyCode: 'ArrowLeft' },
        { type: 'keyUp', keyCode: 'ArrowLeft' },
      ]);
      await vi.advanceTimersByTimeAsync(100);
      expect(await pending).toEqual({ ok: true, value: { sent: 2 } });
      expect(wc.focus).toHaveBeenCalled();
    });

    it('maps pointer events, and refuses gamepad events on a game without the hook', async () => {
      expect(toInputEvent({ t: 0, type: 'mouseDown', x: 10.4, y: 20.6, button: 'right' })).toEqual({
        type: 'mouseDown',
        x: 10,
        y: 21,
        button: 'right',
        clickCount: 1,
      });
      expect(toInputEvent({ t: 0, type: 'keyDown', key: ' ' })).toEqual({ type: 'keyDown', keyCode: 'Space' });
      expect(toInputEvent({ t: 0, type: 'gamepad', button: 0, pressed: true })).toBeNull();

      setMcpAllowGamesState(true);
      const wc = fakeWebContents(async () => false);
      setup(wc);
      const result = await dispatchMcpCall('game_input', { game: 'gabc', events: [{ t: 0, type: 'gamepad', button: 0, pressed: true }] });
      expect(result).toMatchObject({ ok: false, kind: 'error', message: expect.stringContaining('no gamepad hook') });
      expect(wc.sent).toEqual([]);
    });

    it('delivers a gamepad event through the kit hook when it exists', async () => {
      setMcpAllowGamesState(true);
      const calls: string[] = [];
      const wc = fakeWebContents(async (code) => {
        calls.push(code);
        return true;
      });
      setup(wc);
      vi.useFakeTimers();
      const pending = dispatchMcpCall('game_input', { game: 'gabc', events: [{ t: 0, type: 'gamepad', button: 3, pressed: true }] });
      await vi.advanceTimersByTimeAsync(200);
      expect(await pending).toEqual({ ok: true, value: { sent: 1 } });
      expect(calls.at(-1)).toBe('window.__midnite.input.gamepad(3, true)');
    });
  });
});

describe('level tools (Phase 132 Theme G)', () => {
  beforeEach(() => resetMcpAllowUiStateForTests());
  afterEach(() => setGameTools(null));

  it('answers the two reads with the switch off, and the level without its images', async () => {
    setup(null);
    expect(await dispatchMcpCall('game_level_list', { game: 'gabc' })).toMatchObject({ ok: true, value: { start: 'level', readsLevels: true } });
    expect(await dispatchMcpCall('game_level_get', { game: 'gabc', scene: 'level' })).toEqual({ ok: true, value: { level: { type: 'map' }, issues: [] } });
  });

  it('writes a level and jumps to it once the switch is on, answering the gameId', async () => {
    const set = vi.fn(async () => ({ ok: true as const, value: { sha: 'abc123' } }));
    setup(null, { levels: { set } });
    setMcpAllowGamesState(true);
    expect(await dispatchMcpCall('game_level_set', { game: '/games/demo', scene: 'level-2', level: { type: 'map' }, create: true })).toEqual({
      ok: true,
      value: { ok: true, gameId: 'gabc', sha: 'abc123' },
    });
    expect(set).toHaveBeenCalledWith('gabc', 'level-2', { type: 'map' }, { create: true });
    expect(await dispatchMcpCall('game_goto', { game: 'gabc', scene: 'level-2' })).toEqual({ ok: true, value: { gameId: 'gabc', via: 'hook' } });
  });

  it('turns a refused level into an error and a missing scene into not-found', async () => {
    setup(null, {
      levels: {
        set: async () => ({ ok: false as const, kind: 'error' as const, message: 'layers: Required' }),
        get: async () => ({ ok: false as const, kind: 'error' as const, message: 'Level "x" not found in levels/.' }),
      },
    });
    setMcpAllowGamesState(true);
    expect(await dispatchMcpCall('game_level_set', { game: 'gabc', scene: 'level', level: {} })).toMatchObject({ ok: false, kind: 'error', message: 'layers: Required' });
    expect(await dispatchMcpCall('game_level_get', { game: 'gabc', scene: 'x' })).toMatchObject({ ok: false, kind: 'not-found' });
    expect(await dispatchMcpCall('game_level_get', { game: 'nope', scene: 'x' })).toMatchObject({ ok: false, kind: 'not-found' });
  });
});

describe('game_doctor (Phase 149 Theme C)', () => {
  beforeEach(() => resetMcpAllowUiStateForTests());
  afterEach(() => setGameTools(null));

  it('is a read: answers the diagnosis with the switch off, by id or path', async () => {
    setup(null);
    expect(await dispatchMcpCall('game_doctor', { game: 'gabc' })).toEqual({ ok: true, value: DIAGNOSIS });
    expect(await dispatchMcpCall('game_doctor', { game: '/games/demo' })).toEqual({ ok: true, value: DIAGNOSIS });
    expect(await dispatchMcpCall('game_doctor', { game: 'nope' })).toMatchObject({ ok: false });
  });
});

describe('game_doctor_fix (Phase 149 Theme D)', () => {
  beforeEach(() => resetMcpAllowUiStateForTests());
  afterEach(() => setGameTools(null));

  it('is a write: refused while Let agents run and edit games is off', async () => {
    setup(null);
    expect(await dispatchMcpCall('game_doctor_fix', { game: 'gabc', fixId: 'set-genre', genre: null })).toMatchObject({ ok: false, kind: 'refused' });
  });

  it('applies the fix by the resolved path and answers the commit and the fresh diagnosis', async () => {
    setup(null);
    setMcpAllowGamesState(true);
    expect(await dispatchMcpCall('game_doctor_fix', { game: 'gabc', fixId: 'normalise-vendored' })).toEqual({
      ok: true,
      value: { commit: 'abc1234', diagnosis: DIAGNOSIS },
    });
    expect(await dispatchMcpCall('game_doctor_fix', { game: 'nope', fixId: 'normalise-vendored' })).toMatchObject({ ok: false });
    expect(await dispatchMcpCall('game_doctor_fix', { game: 'gabc', fixId: 'bogus' })).toMatchObject({ ok: false });
  });
});

describe('level query and validate tools (Phase 138 Theme D)', () => {
  beforeEach(() => resetMcpAllowUiStateForTests());
  afterEach(() => setGameTools(null));

  const map = (objects: unknown[]) => ({
    type: 'map',
    infinite: false,
    orientation: 'orthogonal',
    width: 10,
    height: 10,
    tilewidth: 16,
    tileheight: 16,
    nextobjectid: 10,
    tilesets: [],
    layers: [{ id: 1, name: 'Entities', type: 'objectgroup', objects }],
  });
  const crate = { id: 2, name: 'crate', type: 'crate', x: 16, y: 16, width: 16, height: 16 };
  const snapshot = (level: unknown, dirty: boolean) => ({
    request: async () => ({ ok: true as const, value: { handled: true as const, value: { level, dirty } } }),
    resolve: () => undefined,
    setOpen: () => undefined,
    open: () => null,
  });

  it('D1: reads the file when no editor is open', async () => {
    setup(null, { levels: { get: async () => ({ ok: true as const, value: { level: map([crate]), issues: [], images: [] } }) } });
    const result = await dispatchMcpCall('game_level_query', { game: 'gabc', scene: 'level', types: ['crate'] });
    expect(result).toMatchObject({ ok: true, value: { source: 'file', dirty: false, total: 1 } });
  });

  it('D2: sees an unsaved object through the editor bridge', async () => {
    setup(null, { levelEditor: snapshot(map([crate, { ...crate, id: 3, name: 'new' }]), true) });
    const result = await dispatchMcpCall('game_level_query', { game: 'gabc', scene: 'level' });
    expect(result).toMatchObject({ ok: true, value: { source: 'editor', dirty: true, total: 2 } });
  });

  it('D3: validate counts match the per-severity tallies, and a missing file is not-found', async () => {
    setup(null, { levelEditor: snapshot(map([crate, { ...crate, name: 'dup' }]), false) });
    const result = await dispatchMcpCall('game_level_validate', { game: 'gabc', scene: 'level' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const value = result.value as { source: string; counts: Record<string, number>; issues: Array<{ rule: string; severity: string }> };
    expect(value.source).toBe('editor');
    expect(value.issues.some((i) => i.rule === 'level/duplicate-id')).toBe(true);
    for (const severity of ['error', 'warning', 'info']) expect(value.counts[severity]).toBe(value.issues.filter((i) => i.severity === severity).length);

    setup(null, { levels: { get: async () => ({ ok: false as const, kind: 'error' as const, message: 'Level "x" not found in levels/.' }) } });
    expect(await dispatchMcpCall('game_level_validate', { game: 'gabc', scene: 'x' })).toMatchObject({ ok: false, kind: 'not-found' });
  });

  it('F: validate applies the manifest — a required field, and a platformer wall too high to jump', async () => {
    const gate = { id: 2, name: 'g', type: 'gate', x: 16, y: 16, width: 16, height: 16 };
    const manifest = { kitVersion: '0.1.0', vendored: {}, assets: [], perspective: 'platformer', entityTypes: [{ type: 'gate', dimension: 'both', fields: [{ kind: 'string', name: 'key', maxLength: 20, required: true }] }] };
    setup(null, { manifest, levelEditor: snapshot(map([{ id: 1, name: 's', type: 'spawn', x: 24, y: 130, width: 0, height: 0 }, gate]), false) });
    const result = await dispatchMcpCall('game_level_validate', { game: 'gabc', scene: 'level' });
    expect(result.ok && (result.value as { issues: Array<{ rule: string }> }).issues.map((i) => i.rule)).toContain('level/required-field');

    const data = new Array(100).fill(0);
    for (let x = 0; x < 10; x++) data[90 + x] = 1;
    for (let i = 1; i <= 4; i++) data[(9 - i) * 10 + 5] = 1;
    const level = { ...map([{ id: 1, name: 's', type: 'spawn', x: 24, y: 136, width: 0, height: 0 }, { id: 3, name: 'e', type: 'exit', x: 150, y: 136, width: 0, height: 0 }]) };
    level.layers.push({ id: 2, name: 'collision', type: 'tilelayer', width: 10, height: 10, data } as never);
    setup(null, { manifest, levelEditor: snapshot(level, false) });
    const wall = await dispatchMcpCall('game_level_validate', { game: 'gabc', scene: 'level' });
    expect(wall.ok && (wall.value as { issues: Array<{ rule: string }> }).issues.map((i) => i.rule)).toContain('level/unreachable-exit');
    setup(null, { manifest: { ...manifest, perspective: 'top-down' }, levelEditor: snapshot(level, false) });
    const free = await dispatchMcpCall('game_level_validate', { game: 'gabc', scene: 'level' });
    expect(free.ok && (free.value as { issues: Array<{ rule: string }> }).issues.map((i) => i.rule)).not.toContain('level/unreachable-exit');
  });

  it('D4: both answer while the games switch is off', async () => {
    setup(null);
    expect(await dispatchMcpCall('game_level_query', { game: 'gabc', scene: 'level' })).toMatchObject({ ok: true });
    const v = await dispatchMcpCall('game_level_validate', { game: 'gabc', scene: 'level' });
    expect(v).toMatchObject({ ok: true });
  });
});

describe('entity write tools (Phase 138 Theme E)', () => {
  beforeEach(() => resetMcpAllowUiStateForTests());
  afterEach(() => setGameTools(null));

  const level = {
    type: 'map',
    infinite: false,
    orientation: 'orthogonal',
    width: 10,
    height: 10,
    tilewidth: 16,
    tileheight: 16,
    nextobjectid: 10,
    tilesets: [],
    layers: [{ id: 1, name: 'Entities', type: 'objectgroup', objects: [{ id: 1, name: '', type: 'spawn', x: 8, y: 8, width: 0, height: 0, rotation: 0, visible: true, point: true }] }],
  };

  it('E7: add of 2 entities equals a batch of 2 add ops, written to the file when no editor is open', async () => {
    const set = vi.fn(async () => ({ ok: true as const, value: { sha: 'c0ffee' } }));
    setup(null, { levels: { get: async () => ({ ok: true as const, value: { level, issues: [], images: [] } }), set } });
    setMcpAllowGamesState(true);
    const entities = [{ type: 'pickup', x: 16, y: 16 }, { type: 'pickup', x: 32, y: 16 }];
    const viaAdd = await dispatchMcpCall('game_entity_add', { game: 'gabc', scene: 'level', entities });
    const viaBatch = await dispatchMcpCall('game_entity_batch', { game: 'gabc', scene: 'level', ops: entities.map((entity) => ({ op: 'add', entity })) });
    expect(viaAdd).toMatchObject({ ok: true, value: { applied: 'file', added: [10, 11], saved: true, sha: 'c0ffee' } });
    expect(viaAdd).toEqual(viaBatch);
    expect(set).toHaveBeenCalledTimes(2);
  });

  it('E4: an invalid batch is an error naming the op, and writes nothing', async () => {
    const set = vi.fn(async () => ({ ok: true as const, value: { sha: 'x' } }));
    setup(null, { levels: { get: async () => ({ ok: true as const, value: { level, issues: [], images: [] } }), set } });
    setMcpAllowGamesState(true);
    const result = await dispatchMcpCall('game_entity_delete', { game: 'gabc', scene: 'level', ids: [99] });
    expect(result).toMatchObject({ ok: false, kind: 'error' });
    expect(JSON.stringify(result)).toContain('op 0 (delete)');
    expect(set).not.toHaveBeenCalled();
  });
});
