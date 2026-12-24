import { describe, expect, it } from 'vitest';

import {
  WorkspaceDescriptorSchema,
  WorkspaceFileSchema,
  resolveMemberPath,
  toStoredPath,
  workspaceForCwd,
  type WorkspaceDescriptor,
} from './workspace';

describe('WorkspaceFileSchema', () => {
  it('parses a minimal VS Code workspace file without midnite metadata', () => {
    const parsed = WorkspaceFileSchema.parse({
      folders: [{ path: '.' }, { path: '../other', name: 'Other' }],
    });
    expect(parsed.folders).toHaveLength(2);
    expect(parsed.midnite).toBeUndefined();
  });

  it('preserves unknown top-level keys via passthrough', () => {
    const input = {
      folders: [{ path: './app' }],
      settings: { 'editor.tabSize': 2 },
      extensions: { recommendations: ['dbaeumer.vscode-eslint'] },
      launch: { version: '0.2.0', configurations: [] },
      midnite: {
        id: '11111111-2222-4333-8444-555555555555',
        icon: 'assets/logo.png',
        color: 'blue',
      },
    };
    const parsed = WorkspaceFileSchema.parse(input);
    expect(parsed.settings).toEqual({ 'editor.tabSize': 2 });
    expect(parsed.extensions).toEqual({ recommendations: ['dbaeumer.vscode-eslint'] });
    expect(parsed.launch).toEqual({ version: '0.2.0', configurations: [] });
    expect(parsed.midnite?.id).toBe('11111111-2222-4333-8444-555555555555');
  });

  it('rejects a non-uuid midnite.id', () => {
    expect(() =>
      WorkspaceFileSchema.parse({
        folders: [],
        midnite: { id: 'not-a-uuid' },
      }),
    ).toThrow();
  });

  it('rejects missing folders array', () => {
    expect(() => WorkspaceFileSchema.parse({ settings: {} })).toThrow();
  });
});

describe('WorkspaceDescriptorSchema', () => {
  it('accepts valid and error descriptors', () => {
    const okDesc = WorkspaceDescriptorSchema.parse({
      id: '11111111-2222-4333-8444-555555555555',
      name: 'midnite',
      filePath: '/Users/dev/midnite/midnite.code-workspace',
      folderPath: '/Users/dev/midnite',
      members: [
        { path: '/Users/dev/midnite/studio', repoId: 'repo:/Users/dev/midnite/studio', missing: false },
        { path: '/Users/dev/midnite/docs', repoId: null, missing: true },
      ],
      icon: '/Users/dev/midnite/icon.png',
      color: 'purple',
    });
    expect(okDesc.error).toBeUndefined();

    const errDesc = WorkspaceDescriptorSchema.parse({
      id: '11111111-2222-4333-8444-555555555555',
      name: 'broken',
      filePath: '/Users/dev/broken.code-workspace',
      folderPath: '/Users/dev',
      members: [],
      icon: null,
      color: null,
      error: 'Invalid JSONC at offset 4',
    });
    expect(errDesc.error).toBe('Invalid JSONC at offset 4');
  });
});

describe('resolveMemberPath', () => {
  it('resolves relative paths against fileDir and strips trailing slashes', () => {
    expect(resolveMemberPath('/Users/dev/ws', '.')).toBe('/Users/dev/ws');
    expect(resolveMemberPath('/Users/dev/ws/', './app/')).toBe('/Users/dev/ws/app');
    expect(resolveMemberPath('/Users/dev/ws', '../sibling/repo/')).toBe('/Users/dev/sibling/repo');
    expect(resolveMemberPath('/Users/dev/ws', 'a/b/../c//d/')).toBe('/Users/dev/ws/a/c/d');
  });

  it('normalises already-absolute paths without prepending fileDir', () => {
    expect(resolveMemberPath('/Users/dev/ws', '/opt/repos/foo/')).toBe('/opt/repos/foo');
    expect(resolveMemberPath('/Users/dev/ws', '/opt//repos/./bar/../baz/')).toBe('/opt/repos/baz');
    expect(resolveMemberPath('/Users/dev/ws', '/')).toBe('/');
  });

  it('normalises backslash separators to POSIX', () => {
    expect(resolveMemberPath('/Users/dev/ws', 'sub\\nested\\')).toBe('/Users/dev/ws/sub/nested');
  });

  it('clamps excess parent segments at root', () => {
    expect(resolveMemberPath('/a', '../../../repo')).toBe('/repo');
    expect(resolveMemberPath('/a', '../../..')).toBe('/');
  });
});

describe('toStoredPath', () => {
  const fileDir = '/Users/dev/org/my-ws';

  it('returns relative POSIX paths when abs sits inside dirname(fileDir)', () => {
    expect(toStoredPath(fileDir, '/Users/dev/org/my-ws')).toBe('.');
    expect(toStoredPath(fileDir, '/Users/dev/org/my-ws/app/')).toBe('app');
    expect(toStoredPath(fileDir, '/Users/dev/org/my-ws/packages/ui')).toBe('packages/ui');
    expect(toStoredPath(fileDir, '/Users/dev/org/sibling-repo')).toBe('../sibling-repo');
    expect(toStoredPath(fileDir, '/Users/dev/org')).toBe('..');
  });

  it('returns normalised absolute path when abs is outside dirname(fileDir)', () => {
    expect(toStoredPath(fileDir, '/Users/dev/other/repo/')).toBe('/Users/dev/other/repo');
    expect(toStoredPath(fileDir, '/opt/shared')).toBe('/opt/shared');
  });

  it('does not confuse sibling directories sharing a string prefix', () => {
    // dirname(fileDir) is /Users/dev/org; /Users/dev/org-two is NOT under it.
    expect(toStoredPath(fileDir, '/Users/dev/org-two/repo')).toBe('/Users/dev/org-two/repo');
  });

  it('round-trips through resolveMemberPath', () => {
    const targets = [
      '/Users/dev/org/my-ws',
      '/Users/dev/org/my-ws/repo-a',
      '/Users/dev/org/sibling',
      '/Users/dev/org',
      '/Users/dev/other/repo-b',
      '/Users/dev/org-two/repo-c',
    ];
    for (const target of targets) {
      expect(resolveMemberPath(fileDir, toStoredPath(fileDir, target))).toBe(target);
    }
  });
});

describe('workspaceForCwd', () => {
  const makeWs = (
    id: string,
    folderPath: string,
    memberPaths: string[] = [],
  ): WorkspaceDescriptor => ({
    id,
    name: id,
    filePath: `${folderPath}/${id}.code-workspace`,
    folderPath,
    members: memberPaths.map((path) => ({ path, repoId: `repo:${path}`, missing: false })),
    icon: null,
    color: null,
  });

  it('returns null when workspaces or cwd is empty or unmatched', () => {
    expect(workspaceForCwd([], '/a/b')).toBeNull();
    expect(workspaceForCwd([makeWs('w1', '/a/foo')], '')).toBeNull();
    expect(workspaceForCwd([makeWs('w1', '/a/foo')], '/b/bar')).toBeNull();
  });

  it('matches on whole path segments only (/a/foo does not match /a/foobar)', () => {
    const workspaces = [makeWs('w1', '/a/foo', ['/a/bar'])];
    expect(workspaceForCwd(workspaces, '/a/foobar')).toBeNull();
    expect(workspaceForCwd(workspaces, '/a/foobar/sub')).toBeNull();
    expect(workspaceForCwd(workspaces, '/a/barbaz')).toBeNull();
    expect(workspaceForCwd(workspaces, '/a/foo')).toBe('w1');
    expect(workspaceForCwd(workspaces, '/a/foo/')).toBe('w1');
    expect(workspaceForCwd(workspaces, '/a/foo/nested/dir')).toBe('w1');
    expect(workspaceForCwd(workspaces, '/a/bar/src')).toBe('w1');
  });

  it('picks the workspace with the longest matching prefix across folderPath and member paths', () => {
    const outer = makeWs('outer', '/a', ['/a/shared']);
    const inner = makeWs('inner', '/b/ws', ['/a/shared/sub-repo']);
    expect(workspaceForCwd([outer, inner], '/a/other')).toBe('outer');
    expect(workspaceForCwd([outer, inner], '/a/shared/file')).toBe('outer');
    expect(workspaceForCwd([outer, inner], '/a/shared/sub-repo')).toBe('inner');
    expect(workspaceForCwd([outer, inner], '/a/shared/sub-repo/packages/app')).toBe('inner');
  });

  it('also accepts candidate objects with memberPaths arrays', () => {
    const candidates = [
      { id: 'ws-a', folderPath: '/work/a', memberPaths: ['/repos/alpha'] },
      { id: 'ws-b', folderPath: '/work/b', memberPaths: ['/repos/alpha/nested'] },
    ];
    expect(workspaceForCwd(candidates, '/repos/alpha/nested/src')).toBe('ws-b');
    expect(workspaceForCwd(candidates, '/repos/alpha/src')).toBe('ws-a');
  });
});
