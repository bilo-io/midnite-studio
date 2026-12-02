import { randomBytes } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, posix, sep } from 'node:path';

import { execGit, writeQueue } from '@midnite/studio-git-engine';
import {
  EVENT_CHANNELS,
  failure,
  GAME_LEVEL_EXT,
  GAME_NOTES_EXT,
  GAME_NOTES_MAX_BYTES,
  parseLevelNotes,
  type GameLevelNotesGetResult,
  type GameLevelNotesSetResult,
  type LevelNotes,
  GAME_LEVEL_HISTORY_DEFAULT,
  GAME_LEVEL_IMAGES_MAX_BYTES,
  GAME_LEVEL_MAX_BYTES,
  GAME_LEVEL_MODEL_MAX_BYTES,
  GAME_LEVEL_THUMB_MAX_BYTES,
  GAME_LEVELS_DIR,
  GameMapAssetNameSchema,
  GameSceneNameSchema,
  ok,
  parseGameLevel,
  type GameGotoResult,
  type GameLevelAtResult,
  type GameLevelGetResult,
  type GameLevelHistoryResult,
  type GameLevelMapAssetResult,
  type GameLevelAssetThumbResult,
  type GameLevelTerrainDetailResult,
  type GameLevelModelResult,
  type GameLevelSetResult,
  type GameLevelsResult,
  type GameManifest,
  type GameManifestIssue,
  type GameSummary,
  type GitOpResult,
} from '@midnite/studio-shared';
import { confineToRoot, joinWithin } from '@midnite/studio-runtime';

import { readLevelTerrain, readLevelTerrainDetail } from './game-level-terrain';
import type { GameRunner } from './game-runner';
import type { Logger } from './logger';

/**
 * A game's levels (Phase 132 Theme C): `levels/<scene>.tmj`, one Tiled map per scene, in the game's own repo.
 * Every op confines its paths to `<game>/levels/`, answers a `GitOpResult` and never throws. A write is one file
 * and one commit naming only that file, so the user's other uncommitted work stays out of it.
 */
export type GameLevelsDeps = {
  /** A game by `gameId` (the game service's `resolve`). */
  resolve: (gameId: string) => Promise<GameSummary | null>;
  /** The game's manifest, or the issues that made it unreadable. */
  readManifest: (path: string) => Promise<{ manifest: GameManifest | null; issues: GameManifestIssue[] }>;
  runner: Pick<GameRunner, 'goto'>;
  /** A level is about to be written (Phase 140 Theme B): the service ends that scene's preview. */
  onLevelSave?: (gameId: string, scene: string) => void;
  send: (channel: string, payload: unknown) => void;
  log: Logger;
};

const OUTSIDE = "That level is outside the game's levels folder.";
const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.webp': 'image/webp' };
const THUMB_KINDS: ReadonlySet<string> = new Set(['image', 'sprite', 'tileset', 'background']);
const THUMB_TYPES: Record<string, 'image/png' | 'image/jpeg' | 'image/webp'> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function createGameLevels(deps: GameLevelsDeps) {
  /** The path of `<game>/levels/<scene>.tmj`, confined, or the reason it is not. */
  async function levelPath(game: GameSummary, scene: string): Promise<GitOpResult<string>> {
    const name = GameSceneNameSchema.safeParse(scene);
    if (!name.success) return failure(`"${scene}" is not a scene name (${name.error.issues[0]?.message ?? 'invalid'}).`);
    const dir = joinWithin(game.path, GAME_LEVELS_DIR);
    const file = dir === null ? null : joinWithin(dir, `${name.data}${GAME_LEVEL_EXT}`);
    if (dir === null || file === null) return failure(OUTSIDE);
    // A `levels` folder that is a symlink out of the game, or a level file that is one, is not the game's own.
    try {
      const [realGame, realDir] = await Promise.all([realpath(game.path), realpath(dir)]);
      if (realDir !== realGame && !realDir.startsWith(realGame + sep)) return failure(OUTSIDE);
      if (realDir !== join(realGame, GAME_LEVELS_DIR)) return failure(OUTSIDE);
    } catch {
      // No levels folder yet: nothing to escape through.
    }
    try {
      if ((await lstat(file)).isSymbolicLink()) return failure(OUTSIDE);
    } catch {
      // Not there.
    }
    return ok(file);
  }

  async function levels(gameId: string): Promise<GitOpResult<GameLevelsResult>> {
    const game = await deps.resolve(gameId);
    if (!game) return failure('That game was not found.');
    const { manifest } = await deps.readManifest(game.path);
    const start = manifest?.levels?.start ?? null;
    let names: string[] = [];
    try {
      names = await readdir(join(game.path, GAME_LEVELS_DIR));
    } catch {
      names = [];
    }
    const scenes: GameLevelsResult['scenes'] = [];
    for (const file of names) {
      if (extname(file) !== GAME_LEVEL_EXT) continue;
      const scene = file.slice(0, -GAME_LEVEL_EXT.length);
      if (!GameSceneNameSchema.safeParse(scene).success) continue;
      const located = await levelPath(game, scene);
      if (!located.ok) continue;
      try {
        const bytes = (await stat(located.value)).size;
        if (bytes > GAME_LEVEL_MAX_BYTES) {
          scenes.push({ scene, bytes, dimension: null, issue: `That level is over ${GAME_LEVEL_MAX_BYTES / 1048576} MB.` });
          continue;
        }
        const parsed = parseGameLevel(JSON.parse(await readFile(located.value, 'utf8')));
        scenes.push({ scene, bytes, dimension: parsed.ok ? parsed.dimension : null, issue: parsed.ok ? null : (parsed.issues[0]?.message ?? 'Not a valid level.') });
      } catch (error) {
        scenes.push({ scene, bytes: 0, dimension: null, issue: message(error) });
      }
    }
    scenes.sort((a, b) => (a.scene === start ? -1 : b.scene === start ? 1 : a.scene.localeCompare(b.scene)));
    return ok({ scenes, start, readsLevels: manifest?.levels !== undefined });
  }

  async function levelGet(gameId: string, scene: string): Promise<GitOpResult<GameLevelGetResult>> {
    const game = await deps.resolve(gameId);
    if (!game) return failure('That game was not found.');
    const located = await levelPath(game, scene);
    if (!located.ok) return located;
    let raw: string;
    try {
      const bytes = (await stat(located.value)).size;
      if (bytes > GAME_LEVEL_MAX_BYTES) return failure(`That level is over ${GAME_LEVEL_MAX_BYTES / 1048576} MB.`);
      raw = await readFile(located.value, 'utf8');
    } catch {
      return failure(`Level "${scene}" not found in ${GAME_LEVELS_DIR}/.`);
    }
    let level: unknown;
    try {
      level = JSON.parse(raw);
    } catch (error) {
      return ok({ level: null, issues: [{ path: '(root)', message: `Not valid JSON: ${message(error)}` }], images: [] });
    }
    const parsed = parseGameLevel(level);
    const issues: GameManifestIssue[] = parsed.ok ? [] : parsed.issues;
    const images: GameLevelGetResult['images'] = [];
    const tilesets = parsed.ok ? parsed.level.tilesets : [];
    let total = 0;
    let stopped = false;
    for (const tileset of tilesets) {
      const image = (tileset as { image?: unknown }).image;
      if (typeof image !== 'string' || stopped) continue;
      const mime = IMAGE_TYPES[extname(image).toLowerCase()];
      if (!mime) {
        issues.push({ path: `tilesets.${String(tileset.name ?? '')}.image`, message: `"${image}" is not a PNG or WebP image.` });
        continue;
      }
      // The image is relative to the .tmj, so it sits relative to `levels/`; it must still land inside the game.
      const real = await confineToRoot(game.path, posix.join(GAME_LEVELS_DIR, image.split('\\').join('/')));
      if (real === null) {
        issues.push({ path: `tilesets.${String(tileset.name ?? '')}.image`, message: `"${image}" is missing or outside the game folder.` });
        continue;
      }
      try {
        const bytes = (await stat(real)).size;
        if (total + bytes > GAME_LEVEL_IMAGES_MAX_BYTES) {
          issues.push({ path: `tilesets.${String(tileset.name ?? '')}.image`, message: `"${image}" and the images after it were skipped: a level's images are capped at ${GAME_LEVEL_IMAGES_MAX_BYTES / 1048576} MB.` });
          stopped = true;
          continue;
        }
        total += bytes;
        images.push({ path: image, dataUrl: `data:${mime};base64,${(await readFile(real)).toString('base64')}` });
      } catch {
        issues.push({ path: `tilesets.${String(tileset.name ?? '')}.image`, message: `"${image}" could not be read.` });
      }
    }
    const terrain = parsed.ok && parsed.dimension === '3d' ? await readLevelTerrain(game.path, parsed.level) : null;
    return ok({ level, issues, images, ...(terrain ? { terrain } : {}) });
  }

  /** The write-and-commit half of a level save. Runs inside the repo's write queue. */
  async function writeLevelLocked(game: { path: string }, scene: string, file: string, rel: string, text: string, create: boolean): Promise<GitOpResult<GameLevelSetResult>> {
    const exists = await stat(file).then(() => true, () => false);
    if (create && exists) return failure(`A scene named "${scene}" already exists.`);
    if (!create && !exists) return failure(`Level "${scene}" not found in ${GAME_LEVELS_DIR}/.`);
    const temp = join(dirname(file), `.${scene}.${randomBytes(4).toString('hex')}.tmp`);
    try {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(temp, text, 'utf8');
      await rename(temp, file);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => undefined);
      return failure(`Could not write ${rel}: ${message(error)}`);
    }
    const added = await execGit(game.path, ['add', '--', rel], { write: true });
    if (added.exitCode !== 0) return failure(added.stderr.trim() || `Could not stage ${rel}.`);
    // Unchanged content stages nothing: no commit.
    const quiet = await execGit(game.path, ['diff', '--cached', '--quiet', '--', rel]);
    if (quiet.exitCode === 0) return ok({ sha: null });
    // The pathspec keeps whatever else the user has staged or edited out of this commit.
    const committed = await execGit(
      game.path,
      ['commit', '--no-verify', '-m', `${create ? 'Add' : 'Edit'} level ${scene}`, '--', rel],
      { write: true },
    );
    if (committed.exitCode !== 0) return failure(committed.stderr.trim() || committed.stdout.trim() || `Could not commit ${rel}.`);
    const head = await execGit(game.path, ['rev-parse', 'HEAD']);
    return ok({ sha: head.exitCode === 0 ? head.stdout.trim() : null });
  }

  /** What follows a successful level write: the games-changed event and a log line. */
  function levelWritten(gameId: string, scene: string, create: boolean, result: GitOpResult<GameLevelSetResult>): void {
    if (!result.ok) return;
    deps.send(EVENT_CHANNELS.gamesChanged, { reason: 'level' });
    deps.log.info(`game level ${create ? 'added' : 'saved'} ${gameId} scene=${scene} sha=${result.value.sha ?? 'none'}`);
  }

  async function levelSet(gameId: string, scene: string, level: unknown, opts: { create?: boolean } = {}): Promise<GitOpResult<GameLevelSetResult>> {
    const game = await deps.resolve(gameId);
    if (!game) return failure('That game was not found.');
    const located = await levelPath(game, scene);
    if (!located.ok) return located;
    const parsed = parseGameLevel(level);
    if (!parsed.ok) {
      const first = parsed.issues[0];
      return failure(first ? `${first.path}: ${first.message}` : 'That is not a valid level.');
    }
    const text = `${JSON.stringify(level, null, 2)}\n`;
    if (Buffer.byteLength(text) > GAME_LEVEL_MAX_BYTES) return failure(`That level is over ${GAME_LEVEL_MAX_BYTES / 1048576} MB.`);
    // Phase 140 Theme B: the disk is about to match this scene, so a preview of it ends before the file watcher can restart the scene.
    deps.onLevelSave?.(gameId, scene);
    const rel = posix.join(GAME_LEVELS_DIR, `${scene}${GAME_LEVEL_EXT}`);
    const file = located.value;

    const result = await writeQueue.run(game.path, () => writeLevelLocked(game, scene, file, rel, text, opts.create === true));
    levelWritten(gameId, scene, opts.create === true, result);
    return result;
  }

  /**
   * Read, change and write a scene's level inside the repo's write queue (Phase 143 Theme J), so an edit that lands
   * meanwhile is never reverted by a change computed from an older read. `change` sees the level as it is on disk when
   * the queue runs and returns the level to write plus whatever result the caller wants back.
   */
  async function levelUpdate<R>(
    gameId: string,
    scene: string,
    change: (level: unknown) => GitOpResult<{ level: unknown; result: R }> | Promise<GitOpResult<{ level: unknown; result: R }>>,
  ): Promise<GitOpResult<{ sha: string | null; result: R }>> {
    const game = await deps.resolve(gameId);
    if (!game) return failure('That game was not found.');
    const located = await levelPath(game, scene);
    if (!located.ok) return located;
    const rel = posix.join(GAME_LEVELS_DIR, `${scene}${GAME_LEVEL_EXT}`);
    const file = located.value;
    let out: R | undefined;
    const result = await writeQueue.run(game.path, async (): Promise<GitOpResult<GameLevelSetResult>> => {
      let current: unknown;
      try {
        if ((await stat(file)).size > GAME_LEVEL_MAX_BYTES) return failure(`That level is over ${GAME_LEVEL_MAX_BYTES / 1048576} MB.`);
        current = JSON.parse(await readFile(file, 'utf8'));
      } catch {
        return failure(`Level "${scene}" not found or not valid JSON in ${GAME_LEVELS_DIR}/.`);
      }
      const changed = await change(current);
      if (!changed.ok) return changed;
      const parsed = parseGameLevel(changed.value.level);
      if (!parsed.ok) {
        const first = parsed.issues[0];
        return failure(first ? `${first.path}: ${first.message}` : 'That is not a valid level.');
      }
      const text = `${JSON.stringify(changed.value.level, null, 2)}\n`;
      if (Buffer.byteLength(text) > GAME_LEVEL_MAX_BYTES) return failure(`That level is over ${GAME_LEVEL_MAX_BYTES / 1048576} MB.`);
      deps.onLevelSave?.(gameId, scene);
      out = changed.value.result;
      return writeLevelLocked(game, scene, file, rel, text, false);
    });
    levelWritten(gameId, scene, false, result);
    if (!result.ok) return result;
    return ok({ sha: result.value.sha, result: out as R });
  }

  /**
   * Phase 145 Theme D: a scene's comment pins, `levels/<scene>.notes.json`. A missing, unreadable or oversized file is no
   * pins (read loosely: a bad pin is dropped), so a level with no notes behaves exactly as before.
   */
  async function levelNotes(gameId: string, scene: string): Promise<GitOpResult<GameLevelNotesGetResult>> {
    const game = await deps.resolve(gameId);
    if (!game) return failure('That game was not found.');
    const located = await levelPath(game, scene);
    if (!located.ok) return located;
    const file = join(dirname(located.value), `${scene}${GAME_NOTES_EXT}`);
    try {
      const info = await stat(file);
      if (info.size > GAME_NOTES_MAX_BYTES) return ok({ notes: parseLevelNotes(null) });
      return ok({ notes: parseLevelNotes(JSON.parse(await readFile(file, 'utf8'))) });
    } catch {
      return ok({ notes: parseLevelNotes(null) });
    }
  }

  /**
   * Write a scene's pins as one commit that names only the notes file (the level and the user's other work stay out).
   * `change` (when given) is applied to the pins as read inside the write queue, so a concurrent edit is never reverted;
   * `req.notes` is then only the fallback and is ignored.
   */
  async function writeNotes(
    req: { gameId: string; scene: string; notes?: LevelNotes | undefined; summary?: string | undefined },
    change?: (current: LevelNotes) => GitOpResult<LevelNotes>,
  ): Promise<GitOpResult<GameLevelNotesSetResult>> {
    const game = await deps.resolve(req.gameId);
    if (!game) return failure('That game was not found.');
    const located = await levelPath(game, req.scene);
    if (!located.ok) return located;
    const rel = posix.join(GAME_LEVELS_DIR, `${req.scene}${GAME_NOTES_EXT}`);
    const file = join(dirname(located.value), `${req.scene}${GAME_NOTES_EXT}`);
    const verb = (req.summary ?? 'Edit pins').replace(/[\r\n]+/g, ' ').trim() || 'Edit pins';
    const result = await writeQueue.run(game.path, async (): Promise<GitOpResult<GameLevelNotesSetResult & { notes: LevelNotes }>> => {
      if (!(await stat(located.value).then(() => true, () => false))) return failure(`Level "${req.scene}" not found in ${GAME_LEVELS_DIR}/.`);
      let notes: LevelNotes = req.notes ?? parseLevelNotes(null);
      if (change) {
        const current = await levelNotes(req.gameId, req.scene);
        if (!current.ok) return current;
        const changed = change(current.value.notes);
        if (!changed.ok) return changed;
        notes = changed.value;
      }
      // A new pin arrives with no author: the repo's own git identity names it.
      if (notes.pins.some((p) => p.author === '')) {
        const who = await execGit(game.path, ['config', 'user.name']);
        const name = who.exitCode === 0 ? who.stdout.trim() : '';
        notes = { ...notes, pins: notes.pins.map((p) => (p.author === '' ? { ...p, author: name || 'unknown' } : p)) };
      }
      const text = `${JSON.stringify(notes, null, 2)}\n`;
      if (Buffer.byteLength(text) > GAME_NOTES_MAX_BYTES) return failure(`The notes are over ${GAME_NOTES_MAX_BYTES / 1048576} MB.`);
      const temp = join(dirname(file), `.${req.scene}.notes.${randomBytes(4).toString('hex')}.tmp`);
      try {
        await writeFile(temp, text, 'utf8');
        await rename(temp, file);
      } catch (error) {
        await rm(temp, { force: true }).catch(() => undefined);
        return failure(`Could not write ${rel}: ${message(error)}`);
      }
      const added = await execGit(game.path, ['add', '--', rel], { write: true });
      if (added.exitCode !== 0) return failure(added.stderr.trim() || `Could not stage ${rel}.`);
      const quiet = await execGit(game.path, ['diff', '--cached', '--quiet', '--', rel]);
      if (quiet.exitCode === 0) return ok({ sha: null, notes });
      const committed = await execGit(game.path, ['commit', '--no-verify', '-m', `${verb} on ${req.scene}`, '--', rel], { write: true });
      if (committed.exitCode !== 0) return failure(committed.stderr.trim() || committed.stdout.trim() || `Could not commit ${rel}.`);
      const head = await execGit(game.path, ['rev-parse', 'HEAD']);
      return ok({ sha: head.exitCode === 0 ? head.stdout.trim() : null, notes });
    });
    if (result.ok) deps.log.info(`game level notes saved ${req.gameId} scene=${req.scene} sha=${result.value.sha ?? 'none'}`);
    return result.ok ? ok({ sha: result.value.sha }) : result;
  }
  const levelSetNotes = (req: { gameId: string; scene: string; notes: LevelNotes; summary?: string | undefined }) => writeNotes(req);
  /** Read-modify-write a scene's pins inside the write queue; returns the pins as written. */
  async function levelUpdateNotes(
    gameId: string,
    scene: string,
    change: (current: LevelNotes) => GitOpResult<LevelNotes>,
    summary?: string,
  ): Promise<GitOpResult<{ sha: string | null; notes: LevelNotes }>> {
    let written: LevelNotes | null = null;
    const result = await writeNotes({ gameId, scene, summary }, (current) => {
      const changed = change(current);
      if (changed.ok) written = changed.value;
      return changed;
    });
    if (!result.ok) return result;
    return ok({ sha: result.value.sha, notes: written ?? parseLevelNotes(null) });
  }

  /** `levels/<scene>.tmj` as git sees it, relative to the repo root's game folder: the pathspec for log and show. */
  async function levelRel(game: GameSummary, scene: string): Promise<GitOpResult<string>> {
    const located = await levelPath(game, scene);
    if (!located.ok) return located;
    return ok(posix.join(GAME_LEVELS_DIR, `${scene}${GAME_LEVEL_EXT}`));
  }

  /**
   * Phase 145 Theme B: the commits that touched one level, newest first. NUL-delimited (`-z`, `%x00`): five fields a
   * commit, so a subject or author name never has to survive a split on whitespace. One page of `limit`; `more` says
   * there is an older one, `before` (the last sha of the previous page) fetches it.
   */
  async function levelHistory(req: { gameId: string; scene: string; limit?: number | undefined; before?: string | undefined }): Promise<GitOpResult<GameLevelHistoryResult>> {
    const game = await deps.resolve(req.gameId);
    if (!game) return failure('That game was not found.');
    const rel = await levelRel(game, req.scene);
    if (!rel.ok) return rel;
    const limit = req.limit ?? GAME_LEVEL_HISTORY_DEFAULT;
    // `before` is a sha (the schema checks); `<sha>^@` is all of its parents, so a merge's other side is not skipped.
    const start = req.before === undefined ? 'HEAD' : `${req.before}^@`;
    const result = await execGit(game.path, ['log', '-z', `-n${limit + 1}`, '--format=%H%x00%an%x00%ae%x00%aI%x00%s', start, '--', rel.value]);
    if (result.exitCode !== 0) {
      // A repo with no commits yet, or a `before` that is the root commit, has no history to list.
      if (/does not have any commits|unknown revision|bad revision|ambiguous argument/i.test(result.stderr)) {
        return req.before === undefined ? ok({ commits: [], more: false }) : failure('That commit was not found.');
      }
      return failure(result.stderr.trim() || 'Could not read the level history.');
    }
    const fields = result.stdout.split('\0');
    const commits: GameLevelHistoryResult['commits'] = [];
    for (let i = 0; i + 4 < fields.length; i += 5) {
      // `-z` separates commits with a NUL too, and git adds none after the last one.
      commits.push({ sha: fields[i]!, author: fields[i + 1]!, email: fields[i + 2]!, date: fields[i + 3]!, subject: fields[i + 4]! });
    }
    return ok({ commits: commits.slice(0, limit), more: commits.length > limit });
  }

  /** Phase 145 Theme B: the level as commit `sha` had it (`git show <sha>:levels/<scene>.tmj`). */
  async function levelAt(gameId: string, scene: string, sha: string): Promise<GitOpResult<GameLevelAtResult>> {
    const game = await deps.resolve(gameId);
    if (!game) return failure('That game was not found.');
    const rel = await levelRel(game, scene);
    if (!rel.ok) return rel;
    const size = await execGit(game.path, ['cat-file', '-s', `${sha}:${rel.value}`]);
    if (size.exitCode !== 0) return failure(`Level "${scene}" does not exist at commit ${sha.slice(0, 7)}.`);
    if (Number(size.stdout.trim()) > GAME_LEVEL_MAX_BYTES) return failure(`That level is over ${GAME_LEVEL_MAX_BYTES / 1048576} MB.`);
    const shown = await execGit(game.path, ['show', `${sha}:${rel.value}`]);
    if (shown.exitCode !== 0) return failure(shown.stderr.trim() || `Could not read level "${scene}" at ${sha.slice(0, 7)}.`);
    let level: unknown;
    try {
      level = JSON.parse(shown.stdout);
    } catch (error) {
      return ok({ sha, level: null, issues: [{ path: '(root)', message: `Not valid JSON: ${message(error)}` }] });
    }
    const parsed = parseGameLevel(level);
    return ok({ sha, level, issues: parsed.ok ? [] : parsed.issues });
  }

  async function mapAsset(gameId: string, assetName: string): Promise<GitOpResult<GameLevelMapAssetResult>> {
    const game = await deps.resolve(gameId);
    if (!game) return failure('That game was not found.');
    const name = GameMapAssetNameSchema.safeParse(assetName);
    if (!name.success) return failure(`"${assetName}" is not a map asset name (${name.error.issues[0]?.message ?? 'invalid'}).`);
    const mapRoot = await confineToRoot(game.path, 'assets/map');
    if (mapRoot === null) return failure(`Map asset "${name.data}" not found in assets/map/.`);
    try {
      const realGame = await realpath(game.path);
      if (mapRoot !== join(realGame, 'assets', 'map')) return failure(`Map asset "${name.data}" is outside assets/map/.`);
    } catch {
      return failure(`Map asset "${name.data}" not found in assets/map/.`);
    }
    const assetDir = joinWithin(mapRoot, name.data);
    const file = assetDir === null ? null : joinWithin(assetDir, 'map.tmj');
    if (assetDir === null || file === null) return failure(`Map asset "${name.data}" is outside assets/map/.`);
    try {
      if ((await lstat(assetDir)).isSymbolicLink() || (await lstat(file)).isSymbolicLink()) {
        return failure(`Map asset "${name.data}" is outside assets/map/.`);
      }
    } catch {
      return failure(`Map asset "${name.data}" has no map.tmj.`);
    }
    const confined = await confineToRoot(mapRoot, `${name.data}/map.tmj`);
    if (confined === null) return failure(`Map asset "${name.data}" is outside assets/map/.`);
    let raw: string;
    try {
      const bytes = (await stat(confined)).size;
      if (bytes > GAME_LEVEL_MAX_BYTES) return failure(`That map asset is over ${GAME_LEVEL_MAX_BYTES / 1048576} MB.`);
      raw = await readFile(confined, 'utf8');
    } catch {
      return failure(`Map asset "${name.data}" has no map.tmj.`);
    }
    let level: unknown;
    try {
      level = JSON.parse(raw);
    } catch (error) {
      return ok({ level: null, issues: [{ path: '(root)', message: `Not valid JSON: ${message(error)}` }] });
    }
    const parsed = parseGameLevel(level);
    return ok({ level, issues: parsed.ok ? [] : parsed.issues });
  }

  async function goto(gameId: string, scene: string): Promise<GitOpResult<GameGotoResult>> {
    const game = await deps.resolve(gameId);
    if (!game) return failure('That game was not found.');
    const name = GameSceneNameSchema.safeParse(scene);
    if (!name.success) return failure(`"${scene}" is not a scene name (${name.error.issues[0]?.message ?? 'invalid'}).`);
    return deps.runner.goto(gameId, name.data);
  }

  /**
   * A `model` asset's `.glb` for the 3D view (Phase 136 Theme F): looked up by name in the manifest's assets,
   * confined to the game folder (a symlink out of it is refused), capped at {@link GAME_LEVEL_MODEL_MAX_BYTES}.
   */
  async function levelModel(gameId: string, name: string): Promise<GitOpResult<GameLevelModelResult>> {
    const game = await deps.resolve(gameId);
    if (!game) return failure('That game was not found.');
    const { manifest } = await deps.readManifest(game.path);
    const asset = manifest?.assets.find((a) => a.kind === 'model' && a.name === name);
    if (!asset) return failure(`No model asset named "${name}".`);
    if (extname(asset.path).toLowerCase() !== '.glb') return failure(`Model "${name}" is not a .glb file.`);
    const real = await confineToRoot(game.path, asset.path);
    if (real === null) return failure(`Model "${name}" is missing or outside the game folder.`);
    try {
      const bytes = (await stat(real)).size;
      if (bytes > GAME_LEVEL_MODEL_MAX_BYTES) return failure(`Model "${name}" is over ${GAME_LEVEL_MODEL_MAX_BYTES / 1048576} MB.`);
      return ok({ name, bytes, data: (await readFile(real)).toString('base64') });
    } catch (error) {
      return failure(`Model "${name}" could not be read: ${message(error)}`);
    }
  }

  /** The terrain detail under `area` for the level file of `scene` (`readLevelTerrainDetail`): `detail` is `null` when there is none to show. */
  async function terrainDetail(gameId: string, scene: string, area: { minX: number; minZ: number; maxX: number; maxZ: number }): Promise<GitOpResult<GameLevelTerrainDetailResult>> {
    const game = await deps.resolve(gameId);
    if (!game) return failure('That game was not found.');
    const located = await levelPath(game, scene);
    if (!located.ok) return located;
    try {
      const parsed = parseGameLevel(JSON.parse(await readFile(located.value, 'utf8')));
      if (!parsed.ok || parsed.dimension !== '3d') return ok({ detail: null });
      return ok({ detail: await readLevelTerrainDetail(game.path, parsed.level, area) });
    } catch {
      return ok({ detail: null });
    }
  }

  /**
   * A thumbnail source for an `image`, `sprite`, `tileset` or `background` asset (Phase 139 Theme A): the asset's
   * image file as a data URL plus its manifest sha. A folder asset resolves through the `image` its atlas/tileset
   * json names, else its first image. Confined to the game folder; capped at {@link GAME_LEVEL_THUMB_MAX_BYTES}.
   */
  async function assetThumb(gameId: string, name: string): Promise<GitOpResult<GameLevelAssetThumbResult>> {
    const game = await deps.resolve(gameId);
    if (!game) return failure('That game was not found.');
    const { manifest } = await deps.readManifest(game.path);
    const asset = manifest?.assets.find((a) => a.name === name && THUMB_KINDS.has(a.kind));
    if (!asset) {
      if (manifest?.assets.some((a) => a.name === name && a.kind === 'model')) return failure('Model thumbnails come from games.levels.model.');
      return failure(`No image asset named "${name}".`);
    }
    let rel = asset.path;
    let real = await confineToRoot(game.path, rel);
    if (real === null) return failure(`Asset "${name}" is missing or outside the game folder.`);
    try {
      if ((await stat(real)).isDirectory()) {
        const image = await folderImage(real);
        if (image === null) return failure(`Asset "${name}" has no image to show.`);
        rel = posix.join(asset.path, image);
        real = await confineToRoot(game.path, rel);
        if (real === null) return failure(`Asset "${name}" is missing or outside the game folder.`);
      }
      const mime = THUMB_TYPES[extname(real).toLowerCase()];
      if (!mime) return failure(`Asset "${name}" is not a png, jpeg or webp image.`);
      const bytes = (await stat(real)).size;
      if (bytes > GAME_LEVEL_THUMB_MAX_BYTES) {
        return failure(`Asset "${name}" is ${(bytes / 1048576).toFixed(1)} MB, over the ${GAME_LEVEL_THUMB_MAX_BYTES / 1048576} MB thumbnail limit.`);
      }
      const data = await readFile(real);
      return ok({ name, mime, dataUrl: `data:${mime};base64,${data.toString('base64')}`, sha256: asset.sha256 });
    } catch (error) {
      return failure(`Asset "${name}" could not be read: ${message(error)}`);
    }
  }

  /** The image inside a folder asset: the `image` an atlas/tileset json names, else the first image file. */
  async function folderImage(dir: string): Promise<string | null> {
    const entries = (await readdir(dir)).sort();
    for (const file of entries.filter((f) => f.toLowerCase().endsWith('.json'))) {
      try {
        const json = JSON.parse(await readFile(join(dir, file), 'utf8')) as { image?: unknown; meta?: { image?: unknown } };
        const image = typeof json.image === 'string' ? json.image : typeof json.meta?.image === 'string' ? json.meta.image : null;
        if (image !== null && !image.split(/[\\/]/).includes('..') && THUMB_TYPES[extname(image).toLowerCase()]) return image;
      } catch {
        // not json we can read: try the next file
      }
    }
    return entries.find((f) => THUMB_TYPES[extname(f).toLowerCase()]) ?? null;
  }

  return { list: levels, get: levelGet, set: levelSet, update: levelUpdate, history: levelHistory, at: levelAt, notes: levelNotes, setNotes: levelSetNotes, updateNotes: levelUpdateNotes, mapAsset, goto, model: levelModel, assetThumb, terrainDetail };
}

export type GameLevels = ReturnType<typeof createGameLevels>;
