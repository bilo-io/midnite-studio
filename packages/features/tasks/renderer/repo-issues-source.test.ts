import { resolveForgeGraph, type ForgeIssue, type ForgeIssueLink } from '@midnite/studio-shared';
import { layoutForgeGraph } from '@midnite/tasks-core';
import { describe, expect, it } from 'vitest';

import {
  graphBoardRepo,
  isRepoIssuesSource,
  REPO_ISSUES_FIELDS,
  repoIssuesAsItems,
  REPO_ISSUES_SOURCE_ID,
} from './repo-issues-source';

const mk = (number: number, state: 'open' | 'closed', updatedAt: string): ForgeIssue => ({
  id: '',
  number,
  title: `t${number}`,
  state,
  author: 'a',
  labels: [{ name: 'bug', color: 'f00' }],
  assignees: ['a'],
  updatedAt,
  createdAt: null,
  url: `https://github.com/o/r/issues/${number}`,
  milestone: null,
});

describe('Repo issues source', () => {
  it('is recognised by its sentinel id', () => {
    expect(isRepoIssuesSource(REPO_ISSUES_SOURCE_ID)).toBe(true);
    expect(isRepoIssuesSource('PVT_123')).toBe(false);
    expect(isRepoIssuesSource(null)).toBe(false);
  });

  it('maps issues to items grouped by an Open/Closed status field, newest first', () => {
    const items = repoIssuesAsItems([mk(1, 'closed', '2026-01-01T00:00:00Z'), mk(2, 'open', '2026-02-01T00:00:00Z')], 'o/r');
    expect(items.map((i) => (i.content.type === 'issue' ? i.content.number : 0))).toEqual([2, 1]);
    const fieldId = REPO_ISSUES_FIELDS[0]!.id;
    expect(items.map((i) => (i.fieldValues[fieldId] as { optionId: string }).optionId)).toEqual(['open', 'closed']);
    expect((REPO_ISSUES_FIELDS[0] as { options: { name: string }[] }).options.map((o) => o.name)).toEqual(['Open', 'Closed']);
    expect(items[0]!.content).toMatchObject({ labels: ['bug'], repo: 'o/r' });
  });

  it('passes a links listing\'s body and native dependencies through to the item', () => {
    const issue: ForgeIssue = {
      ...mk(3, 'open', '2026-01-01T00:00:00Z'),
      body: 'Blocked by #7',
      dependencies: {
        blockedBy: [{ number: 2, title: 't2', state: 'open', repo: '' }],
        parent: null,
        subIssues: [],
        blockedByTruncated: false,
        subIssuesTruncated: false,
      },
    };
    const [item] = repoIssuesAsItems([issue], 'o/r');
    expect(item!.content).toMatchObject({ body: 'Blocked by #7', dependencies: { blockedBy: [{ number: 2 }] } });
  });

  it('ranks a blockedBy chain left to right, joining links to the real items', () => {
    const link = (number: number): ForgeIssueLink => ({ number, title: `t${number}`, state: 'open', repo: '' });
    const withBlockers = (issue: ForgeIssue, blockers: number[]): ForgeIssue => ({
      ...issue,
      dependencies: {
        blockedBy: blockers.map(link),
        parent: null,
        subIssues: [],
        blockedByTruncated: false,
        subIssuesTruncated: false,
      },
    });
    // #3 is blocked by #2, which is blocked by #1.
    const issues = [
      withBlockers(mk(1, 'open', '2026-01-03T00:00:00Z'), []),
      withBlockers(mk(2, 'open', '2026-01-02T00:00:00Z'), [1]),
      withBlockers(mk(3, 'open', '2026-01-01T00:00:00Z'), [2]),
    ];
    const items = repoIssuesAsItems(issues, 'o/r');
    // The boardRepo Tasks passes for this source. With `''` every link mints a foreign twin of a
    // real item (on a full repo the node cap then drops the twins and the graph ranks flat).
    expect(graphBoardRepo(REPO_ISSUES_SOURCE_ID, 'o/r')).toBe('o/r');
    expect(graphBoardRepo('PVT_123', 'o/r')).toBe('');
    expect(resolveForgeGraph(items, REPO_ISSUES_FIELDS, { boardRepo: '' }).nodes.some((node) => node.foreign)).toBe(true);
    const graph = resolveForgeGraph(items, REPO_ISSUES_FIELDS, { boardRepo: graphBoardRepo(REPO_ISSUES_SOURCE_ID, 'o/r') });
    // No foreign twins: every link resolved to a real item.
    expect(graph.nodes).toHaveLength(3);
    expect(graph.nodes.every((node) => !node.foreign)).toBe(true);
    const rankOf = new Map(layoutForgeGraph(graph).nodes.map((node) => [node.number, node.rank]));
    expect([rankOf.get(1), rankOf.get(2), rankOf.get(3)]).toEqual([0, 1, 2]);
  });
});
