import type { KnowledgeGraphPayload, StatusResult } from '@midnite/studio-shared';

import type { ContextPorts } from './context-collector';

export const status: StatusResult = {
  branch: { head: 'feature/x', oid: 'abcdef1234', upstream: 'origin/feature/x', ahead: 1, behind: 0, unborn: false, detached: false },
  entries: [
    { path: 'src/a.ts', origPath: null, staged: 'modified', unstaged: 'unmodified', conflicted: false, similarity: null },
    { path: 'src/b.ts', origPath: null, staged: 'unmodified', unstaged: 'modified', conflicted: false, similarity: null },
    { path: 'notes.txt', origPath: null, staged: 'unmodified', unstaged: 'untracked', conflicted: false, similarity: null },
  ],
  inProgress: null,
};

export const graph: KnowledgeGraphPayload = {
  nodes: [
    { id: 'n1', label: 'Router', community: 1, communityName: 'routing', fileType: 'code' },
    { id: 'n2', label: 'Handler', community: 1, communityName: 'routing', fileType: 'code' },
    { id: 'n3', label: 'Server', community: 2, communityName: 'core', fileType: 'code' },
  ],
  links: [
    { source: 'n1', target: 'n2', relation: 'calls', weight: 1, confidence: 1 },
    { source: 'n3', target: 'n1', relation: 'imports', weight: 1, confidence: 1 },
  ],
  positions: {},
  builtAtCommit: 'abc',
  cached: true,
  commitsBehind: 0,
};

/** Extra files the fake repository holds, so tests that read them pass the tracked-file check. */
export const EXTRA_FILES = ['a', 'b', 'a.md', 'big.txt', 'small.txt'];

export function fakePorts(overrides: Partial<ContextPorts> = {}): ContextPorts {
  return {
    listFiles: async () => ({ ok: true, value: { files: ['src/b.ts', 'src/a.ts', 'README.md', ...EXTRA_FILES], truncated: false } }),
    status: async () => ({ ok: true, value: status }),
    fileDiff: async (path, staged, _oldPath?: string) => ({
      ok: true,
      value: {
        path,
        oldPath: null,
        change: 'modified',
        binary: false,
        oldMode: null,
        newMode: null,
        insertions: 1,
        deletions: 0,
        hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 2, heading: '', lines: [{ kind: 'ctx', oldNo: 1, newNo: 1, text: 'keep', ranges: [], noNewline: false }, { kind: 'add', oldNo: null, newNo: 2, text: staged ? 'staged line' : 'unstaged line', ranges: [], noNewline: false }] }],
      } as never,
    }),
    readFile: async (path) => (path === 'big.bin' ? { ok: false, message: 'binary file' } : { ok: true, value: `contents of ${path}` }),
    history: async (limit) => ({
      ok: true,
      value: Array.from({ length: Math.min(limit, 3) }, (_, i) => ({ sha: `${i}`.repeat(40), parents: [], authorName: 'Ann', authorEmail: 'a@x', authorDate: 1_700_000_000, committerDate: 1_700_000_000, subject: `commit ${i}`, refs: [], coAuthors: [] })) as never,
    }),
    graph: async () => ({ ok: true, value: graph }),
    nodeDetail: async () => ({ ok: true, value: { sourceFile: 'src/router.ts', sourceLocation: 'L10' } }),
    ...overrides,
  };
}
