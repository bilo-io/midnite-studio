// Real git and git-lfs against local fixtures, no network and no container. Skipped (with the reason in the
// title) when the `git-lfs` binary is absent. Vitest/jsdom-free: it needs a real git object store.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TempRepo, execGit } from '@midnite/studio-git-engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { listRefs, restoreMirror } from '../mirror-git';
import { mirrorPaths } from '../mirror-layout';
import { readManifest } from '../mirror-manifest';
import type { MetadataSource } from '../mirror-metadata';
import { refreshMirror } from '../mirror-refresh';
import { failoverRestoreToUrl } from '../failover-restore';
import { forgejoLfsPushMirror, importMirrorToForgejo } from '../forgejo-import';
import { lfsAvailable, lfsListObjects, lfsMissingOids, lfsObjectPath, lfsPushAll, lfsUsesLfs, lfsVerifyObjects } from './lfs-git';
import { lfsUsage } from './lfs-usage';

const haveLfs = spawnSync('git', ['lfs', 'version']).status === 0;
const lfsIt = haveLfs ? it : it.skip;

const repo = { host: 'example.test', owner: 'me', repo: 'assets' };
const plain = { host: 'example.test', owner: 'me', repo: 'plain' };
let upstream: TempRepo;
let root: string;

/** A repo with a tracked `*.bin`: the pointer is in the history, the content is in `.git/lfs/objects`. */
async function lfsUpstream(): Promise<{ repo: TempRepo; oid: string }> {
  const r = await TempRepo.create();
  await r.git(['lfs', 'install', '--local']);
  await r.git(['lfs', 'track', '*.bin']);
  await r.writeFile('a.bin', 'x'.repeat(3000));
  await r.git(['add', '.gitattributes', 'a.bin']);
  await r.commit('add an LFS asset');
  const listed = await r.git(['lfs', 'ls-files', '--long']);
  return { repo: r, oid: listed.trim().split(' ')[0] ?? '' };
}

const sourceFor = async (r: TempRepo): Promise<MetadataSource> => {
  const sha = (await r.git(['rev-parse', 'HEAD'])).trim();
  const ref = (await r.git(['symbolic-ref', 'HEAD'])).trim();
  return { adapter: 'fake', account: 'me', defaultBranch: async () => ({ ref, sha }), records: async () => [], snapshot: async () => [] };
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'forge-host-lfs-'));
});
afterEach(async () => {
  await upstream?.cleanup();
  await rm(root, { recursive: true, force: true });
});

describe(`LFS mirrors${haveLfs ? '' : ' (skipped: git-lfs is not installed)'}`, { timeout: 30_000 }, () => {
  lfsIt('fetches LFS content into the bare mirror, records the OIDs in the manifest and verifies them', async () => {
    const made = await lfsUpstream();
    upstream = made.repo;
    const result = await refreshMirror({ root, repo, url: upstream.path, source: await sourceFor(upstream) });
    expect(result).toMatchObject({ status: 'ok' });
    const paths = mirrorPaths(root, repo);
    expect(await lfsUsesLfs(paths.bare)).toBe(true);
    expect(existsSync(lfsObjectPath(paths.bare, made.oid))).toBe(true);
    const manifest = await readManifest(paths.meta);
    expect(manifest?.lfsObjects).toEqual({ [made.oid]: 3000 });
    expect(await lfsVerifyObjects(paths.bare, manifest?.lfsObjects ?? {})).toEqual([]);
    // A second refresh keeps the OIDs and stays ok.
    expect(await refreshMirror({ root, repo, url: upstream.path, source: await sourceFor(upstream) })).toMatchObject({ status: 'ok', incremental: true });
    expect((await readManifest(paths.meta))?.lfsObjects).toEqual({ [made.oid]: 3000 });
  });

  lfsIt('a mirror without a metadata source still carries the LFS content', async () => {
    const made = await lfsUpstream();
    upstream = made.repo;
    expect(await refreshMirror({ root, repo, url: upstream.path })).toMatchObject({ status: 'ok' });
    expect(existsSync(lfsObjectPath(mirrorPaths(root, repo).bare, made.oid))).toBe(true);
  });

  lfsIt('degrades, naming the OID, when recorded LFS content has gone from the mirror', async () => {
    const made = await lfsUpstream();
    upstream = made.repo;
    await refreshMirror({ root, repo, url: upstream.path, source: await sourceFor(upstream) });
    const { bare, meta } = mirrorPaths(root, repo);
    const manifest = await readManifest(meta);
    expect(await lfsVerifyObjects(bare, { ...manifest?.lfsObjects, ['f'.repeat(64)]: 1 })).toEqual([`lfs ${'f'.repeat(64)}: missing`]);
    expect(await lfsVerifyObjects(bare, { [made.oid]: 1 })).toEqual([`lfs ${made.oid}: size mismatch`]);
  });

  lfsIt('leaves a repo without filter=lfs exactly as before: no LFS fetch, no lfs folder, no manifest key', async () => {
    upstream = await TempRepo.create();
    await upstream.commitFile('a.txt', 'one\n', 'first');
    const result = await refreshMirror({ root, repo: plain, url: upstream.path, source: await sourceFor(upstream) });
    expect(result).toMatchObject({ status: 'ok' });
    const paths = mirrorPaths(root, plain);
    expect(await lfsUsesLfs(paths.bare)).toBe(false);
    expect(existsSync(join(paths.bare, 'lfs'))).toBe(false);
    expect(await readFile(join(paths.meta, 'manifest.json'), 'utf8')).not.toContain('lfsObjects');
    expect(await lfsUsage({ root, repos: [plain] })).toBeUndefined();
  });

  lfsIt('restore pushes the refs and then the LFS objects, so the new remote has the content', async () => {
    const made = await lfsUpstream();
    upstream = made.repo;
    await refreshMirror({ root, repo, url: upstream.path });
    const { bare } = mirrorPaths(root, repo);
    const target = join(root, 'restored.git');
    await execGit(root, ['init', '--bare', '--', target], { write: true, throwOnError: true });
    const restored = await restoreMirror(bare, target);
    expect(restored).toEqual({ ok: true, lfs: { pushed: 1, missing: [] } });
    expect(await listRefs(target)).toEqual(await listRefs(bare));
    expect(existsSync(lfsObjectPath(target, made.oid))).toBe(true);
  });

  lfsIt('restore reports an object the mirror never fetched by OID, and still restored the refs', async () => {
    const made = await lfsUpstream();
    upstream = made.repo;
    await refreshMirror({ root, repo, url: upstream.path });
    const { bare } = mirrorPaths(root, repo);
    await rename(lfsObjectPath(bare, made.oid), join(root, 'saved.obj'));
    const target = join(root, 'restored.git');
    await execGit(root, ['init', '--bare', '--', target], { write: true, throwOnError: true });
    const restored = await restoreMirror(bare, target);
    expect(restored).toMatchObject({ ok: false, lfs: { pushed: 0, missing: [made.oid] } });
    expect(restored.ok === false && restored.message).toContain(made.oid.slice(0, 12));
    expect(await listRefs(target)).toEqual(await listRefs(bare));
    const listed = await lfsListObjects(bare);
    expect(listed.ok && lfsMissingOids(listed.objects)).toEqual([made.oid]);
  });

  lfsIt('the guided failover restore (heads and tags mode) also sends LFS content and reports a missing OID', async () => {
    const made = await lfsUpstream();
    upstream = made.repo;
    await refreshMirror({ root, repo, url: upstream.path });
    const { bare } = mirrorPaths(root, repo);
    const target = join(root, 'failover.git');
    await execGit(root, ['init', '--bare', '--', target], { write: true, throwOnError: true });
    expect(await failoverRestoreToUrl({ key: 'k', bare, url: target, mode: 'heads-tags' })).toMatchObject({ ok: true });
    expect(existsSync(lfsObjectPath(target, made.oid))).toBe(true);
    const empty = join(root, 'failover2.git');
    await execGit(root, ['init', '--bare', '--', empty], { write: true, throwOnError: true });
    await rename(lfsObjectPath(bare, made.oid), join(root, 'saved.obj'));
    const lost = await failoverRestoreToUrl({ key: 'k', bare, url: empty, mode: 'heads-tags' });
    expect(lost.ok === false && lost.message).toContain(made.oid.slice(0, 12));
  });

  lfsIt('a per-repo cap refuses the LFS push before anything is sent', async () => {
    const made = await lfsUpstream();
    upstream = made.repo;
    await refreshMirror({ root, repo, url: upstream.path });
    const { bare } = mirrorPaths(root, repo);
    const target = join(root, 'capped.git');
    await execGit(root, ['init', '--bare', '--', target], { write: true, throwOnError: true });
    const pushed = await lfsPushAll(bare, target, { maxRepoBytes: 100 });
    expect(pushed).toMatchObject({ ok: false });
    expect(pushed.ok === false && pushed.message).toContain('over the 100-byte cap');
    expect(existsSync(join(target, 'lfs'))).toBe(false);
  });

  lfsIt('reports LFS usage per repo from the manifest, flagging one over its cap', async () => {
    const made = await lfsUpstream();
    upstream = made.repo;
    await refreshMirror({ root, repo, url: upstream.path, source: await sourceFor(upstream) });
    expect(await lfsUsage({ root, repos: [repo] })).toEqual({
      repos: [{ key: 'example.test/me/assets', objects: 1, bytes: 3000, overCap: false }],
      totalBytes: 3000,
      maxFileBytes: null,
      maxRepoBytes: null,
    });
    expect((await lfsUsage({ root, repos: [repo], maxRepoBytes: 1000 }))?.repos[0]?.overCap).toBe(true);
  });

  it('the default import LFS push does nothing for a repo without filter=lfs', async () => {
    upstream = await TempRepo.create();
    await upstream.commitFile('a.txt', 'one\n', 'first');
    await refreshMirror({ root, repo: plain, url: upstream.path });
    expect(await forgejoLfsPushMirror(mirrorPaths(root, plain).bare, 'http://127.0.0.1:1/me/plain.git', 't', null)).toEqual({ ok: true, report: { pushed: 0, missing: [] } });
  });

  lfsIt('the forge import sends LFS content after the refs, and reports missing objects', async () => {
    const made = await lfsUpstream();
    upstream = made.repo;
    await refreshMirror({ root, repo, url: upstream.path });
    const { bare } = mirrorPaths(root, repo);
    const target = join(root, 'forge.git');
    await execGit(root, ['init', '--bare', '--', target], { write: true, throwOnError: true });
    const calls: string[] = [];
    const json = async () => ({});
    const text = async () => '';
    const fetch = async () => ({ status: 200, json, text });
    const done = await importMirrorToForgejo({
      repo: { ...repo, url: upstream.path },
      bare,
      forgeUrl: 'http://127.0.0.1:1/',
      token: 't',
      adminLogin: 'me',
      fetch,
      push: async (b) => {
        calls.push('refs');
        return (await restoreMirror(b, target)).ok ? { ok: true } : { ok: false, message: 'refs' };
      },
      lfsPush: async (b, _t, token, cap) => {
        calls.push(`lfs:${token}:${cap}`);
        const pushed = await lfsPushAll(b, target);
        return pushed.ok ? { ok: true, report: pushed.report ?? { pushed: 0, missing: [] } } : { ok: false, message: pushed.message };
      },
      lfsMaxRepoBytes: 5000,
      defaultBranch: null,
    });
    expect(done).toMatchObject({ ok: true });
    expect(calls).toEqual(['refs', 'lfs:t:5000']);
    expect(await lfsAvailable(bare)).toBe(true);
  });
});
