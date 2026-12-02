import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TempRepo, execGit } from '@midnite/studio-git-engine';
import { createRecordingContext } from '@midnite/studio-runtime';
import { CHANNELS, ForgeHostStatusSchema } from '@midnite/studio-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { forgeHostMain, type ForgeHostServices } from './host-main';
import { listRefs } from './mirror-git';
import { MirrorConfigSchema, saveMirrorConfig } from './mirror-config';
import { mirrorPaths } from './mirror-layout';
import { refreshMirror } from './mirror-refresh';

// Drill, restore and replay through the `forgeHost` channel, over a real local mirror.
let dir: string;
let upstream: TempRepo;
let configFile: string;
const repo = { host: 'example.test', owner: 'me', repo: 'thing' };
const key = 'example.test/me/thing';

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-host-failover-main-'));
  upstream = await TempRepo.create();
  await upstream.commitFile('a.txt', 'one\n', 'first');
  configFile = join(dir, 'mirrors.json');
  const root = join(dir, 'mirrors');
  await saveMirrorConfig(configFile, MirrorConfigSchema.parse({ root, picked: true, repos: [{ ...repo, url: upstream.path }] }));
  await refreshMirror({ root, repo, url: upstream.path });
});
afterEach(async () => {
  await upstream.cleanup();
  await rm(dir, { recursive: true, force: true });
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test-only: one shape per op
type Answer = Record<string, any>;

function mount(extra: Partial<ForgeHostServices> = {}) {
  const ctx = createRecordingContext();
  forgeHostMain.register(ctx, { configFile, home: dir, ...extra });
  return (payload: unknown) => ctx.invoke(CHANNELS.forgeHost, payload) as Promise<{ ok: boolean; value: Answer; message?: string }>;
}

describe('drill ops', () => {
  it('serves the drill row in status and runs it on drillRun', async () => {
    const status = { cadence: 'monthly' as const, lastRunAt: null, running: false, nextDueAt: null, results: [] };
    const run = vi.fn(async () => [{ key, ok: true, at: 'now', problems: [] }]);
    const call = mount({ drill: { status: async () => status, run } });
    expect(ForgeHostStatusSchema.parse((await call({ op: 'status' })).value).drill).toEqual(status);
    expect(await call({ op: 'drillRun' })).toEqual({ ok: true, value: { results: [{ key, ok: true, at: 'now', problems: [] }] } });
  });

  it('has no drill row, and says so on drillRun, when the app wires none', async () => {
    const call = mount();
    expect(ForgeHostStatusSchema.parse((await call({ op: 'status' })).value).drill).toBeUndefined();
    expect(await call({ op: 'drillRun' })).toMatchObject({ ok: false });
  });
});

describe('restoreMirror', () => {
  it('restores into an empty remote and refuses a second restore into it', async () => {
    const target = join(dir, 'new.git');
    await execGit(dir, ['init', '--bare', '--quiet', target]);
    const call = mount();
    const done = await call({ op: 'restoreMirror', key, target: { kind: 'url', url: target } });
    expect(done).toMatchObject({ ok: true, value: { mode: 'mirror', key } });
    expect(Object.keys(await listRefs(target)).length).toBeGreaterThan(0);
    expect(await call({ op: 'restoreMirror', key, target: { kind: 'url', url: target } })).toMatchObject({ ok: false, message: expect.stringMatching(/not empty/) });
  });

  it('says there is nothing to restore from when the mirror is not on disk', async () => {
    const call = mount();
    await rm(mirrorPaths(join(dir, 'mirrors'), repo).bare, { recursive: true, force: true });
    expect(await call({ op: 'restoreMirror', key, target: { kind: 'forgejo' } })).toMatchObject({ ok: false, message: expect.stringMatching(/no mirror/) });
  });

  it('restores into the local forge through its import, heads and tags', async () => {
    const importMirrors = vi.fn(async () => [{ key, ok: true, detail: 'http://127.0.0.1:3000/me/thing.git' }]);
    const call = mount({ forge: { importMirrors } as unknown as ForgeHostServices['forge'] });
    expect(await call({ op: 'restoreMirror', key, target: { kind: 'forgejo' } })).toMatchObject({ ok: true, value: { mode: 'heads-tags', target: 'http://127.0.0.1:3000/me/thing.git' } });
    expect(importMirrors).toHaveBeenCalledWith([key]);
    expect(await mount()({ op: 'restoreMirror', key, target: { kind: 'forgejo' } })).toMatchObject({ ok: false });
  });

  it('creates the target repository through the adapter first when asked, and says why it could not', async () => {
    // Port 1 on loopback refuses at once: the restore after a create fails without touching any network.
    const url = 'https://127.0.0.1:1/me/thing.git';
    const forge = { kind: 'github', host: '127.0.0.1:1', owner: 'me', repo: 'thing' } as never;
    const createRepo = vi.fn(async () => ({ ok: true, cli: {} as never, error: null }));
    const call = mount({ failover: { resolveTarget: async () => ({ forge, adapter: { createRepo } as never }) } });
    const res = await call({ op: 'restoreMirror', key, target: { kind: 'url', url, create: true } });
    expect(createRepo).toHaveBeenCalledWith(forge, { private: true, description: `Restored from a Midnite Git mirror of ${key}.` });
    expect(res).toMatchObject({ ok: false, message: expect.stringMatching(/^The repository was created, but the restore failed/) });

    const refused = vi.fn(async () => ({ ok: false, cli: {} as never, error: 'name already exists' }));
    const call2 = mount({ failover: { resolveTarget: async () => ({ forge, adapter: { createRepo: refused } as never }) } });
    expect(await call2({ op: 'restoreMirror', key, target: { kind: 'url', url, create: true } })).toMatchObject({ ok: false, message: 'Could not create me/thing: name already exists' });

    expect(await mount()({ op: 'restoreMirror', key, target: { kind: 'url', url, create: true } })).toMatchObject({ ok: false, message: expect.stringMatching(/not available/) });
    expect(await mount({ failover: { resolveTarget: async () => null } })({ op: 'restoreMirror', key, target: { kind: 'url', url, create: true } })).toMatchObject({ ok: false, message: expect.stringMatching(/No signed-in account/) });
    expect(await mount({ failover: { resolveTarget: async () => ({ forge, adapter: {} as never }) } })({ op: 'restoreMirror', key, target: { kind: 'url', url, create: true } })).toMatchObject({ ok: false, message: expect.stringMatching(/cannot create a repository/) });
    expect(await mount({ failover: { resolveTarget: async () => ({ forge, adapter: { createRepo } as never }) } })({ op: 'restoreMirror', key, target: { kind: 'url', url: join(dir, 'x.git'), create: true } })).toMatchObject({ ok: false, message: expect.stringMatching(/git init --bare/) });
    expect(createRepo).toHaveBeenCalledTimes(1);
    // Real git subprocesses (an ls-remote that is refused, a mirror on disk): generous under a loaded machine.
  }, 30_000);

  it('rejects a malformed restore request at the boundary', async () => {
    expect(await mount()({ op: 'restoreMirror', key, target: { kind: 'carrier-pigeon' } })).toMatchObject({ ok: false });
  });
});

describe('replayMetadata', () => {
  it('is unavailable without the failover port and without an account for the host', async () => {
    expect(await mount()({ op: 'replayMetadata', key, targetUrl: 'https://example.test/a/b.git' })).toMatchObject({ ok: false, message: expect.stringMatching(/not available/) });
    const call = mount({ failover: { resolveTarget: async () => null } });
    expect(await call({ op: 'replayMetadata', key, targetUrl: 'https://example.test/a/b.git' })).toMatchObject({ ok: false, message: expect.stringMatching(/No signed-in account/) });
  });

  it('hands the resolved target to the replay and returns its report with the losses (refs-only mirror: nothing to replay)', async () => {
    const call = mount({ failover: { resolveTarget: async () => ({ forge: {} as never, adapter: {} as never }) } });
    const res = await call({ op: 'replayMetadata', key, targetUrl: 'https://example.test/a/b.git' });
    expect(res).toMatchObject({ ok: true, value: { key, issues: { created: 0 }, problems: [expect.stringMatching(/refs only/)] } });
    expect(res.value.losses.length).toBeGreaterThan(3);
  });
});
