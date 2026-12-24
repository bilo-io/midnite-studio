import type { WorkspaceDescriptor } from '@midnite/studio-shared';

/**
 * Resolve `activeWorkspaceId` against the live `workspaces` list at read time.
 *
 * A stale id (for example a workspace removed from disk between sessions) reads
 * as `null` without mutating the persisted `activeWorkspaceId` in `ui-store`.
 */
export function resolveActiveWorkspace(
  activeWorkspaceId: string | null,
  workspaces: readonly WorkspaceDescriptor[],
): WorkspaceDescriptor | null {
  if (!activeWorkspaceId) return null;
  return workspaces.find((ws) => ws.id === activeWorkspaceId) ?? null;
}

/**
 * Compute the `<TerminalPanel>` `cwd` and `workspace` props from the resolved
 * active workspace and the fallback worktree path.
 */
export function resolveTerminalWorkspaceTarget(
  activeWorkspace: WorkspaceDescriptor | null,
  fallbackCwd: string | null,
): {
  cwd: string | null;
  workspace: { id: string; name: string } | undefined;
} {
  if (!activeWorkspace) {
    return { cwd: fallbackCwd, workspace: undefined };
  }
  return {
    cwd: activeWorkspace.folderPath,
    workspace: { id: activeWorkspace.id, name: activeWorkspace.name },
  };
}
