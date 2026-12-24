import { workspaceForCwd, type TerminalSession } from '@midnite/studio-shared';

import type { TerminalWorkspace } from './host';

export type FolderGroup = {
  repoId: string;
  title: string;
  cwd: string;
  items: TerminalSession[];
};

export type WorkspaceGroup = {
  id: string;
  name: string;
  iconUrl: string | null;
  color: string | null;
  folders: FolderGroup[];
};

export type GroupedByWorkspace = {
  workspaces: WorkspaceGroup[];
  ungrouped: FolderGroup[];
};

const OTHER_GROUP = '__other__';

/** The collapse key of the "Loops" group — not a path, so it can never collide with a folder's. */
export const LOOPS_GROUP = '__loops__';

/** The collapse key of the read-only output tabs' group (Guardian action runs). */
export const OUTPUT_GROUP = '__output__';

/** Collapse key prefix for workspace accordions (`ws:<id>`), which can never collide with a folder path. */
export const WORKSPACE_GROUP_PREFIX = 'ws:';

export function workspaceCollapseKey(workspaceId: string): string {
  return `${WORKSPACE_GROUP_PREFIX}${workspaceId}`;
}

/** Normalize a folder path (strip trailing slashes while keeping `/`) and extract its basename. */
export function normalizeFolderPath(cwd: string): { key: string; label: string } | null {
  const trimmed = cwd.trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(/\/+$/, '') || '/';
  if (normalized === '/') return { key: '/', label: '/' };
  const slash = normalized.lastIndexOf('/');
  const label = slash >= 0 ? normalized.slice(slash + 1) : normalized;
  return { key: normalized, label: label || normalized };
}

/** Group sessions by their current folder (`liveCwd` if known, else `session.cwd`), falling back to `repoId`/`title`. */
export function groupSessionsByFolder(
  sessions: readonly TerminalSession[],
  liveCwd: Record<string, string>,
): FolderGroup[] {
  const byFolder = new Map<string, { title: string; cwd: string; items: TerminalSession[] }>();
  for (const session of sessions) {
    const currentCwd = liveCwd[session.id] ?? session.cwd;
    const folder = normalizeFolderPath(currentCwd);
    // No usable folder (a recovered row whose broker reported none): its repo, then one "Other" group —
    // a session is never dropped for lack of a place to put it.
    const key = folder ? folder.key : session.repoId || OTHER_GROUP;
    const title = folder ? folder.label : session.title || 'Other';
    const cwd = folder ? folder.key : session.cwd;
    const existing = byFolder.get(key);
    if (existing) existing.items.push(session);
    else byFolder.set(key, { title, cwd, items: [session] });
  }
  return [...byFolder.entries()].map(([repoId, { title, cwd, items }]) => ({
    repoId,
    title,
    cwd,
    items,
  }));
}

/**
 * Assign each folder group from {@link groupSessionsByFolder} to the workspace
 * {@link workspaceForCwd} returns for its `cwd`. Preserves first-encounter workspace
 * order so drag-reordering workspaces persists via session order. Workspaces with no
 * sessions are omitted.
 */
export function groupSessionsByWorkspace(
  folderGroups: readonly FolderGroup[],
  workspaces: readonly TerminalWorkspace[],
): GroupedByWorkspace {
  if (workspaces.length === 0) {
    return { workspaces: [], ungrouped: [...folderGroups] };
  }

  const byId = new Map(workspaces.map((ws) => [ws.id, ws]));
  const grouped = new Map<string, WorkspaceGroup>();
  const ungrouped: FolderGroup[] = [];

  for (const folder of folderGroups) {
    const wsId = folder.cwd ? workspaceForCwd(workspaces, folder.cwd) : null;
    const ws = wsId ? byId.get(wsId) : undefined;
    if (!ws) {
      ungrouped.push(folder);
      continue;
    }
    const existing = grouped.get(ws.id);
    if (existing) {
      existing.folders.push(folder);
    } else {
      grouped.set(ws.id, {
        id: ws.id,
        name: ws.name,
        iconUrl: ws.iconUrl,
        color: ws.color,
        folders: [folder],
      });
    }
  }

  return {
    workspaces: [...grouped.values()],
    ungrouped,
  };
}

/**
 * Flatten repo groups in `reorderedGroupIds` order into a session-id list,
 * preserving each group's internal session order.
 */
export function reorderSessionsByGroupOrder(
  repoGroups: readonly { repoId: string; items: readonly TerminalSession[] }[],
  reorderedGroupIds: readonly string[],
): string[] {
  const byGroupId = new Map(repoGroups.map((group) => [group.repoId, group]));
  return reorderedGroupIds.flatMap((groupId) =>
    (byGroupId.get(groupId)?.items ?? []).map((session) => session.id),
  );
}
