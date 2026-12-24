import { create } from 'zustand';

export type LegacyRepoGroup = {
  id: string;
  name: string;
  color?: string;
};

export type LegacyRepoGroupsMigration = {
  groups: LegacyRepoGroup[];
  membership: Record<string, string>;
  collapsed: string[];
};

type LegacyRepoGroupsState = {
  pending: LegacyRepoGroupsMigration | null;
  setPending: (migration: LegacyRepoGroupsMigration) => void;
  clear: () => void;
};

/**
 * In-memory holder for legacy `repoGroups` captured during `ui-store` v44 -> v45
 * migration so the one-time "Groups are now Workspaces" dialog can offer to
 * convert them even though the three keys are deleted from `PersistedUi`.
 */
export const useLegacyRepoGroupsStore = create<LegacyRepoGroupsState>()((set) => ({
  pending: null,
  setPending: (pending) => set({ pending }),
  clear: () => set({ pending: null }),
}));

function isLegacyGroup(value: unknown): value is LegacyRepoGroup {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.id === 'string' &&
    rec.id.length > 0 &&
    typeof rec.name === 'string' &&
    rec.name.trim().length > 0 &&
    (rec.color === undefined || typeof rec.color === 'string')
  );
}

/**
 * Strip `repoGroups`, `repoGroupMembership`, and `collapsedRepoGroups` from a
 * persisted `ui-store` blob without touching any other key. When `repoGroups`
 * is non-empty, returns the captured groups/membership/collapsed state for the
 * one-time migration dialog.
 */
export function migrateRepoGroups(state: Record<string, unknown>): {
  state: Record<string, unknown>;
  captured: LegacyRepoGroupsMigration | null;
} {
  const rawGroups = state.repoGroups;
  const rawMembership = state.repoGroupMembership;
  const rawCollapsed = state.collapsedRepoGroups;

  const groups: LegacyRepoGroup[] = Array.isArray(rawGroups)
    ? rawGroups.filter(isLegacyGroup).map((g) => ({
        id: g.id,
        name: g.name,
        ...(g.color !== undefined ? { color: g.color } : {}),
      }))
    : [];

  let captured: LegacyRepoGroupsMigration | null = null;
  if (groups.length > 0) {
    const membership: Record<string, string> = {};
    if (rawMembership && typeof rawMembership === 'object' && !Array.isArray(rawMembership)) {
      for (const [repoId, groupId] of Object.entries(rawMembership as Record<string, unknown>)) {
        if (typeof groupId === 'string' && groupId.length > 0) {
          membership[repoId] = groupId;
        }
      }
    }
    const collapsed = Array.isArray(rawCollapsed)
      ? rawCollapsed.filter((id): id is string => typeof id === 'string')
      : [];
    captured = { groups, membership, collapsed };
  }

  delete state.repoGroups;
  delete state.repoGroupMembership;
  delete state.collapsedRepoGroups;

  return { state, captured };
}

function normalizeSlash(raw: string): string {
  const posix = raw.replaceAll('\\', '/').replace(/\/+$/, '');
  return posix === '' && raw.startsWith('/') ? '/' : posix;
}

function parentDirOf(raw: string): string {
  const norm = normalizeSlash(raw);
  if (norm === '' || norm === '/') return norm;
  const idx = norm.lastIndexOf('/');
  if (idx < 0) return '';
  if (idx === 0) return '/';
  const parent = norm.slice(0, idx);
  // Preserve `C:/` when splitting a Windows drive-root child like `C:/foo`.
  return /^[A-Za-z]:$/.test(parent) ? `${parent}/` : parent;
}

/**
 * Compute the longest common parent directory across a set of repository paths.
 * For a single repository `/a/b/repo`, returns its parent `/a/b`.
 */
export function commonParentDirectory(paths: readonly string[]): string {
  const parents = paths.map(parentDirOf).filter((p) => p.length > 0);
  if (parents.length === 0) return '';

  const splitSegments = (dir: string): { root: string; segments: string[] } => {
    if (dir.startsWith('/')) {
      return { root: '/', segments: dir.slice(1).split('/').filter(Boolean) };
    }
    const driveMatch = /^([A-Za-z]:)(?:\/(.*))?$/.exec(dir);
    if (driveMatch) {
      return {
        root: `${driveMatch[1]}/`,
        segments: (driveMatch[2] ?? '').split('/').filter(Boolean),
      };
    }
    return { root: '', segments: dir.split('/').filter(Boolean) };
  };

  const firstParent = parents[0];
  if (!firstParent) return '';

  const first = splitSegments(firstParent);
  let sharedLen = first.segments.length;

  for (let i = 1; i < parents.length; i += 1) {
    const nextParent = parents[i];
    if (!nextParent) continue;
    const next = splitSegments(nextParent);
    if (next.root !== first.root) return '';
    const limit = Math.min(sharedLen, next.segments.length);
    let j = 0;
    while (j < limit && first.segments[j] === next.segments[j]) {
      j += 1;
    }
    sharedLen = j;
  }

  const joined = first.segments.slice(0, sharedLen).join('/');
  if (first.root === '/') return joined ? `/${joined}` : '/';
  return `${first.root}${joined}`;
}

export function workspaceFilePathInFolder(folderPath: string, name: string): string {
  const base = normalizeSlash(folderPath);
  const stem = name.trim();
  return base === '/' ? `/${stem}.code-workspace` : `${base}/${stem}.code-workspace`;
}
