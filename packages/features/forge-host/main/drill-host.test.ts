import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TempRepo } from '@midnite/studio-git-engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDrillHost, DRILL_POLL_MS } from './drill-host';
import { saveMirrorConfig, MirrorConfigSchema } from './mirror-config';
import { refreshMirror } from './mirror-refresh';

let dir: string;
let upstream: TempRepo;
const repo = (url: string) => ({ host: 'example.test', owner: 'me', repo: 'thing', url });

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-host-drillhost-'));
  upstream = await TempRepo.create();
  await upstream.commitFile('a.txt', 'one\n', 'first');
});
afterEach(async () => {
  await upstream.cleanup();
  await rm(dir, { recursive: true, force: true });
});

async function seed(mirrored: boolean): Promise<{ configFile: string; settingsFile: string }> {
  const configFile = join(dir, 'mirrors.json');
  const root = join(dir, 'mirrors');
  await saveMirrorConfig(configFile, MirrorConfigSchema.parse({ root, picked: true, repos: [repo(upstream.path)] }));
  if (mirrored) await refreshMirror({ root, repo: repo(upstream.path), url: upstream.path });
  return { configFile, settingsFile: join(dir, 'settings.json') };
}

describe('createDrillHost', () => {
  it('runs the drill over mirrors on disk, records it and reports it', async () => {
    const files = await seed(true);
    const host = createDrillHost({ ...files, now: () => Date.parse('2026-12-01T00:00:00Z') });
    expect(await host.status()).toMatchObject({ cadence: 'monthly', lastRunAt: null, nextDueAt: null, results: [] });
    const results = await host.run();
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ key: 'example.test/me/thing', ok: true });
    expect(await host.status()).toMatchObject({ lastRunAt: '2026-12-01T00:00:00.000Z', nextDueAt: '2026-12-31T00:00:00.000Z', running: false });
    expect(JSON.parse(await readFile(join(dir, 'drill.json'), 'utf8')).results).toHaveLength(1);
  });

  it('records nothing when no mirror is on disk yet', async () => {
    const host = createDrillHost({ ...(await seed(false)) });
    expect(await host.run()).toEqual([]);
    expect((await host.status()).lastRunAt).toBeNull();
  });

  it('a failed mirror fails its row, not the host', async () => {
    const files = await seed(true);
    const host = createDrillHost({ ...files, drillOne: async ({ repo: r }) => ({ key: `${r.host}/${r.owner}/${r.repo}`, ok: false, at: 'x', problems: ['boom'] }) });
    expect((await host.run())[0]).toMatchObject({ ok: false, problems: ['boom'] });
  });

  it('start drills when due, honours the cadence setting and re-arms; off never drills', async () => {
    const files = await seed(true);
    const drillOne = vi.fn(async ({ repo: r }: { repo: { host: string; owner: string; repo: string } }) => ({ key: `${r.host}/${r.owner}/${r.repo}`, ok: true, at: 'x', problems: [] as string[] }));
    let fire: (() => void) | null = null;
    let clock = Date.parse('2026-12-01T00:00:00Z');
    const host = createDrillHost({ ...files, drillOne, now: () => clock, setTimer: (fn, ms) => ((fire = fn), expect(ms).toBe(DRILL_POLL_MS), 1), clearTimer: () => (fire = null) });
    host.start();
    await vi.waitFor(() => expect(drillOne).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(fire).not.toBeNull());
    // Not due a week later on monthly…
    clock += 8 * 86_400_000;
    fire!();
    await new Promise((r) => setTimeout(r, 50));
    expect(drillOne).toHaveBeenCalledTimes(1);
    // …due on weekly.
    await writeFile(files.settingsFile, JSON.stringify({ startMode: 'manual', drill: 'weekly' }));
    await vi.waitFor(() => expect(fire).not.toBeNull());
    fire!();
    await vi.waitFor(() => expect(drillOne).toHaveBeenCalledTimes(2));
    // Off: never.
    await writeFile(files.settingsFile, JSON.stringify({ startMode: 'manual', drill: 'off' }));
    clock += 365 * 86_400_000;
    await vi.waitFor(() => expect(fire).not.toBeNull());
    fire!();
    await new Promise((r) => setTimeout(r, 50));
    expect(drillOne).toHaveBeenCalledTimes(2);
    expect((await host.status()).nextDueAt).toBeNull();
    host.stop();
    expect(fire).toBeNull();
  });
});
