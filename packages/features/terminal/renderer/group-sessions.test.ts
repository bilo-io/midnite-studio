import type { TerminalSession } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import { groupSessionsByFolder, groupSessionsByGraphRun, groupSessionsByWorkspace } from './group-sessions';
import type { TerminalWorkspace } from './host';

const row = (id: string, over: Partial<TerminalSession> = {}): TerminalSession => ({
  id,
  kind: 'shell',
  title: 'repo',
  cwd: '/repo',
  repoId: 'repo:/repo',
  createdAt: 0,
  ...over,
});

/** A previous-build session must always land in some group — the sidebar drops nothing it cannot place. */
describe('groupSessionsByFolder', () => {
  it('groups by live cwd first, then the spawn cwd a recovered row carries', () => {
    const groups = groupSessionsByFolder([row('a'), row('b', { cwd: '/elsewhere' })], { a: '/repo/sub' });
    expect(groups.map((g) => [g.title, g.items.map((s) => s.id)])).toEqual([
      ['sub', ['a']],
      ['elsewhere', ['b']],
    ]);
  });

  it('falls back to the repo, then to one "Other" group, when a row has no usable folder', () => {
    const groups = groupSessionsByFolder(
      [row('a', { cwd: ' ', title: 'midnite' }), row('b', { cwd: ' ', title: '', repoId: '' }), row('c', { cwd: ' ', title: '', repoId: '' })],
      {},
    );
    expect(groups.map((g) => [g.title, g.items.map((s) => s.id)])).toEqual([
      ['midnite', ['a']],
      ['Other', ['b', 'c']],
    ]);
  });
});

const ws = (
  id: string,
  folderPath: string,
  memberPaths: readonly string[] = [],
  over: Partial<TerminalWorkspace> = {},
): TerminalWorkspace => ({
  id,
  name: id,
  folderPath,
  memberPaths,
  iconUrl: null,
  color: null,
  ...over,
});

describe('groupSessionsByWorkspace', () => {
  it('assigns folder groups to workspaces using longest-prefix and segment-boundary matching', () => {
    const outer = ws('outer', '/work/outer', ['/work/shared']);
    const inner = ws('inner', '/work/shared/sub-repo', ['/work/shared/sub-repo']);
    const prefixTrap = ws('trap', '/work/foo');
    const emptyWs = ws('empty', '/work/unused');

    const folders = groupSessionsByFolder(
      [
        row('s1', { cwd: '/work/shared/sub-repo/packages/app' }),
        row('s2', { cwd: '/work/shared/docs' }),
        row('s3', { cwd: '/work/foobar' }),
      ],
      {},
    );

    const result = groupSessionsByWorkspace(folders, [outer, inner, prefixTrap, emptyWs]);

    expect(result.workspaces.map((w) => [w.id, w.folders.map((f) => f.cwd)])).toEqual([
      ['inner', ['/work/shared/sub-repo/packages/app']],
      ['outer', ['/work/shared/docs']],
    ]);
    // /work/foobar must NOT match /work/foo (segment boundary)
    expect(result.ungrouped.map((f) => f.cwd)).toEqual(['/work/foobar']);
    // Unused workspace is omitted
    expect(result.workspaces.some((w) => w.id === 'empty')).toBe(false);
  });

  it('moves a session to ungrouped when liveCwd cd-s out of any workspace', () => {
    const workspaces = [ws('alpha', '/work/alpha')];
    const folders = groupSessionsByFolder([row('s1', { cwd: '/work/alpha/app' })], {
      s1: '/tmp/scratch',
    });

    const result = groupSessionsByWorkspace(folders, workspaces);
    expect(result.workspaces).toEqual([]);
    expect(result.ungrouped.map((f) => [f.cwd, f.items.map((s) => s.id)])).toEqual([
      ['/tmp/scratch', ['s1']],
    ]);
  });

  it('lists pinned workspaces first, in pin order, even with no sessions', () => {
    const workspaces = [ws('alpha', '/work/alpha'), ws('beta', '/work/beta'), ws('gamma', '/work/gamma')];
    const folders = groupSessionsByFolder(
      [row('s1', { cwd: '/work/alpha' }), row('s2', { cwd: '/work/beta' })],
      {},
    );
    // `deleted` was pinned and no longer exists.
    const result = groupSessionsByWorkspace(folders, workspaces, ['gamma', 'deleted', 'beta']);
    expect(result.workspaces.map((w) => [w.id, w.pinned, w.folders.length])).toEqual([
      ['gamma', true, 0],
      ['beta', true, 1],
      ['alpha', false, 1],
    ]);
  });

  it('returns all folders in ungrouped when workspaces is empty', () => {
    const folders = groupSessionsByFolder([row('s1', { cwd: '/repo/a' })], {});
    const result = groupSessionsByWorkspace(folders, []);
    expect(result.workspaces).toEqual([]);
    expect(result.ungrouped).toEqual(folders);
  });
});

describe('groupSessionsByGraphRun', () => {
  const node = (id: string, workflowId: string, runId: string, createdAt: number) =>
    row(id, { createdAt, workflowRunRef: { workflowId, runId, nodeId: `node-${id}` } });

  it('makes one group per run, newest run first, keeping each run’s list order', () => {
    const groups = groupSessionsByGraphRun([
      node('b', 'wf', 'run-1', 2),
      row('plain'),
      node('a', 'wf', 'run-1', 1),
      node('c', 'wf', 'run-2', 5),
      node('d', 'other', 'run-3', 3),
    ]);
    expect(groups.map((g) => [g.workflowId, g.runId, g.items.map((s) => s.id)])).toEqual([
      ['wf', 'run-2', ['c']],
      ['other', 'run-3', ['d']],
      ['wf', 'run-1', ['b', 'a']],
    ]);
  });

  it('is empty when no session came from a graph', () => {
    expect(groupSessionsByGraphRun([row('a')])).toEqual([]);
  });
});
