import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TempRepo, execGit } from '@midnite/studio-git-engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { failoverIsLocalTarget, failoverRestoreToUrl } from './failover-restore';
import { listRefs } from './mirror-git';
import { mirrorPaths } from './mirror-layout';
import { refreshMirror } from './mirror-refresh';

// Local bare repos stand in for the new remote; no network.
let upstream: TempRepo;
let root: string;
let bare: string;
const repo = { host: 'example.test', owner: 'me', repo: 'thing' };

beforeEach(async () => {
  upstream = await TempRepo.create();
  await upstream.commitFile('a.txt', 'one\n', 'first');
  await upstream.git(['branch', 'topic']);
  await upstream.git(['tag', 'v1']);
  root = await mkdtemp(join(tmpdir(), 'forge-host-failover-'));
  await refreshMirror({ root, repo, url: upstream.path });
  bare = mirrorPaths(root, repo).bare;
  // A hidden ref like the ones GitHub keeps: it must reach an exact mirror and stay out of a heads+tags push.
  const sha = (await execGit(bare, ['rev-parse', 'HEAD'])).stdout.trim();
  await execGit(bare, ['update-ref', 'refs/pull/1/head', sha]);
});
afterEach(async () => {
  await upstream.cleanup();
  await rm(root, { recursive: true, force: true });
});

const emptyRemote = async (name: string): Promise<string> => {
  const path = join(root, name);
  await execGit(root, ['init', '--bare', '--quiet', path]);
  return path;
};

describe('failoverRestoreToUrl', () => {
  it('restores every ref, hidden ones included, to an empty local target with --mirror', async () => {
    const target = await emptyRemote('t1.git');
    const result = await failoverRestoreToUrl({ key: 'k', bare, url: target });
    expect(result).toMatchObject({ ok: true, value: { mode: 'mirror', target } });
    expect(Object.keys(await listRefs(target)).sort()).toEqual(Object.keys(await listRefs(bare)).sort());
  });

  it('pushes only heads and tags when told to (what a forge that reserves refs/pull/* accepts)', async () => {
    const target = await emptyRemote('t2.git');
    const result = await failoverRestoreToUrl({ key: 'k', bare, url: target, mode: 'heads-tags' });
    expect(result).toMatchObject({ ok: true, value: { mode: 'heads-tags' } });
    const refs = Object.keys(await listRefs(target));
    expect(refs).toContain('refs/heads/topic');
    expect(refs).toContain('refs/tags/v1');
    expect(refs).not.toContain('refs/pull/1/head');
    expect(result.ok && result.value.refs).toBe(refs.length);
  });

  it('refuses a target that already has refs, and changes nothing there', async () => {
    const target = await emptyRemote('t3.git');
    await failoverRestoreToUrl({ key: 'k', bare, url: target });
    const before = await listRefs(target);
    const again = await failoverRestoreToUrl({ key: 'k', bare, url: target });
    expect(again).toMatchObject({ ok: false, message: expect.stringMatching(/not empty/) });
    expect(await listRefs(target)).toEqual(before);
  });

  it('explains an unreachable target and refuses an unsafe one', async () => {
    expect(await failoverRestoreToUrl({ key: 'k', bare, url: join(root, 'nope.git') })).toMatchObject({ ok: false, message: expect.stringMatching(/Could not read/) });
    expect(await failoverRestoreToUrl({ key: 'k', bare, url: '--upload-pack=x' })).toMatchObject({ ok: false });
    expect(await failoverRestoreToUrl({ key: 'k', bare, url: 'ext::sh -c x' })).toMatchObject({ ok: false });
  });

  it('treats paths and file URLs as local, and hosts as not', () => {
    expect(failoverIsLocalTarget('/Volumes/usb/x.git')).toBe(true);
    expect(failoverIsLocalTarget('file:///tmp/x.git')).toBe(true);
    expect(failoverIsLocalTarget('https://github.com/a/b.git')).toBe(false);
    expect(failoverIsLocalTarget('git@github.com:a/b.git')).toBe(false);
  });
});
