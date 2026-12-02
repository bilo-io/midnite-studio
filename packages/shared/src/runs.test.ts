import { describe, expect, it } from 'vitest';

import {
  asAgentCommandId,
  matchesVerdict,
  mergeRuns,
  repoForCwd,
  RunCommitsSchema,
  RunsListRequestSchema,
  toRunListItem,
  type RunListItem,
} from './runs';
import type { AgentRunVerdict } from './domain/agent-run';

const verdict = (outcome: AgentRunVerdict['outcome']): AgentRunVerdict => ({
  checkedAt: 1,
  suiteId: 's',
  outcome,
  passed: 0,
  failed: outcome === 'fail' ? 1 : 0,
  skipped: 0,
  durationMs: 1,
  failures: [],
});

const row = (over: Partial<RunListItem> & Pick<RunListItem, 'id' | 'kind' | 'startedAt'>): RunListItem => ({
  repoId: 'r1',
  cwd: '/repo',
  label: over.id,
  status: 'exited',
  ...over,
});

const query = (over: Partial<Parameters<typeof RunsListRequestSchema.parse>[0]> = {}) =>
  RunsListRequestSchema.parse(over);

describe('mergeRuns', () => {
  it('orders newest first across sources', () => {
    const loops = [row({ id: 'l1', kind: 'loop', startedAt: 10 }), row({ id: 'l2', kind: 'loop', startedAt: 40 })];
    const councils = [row({ id: 'c1', kind: 'council', startedAt: 30 })];
    const sessions = [row({ id: 's1', kind: 'session', startedAt: 20 })];
    const { runs, total } = mergeRuns([loops, councils, sessions], query());
    expect(runs.map((r) => r.id)).toEqual(['l2', 'c1', 's1', 'l1']);
    expect(total).toBe(4);
  });

  it('caps after the merge, not per source', () => {
    const loops = Array.from({ length: 5 }, (_, i) => row({ id: `l${i}`, kind: 'loop', startedAt: i }));
    const workflows = [row({ id: 'w', kind: 'workflow', startedAt: 100 })];
    const { runs, total } = mergeRuns([loops, workflows], query({ limit: 3 }));
    expect(runs.map((r) => r.id)).toEqual(['w', 'l4', 'l3']);
    expect(total).toBe(6);
  });

  it('filters by repo, kind, skill and verdict, and reports the unfiltered total', () => {
    const rows = [
      row({ id: 'a', kind: 'loop', startedAt: 1, skillId: 'loopGuard', verdict: verdict('pass') }),
      row({ id: 'b', kind: 'loop', startedAt: 2, skillId: 'loopGuard', verdict: verdict('fail') }),
      row({ id: 'c', kind: 'loop', startedAt: 3, repoId: 'r2' }),
      row({ id: 'd', kind: 'council', startedAt: 4, repoId: null, cwd: null }),
    ];
    expect(mergeRuns([rows], query({ verdict: 'green' })).runs.map((r) => r.id)).toEqual(['a']);
    expect(mergeRuns([rows], query({ verdict: 'red' })).runs.map((r) => r.id)).toEqual(['b']);
    expect(mergeRuns([rows], query({ verdict: 'unchecked' })).runs.map((r) => r.id)).toEqual(['d', 'c']);
    expect(mergeRuns([rows], query({ repoId: 'r1' })).runs.map((r) => r.id)).toEqual(['b', 'a']);
    expect(mergeRuns([rows], query({ kind: 'council' })).runs.map((r) => r.id)).toEqual(['d']);
    const none = mergeRuns([rows], query({ skillId: 'execBacklog' }));
    expect(none.runs).toEqual([]);
    expect(none.total).toBe(4);
  });
});

describe('matchesVerdict', () => {
  it('reads an unavailable Check as unchecked, never as red', () => {
    expect(matchesVerdict({ verdict: verdict('unavailable') }, 'unchecked')).toBe(true);
    expect(matchesVerdict({ verdict: verdict('unavailable') }, 'red')).toBe(false);
  });
});

describe('repoForCwd', () => {
  const repos = [
    { id: 'outer', path: '/dev/app' },
    { id: 'inner', path: '/dev/app/packages/sub/' },
  ];
  it('picks the deepest registered repo that holds the path', () => {
    expect(repoForCwd('/dev/app/src', repos)).toBe('outer');
    expect(repoForCwd('/dev/app/packages/sub/x', repos)).toBe('inner');
    expect(repoForCwd('/dev/app', repos)).toBe('outer');
  });
  it('does not match a sibling that shares a prefix, and says unknown rather than guessing', () => {
    expect(repoForCwd('/dev/application', repos)).toBeNull();
  });
});

describe('toRunListItem / asAgentCommandId', () => {
  it('keeps an unknown repo as null and drops the receipt', () => {
    const item = toRunListItem(
      { id: 'x', kind: 'council', repoId: '?', cwd: '?', label: 'x', startedAt: 1, status: 'exited' },
      null,
    );
    expect(item.repoId).toBeNull();
    expect(item.cwd).toBeNull();
    expect('receipt' in item).toBe(false);
  });
  it('narrows only real command ids', () => {
    expect(asAgentCommandId('loopGuard')).toBe('loopGuard');
    expect(asAgentCommandId('custom-thing')).toBeUndefined();
    expect(asAgentCommandId(undefined)).toBeUndefined();
  });
});

describe('RunCommitsSchema', () => {
  it('round-trips every state', () => {
    for (const value of [
      { state: 'found', commits: [] },
      { state: 'purged' },
      { state: 'running' },
      { state: 'untracked' },
      { state: 'unavailable', reason: 'no repo' },
    ]) {
      expect(RunCommitsSchema.parse(value)).toEqual(value);
    }
  });
});
