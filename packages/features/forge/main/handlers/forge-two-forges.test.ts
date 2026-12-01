// @vitest-environment node
import type { RuntimeIpc } from '@midnite/studio-runtime';
import type { Forge, ForgePull, Remote } from '@midnite/studio-shared';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { forgesFromRemotes } from '../repo-forge';
import { capturingIpc, type CapturedHandler } from './testing-ipc';

/*
  Phase 119 Theme F — one repository, two forges: `origin` on GitHub and `midnite` on the local Forgejo.
  The handlers run for real over fake adapters (the registry is the only seam mocked), so what is
  pinned is the merging: both forges' items, each tagged with where it lives; a forge that is down not
  blanking the other; `forgeHost` steering a follow-up to the right forge.
*/
const handlers = new Map<string, CapturedHandler>();
const resolveWorkdir = vi.fn();
const listRemotes = vi.fn();

const GITHUB: Forge = { host: 'github.com', owner: 'acme', repo: 'widgets', kind: 'github' };
const LOCAL: Forge = { host: '127.0.0.1:3000', owner: 'bilo', repo: 'widgets', kind: 'forgejo' };
const OK_CLI = { reason: 'ready' as const, binPath: null, hint: '' };

const adapters = {
  github: { listPulls: vi.fn(), listRuns: vi.fn(), listIssues: vi.fn(), pullDetail: vi.fn() },
  forgejo: { listPulls: vi.fn(), listRuns: vi.fn(), listIssues: vi.fn(), pullDetail: vi.fn() },
};
vi.mock('../registry', () => ({
  adapterFor: (forge: Forge) => (forge.kind === 'github' ? adapters.github : adapters.forgejo),
}));
vi.mock('../forge-accounts', () => ({ activeAccountFor: vi.fn(async () => null) }));

const remote = (name: string, forge: Forge): Remote => {
  const url = `https://${forge.host}/${forge.owner}/${forge.repo}.git`;
  return { name, fetchUrl: url, pushUrl: url, forge };
};
const REMOTES = [remote('origin', GITHUB), remote('midnite', LOCAL)];

const pull = (number: number, updatedAt: string) =>
  ({ number, title: `PR ${number}`, updatedAt, createdAt: updatedAt }) as unknown as ForgePull;

let registerForgeHandlers: (ipc: RuntimeIpc) => void;
beforeAll(async () => {
  ({ registerForgeHandlers } = await import('./forge-handlers'));
  const { configureRepoRemotes } = await import('../repo-forge');
  configureRepoRemotes(async (repoId) => {
    const cwd = (await resolveWorkdir(repoId)) as string | null;
    return cwd ? ((await listRemotes(cwd)) as Remote[]) : null;
  });
});

beforeEach(() => {
  handlers.clear();
  resolveWorkdir.mockReset().mockResolvedValue('/repo');
  listRemotes.mockReset().mockResolvedValue(REMOTES);
  for (const a of Object.values(adapters)) for (const fn of Object.values(a)) fn.mockReset();
  registerForgeHandlers(capturingIpc(handlers));
});

const invoke = (channel: string, payload: unknown) => handlers.get(channel)?.(null, payload);
type PullsOut = { pulls: ForgePull[]; error: string | null };

describe('forgesFromRemotes', () => {
  it('lists the primary first, once each', () => {
    expect(forgesFromRemotes([remote('midnite', LOCAL), remote('origin', GITHUB), remote('dup', GITHUB)])).toEqual([GITHUB, LOCAL]);
    expect(forgesFromRemotes([remote('origin', GITHUB)])).toEqual([GITHUB]);
    expect(forgesFromRemotes([{ name: 'x', fetchUrl: '/tmp/x', pushUrl: '/tmp/x', forge: null }])).toEqual([]);
  });
});

describe('forgePulls across two forges', () => {
  it('merges both lists newest-first, each pull labelled by forge', async () => {
    adapters.github.listPulls.mockResolvedValue({ cli: OK_CLI, pulls: [pull(1, '2026-12-01T10:00:00Z'), pull(2, '2026-11-01T10:00:00Z')], error: null });
    adapters.forgejo.listPulls.mockResolvedValue({ cli: OK_CLI, pulls: [pull(1, '2026-11-20T10:00:00Z')], error: null });

    const result = (await invoke('mstudio:forge:pulls', { repoId: 'r' })) as PullsOut;

    expect(result.error).toBeNull();
    expect(result.pulls.map((p) => [p.number, p.forge])).toEqual([
      [1, { kind: 'github', host: 'github.com' }],
      [1, { kind: 'forgejo', host: '127.0.0.1:3000' }],
      [2, { kind: 'github', host: 'github.com' }],
    ]);
  });

  it('lets each forge keep its share when the limit cuts the merged list', async () => {
    adapters.github.listPulls.mockResolvedValue({ cli: OK_CLI, pulls: [pull(1, 'a'), pull(2, 'a'), pull(3, 'a')], error: null });
    adapters.forgejo.listPulls.mockResolvedValue({ cli: OK_CLI, pulls: [pull(10, 'a')], error: null });

    const result = (await invoke('mstudio:forge:pulls', { repoId: 'r', limit: 2 })) as PullsOut;

    expect(result.pulls.map((p) => [p.number, p.forge?.kind])).toEqual([
      [1, 'github'],
      [10, 'forgejo'],
    ]);
  });

  it('keeps the other forge on screen when one is down, and errors only when all are', async () => {
    adapters.github.listPulls.mockResolvedValue({ cli: OK_CLI, pulls: [pull(7, '2026-12-01T10:00:00Z')], error: null });
    adapters.forgejo.listPulls.mockResolvedValue({ cli: OK_CLI, pulls: [], error: 'connection refused' });
    const partial = (await invoke('mstudio:forge:pulls', { repoId: 'r' })) as PullsOut;
    expect(partial.error).toBeNull();
    expect(partial.pulls.map((p) => p.number)).toEqual([7]);

    adapters.github.listPulls.mockResolvedValue({ cli: OK_CLI, pulls: [], error: 'rate limited' });
    const all = (await invoke('mstudio:forge:pulls', { repoId: 'r' })) as PullsOut;
    expect(all.error).toBe('rate limited');
  });

  it('narrows to one forge on `forgeHost`, and leaves a single-forge repo untagged', async () => {
    adapters.forgejo.listPulls.mockResolvedValue({ cli: OK_CLI, pulls: [pull(3, '2026-12-01T10:00:00Z')], error: null });
    const one = (await invoke('mstudio:forge:pulls', { repoId: 'r', forgeHost: '127.0.0.1:3000' })) as PullsOut;
    expect(adapters.github.listPulls).not.toHaveBeenCalled();
    expect(one.pulls.map((p) => p.number)).toEqual([3]);

    listRemotes.mockResolvedValue([remote('origin', GITHUB)]);
    adapters.github.listPulls.mockResolvedValue({ cli: OK_CLI, pulls: [pull(9, '2026-12-01T10:00:00Z')], error: null });
    const single = (await invoke('mstudio:forge:pulls', { repoId: 'r' })) as PullsOut;
    expect(single.pulls[0]?.forge).toBeUndefined();
  });
});

describe('forgePullDetail', () => {
  it('goes to the forge named by forgeHost, never a guess', async () => {
    adapters.forgejo.pullDetail.mockResolvedValue({ cli: OK_CLI, detail: null, error: null });
    await invoke('mstudio:forge:pull-detail', { repoId: 'r', number: 1, forgeHost: '127.0.0.1:3000' });
    expect(adapters.forgejo.pullDetail).toHaveBeenCalledTimes(1);
    expect(adapters.github.pullDetail).not.toHaveBeenCalled();

    await invoke('mstudio:forge:pull-detail', { repoId: 'r', number: 1, forgeHost: 'gitlab.example.com' });
    expect(adapters.github.pullDetail).not.toHaveBeenCalled();
    expect(adapters.forgejo.pullDetail).toHaveBeenCalledTimes(1);
  });
});
