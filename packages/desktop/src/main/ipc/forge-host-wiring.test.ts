import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ shell: { trashItem: vi.fn() } }));
vi.mock('../repo-registry', () => ({ listRepos: vi.fn(async () => []) }));
vi.mock('./handle', () => ({ handle: vi.fn(), handleBare: vi.fn(), handleSend: vi.fn() }));

import type { ForgeAccount, Remote } from '@midnite/studio-shared';

import { cachedCandidates, MIRROR_CANDIDATES_TTL_MS, studioMirrorCandidates, type MirrorCandidatePorts } from './forge-host-wiring';

const remote = (name: string, owner: string, repo: string, kind = 'github'): Remote =>
  ({ name, fetchUrl: `https://github.com/${owner}/${repo}.git`, pushUrl: '', forge: { host: 'github.com', owner, repo, kind } }) as Remote;

const account = (host: string) => ({ id: `github:${host}:me`, kind: 'github', host, login: 'me' }) as unknown as ForgeAccount;

describe('studioMirrorCandidates', () => {
  it('offers open repos by their forge remote and each account’s reachable repos, skipping failures', async () => {
    const ports: MirrorCandidatePorts = {
      repos: async () => [{ path: '/a' }, { path: '/b' }, { path: '/c' }],
      remotes: async (path) => {
        if (path === '/a') return [remote('origin', 'bilo-io', 'studio')];
        if (path === '/b') return []; // a local-only repo: nothing to mirror
        throw new Error('unreadable config');
      },
      accounts: async () => [account('github.com'), account('gitlab.com')],
      reachable: async (a) =>
        a.host === 'github.com'
          ? { ok: true, repos: [{ owner: 'bilo-io', name: 'notes', url: 'https://github.com/bilo-io/notes.git', private: true }] as never }
          : { ok: false, reason: 'error' },
    };
    const c = await studioMirrorCandidates(ports);
    expect(c.open).toEqual([{ host: 'github.com', owner: 'bilo-io', repo: 'studio', url: 'https://github.com/bilo-io/studio.git' }]);
    expect(c.reachable).toEqual([{ host: 'github.com', repos: [expect.objectContaining({ name: 'notes' })] }]);
  });

  it('survives a failed repo list or account list as empty', async () => {
    const boom = async () => {
      throw new Error('x');
    };
    const c = await studioMirrorCandidates({ repos: boom, remotes: boom, accounts: boom, reachable: boom });
    expect(c).toEqual({ open: [], reachable: [] });
  });
});

describe('cachedCandidates', () => {
  it('reuses one listing within the TTL, and retries after a failure', async () => {
    let t = 0;
    const load = vi.fn(async () => ({ open: [], reachable: [] }));
    const get = cachedCandidates(load, () => t);
    await get();
    await get();
    expect(load).toHaveBeenCalledTimes(1);
    t = MIRROR_CANDIDATES_TTL_MS + 1;
    await get();
    expect(load).toHaveBeenCalledTimes(2);

    const failing = vi.fn().mockRejectedValueOnce(new Error('rate limited')).mockResolvedValue({ open: [], reachable: [] });
    const get2 = cachedCandidates(failing, () => 0);
    await expect(get2()).rejects.toThrow('rate limited');
    await get2();
    expect(failing).toHaveBeenCalledTimes(2);
  });
});
