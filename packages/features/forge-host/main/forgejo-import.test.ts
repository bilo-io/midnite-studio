import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TempRepo, execGit } from '@midnite/studio-git-engine';

import {
  forgejoPushArgs,
  forgejoPushEnv,
  forgejoPushMirror,
  importMirrorToForgejo,
  importMirrorsToForgejo,
  type ForgejoApiFetch,
  type ForgejoPush,
} from './forgejo-import';
import { saveMirrorConfig } from './mirror-config';
import { listRefs } from './mirror-git';

const TOKEN = 'f'.repeat(40);
const repo = { host: 'github.com', owner: 'bilo-io', repo: 'thing', url: 'https://github.com/bilo-io/thing.git' };

type Call = { method: string; path: string; body?: unknown; auth?: string };

/** A Forgejo API over a map of existing paths; every call is recorded. */
function fakeForge(existing: Set<string> = new Set(), status: Partial<Record<string, number>> = {}) {
  const calls: Call[] = [];
  const fetch: ForgejoApiFetch = async (url, init) => {
    const path = url.replace('http://127.0.0.1:3939/api/v1', '');
    calls.push({ method: init.method, path, body: init.body ? JSON.parse(init.body) : undefined, auth: init.headers.Authorization });
    const forced = status[`${init.method} ${path}`];
    let code = forced ?? 200;
    if (forced === undefined) {
      if (init.method === 'GET') code = existing.has(path) ? 200 : 404;
      if (init.method === 'POST') {
        code = 201;
        const body = JSON.parse(init.body!) as { username?: string; name?: string };
        const org = /^\/orgs\/([^/]+)\/repos$/.exec(path)?.[1];
        if (path === '/orgs') existing.add(`/orgs/${body.username}`);
        else existing.add(`/repos/${org ?? 'Midnite'}/${body.name}`);
      }
    }
    return { status: code, json: async () => ({}), text: async () => (code >= 400 ? 'nope' : '') };
  };
  return { fetch, calls, existing };
}

const pushes: { bare: string; target: string; token: string }[] = [];
const fakePush: ForgejoPush = async (bare, target, token) => {
  pushes.push({ bare, target, token });
  return { ok: true };
};

const base = { forgeUrl: 'http://127.0.0.1:3939/', token: TOKEN, adminLogin: 'midnite', push: fakePush, defaultBranch: 'main', bare: '/m/thing.git' };

beforeEach(() => {
  pushes.length = 0;
});

describe('importMirrorToForgejo', () => {
  it('creates the org and a private repo, pushes, and sets the default branch', async () => {
    const forge = fakeForge();
    const result = await importMirrorToForgejo({ ...base, repo, fetch: forge.fetch });
    expect(result).toEqual({ key: 'github.com/bilo-io/thing', ok: true, detail: 'http://127.0.0.1:3939/bilo-io/thing.git' });
    expect(forge.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'GET /orgs/bilo-io',
      'POST /orgs',
      'GET /repos/bilo-io/thing',
      'POST /orgs/bilo-io/repos',
      'PATCH /repos/bilo-io/thing',
    ]);
    expect(forge.calls[3]?.body).toMatchObject({ name: 'thing', private: true, auto_init: false });
    expect(forge.calls[4]?.body).toEqual({ default_branch: 'main' });
    expect(forge.calls.every((c) => c.auth === `token ${TOKEN}`)).toBe(true);
    expect(pushes).toEqual([{ bare: '/m/thing.git', target: 'http://127.0.0.1:3939/bilo-io/thing.git', token: TOKEN }]);
  });

  it('is idempotent: a second run creates nothing and pushes again', async () => {
    const forge = fakeForge();
    await importMirrorToForgejo({ ...base, repo, fetch: forge.fetch });
    forge.calls.length = 0;
    expect((await importMirrorToForgejo({ ...base, repo, fetch: forge.fetch })).ok).toBe(true);
    expect(forge.calls.filter((c) => c.method === 'POST')).toEqual([]);
    expect(pushes).toHaveLength(2);
  });

  it('a mirror owned by the admin login goes under the user, with no org', async () => {
    const forge = fakeForge();
    await importMirrorToForgejo({ ...base, repo: { ...repo, owner: 'Midnite' }, fetch: forge.fetch });
    expect(forge.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /repos/Midnite/thing', 'POST /user/repos', 'PATCH /repos/Midnite/thing']);
  });

  it('tolerates a repo or org a concurrent import created first', async () => {
    const forge = fakeForge(new Set(), { 'POST /orgs': 422, 'POST /orgs/bilo-io/repos': 409 });
    expect((await importMirrorToForgejo({ ...base, repo, fetch: forge.fetch })).ok).toBe(true);
  });

  it('reports a refused API call with its status and pushes nothing', async () => {
    const forge = fakeForge(new Set(['/orgs/bilo-io']), { 'POST /orgs/bilo-io/repos': 403 });
    const result = await importMirrorToForgejo({ ...base, repo, fetch: forge.fetch });
    expect(result.ok).toBe(false);
    expect(result.detail).toMatch(/Creating bilo-io\/thing failed \(HTTP 403\): nope/);
    expect(pushes).toEqual([]);
  });

  it('reports a failed push and a thrown fetch without throwing', async () => {
    const forge = fakeForge();
    const failing: ForgejoPush = async () => ({ ok: false, message: 'rejected' });
    expect((await importMirrorToForgejo({ ...base, repo, fetch: forge.fetch, push: failing })).detail).toContain('rejected');
    const throwing: ForgejoApiFetch = async () => {
      throw new Error('ECONNREFUSED');
    };
    expect(await importMirrorToForgejo({ ...base, repo, fetch: throwing })).toEqual({ key: 'github.com/bilo-io/thing', ok: false, detail: 'ECONNREFUSED' });
  });

  it('refuses a name Forgejo would not accept before any request', async () => {
    const forge = fakeForge();
    expect((await importMirrorToForgejo({ ...base, repo: { ...repo, repo: 'a b' }, fetch: forge.fetch })).ok).toBe(false);
    expect(forge.calls).toEqual([]);
  });
});

describe('the push', () => {
  it('pushes branches and tags with prune, never --mirror, token only in env', () => {
    const args = forgejoPushArgs('http://127.0.0.1:3939/a/b.git');
    expect(args).toEqual(['push', '--prune', '--porcelain', '--', 'http://127.0.0.1:3939/a/b.git', '+refs/heads/*:refs/heads/*', '+refs/tags/*:refs/tags/*']);
    expect(args.join(' ')).not.toContain(TOKEN);
    expect(forgejoPushEnv(TOKEN)).toMatchObject({ GIT_CONFIG_KEY_0: 'http.extraHeader', GIT_CONFIG_VALUE_0: `Authorization: token ${TOKEN}` });
  });

  describe('against real repos', () => {
    let upstream: TempRepo;
    let dir: string;
    beforeEach(async () => {
      upstream = await TempRepo.create();
      await upstream.commitFile('a.txt', 'one\n', 'first');
      await upstream.git(['branch', 'topic']);
      await upstream.git(['tag', 'v1']);
      dir = await mkdtemp(join(tmpdir(), 'forgejo-import-'));
    });
    afterEach(async () => {
      await upstream.cleanup();
      await rm(dir, { recursive: true, force: true });
    });

    it('carries heads and tags, leaves refs/pull behind, and prunes on a second run', async () => {
      const bare = join(dir, 'thing.git');
      const target = join(dir, 'forge.git');
      await execGit(dir, ['clone', '--mirror', '--', upstream.path, bare]);
      const head = (await upstream.git(['rev-parse', 'HEAD'])).trim();
      await execGit(bare, ['update-ref', 'refs/pull/1/head', head]);
      await execGit(dir, ['init', '--bare', target]);

      expect(await forgejoPushMirror(bare, target, TOKEN)).toEqual({ ok: true });
      const refs = Object.keys(await listRefs(target)).sort();
      expect(refs.some((r) => r.startsWith('refs/pull/'))).toBe(false);
      expect(refs).toContain('refs/heads/topic');
      expect(refs).toContain('refs/tags/v1');

      await execGit(bare, ['update-ref', '-d', 'refs/heads/topic']);
      expect(await forgejoPushMirror(bare, target, TOKEN)).toEqual({ ok: true });
      expect(Object.keys(await listRefs(target))).not.toContain('refs/heads/topic');
    });
  });
});

describe('importMirrorsToForgejo', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'forgejo-import-all-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const other = { ...repo, repo: 'other', url: 'https://github.com/bilo-io/other.git' };

  it('imports the selected mirrors on disk and reports the rest', async () => {
    const configFile = join(dir, 'mirrors.json');
    await saveMirrorConfig(configFile, { version: 1, interval: 'daily', picked: true, root: join(dir, 'm'), repos: [repo, other], state: {} } as never);
    const forge = fakeForge();
    const results = await importMirrorsToForgejo({
      configFile,
      forge: async () => ({ forgeUrl: 'http://127.0.0.1:3939/', token: TOKEN }),
      adminLogin: 'midnite',
      fetch: forge.fetch,
      push: fakePush,
      isPresent: async (bare) => bare.endsWith('thing.git'),
    });
    expect(results.map((r) => [r.key, r.ok])).toEqual([
      ['github.com/bilo-io/thing', true],
      ['github.com/bilo-io/other', false],
    ]);
    expect(results[1]?.detail).toMatch(/Not mirrored yet/);
    expect(pushes[0]?.bare).toBe(join(dir, 'm', 'github.com', 'bilo-io', 'thing.git'));
  });

  it('honours a key filter, and refuses when the forge is not running', async () => {
    const configFile = join(dir, 'mirrors.json');
    await saveMirrorConfig(configFile, { version: 1, interval: 'daily', picked: true, root: join(dir, 'm'), repos: [repo, other], state: {} } as never);
    const opts = { configFile, adminLogin: 'midnite', fetch: fakeForge().fetch, push: fakePush, isPresent: async () => true };
    const results = await importMirrorsToForgejo({ ...opts, keys: ['github.com/bilo-io/other'], forge: async () => ({ forgeUrl: 'http://127.0.0.1:3939/', token: TOKEN }) });
    expect(results.map((r) => r.key)).toEqual(['github.com/bilo-io/other']);
    await expect(importMirrorsToForgejo({ ...opts, forge: async () => null })).rejects.toThrow(/not running/);
  });
});
