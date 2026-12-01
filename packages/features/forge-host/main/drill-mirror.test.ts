import { existsSync } from 'node:fs';
import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TempRepo } from '@midnite/studio-git-engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { drillMirror } from './drill-mirror';
import { mirrorPaths } from './mirror-layout';
import type { MetadataSource } from './mirror-metadata';
import { refreshMirror } from './mirror-refresh';

// Real local git in temp dirs, as the mirror's own integration test does: no network, no container.
let upstream: TempRepo;
let root: string;
let scratch: string;
const repo = { host: 'example.test', owner: 'me', repo: 'thing' };

beforeEach(async () => {
  upstream = await TempRepo.create();
  await upstream.commitFile('a.txt', 'one\n', 'first');
  root = await mkdtemp(join(tmpdir(), 'forge-host-drill-'));
  scratch = await mkdtemp(join(tmpdir(), 'forge-host-drill-tmp-'));
});
afterEach(async () => {
  await upstream.cleanup();
  await rm(root, { recursive: true, force: true });
  await rm(scratch, { recursive: true, force: true });
});

const source = async (): Promise<MetadataSource> => {
  const sha = (await upstream.git(['rev-parse', 'HEAD'])).trim();
  const branch = (await upstream.git(['symbolic-ref', 'HEAD'])).trim();
  return { adapter: 'fake', account: 'me', defaultBranch: async () => ({ ref: branch, sha }), records: async (k) => (k === 'issues' ? [{ id: 1, title: 'hi' }] : []), snapshot: async () => [] };
};

async function corruptAnObject(bare: string): Promise<void> {
  const objects = join(bare, 'objects');
  const dirs = (await readdir(objects)).filter((d) => /^[0-9a-f]{2}$/.test(d));
  const victim = join(objects, dirs[0]!, (await readdir(join(objects, dirs[0]!)))[0]!);
  await chmod(victim, 0o644);
  await writeFile(victim, 'garbage');
}

describe('drillMirror', () => {
  it('passes a healthy mirror with metadata and leaves no temp clone behind', async () => {
    await refreshMirror({ root, repo, url: upstream.path, source: await source() });
    const result = await drillMirror({ root, repo, tmp: scratch });
    expect(result).toMatchObject({ key: 'example.test/me/thing', ok: true, problems: [] });
    expect(result.refsOnly).toBeUndefined();
    expect(await readdir(scratch)).toEqual([]);
  });

  it('passes a refs-only mirror, saying it had no manifest', async () => {
    await refreshMirror({ root, repo, url: upstream.path });
    expect(await drillMirror({ root, repo, tmp: scratch })).toMatchObject({ ok: true, refsOnly: true });
  });

  it('fails a mirror with a corrupted object', async () => {
    await refreshMirror({ root, repo, url: upstream.path, source: await source() });
    await corruptAnObject(mirrorPaths(root, repo).bare);
    const result = await drillMirror({ root, repo, tmp: scratch });
    expect(result.ok).toBe(false);
    expect(result.problems.join(' ')).toMatch(/clone failed|fsck|missing/);
    expect(await readdir(scratch)).toEqual([]);
  });

  it('fails a mirror whose metadata no longer matches its manifest', async () => {
    await refreshMirror({ root, repo, url: upstream.path, source: await source() });
    const file = join(mirrorPaths(root, repo).meta, 'issues.ndjson');
    await chmod(file, 0o644);
    await writeFile(file, `${await readFile(file, 'utf8')}{"id":2}\n`);
    expect(await drillMirror({ root, repo, tmp: scratch })).toMatchObject({ ok: false, problems: ['manifest: issues.ndjson: checksum mismatch'] });
  });

  it('fails a mirror whose manifest is gone', async () => {
    await refreshMirror({ root, repo, url: upstream.path, source: await source() });
    await rm(join(mirrorPaths(root, repo).meta, 'manifest.json'));
    expect(await drillMirror({ root, repo, tmp: scratch })).toMatchObject({ ok: false, problems: ['manifest missing or unreadable'] });
  });

  it('fails, with a reason, a mirror that is not on disk or an unsafe key', async () => {
    expect(await drillMirror({ root, repo, tmp: scratch })).toMatchObject({ ok: false, problems: [expect.stringMatching(/No mirror on disk/)] });
    const bad = await drillMirror({ root, repo: { ...repo, owner: '..' }, tmp: scratch });
    expect(bad.ok).toBe(false);
    expect(existsSync(join(root, 'example.test'))).toBe(false);
  });
});
