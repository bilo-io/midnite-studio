// @vitest-environment node
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { TempRepo } from '@midnite/studio-git-engine';
import { EVENT_CHANNELS, GAME_LEVEL_MAX_BYTES, GAME_MANIFEST_FILE, parseGameManifest, type GameSummary } from '@midnite/studio-shared';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { createGameLevels } from './game-levels';

const tileset = { firstgid: 1, name: 'tiles', image: 'tiles.png', imagewidth: 64, imageheight: 32, tilewidth: 32, tileheight: 32, columns: 2, tilecount: 2, margin: 0, spacing: 0 };
const level = (over: Record<string, unknown> = {}) => ({
  type: 'map',
  orientation: 'orthogonal',
  infinite: false,
  width: 2,
  height: 1,
  tilewidth: 32,
  tileheight: 32,
  layers: [{ id: 1, type: 'tilelayer', name: 'ground', width: 2, height: 1, data: [1, 0] }],
  tilesets: [tileset],
  ...over,
});
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');

describe('createGameLevels (Phase 132 Theme C)', () => {
  let repo: TempRepo;
  let game: GameSummary;
  let send: Mock<(channel: string, payload: unknown) => void>;
  let goto: ReturnType<typeof vi.fn>;
  let levels: ReturnType<typeof createGameLevels>;

  const manifest = (extra: Record<string, unknown> = {}) =>
    JSON.stringify({ version: 1, name: 'G', engine: 'phaser', dimension: '2d', perspective: 'platformer', genre: null, starter: 'blank', kitVersion: '0.12.0', ...extra });

  beforeEach(async () => {
    repo = await TempRepo.create();
    await repo.writeFile(GAME_MANIFEST_FILE, manifest({ levels: { start: 'level' } }));
    await repo.writeFile('src/main.js', 'console.log(1);');
    await repo.writeFile('levels/level.tmj', `${JSON.stringify(level(), null, 2)}\n`);
    await writeFile(join(repo.path, 'levels', 'tiles.png'), PNG);
    await repo.git(['add', '.']);
    await repo.git(['commit', '-m', 'Initial commit']);
    game = { gameId: 'g1', name: 'G', path: repo.path, engine: 'phaser', dimension: '2d', starter: 'blank', dirty: false, valid: true, issue: null, status: null, findingCount: 0 };
    send = vi.fn<(channel: string, payload: unknown) => void>();
    goto = vi.fn(async () => ({ ok: true, value: { via: 'hook' } }));
    levels = createGameLevels({
      resolve: async (id) => (id === 'g1' ? game : null),
      readManifest: async (path) => {
        const parsed = parseGameManifest(JSON.parse(await readFile(join(path, GAME_MANIFEST_FILE), 'utf8')));
        return parsed.ok ? { manifest: parsed.manifest, issues: [] } : { manifest: null, issues: parsed.issues };
      },
      runner: { goto } as never,
      send,
      log: Object.assign(vi.fn(), { info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
    });
  });
  afterEach(async () => {
    await repo.cleanup();
  });

  const log = async () => (await repo.git(['log', '--format=%s'])).trim().split('\n').filter(Boolean);

  describe('list', () => {
    it('lists scenes with the start scene first, their dimension and any issue', async () => {
      await repo.writeFile('levels/cave.tmj', JSON.stringify(level({ properties: [{ name: 'midnite.dimension', type: 'string', value: '3d' }] })));
      await repo.writeFile('levels/aaa.tmj', JSON.stringify(level({ infinite: true })));
      await repo.writeFile('levels/Bad Name.tmj', '{}');
      await repo.writeFile('levels/notes.txt', 'x');
      await repo.writeFile('levels/broken.tmj', '{nope');
      const result = await levels.list('g1');
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.start).toBe('level');
      expect(result.value.readsLevels).toBe(true);
      expect(result.value.scenes.map((s) => s.scene)).toEqual(['level', 'aaa', 'broken', 'cave']);
      expect(result.value.scenes[0]).toMatchObject({ scene: 'level', dimension: '2d', issue: null });
      expect(result.value.scenes[1]!.issue).toContain('Infinite maps are not supported');
      expect(result.value.scenes[2]!.issue).toBeTruthy();
      expect(result.value.scenes[3]).toMatchObject({ dimension: '3d', issue: null });
    });

    it('is empty with no levels folder, and says the game does not read levels without the manifest key', async () => {
      await repo.writeFile(GAME_MANIFEST_FILE, manifest());
      await repo.git(['rm', '-rq', 'levels']);
      const result = await levels.list('g1');
      expect(result).toEqual({ ok: true, value: { scenes: [], start: null, readsLevels: false } });
      expect(await levels.list('nope')).toMatchObject({ ok: false });
    });
  });

  describe('get', () => {
    it('answers the raw level, no issues, and the embedded tileset image as a data URL', async () => {
      const result = await levels.get('g1', 'level');
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.issues).toEqual([]);
      expect(result.value.level).toMatchObject({ type: 'map' });
      expect(result.value.images).toEqual([{ path: 'tiles.png', dataUrl: `data:image/png;base64,${PNG.toString('base64')}` }]);
    });

    it('confines images to the game folder and to png/webp', async () => {
      await repo.writeFile('levels/esc.tmj', JSON.stringify(level({ tilesets: [{ ...tileset, image: '../../outside.png' }, { ...tileset, name: 'b', image: 'a.gif' }] })));
      const result = await levels.get('g1', 'esc');
      expect(result.ok && result.value.images).toEqual([]);
      expect(result.ok && result.value.issues.map((i) => i.message)).toEqual([
        '"../../outside.png" is missing or outside the game folder.',
        '"a.gif" is not a PNG or WebP image.',
      ]);
    });

    it('refuses an image that links out of the game', async () => {
      await symlink('/etc/hosts', join(repo.path, 'levels', 'link.png'));
      await repo.writeFile('levels/lnk.tmj', JSON.stringify(level({ tilesets: [{ ...tileset, image: 'link.png' }] })));
      const result = await levels.get('g1', 'lnk');
      expect(result.ok && result.value.images).toEqual([]);
    });

    it('stops at the images byte cap with an issue naming the first one skipped', async () => {
      const big = Buffer.alloc(5 * 1024 * 1024, 1);
      await writeFile(join(repo.path, 'levels', 'a.png'), big);
      await writeFile(join(repo.path, 'levels', 'b.png'), big);
      await repo.writeFile('levels/big.tmj', JSON.stringify(level({ tilesets: [{ ...tileset, name: 'a', image: 'a.png' }, { ...tileset, name: 'b', image: 'b.png' }] })));
      const result = await levels.get('g1', 'big');
      expect(result.ok && result.value.images.map((i) => i.path)).toEqual(['a.png']);
      expect(result.ok && result.value.issues[0]?.message).toContain('"b.png"');
    });

    it('reports invalid JSON as an issue, a missing level and a bad scene as failures', async () => {
      await repo.writeFile('levels/junk.tmj', '{nope');
      const junk = await levels.get('g1', 'junk');
      expect(junk.ok && junk.value.issues[0]?.message).toContain('Not valid JSON');
      expect(await levels.get('g1', 'missing')).toMatchObject({ ok: false, message: 'Level "missing" not found in levels/.' });
      expect(await levels.get('g1', '../x')).toMatchObject({ ok: false });
    });
  });

  describe('set', () => {
    it('writes the file and commits only it, leaving other uncommitted work alone', async () => {
      await repo.writeFile('src/main.js', 'console.log("dirty");');
      await repo.git(['add', 'src/main.js']); // even a staged change stays out of the level commit
      const next = level({ width: 3 });
      const result = await levels.set('g1', 'level', next);
      expect(result.ok && result.value.sha).toMatch(/^[0-9a-f]{40}$/);
      expect((await log())[0]).toBe('Edit level level');
      expect((await repo.git(['show', '--name-only', '--format=', 'HEAD'])).trim()).toBe('levels/level.tmj');
      expect((await repo.git(['status', '--porcelain'])).trim()).toBe('M  src/main.js');
      const text = await readFile(join(repo.path, 'levels', 'level.tmj'), 'utf8');
      expect(text.endsWith('}\n')).toBe(true);
      expect(JSON.parse(text).width).toBe(3);
      expect(send).toHaveBeenCalledWith(EVENT_CHANNELS.gamesChanged, { reason: 'level' });
    });

    it('makes no commit when the content is unchanged', async () => {
      const before = (await log()).length;
      const result = await levels.set('g1', 'level', level());
      expect(result).toEqual({ ok: true, value: { sha: null } });
      expect((await log()).length).toBe(before);
    });

    it('create adds a level and refuses an existing one; without create a missing one is refused', async () => {
      const made = await levels.set('g1', 'cave', level(), { create: true });
      expect(made.ok).toBe(true);
      expect((await log())[0]).toBe('Add level cave');
      expect(await levels.set('g1', 'cave', level(), { create: true })).toMatchObject({ ok: false, message: 'A scene named "cave" already exists.' });
      expect(await levels.set('g1', 'nope', level())).toMatchObject({ ok: false, message: 'Level "nope" not found in levels/.' });
    });

    it('refuses a path outside levels/, an invalid level and an oversized one', async () => {
      for (const bad of ['../x', '..', 'a/b', 'Cave', '']) expect(await levels.set('g1', bad, level(), { create: true })).toMatchObject({ ok: false });
      expect(await levels.set('g1', 'level', level({ infinite: true }))).toMatchObject({ ok: false });
      const huge = level({ properties: [{ name: 'x', type: 'string', value: 'y'.repeat(GAME_LEVEL_MAX_BYTES) }] });
      expect(await levels.set('g1', 'level', huge)).toMatchObject({ ok: false });
      expect((await log())).toEqual(['Initial commit']);
    });

    it('refuses a level file that is a symlink out of the game', async () => {
      await symlink('/tmp', join(repo.path, 'levels', 'out.tmj'));
      expect(await levels.set('g1', 'out', level())).toMatchObject({ ok: false, message: "That level is outside the game's levels folder." });
    });

    it('refuses a levels folder that is a symlink out of the game', async () => {
      await repo.git(['rm', '-rq', 'levels']);
      await symlink(join(repo.path, '..'), join(repo.path, 'levels'));
      expect(await levels.set('g1', 'x', level(), { create: true })).toMatchObject({ ok: false, message: "That level is outside the game's levels folder." });
    });
  });

  describe('mapAsset', () => {
    it('reads a valid map asset TMJ from assets/map/<name>/map.tmj', async () => {
      await repo.writeFile('assets/map/Cave_1/map.tmj', JSON.stringify(level()));
      const result = await levels.mapAsset('g1', 'Cave_1');
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.issues).toEqual([]);
      expect(result.value.level).toMatchObject({ type: 'map', width: 2, height: 1 });
    });

    it('reports issues when map.tmj is invalid JSON or invalid level', async () => {
      await repo.writeFile('assets/map/bad-json/map.tmj', '{nope');
      const r1 = await levels.mapAsset('g1', 'bad-json');
      expect(r1.ok).toBe(true);
      if (r1.ok) {
        expect(r1.value.level).toBeNull();
        expect(r1.value.issues[0]?.message).toContain('Not valid JSON');
      }

      await repo.writeFile('assets/map/inf/map.tmj', JSON.stringify(level({ infinite: true })));
      const r2 = await levels.mapAsset('g1', 'inf');
      expect(r2.ok).toBe(true);
      if (r2.ok) expect(r2.value.issues[0]?.message).toContain('Infinite maps are not supported');
    });

    it('refuses path traversal, missing assets, symlinks out of the game and oversized files', async () => {
      for (const bad of ['../levels', '..', 'a/b', '.hidden', '']) {
        expect(await levels.mapAsset('g1', bad)).toMatchObject({ ok: false });
      }
      expect(await levels.mapAsset('nope', 'cave')).toMatchObject({ ok: false });
      expect(await levels.mapAsset('g1', 'missing')).toMatchObject({ ok: false });

      await mkdir(join(repo.path, 'assets', 'map', 'linked'), { recursive: true });
      await symlink('/etc/hosts', join(repo.path, 'assets', 'map', 'linked', 'map.tmj'));
      expect(await levels.mapAsset('g1', 'linked')).toMatchObject({ ok: false });

      const huge = level({ properties: [{ name: 'x', type: 'string', value: 'y'.repeat(GAME_LEVEL_MAX_BYTES) }] });
      await repo.writeFile('assets/map/huge/map.tmj', JSON.stringify(huge));
      expect(await levels.mapAsset('g1', 'huge')).toMatchObject({ ok: false });
    });
  });

  describe('goto', () => {
    it('validates the scene then asks the runner', async () => {
      expect(await levels.goto('g1', 'cave')).toEqual({ ok: true, value: { via: 'hook' } });
      expect(goto).toHaveBeenCalledWith('g1', 'cave');
      expect(await levels.goto('g1', '../x')).toMatchObject({ ok: false });
      expect(await levels.goto('nope', 'cave')).toMatchObject({ ok: false });
      expect(goto).toHaveBeenCalledTimes(1);
    });
  });
  describe('model (Phase 136 Theme F)', () => {
    const asset = (name: string, path: string) => ({ name, kind: 'model', path, source: { tab: 'model', repoId: null, path: 'x.glb' }, sha256: 'x', importedAt: '2026-11-14T00:00:00Z' });
    const GLB = Buffer.from('glTF-fake-bytes');

    it('answers a model asset as base64, by name', async () => {
      await repo.writeFile(GAME_MANIFEST_FILE, manifest({ assets: [asset('house', 'assets/model/house.glb')] }));
      await repo.writeFile('assets/model/house.glb', '');
      await writeFile(join(repo.path, 'assets/model/house.glb'), GLB);
      const result = await levels.model('g1', 'house');
      expect(result).toEqual({ ok: true, value: { name: 'house', bytes: GLB.length, data: GLB.toString('base64') } });
    });

    it('refuses an unknown name, a non-glb, a missing file and a symlink out of the game', async () => {
      await symlink('/etc/hosts', join(repo.path, 'escape.glb'));
      await repo.writeFile(GAME_MANIFEST_FILE, manifest({ assets: [asset('obj', 'assets/model/a.obj'), asset('gone', 'assets/model/gone.glb'), asset('out', 'escape.glb')] }));
      for (const name of ['nope', 'obj', 'gone', 'out']) expect(await levels.model('g1', name)).toMatchObject({ ok: false, kind: 'error' });
      expect(await levels.model('nope', 'house')).toMatchObject({ ok: false });
    });
  });
  describe('assetThumb (Phase 139 Theme A)', () => {
    const img = (name: string, kind: string, path: string) => ({ name, kind, path, source: { tab: kind === 'tileset' ? 'sprite' : kind, repoId: null, path: 'x' }, sha256: `sha-${name}`, importedAt: '2026-11-14T00:00:00Z' });

    it('answers a sprite as a png data url with its manifest sha (A1)', async () => {
      await repo.writeFile(GAME_MANIFEST_FILE, manifest({ assets: [img('hero', 'sprite', 'assets/sprite/hero.png')] }));
      await repo.writeFile('assets/sprite/hero.png', '');
      await writeFile(join(repo.path, 'assets/sprite/hero.png'), PNG);
      expect(await levels.assetThumb('g1', 'hero')).toEqual({ ok: true, value: { name: 'hero', mime: 'image/png', dataUrl: `data:image/png;base64,${PNG.toString('base64')}`, sha256: 'sha-hero' } });
    });

    it('resolves a folder asset through its atlas json image', async () => {
      await repo.writeFile(GAME_MANIFEST_FILE, manifest({ assets: [img('atlas', 'tileset', 'assets/tileset/atlas')] }));
      await repo.writeFile('assets/tileset/atlas/atlas.json', JSON.stringify({ image: 'sheet.png' }));
      await repo.writeFile('assets/tileset/atlas/sheet.png', '');
      await writeFile(join(repo.path, 'assets/tileset/atlas/sheet.png'), PNG);
      expect(await levels.assetThumb('g1', 'atlas')).toMatchObject({ ok: true, value: { mime: 'image/png' } });
    });

    it('sends a model to games.levels.model (A2)', async () => {
      await repo.writeFile(GAME_MANIFEST_FILE, manifest({ assets: [img('house', 'model', 'assets/model/house.glb')] }));
      expect(await levels.assetThumb('g1', 'house')).toEqual({ ok: false, kind: 'error', message: 'Model thumbnails come from games.levels.model.' });
    });

    it('refuses a symlink out of the game (A3)', async () => {
      await symlink('/etc/hosts', join(repo.path, 'escape.png'));
      await repo.writeFile(GAME_MANIFEST_FILE, manifest({ assets: [img('out', 'image', 'escape.png')] }));
      expect(await levels.assetThumb('g1', 'out')).toMatchObject({ ok: false, kind: 'error' });
      expect(await levels.assetThumb('g1', 'nope')).toMatchObject({ ok: false });
    });

    it('fails an over-cap file with its size (A4)', async () => {
      await repo.writeFile(GAME_MANIFEST_FILE, manifest({ assets: [img('big', 'image', 'big.png')] }));
      await repo.writeFile('big.png', '');
      await writeFile(join(repo.path, 'big.png'), Buffer.alloc(2 * 1024 * 1024 + 1));
      const result = await levels.assetThumb('g1', 'big');
      expect(result).toMatchObject({ ok: false });
      expect(JSON.stringify(result)).toContain('2.0 MB');
    });
  });
  describe('history (Phase 145 Theme B)', () => {
    const commitLevel = async (value: unknown, subject: string, author?: string) => {
      await repo.writeFile('levels/level.tmj', `${JSON.stringify(value)}\n`);
      await repo.git(['add', 'levels/level.tmj']);
      await repo.git(['commit', `--author=${author ?? 'Ada'} <ada@example.com>`, '-m', subject]);
    };

    it('B1: lists three level commits newest first, and pages with before', async () => {
      await commitLevel(level({ width: 3 }), 'second');
      await commitLevel(level({ width: 4 }), 'third');
      await repo.writeFile('src/main.js', 'console.log(2);');
      await repo.git(['add', '.']);
      await repo.git(['commit', '-m', 'unrelated']);
      const all = await levels.history({ gameId: 'g1', scene: 'level' });
      expect(all.ok).toBe(true);
      if (!all.ok) return;
      expect(all.value.commits.map((c) => c.subject)).toEqual(['third', 'second', 'Initial commit']);
      expect(all.value.more).toBe(false);
      expect(all.value.commits[0]!.sha).toMatch(/^[0-9a-f]{40}$/);
      const first = await levels.history({ gameId: 'g1', scene: 'level', limit: 2 });
      expect(first.ok && first.value.commits.map((c) => c.subject)).toEqual(['third', 'second']);
      expect(first.ok && first.value.more).toBe(true);
      const page2 = await levels.history({ gameId: 'g1', scene: 'level', limit: 2, before: first.ok ? first.value.commits[1]!.sha : '' });
      expect(page2.ok && page2.value.commits.map((c) => c.subject)).toEqual(['Initial commit']);
      expect(page2.ok && page2.value.more).toBe(false);
    });

    it('B2: a subject with newline-like sequences and a spaced author parse intact', async () => {
      await commitLevel(level({ width: 3 }), 'fix\\n: "quoted" | pipe %x00', 'Ada  Lovelace Jr.');
      const result = await levels.history({ gameId: 'g1', scene: 'level', limit: 1 });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.commits[0]).toMatchObject({ subject: 'fix\\n: "quoted" | pipe %x00', author: 'Ada  Lovelace Jr.' });
      expect(result.value.commits[0]!.date).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('B3: level-at returns the old JSON, and an unknown sha or scene fails', async () => {
      const first = (await repo.git(['rev-parse', 'HEAD'])).trim();
      await commitLevel(level({ width: 9 }), 'wider');
      const old = await levels.at('g1', 'level', first);
      expect(old.ok && (old.value.level as { width: number }).width).toBe(2);
      expect(old.ok && old.value.issues).toEqual([]);
      expect(await levels.at('g1', 'level', 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef')).toMatchObject({ ok: false });
      expect(await levels.at('g1', '../x', first)).toMatchObject({ ok: false });
      expect(await levels.history({ gameId: 'nope', scene: 'level' })).toMatchObject({ ok: false });
    });

    it('is empty for a scene with no commits', async () => {
      expect(await levels.history({ gameId: 'g1', scene: 'ghost' })).toEqual({ ok: true, value: { commits: [], more: false } });
    });
  });

  describe('notes (Phase 145 Theme D)', () => {
    const pin = (id: string) => ({ id, x: 1, y: 2, text: 'look', author: 'bilo', createdAt: '2026-12-02T10:00:00Z' });

    it('a scene with no notes file has no pins (old-fixture: a level without pins is unchanged)', async () => {
      expect(await levels.notes('g1', 'level')).toEqual({ ok: true, value: { notes: { version: 1, pins: [] } } });
    });

    it('D1: saving pins writes the notes file and commits only it, leaving the level and other work alone', async () => {
      const before = await readFile(join(repo.path, 'levels/level.tmj'), 'utf8');
      await repo.writeFile('src/main.js', 'console.log(2);');
      const saved = await levels.setNotes({ gameId: 'g1', scene: 'level', notes: { version: 1, pins: [pin('a')] }, summary: 'Add pin' });
      expect(saved.ok && saved.value.sha).toMatch(/^[0-9a-f]{40}$/);
      const files = (await repo.git(['show', '--name-only', '--format=%s', 'HEAD'])).trim().split('\n').filter(Boolean);
      expect(files).toEqual(['Add pin on level', 'levels/level.notes.json']);
      expect(await readFile(join(repo.path, 'levels/level.tmj'), 'utf8')).toBe(before);
      expect((await repo.git(['status', '--porcelain'])).trim()).toBe('M src/main.js');
      const read = await levels.notes('g1', 'level');
      expect(read.ok && read.value.notes.pins.map((p) => p.id)).toEqual(['a']);
      // The same pins again stage nothing.
      expect(await levels.setNotes({ gameId: 'g1', scene: 'level', notes: { version: 1, pins: [pin('a')] } })).toEqual({ ok: true, value: { sha: null } });
    });

    it('names a new pin after the repo git identity', async () => {
      await repo.git(['config', 'user.name', 'Pin Author']);
      await levels.setNotes({ gameId: 'g1', scene: 'level', notes: { version: 1, pins: [{ ...pin('a'), author: '' }] } });
      const read = await levels.notes('g1', 'level');
      expect(read.ok && read.value.notes.pins[0]!.author).toBe('Pin Author');
    });

    it('updateNotes applies the change to the pins as read inside the queue, so a concurrent save is kept', async () => {
      await levels.setNotes({ gameId: 'g1', scene: 'level', notes: { version: 1, pins: [pin('a')] } });
      // Two updates started together: each sees the other's pin because the read happens in the queue.
      const add = (id: string) => levels.updateNotes('g1', 'level', (n) => ({ ok: true, value: { version: 1, pins: [...n.pins, pin(id)] } }));
      const [x, y] = await Promise.all([add('b'), add('c')]);
      expect(x.ok && y.ok).toBe(true);
      const read = await levels.notes('g1', 'level');
      expect(read.ok && read.value.notes.pins.map((p) => p.id).sort()).toEqual(['a', 'b', 'c']);
      // A refusing change writes nothing.
      const before = (await repo.git(['rev-parse', 'HEAD'])).trim();
      expect(await levels.updateNotes('g1', 'level', () => ({ ok: false, kind: 'error', message: 'no' }))).toMatchObject({ ok: false });
      expect((await repo.git(['rev-parse', 'HEAD'])).trim()).toBe(before);
    });

    it('D4: the notes file is not listed as a level', async () => {
      await levels.setNotes({ gameId: 'g1', scene: 'level', notes: { version: 1, pins: [pin('a')] } });
      const listed = await levels.list('g1');
      expect(listed.ok && listed.value.scenes.map((l) => l.scene)).toEqual(['level']);
    });

    it('refuses a scene that does not exist and a path outside the levels folder', async () => {
      expect(await levels.setNotes({ gameId: 'g1', scene: 'ghost', notes: { version: 1, pins: [] } })).toMatchObject({ ok: false });
      expect(await levels.setNotes({ gameId: 'g1', scene: '../x', notes: { version: 1, pins: [] } })).toMatchObject({ ok: false });
    });
  });
});
