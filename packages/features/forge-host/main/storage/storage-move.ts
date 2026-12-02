import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, lstat, mkdir, readdir, readlink, rm, symlink, utimes } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { writePrivateFile } from '@midnite/studio-runtime';
import type { ForgeHostSettings, StorageCategory, StorageMovePlan, StorageMoveResult } from '@midnite/studio-shared';

import type { ContainerExec } from '../container/exec-port';
import { defaultForgejoSettingsFile, forgejoSettingsStore } from '../container/forgejo-settings';
import { loadMirrorConfig } from '../mirror-config';
import { mirrorFsck, type GitStep } from '../mirror-git';
import { resolveStorageLayout, type StorageLayout } from './storage-layout';
import { inspectStorageVolume, type StorageStat } from './storage-volume';

/**
 * Moving Midnite Git's data to another drive (Phase 119 Theme J.4): stop, copy with checksums, verify, switch,
 * and keep the old copy until the user deletes it.
 *
 * 1. Plan: what moves with the root (a category on a folder of its own, or mirrors under a `mirrors.json` root,
 *    stays put), how many files and bytes, and whether the target can take them (mounted, not a network share,
 *    an empty or new folder, room to spare). This is the confirm's blast radius.
 * 2. A `storage.moving` marker in settings.json pauses every writer in both apps (the storage guard answers
 *    "storage move in progress"); the forge is stopped if it runs.
 * 3. Copy every file, hashing it as it is read; a second pass picks up anything a writer finished meanwhile;
 *    a source still changing after three passes fails the move.
 * 4. Verify: every copied file re-hashed against the manifest, and every bare mirror at the new place
 *    `git fsck`ed. The manifest is kept beside the copy.
 * 5. Switch the root in settings.json and clear the marker; restart the forge if it was running.
 *
 * Any failure clears the marker, leaves the root where it was, removes the partial copy (the target was empty)
 * and restarts what was running. The old copy is never touched.
 */

export const STORAGE_MOVE_MANIFEST = '.midnite-storage-move.json';
const MAX_PASSES = 3;
/** Room beyond the data itself the target must have: filesystems round up, and the forge keeps growing. */
const HEADROOM = (bytes: number): number => Math.ceil(bytes * 0.05) + 1024 ** 3;

type Entry = { rel: string; kind: 'file' | 'dir' | 'link'; size: number; mtimeMs: number; mode: number };
type ManifestFile = { path: string; size: number; sha256: string };

export type StorageMoveDeps = {
  home?: string;
  settingsFile?: string;
  /** `mirrors.json`: its own `root`, when set, keeps the mirrors where they are. */
  configFile: string;
  exec: ContainerExec;
  stat?: StorageStat;
  fsck?: (bare: string) => Promise<GitStep>;
  /** The forge, when this app runs one: whether it runs, and stop/start around the copy. */
  forge?: { running(): Promise<boolean>; stop(): Promise<unknown>; start(): Promise<unknown> };
  /** Resolves once this app's mirror run in flight (if any) has finished. */
  mirrorsIdle?: () => Promise<void>;
  now?: () => Date;
  pid?: number;
  /** Whether a process is alive, for clearing a crashed move's marker. */
  alive?: (pid: number) => boolean;
  log?: (line: string) => void;
};

const inside = (child: string, parent: string): boolean => {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};

async function walk(root: string, skip: (abs: string) => boolean): Promise<Entry[]> {
  const out: Entry[] = [];
  const stack = [''];
  while (stack.length > 0) {
    const rel = stack.pop() as string;
    const list = await readdir(join(root, rel), { withFileTypes: true });
    for (const d of list) {
      const childRel = rel === '' ? d.name : join(rel, d.name);
      const abs = join(root, childRel);
      if (skip(abs)) continue;
      const st = await lstat(abs);
      if (st.isSymbolicLink()) out.push({ rel: childRel, kind: 'link', size: 0, mtimeMs: st.mtimeMs, mode: st.mode });
      else if (st.isDirectory()) {
        out.push({ rel: childRel, kind: 'dir', size: 0, mtimeMs: st.mtimeMs, mode: st.mode });
        stack.push(childRel);
      } else if (st.isFile()) out.push({ rel: childRel, kind: 'file', size: st.size, mtimeMs: st.mtimeMs, mode: st.mode });
    }
  }
  return out;
}

async function sha256(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

async function copyFile(from: string, to: string, mode: number, mtimeMs: number): Promise<string> {
  const hash = createHash('sha256');
  const source = createReadStream(from);
  source.on('data', (chunk) => hash.update(chunk as Buffer));
  await pipeline(source, createWriteStream(to, { mode: mode & 0o7777 }));
  await chmod(to, mode & 0o7777);
  const when = new Date(mtimeMs);
  await utimes(to, when, when);
  return hash.digest('hex');
}

/** Empty, missing, or holding only `ignore` (settings.json, when moving back to its own folder). */
async function isEmptyOrMissing(path: string, ignore?: string): Promise<boolean> {
  try {
    return (await readdir(path)).filter((name) => join(path, name) !== ignore).length === 0;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT';
  }
}

export function createStorageMover(deps: StorageMoveDeps) {
  const settingsFile = deps.settingsFile ?? defaultForgejoSettingsFile(deps.home);
  const settings = forgejoSettingsStore(settingsFile);
  const fsck = deps.fsck ?? mirrorFsck;
  const log = deps.log ?? (() => undefined);
  const alive =
    deps.alive ??
    ((pid: number) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EPERM';
      }
    });
  let running = false;

  /** What moves with the root, what stays, and what must not be copied (settings.json, folders that stay). */
  async function scope(current: ForgeHostSettings, layout: StorageLayout) {
    const mirrorsRoot = (await loadMirrorConfig(deps.configFile).catch(() => null))?.root;
    const folders: Array<[StorageCategory, string]> = [
      ['mirrors', mirrorsRoot ?? layout.mirrors],
      ['forge', layout.forge],
      ['lfs', layout.lfs],
      ['runner', layout.runner],
    ];
    const moves: StorageCategory[] = [];
    const stays: Array<{ category: StorageCategory; path: string }> = [];
    for (const [category, path] of folders) {
      const own = current.storage?.volumes?.[category] !== undefined || (category === 'mirrors' && mirrorsRoot !== undefined);
      if (!own && inside(path, layout.root)) moves.push(category);
      else stays.push({ category, path });
    }
    const skip = (abs: string): boolean =>
      abs === resolve(settingsFile) || abs === join(layout.root, STORAGE_MOVE_MANIFEST) || stays.some((s) => inside(abs, s.path) && inside(s.path, layout.root));
    return { moves, stays, skip };
  }

  async function plan(to: string): Promise<StorageMovePlan & { entries: Entry[]; skip: (abs: string) => boolean }> {
    const current = await settings.load();
    const layout = resolveStorageLayout({ home: deps.home, storage: current.storage });
    const from = layout.root;
    const target = await inspectStorageVolume(to, { exec: deps.exec, ...(deps.stat ? { stat: deps.stat } : {}) });
    const { moves, stays, skip } = await scope(current, layout);
    const entries = await walk(from, skip).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [] as Entry[];
      throw error;
    });
    const files = entries.filter((e) => e.kind === 'file');
    const bytes = files.reduce((sum, e) => sum + e.size, 0);
    const base = { from, to, files: files.length, bytes, moves, stays, target, entries, skip };
    const refuse = (refused: string) => ({ ...base, refused });
    if (!isAbsolute(to) || to.split('/').includes('..')) return refuse('Choose an absolute folder.');
    if (current.storage?.moving) return refuse(`A move to ${current.storage.moving.to} is already in progress.`);
    if (inside(to, from) || inside(from, to)) return refuse('The new place cannot be inside the current one, or hold it.');
    if (!target.online) return refuse(`${to} is on a drive that is not mounted.`);
    if (target.refused) return refuse(target.refused);
    if (!(await isEmptyOrMissing(to, resolve(settingsFile)))) return refuse(`${to} is not empty. Choose a new or empty folder, so nothing there is overwritten.`);
    if (target.freeBytes !== null && target.freeBytes < bytes + HEADROOM(bytes))
      return refuse(`${to} has ${target.freeBytes} bytes free; the move needs ${bytes + HEADROOM(bytes)} with headroom.`);
    return base;
  }

  async function setMarker(moving: NonNullable<NonNullable<ForgeHostSettings['storage']>['moving']> | null): Promise<void> {
    const current = await settings.load();
    const { moving: _old, ...storage } = current.storage ?? {};
    const next = moving ? { ...storage, moving } : storage;
    await settings.save({ ...current, ...(Object.keys(next).length > 0 ? { storage: next } : { storage: undefined }) });
  }

  /** One copy pass: everything new or changed since `copied` (by size and mtime); returns what changed. */
  async function pass(from: string, to: string, skip: (abs: string) => boolean, copied: Map<string, Entry & { sha256?: string }>): Promise<number> {
    const entries = await walk(from, skip);
    let changed = 0;
    const seen = new Set<string>();
    for (const e of entries.sort((a, b) => a.rel.localeCompare(b.rel))) {
      seen.add(e.rel);
      const prev = copied.get(e.rel);
      if (prev && prev.kind === e.kind && prev.size === e.size && prev.mtimeMs === e.mtimeMs) continue;
      changed += 1;
      const dest = join(to, e.rel);
      if (prev && prev.kind !== e.kind) await rm(dest, { recursive: true, force: true });
      if (e.kind === 'dir') {
        await mkdir(dest, { recursive: true, mode: e.mode & 0o7777 });
        await chmod(dest, e.mode & 0o7777);
        copied.set(e.rel, e);
      } else if (e.kind === 'link') {
        await rm(dest, { force: true });
        await mkdir(dirname(dest), { recursive: true, mode: 0o700 });
        await symlink(await readlink(join(from, e.rel)), dest);
        copied.set(e.rel, e);
      } else {
        await mkdir(dirname(dest), { recursive: true, mode: 0o700 });
        // A re-copy replaces the file: git's packs are read-only (0444), so writing over one would fail.
        if (prev) await rm(dest, { force: true });
        copied.set(e.rel, { ...e, sha256: await copyFile(join(from, e.rel), dest, e.mode, e.mtimeMs) });
      }
    }
    for (const rel of [...copied.keys()]) {
      if (seen.has(rel)) continue;
      changed += 1;
      copied.delete(rel);
      await rm(join(to, rel), { recursive: true, force: true });
    }
    return changed;
  }

  async function bareMirrors(mirrorsRoot: string): Promise<string[]> {
    const out: string[] = [];
    const level = async (dir: string, depth: number): Promise<void> => {
      const list = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const d of list) {
        if (!d.isDirectory()) continue;
        if (depth === 2 && d.name.endsWith('.git')) out.push(join(dir, d.name));
        else if (depth < 2) await level(join(dir, d.name), depth + 1);
      }
    };
    await level(mirrorsRoot, 0);
    return out;
  }

  async function move(to: string): Promise<StorageMoveResult> {
    if (running) throw new Error('A storage move is already running.');
    running = true;
    let marked = false;
    let created = false;
    let forgeWasRunning = false;
    /** The target already held settings.json (moving back to its own folder): undo only what the move wrote. */
    let hadSettings = false;
    try {
      const planned = await plan(to);
      if (planned.refused) throw new Error(planned.refused);
      const { from, skip } = planned;
      await setMarker({ to, startedAt: (deps.now?.() ?? new Date()).toISOString(), pid: deps.pid ?? process.pid });
      marked = true;
      log(`storage move: ${from} → ${to}: writers paused`);
      forgeWasRunning = (await deps.forge?.running().catch(() => false)) ?? false;
      if (forgeWasRunning) await deps.forge?.stop();
      await deps.mirrorsIdle?.();

      created = await isEmptyOrMissing(to);
      hadSettings = !created;
      await mkdir(to, { recursive: true, mode: 0o700 });
      const copied = new Map<string, Entry & { sha256?: string }>();
      let changed = await pass(from, to, skip, copied);
      let passes = 1;
      while (changed > 0 && passes < MAX_PASSES) {
        changed = await pass(from, to, skip, copied);
        passes += 1;
      }
      if (changed > 0) throw new Error(`${from} was still changing after ${MAX_PASSES} copy passes.`);

      const manifest: ManifestFile[] = [...copied.values()]
        .filter((e) => e.kind === 'file')
        .map((e) => ({ path: e.rel, size: e.size, sha256: e.sha256 as string }))
        .sort((a, b) => a.path.localeCompare(b.path));
      const problems: string[] = [];
      for (const file of manifest) {
        const actual = await sha256(join(to, file.path)).catch(() => 'missing');
        if (actual !== file.sha256) problems.push(`${file.path}: checksum ${actual === 'missing' ? 'missing' : 'mismatch'}`);
      }
      const newLayout = resolveStorageLayout({ home: deps.home, storage: { root: to } });
      const bares = planned.moves.includes('mirrors') ? await bareMirrors(newLayout.mirrors) : [];
      for (const bare of bares) {
        const checked = await fsck(bare);
        if (!checked.ok) problems.push(`${relative(to, bare)}: fsck: ${checked.message}`);
      }
      if (problems.length > 0) throw new Error(`The copy did not verify: ${problems.slice(0, 5).join('; ')}${problems.length > 5 ? ` (+${problems.length - 5} more)` : ''}`);
      const manifestPath = join(to, STORAGE_MOVE_MANIFEST);
      await writePrivateFile(manifestPath, `${JSON.stringify({ version: 1, from, to, at: (deps.now?.() ?? new Date()).toISOString(), files: manifest }, null, 2)}\n`);

      // The switch: one write that sets the new root and clears the marker together.
      const current = await settings.load();
      const { moving: _m, ...storage } = current.storage ?? {};
      await settings.save({ ...current, storage: { ...storage, root: to } });
      marked = false;
      log(`storage move: switched to ${to}; the old copy stays at ${from}`);
      return { from, to, files: manifest.length, bytes: planned.bytes, fsckChecked: bares.length, manifest: manifestPath, oldCopy: from };
    } catch (error) {
      if (created) await rm(to, { recursive: true, force: true }).catch(() => undefined);
      else if (hadSettings)
        for (const name of await readdir(to).catch(() => [] as string[]))
          if (join(to, name) !== resolve(settingsFile)) await rm(join(to, name), { recursive: true, force: true }).catch(() => undefined);
      throw error;
    } finally {
      if (marked) await setMarker(null).catch(() => undefined);
      if (forgeWasRunning) await deps.forge?.start().catch(() => undefined);
      running = false;
    }
  }

  /** Clears the marker of a move whose process is gone. */
  async function clear(): Promise<void> {
    const moving = (await settings.load()).storage?.moving;
    if (!moving) return;
    if (running || alive(moving.pid)) throw new Error(`The move to ${moving.to} is still running.`);
    await setMarker(null);
  }

  return {
    plan: async (to: string): Promise<StorageMovePlan> => {
      const { entries: _e, skip: _s, ...rest } = await plan(to);
      return rest;
    },
    move,
    clear,
  };
}

export type StorageMover = ReturnType<typeof createStorageMover>;
