import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TempRepo, execGit } from '@midnite/studio-git-engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createForgeMetadataSource, type ForgeReadAdapter } from './forge-metadata-source';
import { listRefs, restoreMirror } from './mirror-git';
import { mirrorPaths } from './mirror-layout';
import { readManifest } from './mirror-manifest';
import { refreshMirror } from './mirror-refresh';

/**
 * Theme A's acceptance against local fixtures, end to end through the real composer
 * (`createForgeMetadataSource`) rather than a hand-written source: one run mirrors every ref and the
 * issues, a second run is incremental (only what changed since the manifest's `fetchedAt` is re-read),
 * and `restoreMirror` reproduces every ref exactly, including into a target that already holds stale refs.
 */

const cli = { reason: 'ready' as const, binPath: null, hint: '' };
const repo = { host: 'example.test', owner: 'me', repo: 'thing' };
const forge = { host: 'example.test', owner: 'me', repo: 'thing', kind: 'github' as const };

let upstream: TempRepo;
let root: string;
let issueTimes: Record<number, string>;

const issue = (number: number) => ({
  id: `I${number}`,
  number,
  title: `issue ${number}`,
  state: 'open' as const,
  author: 'a',
  labels: [],
  assignees: [],
  updatedAt: issueTimes[number]!,
  createdAt: null,
  url: '',
  milestone: null,
});

function fakeAdapter(): ForgeReadAdapter {
  return {
    kind: 'github',
    listIssues: vi.fn(async () => ({ cli, issues: Object.keys(issueTimes).map((n) => issue(Number(n))), disabled: false, error: null })),
    listPulls: vi.fn(async () => ({ cli, pulls: [], error: null })),
    issueComments: vi.fn(async (_f, n: number) => ({
      cli,
      comments: [{ id: `c${n}`, kind: 'comment' as const, author: 'a', body: 'b', createdAt: issueTimes[n]!, url: '', reviewState: null }],
      error: null,
    })),
    pullComments: vi.fn(async () => ({ cli, comments: [], error: null })),
    pullThreads: vi.fn(async () => ({ cli, threads: [], error: null })),
  };
}

async function sourceFor(adapter: ForgeReadAdapter) {
  const sha = (await upstream.git(['rev-parse', 'HEAD'])).trim();
  const ref = (await upstream.git(['symbolic-ref', 'HEAD'])).trim();
  return createForgeMetadataSource({ adapter, forge, account: 'me', defaultBranch: async () => ({ ref, sha }) });
}

async function readNdjson(file: string): Promise<Record<string, unknown>[]> {
  return (await readFile(file, 'utf8')).trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
}

beforeEach(async () => {
  upstream = await TempRepo.create();
  await upstream.commitFile('a.txt', 'one\n', 'first');
  await upstream.git(['branch', 'topic']);
  await upstream.git(['tag', '-a', 'v1', '-m', 'release one']);
  await upstream.git(['tag', 'light']);
  // A forge's pull-request ref, which a `--mirror` clone carries and a restore must reproduce.
  await upstream.git(['update-ref', 'refs/pull/1/head', 'HEAD']);
  root = await mkdtemp(join(tmpdir(), 'forge-host-accept-'));
  // Long ago, so a second run's `since` (now, less the composer's skew allowance) leaves them unchanged.
  issueTimes = { 1: '2020-01-01T00:00:00Z', 2: '2020-01-02T00:00:00Z' };
});
afterEach(async () => {
  await upstream.cleanup();
  await rm(root, { recursive: true, force: true });
});

describe('Theme A acceptance (local fixtures)', () => {
  it('mirrors the repository and its issues in one run, then refreshes incrementally', async () => {
    const first = fakeAdapter();
    const one = await refreshMirror({ root, repo, url: upstream.path, source: await sourceFor(first) });
    expect(one).toMatchObject({ status: 'ok', incremental: false });

    const paths = mirrorPaths(root, repo);
    const refs = await listRefs(paths.bare);
    expect(Object.keys(refs)).toEqual(expect.arrayContaining(['refs/heads/topic', 'refs/tags/v1', 'refs/tags/light', 'refs/pull/1/head']));
    expect((await readNdjson(join(paths.meta, 'issues.ndjson'))).map((r) => r['id'])).toEqual([1, 2]);
    expect((await readNdjson(join(paths.meta, 'comments.ndjson'))).map((r) => r['id'])).toEqual(['issue1:c1', 'issue2:c2']);
    expect(first.issueComments).toHaveBeenCalledTimes(2);
    const manifest = await readManifest(paths.meta);

    // Upstream moves on; one issue changes after the first run.
    await upstream.commitFile('b.txt', 'two\n', 'second');
    issueTimes = { ...issueTimes, 2: new Date(Date.now() + 60_000).toISOString(), 3: new Date(Date.now() + 60_000).toISOString() };
    const second = fakeAdapter();
    const two = await refreshMirror({ root, repo, url: upstream.path, source: await sourceFor(second) });
    expect(two).toMatchObject({ status: 'ok', incremental: true });

    // Incremental: only the changed and the new issue had their conversation re-read.
    expect(vi.mocked(second.issueComments).mock.calls.map(([, n]) => n).sort()).toEqual([2, 3]);
    // The new commit is in the mirror, and the merged export keeps the unchanged issue.
    const head = (await upstream.git(['rev-parse', 'HEAD'])).trim();
    expect(Object.values(await listRefs(paths.bare))).toContain(head);
    expect((await readNdjson(join(paths.meta, 'issues.ndjson'))).map((r) => r['id'])).toEqual([1, 2, 3]);
    expect(Date.parse((await readManifest(paths.meta))!.fetchedAt)).toBeGreaterThanOrEqual(Date.parse(manifest!.fetchedAt));
  });

  it('restoreMirror reproduces every ref exactly, removing what the target held and the mirror lacks', async () => {
    await refreshMirror({ root, repo, url: upstream.path });
    const { bare } = mirrorPaths(root, repo);

    // A target that is not empty: a stale branch, and `topic` pointing somewhere else.
    const target = join(root, 'restored.git');
    await execGit(root, ['init', '--bare', '--', target], { write: true, throwOnError: true });
    const other = await TempRepo.create();
    try {
      await other.commitFile('z.txt', 'stale\n', 'stale');
      await other.git(['push', target, 'HEAD:refs/heads/stale', 'HEAD:refs/heads/topic']);
    } finally {
      await other.cleanup();
    }

    expect(await restoreMirror(bare, target)).toEqual({ ok: true });
    const restored = await listRefs(target);
    expect(restored).toEqual(await listRefs(bare));
    expect(restored).not.toHaveProperty('refs/heads/stale');
    // An annotated tag keeps its tag object, not just the commit it points at.
    const tagType = await execGit(target, ['cat-file', '-t', restored['refs/tags/v1']!]);
    expect(tagType.stdout.trim()).toBe('tag');
  });
});
