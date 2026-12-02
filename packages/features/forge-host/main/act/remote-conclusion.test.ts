import type { Forge, ForgeJob, ForgeRun } from '@midnite/studio-shared';
import { describe, expect, it, vi } from 'vitest';

import { createRemoteConclusion, type RemoteRunsReader } from './remote-conclusion';

const SHA = 'a'.repeat(40);
const GH: Forge = { kind: 'github', host: 'github.com', owner: 'o', repo: 'r' } as Forge;
const CLI = { reason: 'ready', binPath: 'gh', hint: null } as never;

const run = (over: Partial<ForgeRun> = {}): ForgeRun =>
  ({
    id: '1',
    name: 'CI',
    status: 'completed',
    conclusion: 'success',
    headBranch: 'main',
    headSha: SHA,
    createdAt: '2026-12-01T10:00:00Z',
    url: 'https://github.com/o/r/actions/runs/1',
    workflowId: '7',
    attempt: 1,
    ...over,
  }) as ForgeRun;

const job = (name: string, conclusion: ForgeJob['conclusion'], status: ForgeJob['status'] = 'completed'): ForgeJob =>
  ({ id: name, name, status, conclusion, startedAt: null, completedAt: null, url: '', steps: [] }) as ForgeJob;

function adapter(opts: { runs?: ForgeRun[]; jobs?: Record<string, ForgeJob[]>; perCommit?: boolean; workflowsError?: string } = {}) {
  const runs = opts.runs ?? [run()];
  const reader: RemoteRunsReader = {
    listWorkflows: vi.fn(async () => ({
      cli: CLI,
      workflows: [{ id: '7', name: 'CI', path: '.github/workflows/ci.yml', state: 'active' }],
      error: opts.workflowsError ?? null,
    })),
    listRuns: vi.fn(async () => ({ cli: CLI, runs, error: null })),
    runDetail: vi.fn(async (_f: Forge, id: string) => ({
      cli: CLI,
      detail: { run: runs.find((r) => r.id === id)!, jobs: opts.jobs?.[id] ?? [job('build', 'success')] },
      error: null,
    })),
  };
  if (opts.perCommit) reader.listRunsForCommit = vi.fn(async () => ({ cli: CLI, runs, error: null }));
  return reader;
}

const lookup = (reader: RemoteRunsReader | null, sha: string | null = SHA, forge: Forge = GH) =>
  createRemoteConclusion({
    headSha: async () => sha,
    resolve: async () => (reader ? { forge, adapter: reader } : null),
  });

const REQ = { repoId: 'r', workflow: '.github/workflows/ci.yml', job: 'build' };

describe('createRemoteConclusion', () => {
  it("answers the job's conclusion on GitHub for the checkout's HEAD", async () => {
    expect(await lookup(adapter())(REQ)).toBe('success');
    expect(await lookup(adapter({ jobs: { '1': [job('build', 'failure')] } }))(REQ)).toBe('failure');
  });

  it('prefers the per-commit listing when the adapter has one', async () => {
    const reader = adapter({ perCommit: true });
    expect(await lookup(reader)(REQ)).toBe('success');
    expect(reader.listRunsForCommit).toHaveBeenCalledWith(GH, SHA);
    expect(reader.listRuns).not.toHaveBeenCalled();
  });

  it("matches a matrix cell by GitHub's display name", async () => {
    const reader = adapter({ jobs: { '1': [job('test (22)', 'success'), job('test (20)', 'failure')] } });
    expect(await lookup(reader)({ ...REQ, job: 'test', name: 'test (20)' })).toBe('failure');
  });

  it('reads the newest attempt of the workflow at that commit', async () => {
    const reader = adapter({
      runs: [run({ id: '1', attempt: 1 }), run({ id: '2', attempt: 2 }), run({ id: '3', workflowId: '8' }), run({ id: '4', headSha: 'b'.repeat(40) })],
      jobs: { '1': [job('build', 'failure')], '2': [job('build', 'success')] },
    });
    expect(await lookup(reader)(REQ)).toBe('success');
    expect(reader.runDetail).toHaveBeenCalledWith(GH, '2');
  });

  it('is null whenever there is nothing clean to compare', async () => {
    expect(await lookup(adapter(), null)(REQ)).toBeNull(); // no HEAD
    expect(await lookup(null)(REQ)).toBeNull(); // no forge
    expect(await lookup(adapter(), SHA, { ...GH, kind: 'gitlab' } as Forge)(REQ)).toBeNull(); // not GitHub
    expect(await lookup(adapter({ workflowsError: 'boom' }))(REQ)).toBeNull();
    expect(await lookup(adapter())({ ...REQ, workflow: '.github/workflows/other.yml' })).toBeNull();
    expect(await lookup(adapter({ runs: [run({ status: 'in_progress', conclusion: null })] }))(REQ)).toBeNull();
    expect(await lookup(adapter({ jobs: { '1': [job('lint', 'success')] } }))(REQ)).toBeNull();
    // A named job is matched by its name, never by an id another job happens to be called.
    expect(await lookup(adapter({ jobs: { '1': [job('build', 'success')] } }))({ ...REQ, name: 'Build and test' })).toBeNull();
    expect(await lookup(adapter({ jobs: { '1': [job('build', 'cancelled')] } }))(REQ)).toBeNull();
    expect(await lookup(adapter({ jobs: { '1': [job('build', null, 'in_progress')] } }))(REQ)).toBeNull();
  });
});
