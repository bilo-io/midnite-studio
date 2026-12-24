import { describe, expect, it } from 'vitest';

import {
  commonParentDirectory,
  migrateRepoGroups,
  workspaceFilePathInFolder,
} from './migrate-repo-groups';

describe('migrateRepoGroups', () => {
  it('removes the three legacy group keys and leaves every other key untouched', () => {
    const input = {
      repoGroups: [{ id: 'g1', name: 'Work', color: 'blue' }],
      repoGroupMembership: { r1: 'g1', r2: 'g1' },
      collapsedRepoGroups: ['g1'],
      favouriteRepoIds: ['r1'],
      graphTheme: 'midnight',
      collapsedWorkspaces: ['ws-1'],
    };

    const { state, captured } = migrateRepoGroups(input);

    expect(state).toEqual({
      favouriteRepoIds: ['r1'],
      graphTheme: 'midnight',
      collapsedWorkspaces: ['ws-1'],
    });
    expect('repoGroups' in state).toBe(false);
    expect('repoGroupMembership' in state).toBe(false);
    expect('collapsedRepoGroups' in state).toBe(false);
    expect(captured).toEqual({
      groups: [{ id: 'g1', name: 'Work', color: 'blue' }],
      membership: { r1: 'g1', r2: 'g1' },
      collapsed: ['g1'],
    });
  });

  it('returns captured = null when repoGroups is empty or absent, still removing the three keys', () => {
    const { state, captured } = migrateRepoGroups({
      repoGroups: [],
      repoGroupMembership: {},
      collapsedRepoGroups: [],
      selectedRepoId: 'r1',
    });

    expect(state).toEqual({ selectedRepoId: 'r1' });
    expect(captured).toBeNull();
  });
});

describe('commonParentDirectory', () => {
  it('returns the shared parent for sibling repos', () => {
    expect(commonParentDirectory(['/Users/dev/work/api', '/Users/dev/work/web'])).toBe(
      '/Users/dev/work',
    );
  });

  it('walks up to the common ancestor when repos sit in nested subdirectories', () => {
    expect(commonParentDirectory(['/Users/dev/a/x', '/Users/dev/b/y/z'])).toBe('/Users/dev');
  });

  it('returns the parent directory for a single repo', () => {
    expect(commonParentDirectory(['/Users/dev/work/api'])).toBe('/Users/dev/work');
  });

  it('returns empty string for an empty list', () => {
    expect(commonParentDirectory([])).toBe('');
  });
});

describe('workspaceFilePathInFolder', () => {
  it('joins folder and sanitized name with .code-workspace', () => {
    expect(workspaceFilePathInFolder('/Users/dev/work/', ' Work ')).toBe(
      '/Users/dev/work/Work.code-workspace',
    );
  });
});
