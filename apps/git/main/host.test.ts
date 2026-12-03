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

import { mirrorRemotes, mirrorsFile, registerGitHost } from './host';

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
    expect([...handlers.keys()].sort()).toEqual([...new Set([...forgeHostMain.channels, ...forgeMain.channels])].sort());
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
