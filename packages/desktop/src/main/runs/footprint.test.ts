// Layer: vitest (Phase 82) — the footprint join over injected sources, no git or browser needed.
import { buildQueryIndex } from '@midnite/studio-knowledge';
import type { RunDetail } from '@midnite/studio-shared';
import { describe, expect, it, vi } from 'vitest';

import { runFootprint, type RunFootprintDeps } from './footprint';

const index = buildQueryIndex(
  {
    built_at_commit: 'b'.repeat(40),
    nodes: [
      { id: 'auth_login', label: 'login', community: 0, community_name: 'auth', file_type: 'code', source_file: 'src/auth.ts' },
      { id: 'auth_logout', label: 'logout', community: 0, community_name: 'auth', file_type: 'code', source_file: 'src/auth.ts' },
      { id: 'db', label: 'db', community: 1, community_name: 'db', file_type: 'code', source_file: 'src/db.ts' },
    ],
    links: [],
  },
  '/repo',
);

const detail = (commits: RunDetail['commits'], repoId: string | null = 'r1'): RunDetail =>
  ({
    run: { id: 'run1', kind: 'session', repoId, cwd: '/repo', label: 'Run', startedAt: 1, status: 'exited' },
    commits,
  }) as unknown as RunDetail;

const commit = (sha: string) => ({ sha, subject: sha }) as unknown as Extract<RunDetail['commits'], { state: 'found' }>['commits'][number];

function deps(over: Partial<RunFootprintDeps> & { detail?: RunDetail | null } = {}): RunFootprintDeps {
  return {
    runs: { get: async () => (over.detail === undefined ? detail({ state: 'found', commits: [commit('c1'), commit('c2')] }) : over.detail) },
    repos: async () => [{ id: 'r1', path: '/repo' }],
    changedPaths: over.changedPaths ?? (async () => ({ c1: ['src/auth.ts', 'src/new.ts'], c2: ['src/auth.ts', 'README.md'] })),
    graph: over.graph ?? (async () => ({ ok: true, index })),
  };
}

describe('runFootprint', () => {
  it('maps the run’s commits to graph nodes and counts the files the graph does not know', async () => {
    const result = await runFootprint({ kind: 'session', id: 'run1' }, deps());
    expect(result).toEqual({
      ok: true,
      footprint: {
        repoId: 'r1',
        builtAtCommit: 'b'.repeat(40),
        commitCount: 2,
        commitsSkipped: 0,
        nodeIds: ['auth_login', 'auth_logout'],
        nodeIdsTruncated: false,
        matchedPathCount: 1,
        unmatchedPathCount: 2,
        unmatchedPaths: ['src/new.ts', 'README.md'],
      },
    });
  });

  it('caps the commits it reads and reports how many it skipped', async () => {
    const many = Array.from({ length: 130 }, (_, i) => commit(`c${i}`));
    const changedPaths = vi.fn(async (_repo: string, shas: readonly string[]) => Object.fromEntries(shas.map((sha) => [sha, ['src/db.ts']])));
    const result = await runFootprint({ kind: 'session', id: 'run1' }, deps({ detail: detail({ state: 'found', commits: many }), changedPaths }));
    expect(changedPaths).toHaveBeenCalledOnce();
    expect(changedPaths.mock.calls[0]![1]).toHaveLength(100);
    expect(result).toMatchObject({ ok: true, footprint: { commitCount: 100, commitsSkipped: 30, nodeIds: ['db'] } });
  });

  it('says why when there is nothing to draw', async () => {
    const ref = { kind: 'session' as const, id: 'run1' };
    expect(await runFootprint(ref, deps({ detail: null }))).toMatchObject({ ok: false });
    expect(await runFootprint(ref, deps({ detail: detail({ state: 'purged' }) }))).toMatchObject({ ok: false, message: expect.stringContaining('purged') });
    expect(await runFootprint(ref, deps({ detail: detail({ state: 'found', commits: [] }) }))).toMatchObject({ ok: false, message: expect.stringContaining('no commits') });
    expect(await runFootprint(ref, deps({ detail: detail({ state: 'found', commits: [commit('c1')] }, 'gone') }))).toMatchObject({ ok: false, message: expect.stringContaining('not open') });
    expect(
      await runFootprint(ref, deps({ graph: async () => ({ ok: false, message: 'run `graphify update .`' }) })),
    ).toEqual({ ok: false, message: 'run `graphify update .`' });
  });
});
