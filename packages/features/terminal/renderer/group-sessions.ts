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
  folderPath: string;
  iconUrl: string | null;
  color: string | null;
  /** Listed whether or not it has sessions. */
  pinned: boolean;
  folders: FolderGroup[];
};

export type GroupedByWorkspace = {
  workspaces: WorkspaceGroup[];
  ungrouped: FolderGroup[];
};

const OTHER_GROUP = '__other__';

/** The collapse key of the "Loops" group — not a path, so it can never collide with a folder's. */
export const LOOPS_GROUP = '__loops__';

/** The collapse key of the "Graphs" group, which holds one nested group per run. */
export const GRAPHS_GROUP = '__graphs__';

/** The collapse key of one graph run inside {@link GRAPHS_GROUP}. */
export function graphRunCollapseKey(run: { workflowId: string; runId: string }): string {
  return `graph:${run.workflowId}:${run.runId}`;
}

/** The collapse key of the read-only output tabs' group (Guardian action runs). */
export const OUTPUT_GROUP = '__output__';

/** Collapse key prefix for workspace accordions (`ws:<id>`), which can never collide with a folder path. */
export const WORKSPACE_GROUP_PREFIX = 'ws:';

export function workspaceCollapseKey(workspaceId: string): string {
  return `${WORKSPACE_GROUP_PREFIX}${workspaceId}`;
}

export type GraphRunGroup = {
  workflowId: string;
  runId: string;
  items: TerminalSession[];
};

/** Whether a graph run's `agent`/`script` node started this session. */
export function isGraphSession(session: Pick<TerminalSession, 'workflowRunRef'>): boolean {
  return session.workflowRunRef !== undefined;
}

/** One group per graph run, newest run first; a run's rows keep the list's own order, so dragging them sticks. */
export function groupSessionsByGraphRun(sessions: readonly TerminalSession[]): GraphRunGroup[] {
  const byRun = new Map<string, GraphRunGroup & { startedAt: number }>();
  for (const session of sessions) {
    const ref = session.workflowRunRef;
    if (!ref) continue;
    const key = graphRunCollapseKey(ref);
    const existing = byRun.get(key);
    if (existing) {
      existing.items.push(session);
      existing.startedAt = Math.min(existing.startedAt, session.createdAt);
    } else {
      byRun.set(key, { workflowId: ref.workflowId, runId: ref.runId, items: [session], startedAt: session.createdAt });
    }
  }
  return [...byRun.values()]
    .sort((a, b) => b.startedAt - a.startedAt)
    .map(({ workflowId, runId, items }) => ({ workflowId, runId, items }));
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
 * {@link workspaceForCwd} returns for its `cwd`.
 *
 * Pinned workspaces come first, in `pinnedIds` order, and are listed even with no
 * sessions. The rest keep first-encounter order, so drag-reordering them persists via
 * session order, and are omitted once their last session closes. A pin whose workspace
 * no longer exists is skipped.
 */
export function groupSessionsByWorkspace(
  folderGroups: readonly FolderGroup[],
  workspaces: readonly TerminalWorkspace[],
  pinnedIds: readonly string[] = [],
): GroupedByWorkspace {
  if (workspaces.length === 0) {
    return { workspaces: [], ungrouped: [...folderGroups] };
  }

  const byId = new Map(workspaces.map((ws) => [ws.id, ws]));
  const grouped = new Map<string, WorkspaceGroup>();
  const ungrouped: FolderGroup[] = [];
  const addGroup = (ws: TerminalWorkspace, pinned: boolean): WorkspaceGroup => {
    const group: WorkspaceGroup = {
      id: ws.id,
      name: ws.name,
      folderPath: ws.folderPath,
      iconUrl: ws.iconUrl,
      color: ws.color,
      pinned,
      folders: [],
    };
    grouped.set(ws.id, group);
    return group;
  };

  for (const id of pinnedIds) {
    const ws = byId.get(id);
    if (ws && !grouped.has(id)) addGroup(ws, true);
  }

  for (const folder of folderGroups) {
    const wsId = folder.cwd ? workspaceForCwd(workspaces, folder.cwd) : null;
    const ws = wsId ? byId.get(wsId) : undefined;
    if (!ws) {
      ungrouped.push(folder);
      continue;
    }
    (grouped.get(ws.id) ?? addGroup(ws, false)).folders.push(folder);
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
