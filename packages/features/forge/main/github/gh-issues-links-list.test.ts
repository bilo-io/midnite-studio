// @vitest-environment node
import type { Forge } from '@midnite/studio-shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { listIssues } from './gh-cli';

/* Same arrangement `gh-issue-links.test.ts` uses. */
const { runInShell } = vi.hoisted(() => ({
  runInShell: vi.fn<
    (
      command: string,
      timeout: number,
      options?: { combine?: boolean },
    ) => Promise<{ output: string; stdout: string; stderr: string; exitCode: number | null }>
  >(),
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

const forge: Forge = { kind: 'github', host: 'github.com', owner: 'acme', repo: 'widgets' };

const node = (number: number, blockers: number[] = []) => ({
  id: `I_${number}`,
  number,
  title: `t${number}`,
  state: 'OPEN',
  url: `https://github.com/acme/widgets/issues/${number}`,
  updatedAt: '2026-01-01T00:00:00Z',
  body: '',
  blockedBy: {
    totalCount: blockers.length,
    nodes: blockers.map((n) => ({ number: n, title: '', state: 'OPEN', repository: { nameWithOwner: 'acme/widgets' } })),
  },
  parent: null,
  subIssues: { totalCount: 0, nodes: [] },
});

const page = (numbers: number[], endCursor: string | null, extra: Record<string, unknown> = {}) => ({
  output: JSON.stringify({
    data: {
      repository: {
        hasIssuesEnabled: true,
        issues: {
          pageInfo: { hasNextPage: endCursor !== null, endCursor },
          nodes: numbers.map((n) => node(n, n > 1 ? [n - 1] : [])),
        },
        ...extra,
      },
    },
  }),
  stdout: '',
  stderr: '',
  exitCode: 0,
});

beforeEach(() => {
  runInShell.mockReset();
});

describe('listIssues with links', () => {
  it('walks GraphQL pages, both states, and carries each issue\'s native links', async () => {
    runInShell.mockResolvedValueOnce(page([1, 2], 'c1')).mockResolvedValueOnce(page([3], null));

    const result = await listIssues(forge, { limit: 300, state: 'all', links: true });

    expect(result.error).toBeNull();
    expect(result.issues.map((i) => i.number)).toEqual([1, 2, 3]);
    expect(result.issues[2]!.dependencies?.blockedBy).toEqual([{ number: 2, title: '', state: 'open', repo: '' }]);
    const [first, second] = runInShell.mock.calls.map((call) => call[0]);
    expect(first).toContain('gh api graphql');
    expect(first).toContain("'states[]=OPEN'");
    expect(first).toContain("'states[]=CLOSED'");
    expect(first).toContain('-F first=100');
    expect(first).not.toContain('after=');
    expect(second).toContain("-f after='c1'");
  });

  it('stops at the limit, asking only for what is left', async () => {
    runInShell.mockResolvedValueOnce(page([1, 2], 'c1'));

    const result = await listIssues(forge, { limit: 2, state: 'open', links: true });

    expect(result.issues).toHaveLength(2);
    expect(runInShell).toHaveBeenCalledTimes(1);
    expect(runInShell.mock.calls[0]![0]).toContain('-F first=2');
    expect(runInShell.mock.calls[0]![0]).not.toContain('CLOSED');
  });

  it('reports issues switched off as disabled, and a failed call as an error', async () => {
    runInShell.mockResolvedValueOnce(page([], null, { hasIssuesEnabled: false }));
    expect(await listIssues(forge, { limit: 10, state: 'all', links: true })).toMatchObject({ disabled: true, issues: [] });

    runInShell.mockResolvedValueOnce({ output: 'HTTP 502', stdout: '', stderr: 'HTTP 502', exitCode: 1 });
    const failed = await listIssues(forge, { limit: 10, state: 'all', links: true });
    expect(failed.issues).toEqual([]);
    expect(failed.error).not.toBeNull();
  });

  it('keeps the plain `gh issue list` read when links are not asked for', async () => {
    runInShell.mockResolvedValueOnce({ output: '[]', stdout: '[]', stderr: '', exitCode: 0 });
    await listIssues(forge, { limit: 20, state: 'open' });
    expect(runInShell.mock.calls[0]![0]).toContain('gh issue list');
  });
});
