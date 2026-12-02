import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TempRepo, writeQueue } from '@midnite/studio-git-engine';
import { ForgeRunSchema, MCP_TOOLS } from '@midnite/studio-shared';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as ghCli from '@midnite/studio-feature-forge/main';
import { configureRegistry, openRepo, resetRegistry } from '../repo-registry';
import { nullRepoStore } from '../repo-store';
import {
  branchList,
  clampGraphLogLimit,
  diffFile,
  forgeChecks,
  forgePulls,
  GRAPH_LOG_DEFAULT_LIMIT,
  GRAPH_LOG_MAX_LIMIT,
  graphLog,
  repoList,
  repoResolve,
  statusGet,
} from './tools';
import { knowledgeFind, knowledgeNeighbours } from './knowledge-tools';
import { resetAgentGraphCache } from '../knowledge/agent-graph';

vi.mock('@midnite/studio-feature-forge/main', async () => {
  const actual = await vi.importActual<typeof ghCli>('@midnite/studio-feature-forge/main');
  return { ...actual, listPulls: vi.fn(), listRuns: vi.fn() };
});

let repos: TempRepo[] = [];

async function newRepo(): Promise<TempRepo> {
  const repo = await TempRepo.create();
  repos.push(repo);
  return repo;
}

/**
 * Spied (not mocked) across the whole file — every test below runs the real
 * `WriteQueue.run`, and the read-only guardrail at the bottom asserts it was
 * never called. Set up before any `it()` runs so it captures every tool call
 * in this file, not just the ones after it.
 */
const writeQueueRunSpy = vi.spyOn(writeQueue, 'run');

beforeEach(() => {
  configureRegistry(nullRepoStore);
});

afterEach(async () => {
  resetRegistry();
  vi.mocked(ghCli.listPulls).mockReset();
  vi.mocked(ghCli.listRuns).mockReset();
  await Promise.all(repos.map((r) => r.cleanup()));
  repos = [];
});

afterAll(() => {
  writeQueueRunSpy.mockRestore();
});

const parses = <K extends keyof typeof MCP_TOOLS>(id: K, value: unknown): boolean =>
  MCP_TOOLS[id].output.safeParse(value).success;

describe('repoList', () => {
  it('lists every open repository', async () => {
    const repo = await newRepo();
    await repo.commitFile('a.txt', 'hi', 'initial');
    await openRepo(repo.path);

    const result = await repoList();
    expect(parses('repo.list', result)).toBe(true);
    expect(result.map((r) => r.path)).toEqual([repo.path]);
  });
});

describe('repoResolve', () => {
  it('resolves a path to its registered repo and current branch', async () => {
    const repo = await newRepo();
    await repo.commitFile('a.txt', 'hi', 'initial');
    await openRepo(repo.path);

    const result = await repoResolve({ repoPath: repo.path });
    expect(parses('repo.resolve', result)).toBe(true);
    expect(result.repo.path).toBe(repo.path);
    expect(result.branch).toBe('main');
  });

  it('reports null for a detached HEAD', async () => {
    const repo = await newRepo();
    const sha = await repo.commitFile('a.txt', 'hi', 'initial');
    await repo.git(['checkout', '--detach', sha]);
    await openRepo(repo.path);

    const result = await repoResolve({ repoPath: repo.path });
    expect(result.branch).toBeNull();
  });

  it('refuses a repository Midnite Studio has not opened', async () => {
    const repo = await newRepo();
    await repo.commitFile('a.txt', 'hi', 'initial');
    // Deliberately not opened via openRepo().

    await expect(repoResolve({ repoPath: repo.path })).rejects.toMatchObject({
      kind: 'refused',
    });
  });

  it('answers not-found for a path outside any git repository', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mstudio-mcp-not-a-repo-'));
    try {
      await expect(repoResolve({ repoPath: dir })).rejects.toMatchObject({ kind: 'not-found' });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('refuses a symlink whose real target is a repository Midnite Studio has not opened (Theme E)', async () => {
    const opened = await newRepo();
    await opened.commitFile('a.txt', 'hi', 'initial');
    await openRepo(opened.path);

    const notOpened = await newRepo();
    await notOpened.commitFile('a.txt', 'hi', 'initial');
    // Deliberately not opened.

    const linkDir = await mkdtemp(join(tmpdir(), 'mstudio-mcp-symlink-'));
    const link = join(linkDir, 'repo-link');
    await symlink(notOpened.path, link, 'dir');
    try {
      // Resolving through the symlink must land on `notOpened`'s real path —
      // refused, exactly as calling with `notOpened.path` directly would be —
      // never accidentally matched against `opened` or accepted outright.
      await expect(repoResolve({ repoPath: link })).rejects.toMatchObject({ kind: 'refused' });
    } finally {
      await rm(linkDir, { recursive: true, force: true });
    }
  });
});

describe('statusGet', () => {
  it('returns the parsed working tree, including from a linked worktree', async () => {
    const repo = await newRepo();
    await repo.commitFile('a.txt', 'hi', 'initial');
    await openRepo(repo.path);

    const worktreeDir = `${repo.path}-wt`;
    await repo.git(['worktree', 'add', worktreeDir, '-b', 'feature']);
    try {
      await import('node:fs/promises').then((fs) => fs.writeFile(join(worktreeDir, 'b.txt'), 'new'));

      const result = await statusGet({ repoPath: worktreeDir });
      expect(parses('status.get', result)).toBe(true);
      expect(result.entries.some((e) => e.path === 'b.txt' && e.unstaged === 'untracked')).toBe(true);
      expect(result.branch.head).toBe('feature');
    } finally {
      await rm(worktreeDir, { recursive: true, force: true });
    }
  });
});

describe('graphLog', () => {
  it('returns laid-out rows for a repo with commits', async () => {
    const repo = await newRepo();
    await repo.commitFile('a.txt', '1', 'first');
    await repo.commitFile('a.txt', '2', 'second');
    await openRepo(repo.path);

    const result = await graphLog({ repoPath: repo.path });
    expect(parses('graph.log', result)).toBe(true);
    expect(result).toHaveLength(2);
    expect(result[0]?.commit.subject).toBe('second');
  });

  it('returns an empty graph for a repository with no commits', async () => {
    const repo = await newRepo();
    await openRepo(repo.path);

    const result = await graphLog({ repoPath: repo.path });
    expect(result).toEqual([]);
  });

  it('accepts an over-max limit without erroring, clamped server-side', async () => {
    const repo = await newRepo();
    await repo.commitFile('a.txt', '1', 'first');
    await openRepo(repo.path);

    // Real assertion of the clamp lives in `clampGraphLogLimit`'s own unit
    // tests below; this just confirms an over-cap request is accepted
    // (the schema's own `.max(200)` would otherwise have to reject it).
    const result = await graphLog({ repoPath: repo.path, limit: GRAPH_LOG_MAX_LIMIT + 500 });
    expect(result).toHaveLength(1);
  });
});

describe('clampGraphLogLimit', () => {
  it('defaults to 50 when no limit is given', () => {
    expect(clampGraphLogLimit(undefined)).toBe(GRAPH_LOG_DEFAULT_LIMIT);
  });

  it('passes through a limit within range', () => {
    expect(clampGraphLogLimit(10)).toBe(10);
  });

  it('clamps anything over the hard maximum down to it', () => {
    expect(clampGraphLogLimit(GRAPH_LOG_MAX_LIMIT + 1)).toBe(GRAPH_LOG_MAX_LIMIT);
    expect(clampGraphLogLimit(100_000)).toBe(GRAPH_LOG_MAX_LIMIT);
  });
});

describe('diffFile', () => {
  it('returns a parsed diff for a modified text file', async () => {
    const repo = await newRepo();
    await repo.commitFile('a.txt', 'one\n', 'initial');
    await repo.writeFile('a.txt', 'one\ntwo\n');
    await openRepo(repo.path);

    const result = await diffFile({ repoPath: repo.path, path: 'a.txt' });
    expect(parses('diff.file', result)).toBe(true);
    expect(result.binary).toBe(false);
    expect(result.hunks.length).toBeGreaterThan(0);
  });

  it('refuses a binary file rather than serving it', async () => {
    const repo = await newRepo();
    await repo.commitFile('a.txt', 'one\n', 'initial');
    const fs = await import('node:fs/promises');
    await fs.writeFile(join(repo.path, 'bin.dat'), Buffer.from([0, 1, 2, 0, 255, 254]));
    await repo.git(['add', '--', 'bin.dat']);
    await openRepo(repo.path);

    await expect(diffFile({ repoPath: repo.path, path: 'bin.dat', staged: true })).rejects.toMatchObject({
      kind: 'refused',
    });
  });
});

describe('branchList', () => {
  it('lists only local and remote branches, not tags', async () => {
    const repo = await newRepo();
    await repo.commitFile('a.txt', '1', 'first');
    await repo.git(['branch', 'feature']);
    await repo.git(['tag', 'v1']);
    await openRepo(repo.path);

    const result = await branchList({ repoPath: repo.path });
    expect(parses('branch.list', result)).toBe(true);
    expect(result.every((r) => r.kind === 'localBranch' || r.kind === 'remoteBranch')).toBe(true);
    expect(result.map((r) => r.name)).toEqual(expect.arrayContaining(['main', 'feature']));
  });
});

describe('forgePulls', () => {
  it('answers not-found for a repo with no remote', async () => {
    const repo = await newRepo();
    await repo.commitFile('a.txt', '1', 'first');
    await openRepo(repo.path);

    await expect(forgePulls({ repoPath: repo.path })).rejects.toMatchObject({ kind: 'not-found' });
  });

  it('lists pulls through gh-cli for a repo with a GitHub remote', async () => {
    const repo = await newRepo();
    await repo.commitFile('a.txt', '1', 'first');
    await repo.git(['remote', 'add', 'origin', 'https://github.com/acme/widgets.git']);
    await openRepo(repo.path);

    const fixture = {
      cli: { reason: 'ready' as const, binPath: '/usr/bin/gh', hint: '' },
      pulls: [],
      error: null,
    };
    vi.mocked(ghCli.listPulls).mockResolvedValue(fixture);

    const result = await forgePulls({ repoPath: repo.path });
    expect(parses('forge.pulls', result)).toBe(true);
    expect(result).toEqual(fixture);
    expect(ghCli.listPulls).toHaveBeenCalledWith(
      expect.objectContaining({ owner: 'acme', repo: 'widgets', kind: 'github' }),
      expect.objectContaining({ limit: 20, state: 'open' }),
    );
  });
});

describe('forgeChecks', () => {
  it('combines the run list with a computed verdict', async () => {
    const repo = await newRepo();
    const sha = await repo.commitFile('a.txt', '1', 'first');
    await repo.git(['remote', 'add', 'origin', 'https://github.com/acme/widgets.git']);
    await openRepo(repo.path);

    vi.mocked(ghCli.listRuns).mockResolvedValue({
      cli: { reason: 'ready', binPath: '/usr/bin/gh', hint: '' },
      runs: [
        ForgeRunSchema.parse({
          id: '1',
          name: 'CI',
          status: 'completed',
          conclusion: 'success',
          headBranch: 'main',
          headSha: sha,
          createdAt: new Date().toISOString(),
          url: 'https://github.com/acme/widgets/actions/runs/1',
        }),
      ],
      error: null,
    });

    const result = await forgeChecks({ repoPath: repo.path });
    expect(parses('forge.checks', result)).toBe(true);
    expect(result.verdict).toEqual({ level: 'ok', summary: '1 of 1 check passed' });
  });
});

/** A fixture graph built at `builtAt`, with one absolute path inside the repo and one outside it. */
function fixtureGraph(builtAt: string, repoPath: string, extraNodes = 0) {
  const nodes = [
    { id: 'auth_login', label: 'login', community: 0, community_name: 'auth', file_type: 'code', source_file: 'src/auth.ts', source_location: 'L10' },
    { id: 'auth_logout', label: 'logout', community: 0, community_name: 'auth', file_type: 'code', source_file: `${repoPath}/src/auth.ts`, source_location: 'L20' },
    { id: 'db_session', label: 'Session', community: 1, community_name: 'db', file_type: 'code', source_file: '/etc/hosts', source_location: 'L5' },
    ...Array.from({ length: extraNodes }, (_, i) => ({
      id: `leaf_${i}`, label: `leaf${i}`, community: 2, community_name: 'leaves', file_type: 'code', source_file: 'src/leaf.ts', source_location: `L${i + 1}`,
    })),
  ];
  const links = [
    { source: 'auth_login', target: 'db_session', relation: 'calls', weight: 0.5 },
    { source: 'auth_logout', target: 'db_session', relation: 'calls' },
    ...Array.from({ length: extraNodes }, (_, i) => ({ source: 'auth_login', target: `leaf_${i}`, relation: 'calls', weight: 1 })),
  ];
  return JSON.stringify({ nodes, links, built_at_commit: builtAt });
}

describe('knowledge.find / knowledge.neighbours (Phase 94 Theme G)', () => {
  afterEach(() => resetAgentGraphCache());

  async function graphedRepo(extraNodes = 0) {
    const repo = await newRepo();
    const built = await repo.commitFile('a.txt', 'hi', 'initial');
    await repo.commitFile('b.txt', 'more', 'second');
    await repo.writeFile('graphify-out/graph.json', fixtureGraph(built, repo.path, extraNodes));
    await openRepo(repo.path);
    return repo;
  }

  it('finds nodes with file:line, repo-relative paths and staleness', async () => {
    const repo = await graphedRepo();
    const result = await knowledgeFind({ repoPath: repo.path, query: 'log' });
    expect(parses('knowledge.find', result)).toBe(true);
    expect(result.commitsBehind).toBe(1);
    expect(result.nodes.map((n) => [n.id, n.source_file, n.source_location])).toEqual([
      ['auth_login', 'src/auth.ts', 'L10'],
      ['auth_logout', 'src/auth.ts', 'L20'],
    ]);
    // An absolute path outside the repo is withheld, never handed to the agent.
    const outside = await knowledgeFind({ repoPath: repo.path, query: 'session' });
    expect(outside.nodes[0]?.source_file).toBeNull();
    expect(JSON.stringify(outside)).not.toContain('/etc/hosts');
  });

  it('clamps an over-large limit server-side and still reports the full total', async () => {
    const repo = await graphedRepo(150);
    const result = await knowledgeFind({ repoPath: repo.path, query: 'leaf', limit: 10_000 });
    expect(result.nodes).toHaveLength(100);
    expect(result.total).toBe(150);
  });

  it('returns a bounded neighbourhood with relation and weight on each link', async () => {
    const repo = await graphedRepo(300);
    const result = await knowledgeNeighbours({ repoPath: repo.path, nodeId: 'db_session', depth: 9, limit: 10_000 });
    expect(parses('knowledge.neighbours', result)).toBe(true);
    expect(result.nodes.length).toBeLessThanOrEqual(200);
    expect(result.truncated).toBe(true);
    expect(Math.max(...result.nodes.map((n) => n.depth))).toBeLessThanOrEqual(2);
    expect(result.links[0]).toEqual({ source: 'auth_login', target: 'db_session', relation: 'calls', weight: 0.5 });
    await expect(knowledgeNeighbours({ repoPath: repo.path, nodeId: 'nope' })).rejects.toMatchObject({ kind: 'not-found' });
  });

  it('answers not-found with the graphify hint when the repo has no graph', async () => {
    const repo = await newRepo();
    await repo.commitFile('a.txt', 'hi', 'initial');
    await openRepo(repo.path);
    await expect(knowledgeFind({ repoPath: repo.path, query: 'x' })).rejects.toMatchObject({
      kind: 'not-found',
      message: expect.stringContaining('graphify update .'),
    });
  });

  it('refuses a repository Midnite Studio has not opened', async () => {
    const repo = await newRepo();
    await repo.commitFile('a.txt', 'hi', 'initial');
    await repo.writeFile('graphify-out/graph.json', fixtureGraph('abc', repo.path));
    await expect(knowledgeFind({ repoPath: repo.path, query: 'login' })).rejects.toMatchObject({ kind: 'refused' });
  });
});

describe('read-only guardrail', () => {
  it('never calls writeQueue.run across any tool in this file', () => {
    // A spy across the whole suite would need to wrap every `it()`; asserting
    // it here after every test above has run is the same guarantee the doc
    // asks for — the whole tool set, exercised, made no write-queue calls.
    expect(writeQueue.run).not.toHaveBeenCalled();
  });
});
