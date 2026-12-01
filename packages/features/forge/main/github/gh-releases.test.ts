import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Forge } from '@midnite/studio-shared';

import { listReleases } from './gh-cli';
import { parseReleaseList } from './gh-parse';

const { runInShell } = vi.hoisted(() => ({
  runInShell: vi.fn<(command: string, timeout?: number) => Promise<{ output: string; stdout: string; stderr: string; exitCode: number | null }>>(),
}));

vi.mock('./gh-shell', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./gh-shell')>();
  return {
    ...actual,
    runInShell,
    ghStatus: vi.fn(async () => ({ reason: 'ready' as const, binPath: '/usr/bin/gh', hint: '' })),
    invalidateGhProbe: vi.fn(),
  };
});

const FORGE: Forge = { host: 'github.com', owner: 'bilo-io', repo: 'midnite-studio', kind: 'github' };
const out = (output: string, exitCode = 0) => ({ output, stdout: output, stderr: '', exitCode });

beforeEach(() => runInShell.mockReset());

describe('parseReleaseList', () => {
  it('maps gh fields, skips rows without a tag and a non-list payload', () => {
    expect(parseReleaseList({})).toEqual([]);
    const rows = parseReleaseList([
      { tagName: 'v1', name: 'One', isDraft: false, isPrerelease: true, isLatest: true, createdAt: '2026-01-01T00:00:00Z', publishedAt: '0001-01-01T00:00:00Z' },
      { name: 'no tag' },
      null,
    ]);
    expect(rows).toEqual([{ tag: 'v1', name: 'One', draft: false, prerelease: true, latest: true, createdAt: '2026-01-01T00:00:00Z', publishedAt: null, url: null }]);
  });
});

describe('listReleases', () => {
  it('lists through gh release list with a bounded limit and builds the tag url', async () => {
    runInShell.mockResolvedValue(out('[{"tagName":"v1.0","name":"","isDraft":false,"isPrerelease":false,"isLatest":true,"createdAt":"2026-01-01T00:00:00Z","publishedAt":"2026-01-01T00:00:00Z"}]'));
    const r = await listReleases(FORGE, { limit: 50 });
    expect(runInShell.mock.calls[0]![0]).toContain('gh release list');
    expect(runInShell.mock.calls[0]![0]).toContain('--limit 50');
    expect(r.error).toBeNull();
    expect(r.releases[0]).toMatchObject({ tag: 'v1.0', name: null, url: 'https://github.com/bilo-io/midnite-studio/releases/tag/v1.0' });
  });

  it('answers an empty list for a repository with no releases', async () => {
    runInShell.mockResolvedValue(out('[]'));
    expect(await listReleases(FORGE, { limit: 10 })).toMatchObject({ releases: [], error: null });
  });

  it('reports a failure in error, never by throwing', async () => {
    runInShell.mockResolvedValue(out('HTTP 403: API rate limit exceeded', 1));
    const r = await listReleases(FORGE, { limit: 10 });
    expect(r.releases).toEqual([]);
    expect(r.error).toBeTruthy();
  });
});
