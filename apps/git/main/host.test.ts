// @vitest-environment node
// vitest, not Playwright: mounting is logic over an injected ipcMain — no browser needed.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { forgeHostMain, type ForgejoHost } from '@midnite/studio-feature-forge-host/main';
import { CHANNELS } from '@midnite/studio-shared';

import { mirrorsFile, registerGitHost } from './host';

describe('registerGitHost', () => {
  it('mounts forge-host: the registered channels equal the feature channels, each once', () => {
    const handlers = new Map<string, number>();
    registerGitHost({
      ipcMain: { handle: (c) => void handlers.set(c, (handlers.get(c) ?? 0) + 1), on: () => undefined },
      trashItem: async () => undefined,
      send: () => undefined,
      userData: '/tmp/git-host-test',
      home: '/tmp/git-host-test',
      warn: () => undefined,
    });
    expect([...handlers.keys()].sort()).toEqual([...forgeHostMain.channels].sort());
    for (const n of handlers.values()) expect(n).toBe(1);
  });

  it('saves a selection to its own mirrors.json under userData', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'git-host-'));
    try {
      let handler: ((event: unknown, payload: unknown) => Promise<unknown>) | undefined;
      const host = registerGitHost({
        ipcMain: { handle: (_c, h) => void (handler = h as typeof handler), on: () => undefined },
        trashItem: async () => undefined,
        send: () => undefined,
        userData: dir,
        home: dir,
        warn: () => undefined,
      });
      const res = await handler?.({}, { op: 'saveSelection', repos: [], interval: 'manual' });
      host.stop();
      expect(res).toEqual({ ok: true, value: { selected: 0 } });
      expect(JSON.parse(await readFile(mirrorsFile(dir), 'utf8'))).toMatchObject({ picked: true, interval: 'manual', repos: [] });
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
        warn: () => undefined,
      },
      forge,
    );
    const res = (await handler?.({}, { op: 'status' })) as { ok: boolean; value: Record<string, unknown> };
    host.stop();
    expect(res.value).toMatchObject({ runtime: { state: 'missing' }, forge: { state: 'stopped' }, runners: { state: 'stopped' } });
  });
});
