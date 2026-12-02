// Layer: vitest (Phase 82) — pure data over a fixture graph, no browser capability needed.
import { describe, expect, it } from 'vitest';

import { buildQueryIndex, findNodes, footprintForPaths, neighbourhood, nodesForPaths, repoRelativeSourceFile } from './query';
import type { RawGraph } from './types';

const node = (id: string, label: string, source_file?: string, source_location?: string) => ({
  id,
  label,
  community: 0,
  community_name: 'core',
  file_type: 'code',
  ...(source_file !== undefined ? { source_file } : {}),
  ...(source_location !== undefined ? { source_location } : {}),
});

const GRAPH: RawGraph = {
  built_at_commit: 'abc123',
  nodes: [
    node('auth_login', 'login', 'src/auth.ts', 'L10'),
    node('auth_logout', 'logout', 'src/auth.ts', 'L20'),
    node('user_login_form', 'LoginForm', 'src/ui/form.tsx', 'L1'),
    node('db_session', 'Session', 'src/db.ts', 'L5'),
    node('abs_inside', 'Inside', '/repo/src/abs.ts', 'L2'),
    node('abs_outside', 'Outside', '/etc/passwd', 'L1'),
    node('concept', 'Concept'),
  ],
  links: [
    { source: 'auth_login', target: 'db_session', relation: 'calls', weight: 0.5 },
    { source: 'user_login_form', target: 'auth_login', relation: 'calls' },
    { source: 'db_session', target: 'concept', relation: 'references', weight: 1 },
    { source: 'auth_logout', target: 'db_session', relation: 'calls', weight: 1 },
    { source: 'auth_login', target: 'missing_node', relation: 'calls', weight: 1 },
  ],
};

describe('repoRelativeSourceFile', () => {
  it('keeps relative paths, relativises absolute ones inside the repo and drops the rest', () => {
    expect(repoRelativeSourceFile('src/a.ts', '/repo')).toBe('src/a.ts');
    expect(repoRelativeSourceFile('./src/a.ts', '/repo')).toBe('src/a.ts');
    expect(repoRelativeSourceFile('/repo/src/a.ts', '/repo')).toBe('src/a.ts');
    expect(repoRelativeSourceFile('/etc/passwd', '/repo')).toBeNull();
    expect(repoRelativeSourceFile('../secrets.txt', '/repo')).toBeNull();
    expect(repoRelativeSourceFile('src/../../x', '/repo')).toBeNull();
    expect(repoRelativeSourceFile(undefined, '/repo')).toBeNull();
    expect(repoRelativeSourceFile('/repo', '/repo')).toBeNull();
    expect(repoRelativeSourceFile('C:\\Users\\x\\a.ts', '/repo')).toBeNull();
    expect(repoRelativeSourceFile('C:/Users/x/a.ts', '/repo')).toBeNull();
    // Either spelling of the root (as registered, or its realpath) relativises.
    expect(repoRelativeSourceFile('/private/var/repo/src/a.ts', ['/var/repo', '/private/var/repo'])).toBe('src/a.ts');
    expect(repoRelativeSourceFile('/repo/..hidden.ts', '/repo')).toBe('..hidden.ts');
  });
});

describe('findNodes', () => {
  const index = buildQueryIndex(GRAPH, '/repo');

  it('orders exact, prefix, substring, then id/file matches, and keeps source_location', () => {
    const result = findNodes(index, 'login', 10);
    expect(result.nodes.map((n) => n.id)).toEqual(['auth_login', 'user_login_form']);
    expect(result.nodes[0]).toEqual({
      id: 'auth_login',
      label: 'login',
      source_file: 'src/auth.ts',
      source_location: 'L10',
      community_name: 'core',
    });
    expect(findNodes(index, 'auth.ts', 10).nodes.map((n) => n.id)).toEqual(['auth_login', 'auth_logout']);
  });

  it('passes only an L<n> source_location through', () => {
    const odd = buildQueryIndex(
      { built_at_commit: 'x', links: [], nodes: [node('a', 'a', 'a.ts', 'L3-L9'), node('b', 'b', 'b.ts', '/etc/passwd:1')] },
      '/repo',
    );
    expect(odd.nodes.map((n) => n.source_location)).toEqual(['L3-L9', null]);
  });

  it('never returns an absolute source_file', () => {
    expect(findNodes(index, 'inside', 5).nodes[0]?.source_file).toBe('src/abs.ts');
    expect(findNodes(index, 'outside', 5).nodes[0]?.source_file).toBeNull();
  });

  it('reports the full total while returning only `limit`', () => {
    const result = findNodes(index, 'o', 2);
    expect(result.nodes).toHaveLength(2);
    expect(result.total).toBeGreaterThan(2);
    expect(findNodes(index, '   ', 5)).toEqual({ nodes: [], total: 0 });
  });
});

describe('neighbourhood', () => {
  const index = buildQueryIndex(GRAPH, '/repo');

  it('expands breadth-first in both directions, with depths and the links among the set', () => {
    const one = neighbourhood(index, 'auth_login', 1, 50, 50)!;
    expect(one.nodes.map((n) => [n.id, n.depth])).toEqual([
      ['auth_login', 0],
      ['db_session', 1],
      ['user_login_form', 1],
    ]);
    expect(one.links).toHaveLength(2);
    expect(one.links.every((l) => typeof l.weight === 'number')).toBe(true);
    expect(one.truncated).toBe(false);

    const two = neighbourhood(index, 'auth_login', 2, 50, 50)!;
    expect(two.nodes.map((n) => n.id)).toEqual(expect.arrayContaining(['concept', 'auth_logout']));
  });

  it('stops at the node and link caps and says so', () => {
    const capped = neighbourhood(index, 'auth_login', 2, 2, 50)!;
    expect(capped.nodes).toHaveLength(2);
    expect(capped.truncated).toBe(true);
    const linkCapped = neighbourhood(index, 'auth_login', 2, 50, 1)!;
    expect(linkCapped.links).toHaveLength(1);
    expect(linkCapped.truncated).toBe(true);
  });

  it('answers null for a node the graph does not have', () => {
    expect(neighbourhood(index, 'nope', 1, 10, 10)).toBeNull();
  });
});

describe('nodesForPaths / footprintForPaths', () => {
  it('maps changed paths to the nodes extracted from them', () => {
    expect(nodesForPaths(GRAPH, ['src/auth.ts'])).toEqual(['auth_login', 'auth_logout']);
    expect(nodesForPaths(GRAPH, ['./src/db.ts'])).toEqual(['db_session']);
  });

  it('matches nothing for a path the graph does not know, and reports it as unmatched', () => {
    expect(nodesForPaths(GRAPH, ['src/new-file.ts'])).toEqual([]);
    expect(footprintForPaths(GRAPH, ['src/auth.ts', 'src/new-file.ts'])).toEqual({
      nodeIds: ['auth_login', 'auth_logout'],
      matchedPaths: ['src/auth.ts'],
      unmatchedPaths: ['src/new-file.ts'],
    });
  });
});

describe('footprintForPaths over a query index', () => {
  it('reads the same nodes off the cached index, whose paths are already repo-relative', () => {
    const index = buildQueryIndex(GRAPH, '/repo');
    expect(footprintForPaths(index, ['src/abs.ts']).nodeIds).toEqual(['abs_inside']);
    expect(nodesForPaths(index, ['src/auth.ts'])).toEqual(nodesForPaths(GRAPH, ['src/auth.ts']));
  });
});
