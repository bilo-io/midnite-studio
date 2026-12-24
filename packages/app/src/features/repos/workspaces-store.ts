import { useEffect } from 'react';
import { create } from 'zustand';

import {
  failure,
  mstudioImageUrl,
  type GitOpResult,
  type RepoDescriptor,
  type WorkspaceDescriptor,
} from '@midnite/studio-shared';

import { bridge } from '../../services/bridge';

export type WorkspacesState = {
  workspaces: WorkspaceDescriptor[];
  hydrated: boolean;
  setWorkspaces: (workspaces: WorkspaceDescriptor[]) => void;
  upsertWorkspace: (workspace: WorkspaceDescriptor) => void;
  removeWorkspace: (id: string) => void;
  hydrate: () => Promise<void>;
  reset: () => void;
};

/**
 * Non-persisted Zustand slice for `.code-workspace` descriptors (Phase 155 Theme B).
 *
 * The `.code-workspace` files on disk (indexed by main's `workspaces.json`) are the
 * source of truth: this store hydrates from `workspaces.list()` and stays current
 * via `workspaces.onChanged(...)` push events.
 */
export const useWorkspacesStore = create<WorkspacesState>()((set) => ({
  workspaces: [],
  hydrated: false,

  setWorkspaces: (workspaces) => set({ workspaces, hydrated: true }),

  upsertWorkspace: (workspace) =>
    set((state) => {
      const idx = state.workspaces.findIndex((w) => w.id === workspace.id);
      if (idx === -1) {
        return { workspaces: [...state.workspaces, workspace], hydrated: true };
      }
      const next = [...state.workspaces];
      next[idx] = workspace;
      return { workspaces: next, hydrated: true };
    }),

  removeWorkspace: (id) =>
    set((state) => ({
      workspaces: state.workspaces.filter((w) => w.id !== id),
    })),

  hydrate: async () => {
    const api = bridge()?.workspaces;
    if (!api) return;
    const res = await api.list();
    if (res.ok) {
      set({ workspaces: res.value, hydrated: true });
    }
  },

  reset: () => set({ workspaces: [], hydrated: false }),
}));

/**
 * Hydrate the workspace list on mount and subscribe to main's `onChanged` push.
 */
export function useWorkspacesSync(): void {
  useEffect(() => {
    const api = bridge()?.workspaces;
    if (!api) return;
    void useWorkspacesStore.getState().hydrate();
    const unsub = api.onChanged((workspaces) => {
      useWorkspacesStore.getState().setWorkspaces(workspaces);
    });
    return unsub;
  }, []);
}

/**
 * Return `workspaces` ordered by `order` (persisted `workspaceOrder`),
 * appending any workspace whose id is not yet in `order` at the end.
 */
export function orderWorkspaces(
  workspaces: readonly WorkspaceDescriptor[],
  order: readonly string[],
): WorkspaceDescriptor[] {
  if (order.length === 0) return [...workspaces];
  const byId = new Map(workspaces.map((w) => [w.id, w]));
  const result: WorkspaceDescriptor[] = [];
  for (const id of order) {
    const ws = byId.get(id);
    if (ws) {
      result.push(ws);
      byId.delete(id);
    }
  }
  for (const ws of byId.values()) {
    result.push(ws);
  }
  return result;
}

function findContainingRepo(
  absPath: string,
  workspace: WorkspaceDescriptor,
  repos: readonly RepoDescriptor[],
): { repoId: string; relPath: string } | null {
  const normTarget = absPath.replaceAll('\\', '/');
  for (const member of workspace.members) {
    if (!member.repoId) continue;
    const base = member.path.replaceAll('\\', '/').replace(/\/+$/, '');
    if (normTarget.startsWith(`${base}/`)) {
      return { repoId: member.repoId, relPath: normTarget.slice(base.length + 1) };
    }
  }
  for (const repo of repos) {
    const base = repo.path.replaceAll('\\', '/').replace(/\/+$/, '');
    if (normTarget.startsWith(`${base}/`)) {
      return { repoId: repo.id, relPath: normTarget.slice(base.length + 1) };
    }
  }
  return null;
}

/**
 * Resolve a workspace's `icon` path to a jailed `mstudio-file://` URL when the
 * image sits inside an open repository, or `null` otherwise (falls back to `LuLayers`).
 */
export function resolveWorkspaceIconUrl(
  workspace: WorkspaceDescriptor,
  repos: readonly RepoDescriptor[],
): string | null {
  if (!workspace.icon) return null;
  const hit = findContainingRepo(workspace.icon, workspace, repos);
  if (!hit) return null;
  return mstudioImageUrl('repo', hit.repoId, hit.relPath);
}

/**
 * Resolve a `.code-workspace` file path to `{ repoId, relPath }` for
 * `shell.showItemInFolder` when it sits inside an open repository, or `null`.
 */
export function resolveWorkspaceFileInRepo(
  workspace: WorkspaceDescriptor,
  repos: readonly RepoDescriptor[],
): { repoId: string; relPath: string } | null {
  return findContainingRepo(workspace.filePath, workspace, repos);
}

const NO_BRIDGE = (): GitOpResult<never> => failure('Workspace bridge is not available.');

export type AnyGitOpResult = GitOpResult | GitOpResult<unknown>;

export function gitOpErrorMessage(res: AnyGitOpResult): string | null {
  if (res.ok) return null;
  return res.kind === 'error' ? res.message : `Operation failed (${res.kind}).`;
}

export async function createWorkspace(
  folderPath: string,
  name: string,
): Promise<GitOpResult<WorkspaceDescriptor>> {
  const api = bridge()?.workspaces;
  if (!api) return NO_BRIDGE();
  const res = await api.create({ folderPath, name });
  if (res.ok) useWorkspacesStore.getState().upsertWorkspace(res.value);
  return res;
}

export async function openWorkspace(
  filePath?: string,
): Promise<GitOpResult<WorkspaceDescriptor | null>> {
  const api = bridge()?.workspaces;
  if (!api) return NO_BRIDGE();
  const res = await api.open(filePath ? { filePath } : undefined);
  if (res.ok && res.value) useWorkspacesStore.getState().upsertWorkspace(res.value);
  return res;
}

export async function forgetWorkspace(id: string): Promise<GitOpResult> {
  const api = bridge()?.workspaces;
  if (!api) return NO_BRIDGE();
  const res = await api.forget({ id });
  if (res.ok) useWorkspacesStore.getState().removeWorkspace(id);
  return res;
}

export async function deleteWorkspace(id: string): Promise<GitOpResult> {
  const api = bridge()?.workspaces;
  if (!api) return NO_BRIDGE();
  const res = await api.delete({ id });
  if (res.ok) useWorkspacesStore.getState().removeWorkspace(id);
  return res;
}

export async function renameWorkspace(
  id: string,
  name: string,
): Promise<GitOpResult<WorkspaceDescriptor>> {
  const api = bridge()?.workspaces;
  if (!api) return NO_BRIDGE();
  const res = await api.rename({ id, name });
  if (res.ok) useWorkspacesStore.getState().upsertWorkspace(res.value);
  return res;
}

export async function setWorkspaceMeta(
  id: string,
  meta: { icon?: string | null; color?: string | null },
): Promise<GitOpResult<WorkspaceDescriptor>> {
  const api = bridge()?.workspaces;
  if (!api) return NO_BRIDGE();
  const res = await api.setMeta({ id, ...meta });
  if (res.ok) useWorkspacesStore.getState().upsertWorkspace(res.value);
  return res;
}

export async function addRepoToWorkspace(
  id: string,
  repoId: string,
): Promise<GitOpResult<WorkspaceDescriptor>> {
  const api = bridge()?.workspaces;
  if (!api) return NO_BRIDGE();
  const res = await api.addRepo({ id, repoId });
  if (res.ok) useWorkspacesStore.getState().upsertWorkspace(res.value);
  return res;
}

export async function removeRepoFromWorkspace(
  id: string,
  repoId: string,
): Promise<GitOpResult<WorkspaceDescriptor>> {
  const api = bridge()?.workspaces;
  if (!api) return NO_BRIDGE();
  const res = await api.removeRepo({ id, repoId });
  if (res.ok) useWorkspacesStore.getState().upsertWorkspace(res.value);
  return res;
}

export async function pickWorkspaceIcon(
  id: string,
): Promise<GitOpResult<WorkspaceDescriptor | null>> {
  const api = bridge()?.workspaces;
  if (!api) return NO_BRIDGE();
  const res = await api.pickIcon({ id });
  if (res.ok && res.value) useWorkspacesStore.getState().upsertWorkspace(res.value);
  return res;
}
