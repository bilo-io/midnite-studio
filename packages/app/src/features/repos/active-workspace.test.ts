import { describe, expect, it } from 'vitest';

import type { WorkspaceDescriptor } from '@midnite/studio-shared';

import {
  resolveActiveWorkspace,
  resolveTerminalWorkspaceTarget,
} from './active-workspace';

const makeWs = (overrides: Partial<WorkspaceDescriptor> = {}): WorkspaceDescriptor => ({
  id: 'ws-1',
  name: 'Midnite Suite',
  filePath: '/tmp/suite/Midnite.code-workspace',
  folderPath: '/tmp/suite',
  members: [],
  icon: null,
  color: null,
  error: null,
  ...overrides,
});

describe('resolveActiveWorkspace & resolveTerminalWorkspaceTarget', () => {
  it('returns the workspace folder and descriptor when active', () => {
    const ws = makeWs();
    const resolved = resolveActiveWorkspace('ws-1', [ws]);
    expect(resolved).toBe(ws);
    expect(resolveTerminalWorkspaceTarget(resolved, '/tmp/repo-a')).toEqual({
      cwd: '/tmp/suite',
      workspace: { id: 'ws-1', name: 'Midnite Suite' },
    });
  });

  it('falls back to the selected worktree when no workspace is active', () => {
    const ws = makeWs();
    const resolved = resolveActiveWorkspace(null, [ws]);
    expect(resolved).toBeNull();
    expect(resolveTerminalWorkspaceTarget(resolved, '/tmp/repo-a')).toEqual({
      cwd: '/tmp/repo-a',
      workspace: undefined,
    });
  });

  it('resolves a stale activeWorkspaceId to null and falls back to the worktree', () => {
    const ws = makeWs({ id: 'ws-2' });
    const resolved = resolveActiveWorkspace('ws-deleted', [ws]);
    expect(resolved).toBeNull();
    expect(resolveTerminalWorkspaceTarget(resolved, '/tmp/repo-a')).toEqual({
      cwd: '/tmp/repo-a',
      workspace: undefined,
    });
  });
});
