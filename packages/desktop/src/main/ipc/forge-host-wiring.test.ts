import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ shell: { trashItem: vi.fn() } }));
vi.mock('../repo-registry', () => ({ listRepos: vi.fn(async () => []) }));
vi.mock('./handle', () => ({ handle: vi.fn(), handleBare: vi.fn(), handleSend: vi.fn() }));
vi.mock('./forge-lifecycle-wiring', () => ({ mountStudioForgejoHost: () => null }));

import type { ForgeAccount, Remote } from '@midnite/studio-shared';

import type { ForgejoHost } from '@midnite/studio-feature-forge-host/main';

import { cachedCandidates, lazyStudioForgePorts, MIRROR_CANDIDATES_TTL_MS, studioMirrorCandidates, type MirrorCandidatePorts } from './forge-host-wiring';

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

describe('lazyStudioForgePorts', () => {
  it('reads not-set-up and refuses ops until the forge is composed, then delegates', async () => {
    let host: ForgejoHost | null = null;
    const { forge, runners } = lazyStudioForgePorts(() => host);
    expect(await forge.rows()).toEqual({ runtime: { state: 'not-set-up', theme: 'B' }, forge: { state: 'not-set-up', theme: 'B' } });
    expect(await runners.row()).toEqual({ state: 'not-set-up', theme: 'D' });
    expect(await forge.start()).toMatchObject({ ok: false });
    expect(await forge.settings()).toEqual({ startMode: 'manual' });
    await expect(forge.saveSettings({ startMode: 'always' })).rejects.toThrow(/not ready/);

    const start = vi.fn(async () => ({ ok: true as const }));
    host = { port: { start, settings: async () => ({ startMode: 'while-open' }) }, runners: { remove: async () => ({ ok: true }) } } as unknown as ForgejoHost;
    expect(await forge.start()).toEqual({ ok: true });
    expect(start).toHaveBeenCalledTimes(1);
    expect(await forge.settings()).toEqual({ startMode: 'while-open' });
    expect(await runners.remove(3)).toEqual({ ok: true });
  });

  // Studio's ports used to list Themes B–D and L only, so exposure, accounts, the remote runner and runs answered
  // "no forge" in Studio while Midnite Git (which hands over the host's ports as they are) served them.
  it('passes Theme K exposure, accounts and remote-runner ops, and Theme E runs, through to the composed forge', async () => {
    let host: ForgejoHost | null = null;
    const { forge, runners } = lazyStudioForgePorts(() => host);
    expect(await forge.exposure?.()).toBeUndefined();
    expect(await forge.createUser?.('ana', 'ana@example.com')).toMatchObject({ ok: false, message: /not ready/ });
    expect(await forge.remoteRunnerSetup?.('me', 'repo')).toMatchObject({ ok: false, message: /not ready/ });
    expect(await runners.runs?.('me', 'repo')).toMatchObject({ ok: false, message: /not ready/ });
    expect(await runners.downloadArtifacts?.('me', 'repo', 1)).toMatchObject({ ok: false, message: /not ready/ });

    const exposure = { mode: 'lan' };
    const createUser = vi.fn(async () => ({ ok: true as const, value: { username: 'ana' } }));
    const remoteRunnerSetup = vi.fn(async () => ({ ok: true as const, value: { steps: [] } }));
    const runs = vi.fn(async () => ({ ok: true as const, value: [] }));
    const downloadArtifacts = vi.fn(async () => ({ ok: true as const, value: { dir: '/q', manifest: { files: [] }, skippedExpired: 0 } }));
    host = { port: { exposure: async () => exposure, createUser, remoteRunnerSetup }, runners: { runs, downloadArtifacts } } as unknown as ForgejoHost;

    expect(await forge.exposure?.()).toBe(exposure);
    expect(await forge.createUser?.('ana', 'ana@example.com')).toMatchObject({ ok: true });
    expect(createUser).toHaveBeenCalledWith('ana', 'ana@example.com');
    expect(await forge.remoteRunnerSetup?.('me', 'repo')).toMatchObject({ ok: true });
    expect(remoteRunnerSetup).toHaveBeenCalledWith('me', 'repo');
    expect(await runners.runs?.('me', 'repo')).toMatchObject({ ok: true });
    expect(await runners.downloadArtifacts?.('me', 'repo', 7)).toMatchObject({ ok: true });
    expect(downloadArtifacts).toHaveBeenCalledWith('me', 'repo', 7);
  });
});
