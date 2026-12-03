// @vitest-environment node
// vitest, not Playwright: mounting is logic over an injected ipcMain — no browser needed.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { forgeHostMain, readMirrorLease, sharedMirrorFiles, type ForgejoHost } from '@midnite/studio-feature-forge-host/main';
import { CHANNELS } from '@midnite/studio-shared';

import { forgeMain } from '@midnite/studio-feature-forge/main';
import { saveMirrorConfig, MirrorConfigSchema } from '@midnite/studio-feature-forge-host/main';

import { mirrorRemotes, mirrorsFile, preferLocalForgeAccount, registerGitHost } from './host';

describe('registerGitHost', () => {
  it('mounts forge-host and the forge feature: the registered channels equal both features’ channels, each once', () => {
    const handlers = new Map<string, number>();
    registerGitHost({
      ipcMain: { handle: (c) => void handlers.set(c, (handlers.get(c) ?? 0) + 1), on: () => undefined },
      trashItem: async () => undefined,
      send: () => undefined,
      userData: '/tmp/git-host-test',
      home: '/tmp/git-host-test',
      runtimeDirectory: '/tmp/git-host-test/runtime',
      warn: () => undefined,
    });
    expect([...handlers.keys()].sort()).toEqual([...new Set([...forgeHostMain.channels, ...forgeMain.channels, CHANNELS.remotesList])].sort());
    for (const n of handlers.values()) expect(n).toBe(1);
  });

  it('saves a selection to the shared mirrors.json under the runtime directory', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'git-host-'));
    try {
      let handler: ((event: unknown, payload: unknown) => Promise<unknown>) | undefined;
      const host = registerGitHost({
        ipcMain: { handle: (_c, h) => void (handler = h as typeof handler), on: () => undefined },
        trashItem: async () => undefined,
        send: () => undefined,
        userData: dir,
        home: dir,
        runtimeDirectory: join(dir, 'runtime'),
        warn: () => undefined,
      });
      const res = await handler?.({}, { op: 'saveSelection', repos: [], interval: 'manual' });
      host.stop();
      expect(res).toEqual({ ok: true, value: { selected: 0 } });
      expect(JSON.parse(await readFile(sharedMirrorFiles(join(dir, 'runtime')).configFile, 'utf8'))).toMatchObject({ picked: true, interval: 'manual', repos: [] });
      expect(CHANNELS.forgeHost).toBe('mstudio:forge-host:op');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('hands the local forge to forge-host: its rows answer status', async () => {
    let handler: ((event: unknown, payload: unknown) => Promise<unknown>) | undefined;
    const forge = {
      port: {
        rows: async () => ({ runtime: { state: 'missing', reason: 'none' }, forge: { state: 'stopped', startMode: 'manual' } }),
      },
      runners: { row: async () => ({ state: 'stopped' }), remove: async () => ({ ok: true }) },
    } as unknown as ForgejoHost;
    const host = registerGitHost(
      {
        ipcMain: { handle: (_c, h) => void (handler = h as typeof handler), on: () => undefined },
        trashItem: async () => undefined,
        send: () => undefined,
        userData: '/tmp/git-host-forge-test',
        home: '/tmp/git-host-forge-test',
        runtimeDirectory: '/tmp/git-host-forge-test/runtime',
        warn: () => undefined,
      },
      forge,
    );
    const res = (await handler?.({}, { op: 'status' })) as { ok: boolean; value: Record<string, unknown> };
    host.stop();
    expect(res.value).toMatchObject({ runtime: { state: 'missing' }, forge: { state: 'stopped' }, runners: { state: 'stopped' } });
  });

  it('adopts its old userData mirrors.json once, takes the free lease and releases it on stop', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'git-host-'));
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(mirrorsFile(dir), JSON.stringify({ repos: [], picked: true, interval: 'manual' }));
      const runtimeDirectory = join(dir, 'runtime');
      const host = registerGitHost({ ipcMain: { handle: () => undefined, on: () => undefined }, trashItem: async () => undefined, send: () => undefined, userData: dir, home: dir, runtimeDirectory, warn: () => undefined });
      await host.start();
      const files = sharedMirrorFiles(runtimeDirectory);
      expect(JSON.parse(await readFile(files.configFile, 'utf8'))).toMatchObject({ interval: 'manual' });
      expect(host.holding()).toBe(true);
      expect(await readMirrorLease(files.lockFile)).toMatchObject({ owner: 'git', pid: process.pid });
      host.stop();
      await new Promise((r) => setTimeout(r, 20)); // allow-timeout: the release is fire-and-forget on quit
      expect(await readMirrorLease(files.lockFile)).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('mirrorRemotes', () => {
  it('resolves a mirror key to its origin and anything else to null', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'git-remotes-'));
    try {
      const configFile = join(dir, 'mirrors.json');
      await saveMirrorConfig(configFile, MirrorConfigSchema.parse({ repos: [{ host: 'github.com', owner: 'me', repo: 'app', url: 'https://github.com/me/app.git' }] }));
      const remotes = await mirrorRemotes(configFile)('github.com/me/app');
      expect(remotes).toMatchObject([{ name: 'origin', fetchUrl: 'https://github.com/me/app.git', forge: { kind: 'github', owner: 'me', repo: 'app' } }]);
      expect(await mirrorRemotes(configFile)('github.com/me/other')).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('mirrorRemotes with the local forge', () => {
  it('adds the mirror’s copy on a running local forge as a second remote, and nothing while it is down', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'git-remotes-'));
    try {
      const configFile = join(dir, 'mirrors.json');
      await saveMirrorConfig(
        configFile,
        MirrorConfigSchema.parse({
          repos: [
            { host: 'github.com', owner: 'me', repo: 'app', url: 'https://github.com/me/app.git' },
            { host: '127.0.0.1', owner: 'me', repo: 'local', url: 'http://127.0.0.1:3939/me/local.git' },
          ],
        }),
      );
      let url: string | null = 'http://127.0.0.1:3939/';
      const resolve = mirrorRemotes(configFile, () => url);
      expect(await resolve('github.com/me/app')).toMatchObject([
        { name: 'origin', forge: { kind: 'github' } },
        { name: 'midnite', fetchUrl: 'http://127.0.0.1:3939/me/app.git', forge: { kind: 'forgejo', host: '127.0.0.1', owner: 'me', repo: 'app' } },
      ]);
      // A mirror of the local forge itself is not offered a copy of itself.
      expect(await resolve('127.0.0.1/me/local')).toHaveLength(1);
      url = null;
      expect(await resolve('github.com/me/app')).toHaveLength(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('answers the remotes channel from the same resolver', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'git-remotes-ch-'));
    try {
      const handlers = new Map<string, (event: unknown, payload: unknown) => Promise<unknown>>();
      const host = registerGitHost({
        ipcMain: { handle: (c, h) => void handlers.set(c, h as (event: unknown, payload: unknown) => Promise<unknown>), on: () => undefined },
        trashItem: async () => undefined,
        send: () => undefined,
        userData: dir,
        home: dir,
        runtimeDirectory: join(dir, 'runtime'),
        warn: () => undefined,
      });
      await saveMirrorConfig(
        sharedMirrorFiles(join(dir, 'runtime')).configFile,
        MirrorConfigSchema.parse({ repos: [{ host: 'github.com', owner: 'me', repo: 'app', url: 'https://github.com/me/app.git' }] }),
      );
      const list = handlers.get(CHANNELS.remotesList)!;
      expect(await list({}, { repoId: 'github.com/me/app' })).toMatchObject([{ name: 'origin' }]);
      expect(await list({}, { repoId: 'github.com/me/none' })).toEqual([]);
      host.stop();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('preferLocalForgeAccount', () => {
  const account = (kind: 'github' | 'forgejo', host: string, login: string) => ({
    id: `${kind}:${host.replace(':', '~')}:${login}`,
    kind,
    host,
    login,
    displayName: null,
    avatarUrl: null,
    hasToken: true,
    delegated: null,
    addedAt: 0,
  });
  const gh = account('github', 'github.com', 'me');
  const local = account('forgejo', '127.0.0.1:3939', 'midnite');
  const other = account('forgejo', 'codeberg.org', 'me');
  const store = (accounts: unknown[], activeAccountId: string | null) =>
    preferLocalForgeAccount({ load: async () => ({ accounts, activeAccountId }) as never, save: async () => undefined });

  it('makes the local forge account active over a GitHub one or none', async () => {
    expect((await store([gh, local], gh.id).load()).activeAccountId).toBe(local.id);
    expect((await store([gh, local], null).load()).activeAccountId).toBe(local.id);
  });

  it('keeps another Forgejo account the user chose, and changes nothing with no local forge account', async () => {
    expect((await store([other, local], other.id).load()).activeAccountId).toBe(other.id);
    expect((await store([gh], gh.id).load()).activeAccountId).toBe(gh.id);
  });
});
