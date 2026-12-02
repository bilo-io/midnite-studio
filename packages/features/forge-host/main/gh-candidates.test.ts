import { describe, expect, it, vi } from 'vitest';

import type { ExecPort, ExecResult } from './act/exec-port';
import { GH_CANDIDATES_TTL_MS, ghMirrorCandidates, parseGhRepoList } from './gh-candidates';

const LIST = JSON.stringify([
  { nameWithOwner: 'me/thing', url: 'https://github.com/me/thing', isPrivate: true, pushedAt: '2026-11-01T00:00:00Z', defaultBranchRef: { name: 'main' } },
  { nameWithOwner: 'no-slash', url: 'https://github.com/x' },
  { nameWithOwner: 'a/b', url: 'file:///etc' },
  'junk',
]);

const port = (answers: Record<string, ExecResult>) => {
  const run = vi.fn<ExecPort['run']>(async (cmd) => answers[cmd] ?? { exitCode: null, stdout: '', stderr: '' });
  return { run };
};

describe('parseGhRepoList', () => {
  it('keeps well-formed https rows, with their optional metadata', () => {
    expect(parseGhRepoList(LIST)).toEqual([
      { owner: 'me', name: 'thing', fullName: 'me/thing', url: 'https://github.com/me/thing', webUrl: 'https://github.com/me/thing', private: true, updatedAt: '2026-11-01T00:00:00Z', defaultBranch: 'main' },
    ]);
    expect(parseGhRepoList('not json')).toEqual([]);
    expect(parseGhRepoList('{}')).toEqual([]);
  });
});

describe('ghMirrorCandidates', () => {
  it('lists what gh reaches, falling through to the Homebrew paths, argv only', async () => {
    const exec = port({ '/opt/homebrew/bin/gh': { exitCode: 0, stdout: LIST, stderr: '' } });
    expect(await ghMirrorCandidates(exec)()).toEqual({ reachable: [{ host: 'github.com', repos: [expect.objectContaining({ fullName: 'me/thing' })] }] });
    expect(exec.run.mock.calls.map((c) => c[0])).toEqual(['gh', '/opt/homebrew/bin/gh']);
    expect(exec.run.mock.calls[1]![1]).toEqual(['repo', 'list', '--json', 'nameWithOwner,url,isPrivate,pushedAt,defaultBranchRef', '--limit', '100']);
  });

  it('is no candidates when gh is missing or not signed in', async () => {
    expect(await ghMirrorCandidates(port({}))()).toEqual({});
    expect(await ghMirrorCandidates(port({ gh: { exitCode: 1, stdout: '', stderr: 'not logged in' } }))()).toEqual({});
  });

  it('reuses a listing for its TTL', async () => {
    let t = 0;
    const exec = port({ gh: { exitCode: 0, stdout: LIST, stderr: '' } });
    const list = ghMirrorCandidates(exec, () => t);
    await list();
    await list();
    expect(exec.run).toHaveBeenCalledTimes(1);
    t = GH_CANDIDATES_TTL_MS + 1;
    await list();
    expect(exec.run).toHaveBeenCalledTimes(2);
  });
});
