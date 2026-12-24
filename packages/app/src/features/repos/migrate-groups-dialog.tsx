import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import { LuFolderOpen, LuX } from 'react-icons/lu';

import type { RepoDescriptor } from '@midnite/studio-shared';

import { IconButton } from '../../components/icon-button';
import { Modal } from '../../components/modal';
import { bridge } from '../../services/bridge';
import { useRepos } from '../../services/queries';
import {
  commonParentDirectory,
  useLegacyRepoGroupsStore,
  workspaceFilePathInFolder,
  type LegacyRepoGroup,
} from '../../store/migrate-repo-groups';
import { useUiStore } from '../../store/ui-store';
import { WORKSPACE_COLORS } from './workspaces-section';
import {
  addRepoToWorkspace,
  createWorkspace,
  gitOpErrorMessage,
  openWorkspace,
  setWorkspaceMeta,
} from './workspaces-store';

const EMPTY_REPOS: RepoDescriptor[] = [];

type RowState = {
  checked: boolean;
  folderPath: string;
  folderTouched: boolean;
  done: boolean;
  error: string | null;
};

function memberReposForGroup(
  groupId: string,
  membership: Record<string, string>,
  reposById: Map<string, RepoDescriptor>,
): RepoDescriptor[] {
  const members: RepoDescriptor[] = [];
  for (const [repoId, gid] of Object.entries(membership)) {
    if (gid !== groupId) continue;
    const repo = reposById.get(repoId);
    if (repo) members.push(repo);
  }
  return members;
}

/**
 * One-time dialog shown after upgrading from `repoGroups` (Phase 155 Theme E).
 * Offers to convert each legacy group into a `.code-workspace` file on disk
 * (defaulting to the common parent directory of its member repos), or to skip
 * and discard the legacy groups.
 */
export function MigrateGroupsDialog() {
  const pending = useLegacyRepoGroupsStore((s) => s.pending);
  const clear = useLegacyRepoGroupsStore((s) => s.clear);
  const { data: repos = EMPTY_REPOS } = useRepos();

  const reposById = useMemo(() => new Map(repos.map((r) => [r.id, r])), [repos]);

  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pending) {
      setRows({});
      return;
    }
    setRows((prev) => {
      const next: Record<string, RowState> = {};
      for (const group of pending.groups) {
        const members = memberReposForGroup(group.id, pending.membership, reposById);
        const defaultFolder = commonParentDirectory(members.map((m) => m.path));
        const existing = prev[group.id];
        if (existing) {
          next[group.id] = {
            ...existing,
            folderPath: existing.folderTouched ? existing.folderPath : defaultFolder,
          };
        } else {
          next[group.id] = {
            checked: true,
            folderPath: defaultFolder,
            folderTouched: false,
            done: false,
            error: null,
          };
        }
      }
      return next;
    });
  }, [pending, reposById]);

  if (!pending) return null;

  const handleSkip = () => {
    if (busy) return;
    clear();
  };

  const updateRow = (groupId: string, patch: Partial<RowState>) => {
    setRows((prev) => {
      const current = prev[groupId];
      if (!current) return prev;
      return { ...prev, [groupId]: { ...current, ...patch } };
    });
  };

  const handlePickFolder = async (groupId: string) => {
    const picked = await bridge()?.repos.pickDirectory();
    if (!picked) return;
    updateRow(groupId, { folderPath: picked, folderTouched: true, error: null });
  };

  const applyCollapsedIfNeeded = (groupId: string, workspaceId: string) => {
    if (!pending.collapsed.includes(groupId)) return;
    const ui = useUiStore.getState();
    if (!ui.collapsedWorkspaces.includes(workspaceId)) {
      ui.toggleWorkspace(workspaceId);
    }
  };

  const handleCreate = async () => {
    if (busy) return;
    setBusy(true);
    let anyFailed = false;

    try {
      for (const group of pending.groups) {
        const row = rows[group.id];
        if (!row || !row.checked || row.done) continue;

        const folderPath = row.folderPath.trim();
        if (!folderPath) {
          updateRow(group.id, { error: 'Choose a folder for this workspace.' });
          anyFailed = true;
          continue;
        }

        const createRes = await createWorkspace(folderPath, group.name);
        if (!createRes.ok) {
          updateRow(group.id, {
            error: gitOpErrorMessage(createRes) ?? 'Failed to create workspace.',
          });
          anyFailed = true;
          continue;
        }

        const ws = createRes.value;
        const members = memberReposForGroup(group.id, pending.membership, reposById);
        let memberError: string | null = null;
        for (const member of members) {
          const addRes = await addRepoToWorkspace(ws.id, member.id);
          if (!addRes.ok) {
            memberError = gitOpErrorMessage(addRes) ?? `Failed to add ${member.name}.`;
            break;
          }
        }
        if (memberError) {
          updateRow(group.id, { error: memberError });
          anyFailed = true;
          continue;
        }

        if (group.color) {
          const metaRes = await setWorkspaceMeta(ws.id, { color: group.color });
          if (!metaRes.ok) {
            updateRow(group.id, {
              error: gitOpErrorMessage(metaRes) ?? 'Failed to set workspace colour.',
            });
            anyFailed = true;
            continue;
          }
        }

        applyCollapsedIfNeeded(group.id, ws.id);
        updateRow(group.id, { done: true, error: null });
      }
    } finally {
      setBusy(false);
    }

    if (!anyFailed) {
      clear();
    }
  };

  const handleOpenInstead = async (group: LegacyRepoGroup) => {
    const row = rows[group.id];
    if (!row || busy) return;
    const folderPath = row.folderPath.trim();
    if (!folderPath) return;

    setBusy(true);
    try {
      const filePath = workspaceFilePathInFolder(folderPath, group.name);
      const res = await openWorkspace(filePath);
      if (!res.ok) {
        updateRow(group.id, {
          error: gitOpErrorMessage(res) ?? 'Failed to open existing workspace.',
        });
        return;
      }
      if (res.value) {
        applyCollapsedIfNeeded(group.id, res.value.id);
      }
      const nextRows: Record<string, RowState> = {
        ...rows,
        [group.id]: { ...row, done: true, error: null },
      };
      setRows(nextRows);
      const remaining = pending.groups.some((g) => {
        const r = nextRows[g.id];
        return r && r.checked && !r.done;
      });
      if (!remaining) {
        clear();
      }
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <Modal
      open
      onClose={handleSkip}
      title="Groups are now Workspaces"
      size="md"
      testId="migrate-groups-dialog"
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <h2 className="text-sm font-semibold">Groups are now Workspaces</h2>
        <IconButton icon={LuX} label="Close" size="sm" onClick={handleSkip} disabled={busy} />
      </div>

      <div className="flex flex-col gap-3 p-4">
        <p className="text-xs text-muted-foreground">
          Repository groups have been replaced by VS Code-compatible{' '}
          <code className="font-mono text-[11px]">.code-workspace</code> files on disk. Choose a
          folder for each group you want to keep.
        </p>

        <div className="flex max-h-[320px] flex-col gap-2 overflow-y-auto pr-1">
          {pending.groups.map((group) => {
            const row = rows[group.id];
            if (!row) return null;
            const members = memberReposForGroup(group.id, pending.membership, reposById);
            const colorDef = group.color
              ? WORKSPACE_COLORS.find((c) => c.id === group.color)
              : undefined;

            return (
              <div
                key={group.id}
                data-testid={`migrate-group-row-${group.id}`}
                className="flex flex-col gap-2 rounded-md border border-border bg-muted/20 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs font-medium">
                    <input
                      type="checkbox"
                      checked={row.checked}
                      disabled={busy || row.done}
                      onChange={(e) => updateRow(group.id, { checked: e.target.checked })}
                      aria-label={`Include ${group.name}`}
                    />
                    {colorDef ? (
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: colorDef.swatch }}
                        aria-hidden
                      />
                    ) : null}
                    <span>{group.name}</span>
                  </label>
                  <span className="text-[11px] text-muted-foreground">
                    {row.done
                      ? 'Created'
                      : members.length === 0
                        ? 'No repositories'
                        : members.map((m) => m.name).join(', ')}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={row.folderPath}
                    disabled={busy || !row.checked || row.done}
                    onChange={(e) =>
                      updateRow(group.id, {
                        folderPath: e.target.value,
                        folderTouched: true,
                        error: null,
                      })
                    }
                    placeholder="Choose a folder…"
                    aria-label={`Folder for ${group.name}`}
                    className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 font-mono text-[11px] text-foreground disabled:opacity-50"
                  />
                  <button
                    type="button"
                    disabled={busy || !row.checked || row.done}
                    onClick={() => void handlePickFolder(group.id)}
                    aria-label={`Browse folder for ${group.name}`}
                    className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] font-medium hover:bg-muted disabled:opacity-50"
                  >
                    <LuFolderOpen className="h-3.5 w-3.5" aria-hidden />
                    <span>Browse…</span>
                  </button>
                </div>

                {row.error ? (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-red-500">
                    <p role="alert" className="min-w-0 flex-1">
                      {row.error}
                    </p>
                    {row.folderPath.trim() ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleOpenInstead(group)}
                        className="shrink-0 rounded border border-border px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted"
                      >
                        Open instead
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <p className="text-[11px] text-muted-foreground">
            Skipping will discard your legacy groups.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleSkip}
              className="rounded border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              Skip
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreate()}
              className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {busy ? 'Creating…' : 'Create workspaces'}
            </button>
          </div>
        </div>
      </div>
    </Modal>,
    document.body,
  );
}
