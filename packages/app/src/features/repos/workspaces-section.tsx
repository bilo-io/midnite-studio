import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';

import { useDroppable } from '@dnd-kit/core';
import {
  LuCheck,
  LuChevronRight,
  LuChevronsDownUp,
  LuChevronsUpDown,
  LuCloudDownload,
  LuEllipsisVertical,
  LuFolderMinus,
  LuFolderOpen,
  LuFolderPlus,
  LuFolderX,
  LuGripVertical,
  LuImage,
  LuImageOff,
  LuLayers,
  LuPalette,
  LuPencil,
  LuStar,
  LuTrash2,
  LuX,
} from 'react-icons/lu';

import { Collapse } from '@bilo-io/ui';
import type { RepoDescriptor, WorkspaceDescriptor, WorkspaceMember } from '@midnite/studio-shared';

import { useDialogs } from '../../components/dialog-host';
import { IconButton } from '../../components/icon-button';
import { useSortableRow } from '../../components/sortable-list';
import { Tooltip } from '../../components/tooltip';
import { bridge } from '../../services/bridge';
import { useUiStore } from '../../store/ui-store';
import {
  addRepoToWorkspace,
  type AnyGitOpResult,
  createWorkspace,
  deleteWorkspace,
  forgetWorkspace,
  gitOpErrorMessage,
  openWorkspace,
  pickWorkspaceIcon,
  renameWorkspace,
  resolveWorkspaceFileInRepo,
  resolveWorkspaceIconUrl,
  setWorkspaceMeta,
} from './workspaces-store';

export type WorkspaceColorDef = {
  id: string;
  label: string;
  swatch: string;
  textColor: string;
  pillClass: string;
};

export type RepoGroupColorDef = WorkspaceColorDef;

export const WORKSPACE_COLORS: readonly WorkspaceColorDef[] = [
  {
    id: 'red',
    label: 'Red',
    swatch: '#ef4444',
    textColor: '#ffffff',
    pillClass: 'bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/30',
  },
  {
    id: 'orange',
    label: 'Orange',
    swatch: '#f97316',
    textColor: '#ffffff',
    pillClass: 'bg-orange-500/20 text-orange-600 dark:text-orange-400 border border-orange-500/30',
  },
  {
    id: 'yellow',
    label: 'Yellow',
    swatch: '#eab308',
    textColor: '#000000',
    pillClass: 'bg-yellow-500/20 text-yellow-600 dark:text-yellow-400 border border-yellow-500/30',
  },
  {
    id: 'green',
    label: 'Green',
    swatch: '#10b981',
    textColor: '#ffffff',
    pillClass:
      'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30',
  },
  {
    id: 'cyan',
    label: 'Cyan',
    swatch: '#06b6d4',
    textColor: '#ffffff',
    pillClass: 'bg-cyan-500/20 text-cyan-600 dark:text-cyan-400 border border-cyan-500/30',
  },
  {
    id: 'blue',
    label: 'Blue',
    swatch: '#3b82f6',
    textColor: '#ffffff',
    pillClass: 'bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/30',
  },
  {
    id: 'purple',
    label: 'Purple',
    swatch: '#a855f7',
    textColor: '#ffffff',
    pillClass: 'bg-purple-500/20 text-purple-600 dark:text-purple-400 border border-purple-500/30',
  },
  {
    id: 'pink',
    label: 'Pink',
    swatch: '#ec4899',
    textColor: '#ffffff',
    pillClass: 'bg-pink-500/20 text-pink-600 dark:text-pink-400 border border-pink-500/30',
  },
];

export const REPO_GROUP_COLORS = WORKSPACE_COLORS;

function basenameOf(path: string): string {
  const trimmed = path.replaceAll('\\', '/').replace(/\/+$/, '');
  const idx = trimmed.lastIndexOf('/');
  return idx >= 0 ? trimmed.slice(idx + 1) || trimmed : trimmed;
}

function ColorGlyph({ style }: { style?: CSSProperties }) {
  return (
    <span
      aria-hidden
      className="h-3 w-3 rounded-full shrink-0 border border-black/10 dark:border-white/10"
      style={{ backgroundColor: 'currentColor', ...style }}
    />
  );
}

function NoneGlyph() {
  return (
    <span
      aria-hidden
      className="h-3 w-3 rounded-full shrink-0 border border-dashed border-muted-foreground/60 bg-transparent"
    />
  );
}

export function workspaceSortableId(id: string): string {
  return `ws:${id}`;
}

export function workspaceDropId(id: string): string {
  return `ws-drop:${id}`;
}

// ── Workspace accordion header ────────────────────────────────────────────────

export function WorkspaceHeader({
  workspace,
  repos = [],
  repoCount,
  open,
  active: activeProp,
  onToggle,
  onToggleActive,
  onToggleCollapseAll,
  allCollapsed,
  onFetchAll,
  isFetching,
  onError,
}: {
  workspace: WorkspaceDescriptor;
  repos?: readonly RepoDescriptor[];
  repoCount: number;
  open: boolean;
  active?: boolean;
  onToggle: () => void;
  onToggleActive?: () => void;
  onToggleCollapseAll?: () => void;
  allCollapsed?: boolean;
  onFetchAll?: () => void;
  isFetching?: boolean;
  onError?: (message: string) => void;
}) {
  const storeActive = useUiStore((s) => s.activeWorkspaceId === workspace.id);
  const setActiveWorkspace = useUiStore((s) => s.setActiveWorkspace);
  const active = activeProp ?? storeActive;
  const handleToggleActive = () => {
    if (onToggleActive) {
      onToggleActive();
      return;
    }
    setActiveWorkspace(active ? null : workspace.id);
  };
  const drag = useSortableRow(workspaceSortableId(workspace.id));
  const drop = useDroppable({
    id: workspaceDropId(workspace.id),
    data: { type: 'workspace-drop', workspaceId: workspace.id },
  });
  const dialogs = useDialogs();

  const iconUrl = resolveWorkspaceIconUrl(workspace, repos);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [iconUrl]);

  const colorDef = WORKSPACE_COLORS.find((c) => c.id === workspace.color);
  const fileInRepo = resolveWorkspaceFileInRepo(workspace, repos);

  const reportError = (res: AnyGitOpResult) => {
    const msg = gitOpErrorMessage(res);
    if (msg) onError?.(msg);
  };

  const openMenu = (at: { clientX: number; clientY: number }) => {
    dialogs.openMenu(at, [
      active
        ? {
            label: 'Deactivate',
            icon: LuX,
            onSelect: handleToggleActive,
          }
        : {
            label: 'Activate',
            icon: LuCheck,
            onSelect: handleToggleActive,
          },
      { type: 'separator' },
      {
        label: 'Rename…',
        icon: LuPencil,
        onSelect: () => {
          dialogs.prompt({
            title: 'Rename workspace',
            label: 'Workspace name',
            initialValue: workspace.name,
            confirmLabel: 'Rename',
            onConfirm: (name) => {
              void renameWorkspace(workspace.id, name).then(reportError);
            },
          });
        },
      },
      {
        label: 'Colour',
        icon: LuPalette,
        submenu: [
          {
            label: 'None',
            icon: NoneGlyph,
            onSelect: () => {
              void setWorkspaceMeta(workspace.id, { color: null }).then(reportError);
            },
          },
          ...WORKSPACE_COLORS.map((c) => ({
            label: c.label,
            icon: ColorGlyph,
            iconStyle: { color: c.swatch },
            onSelect: () => {
              void setWorkspaceMeta(workspace.id, { color: c.id }).then(reportError);
            },
          })),
        ],
      },
      {
        label: 'Set icon…',
        icon: LuImage,
        onSelect: () => {
          void pickWorkspaceIcon(workspace.id).then(reportError);
        },
      },
      {
        label: 'Clear icon',
        icon: LuImageOff,
        disabled: !workspace.icon,
        onSelect: () => {
          void setWorkspaceMeta(workspace.id, { icon: null }).then(reportError);
        },
      },
      { type: 'separator' },
      {
        label: 'Reveal file in Finder',
        icon: LuFolderOpen,
        disabled: !fileInRepo,
        ...(!fileInRepo ? { disabledReason: 'Workspace file is outside open repositories' } : {}),
        onSelect: () => {
          if (!fileInRepo) return;
          void bridge()?.shell.showItemInFolder({
            scope: 'repo',
            repoId: fileInRepo.repoId,
            relPath: fileInRepo.relPath,
          });
        },
      },
      {
        label: 'Remove from Studio',
        icon: LuFolderMinus,
        onSelect: () => {
          void forgetWorkspace(workspace.id).then(reportError);
        },
      },
      {
        label: 'Delete workspace file…',
        icon: LuTrash2,
        danger: true,
        onSelect: () => {
          dialogs.confirm({
            title: 'Delete workspace file',
            body: `Move "${workspace.filePath}" to the Trash? The repositories themselves are untouched.`,
            confirmLabel: 'Move to Trash',
            danger: true,
            blastRadius: null,
            onConfirm: () => {
              void deleteWorkspace(workspace.id).then(reportError);
            },
          });
        },
      },
    ]);
  };

  const bgStyle = colorDef
    ? ({
        '--group-bg': `${colorDef.swatch}20`,
        '--group-bg-hover': `${colorDef.swatch}40`,
        backgroundColor: 'var(--group-bg)',
      } as CSSProperties)
    : undefined;

  return (
    <div
      ref={(node) => {
        drag.setNodeRef(node);
        drop.setNodeRef(node);
      }}
      style={{ ...drag.style, ...bgStyle }}
      onContextMenu={(event) => {
        event.preventDefault();
        openMenu(event);
      }}
      className={`group flex h-7 items-center gap-1 border-t border-border/60 border-l-2 ${
        active ? 'border-l-primary' : 'border-l-transparent'
      } ${
        colorDef ? 'transition-colors hover:bg-[var(--group-bg-hover)]' : 'bg-background'
      } ${drop.isOver ? 'ring-1 ring-primary bg-primary/10' : ''} px-1 pr-2 ${
        drag.isDragging ? 'opacity-80' : ''
      }`}
    >
      {/* Drag handle */}
      <span
        {...drag.attributes}
        {...drag.listeners}
        aria-label={`Reorder workspace ${workspace.name}`}
        title="Drag to reorder"
        className="shrink-0 cursor-grab text-muted-foreground/40 opacity-0 transition-opacity hover:text-muted-foreground focus-visible:opacity-100 group-hover:opacity-100 active:cursor-grabbing"
      >
        <LuGripVertical aria-hidden className="h-3.5 w-3.5" />
      </span>

      {/* Collapse toggle */}
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={open ? `Collapse ${workspace.name}` : `Expand ${workspace.name}`}
        className="flex h-5 w-4 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
      >
        <LuChevronRight
          aria-hidden
          className={`h-3 w-3 shrink-0 transition-transform duration-150 ease-in-out ${
            open ? 'rotate-90' : ''
          }`}
        />
      </button>

      {/* Activate toggle */}
      <button
        type="button"
        onClick={handleToggleActive}
        aria-pressed={active}
        className="flex min-w-0 flex-1 items-center gap-1.5 rounded text-left transition-colors hover:text-foreground"
      >
        {iconUrl && !imgError ? (
          <img
            src={iconUrl}
            alt=""
            onError={() => setImgError(true)}
            className="h-3.5 w-3.5 shrink-0 rounded-sm object-cover"
          />
        ) : (
          <LuLayers
            aria-hidden
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            style={colorDef ? { color: colorDef.swatch } : undefined}
          />
        )}
        {colorDef ? (
          <span
            data-testid={`workspace-pill-${workspace.id}`}
            style={{
              backgroundColor: colorDef.swatch,
              color: colorDef.textColor,
            }}
            className="inline-flex items-center justify-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider shadow-xs select-none"
          >
            {workspace.name}
          </span>
        ) : (
          <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {workspace.name}
          </span>
        )}
        <span className="text-[11px] tabular-nums text-muted-foreground/70">{repoCount}</span>
      </button>

      {active ? (
        <span
          data-testid={`workspace-active-pill-${workspace.id}`}
          className="shrink-0 rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium leading-none text-primary"
        >
          Active
        </span>
      ) : null}

      {/* Workspace Collapse / Expand All toggle */}
      {onToggleCollapseAll ? (
        <IconButton
          icon={allCollapsed ? LuChevronsUpDown : LuChevronsDownUp}
          label={
            allCollapsed
              ? `Expand all repositories in ${workspace.name}`
              : `Collapse all repositories in ${workspace.name}`
          }
          size="sm"
          disabled={repoCount === 0}
          disabledReason="No repositories in this workspace"
          className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
          onClick={(event) => {
            event.stopPropagation();
            onToggleCollapseAll();
          }}
        />
      ) : null}

      {/* Workspace Fetch All button */}
      {onFetchAll ? (
        <IconButton
          icon={LuCloudDownload}
          label={`Fetch all repositories in ${workspace.name}`}
          size="sm"
          busy={isFetching}
          disabled={repoCount === 0}
          disabledReason="No repositories in this workspace"
          className={
            isFetching
              ? 'opacity-100'
              : 'opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100'
          }
          onClick={(event) => {
            event.stopPropagation();
            onFetchAll();
          }}
        />
      ) : null}

      {/* Context menu ellipsis */}
      <IconButton
        icon={LuEllipsisVertical}
        label={`Actions for workspace ${workspace.name}`}
        size="sm"
        className="opacity-0 transition-opacity group-hover:opacity-100"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          openMenu({
            clientX: event.clientX || rect.left,
            clientY: event.clientY || rect.bottom,
          });
        }}
      />
    </div>
  );
}

// ── Missing member row ────────────────────────────────────────────────────────

export function MissingWorkspaceMemberRow({ member }: { member: WorkspaceMember }) {
  return (
    <Tooltip label={`Not a repository: ${member.path}`}>
      <div
        data-testid="workspace-missing-member"
        className="flex h-8 items-center gap-1.5 border-t border-border/60 pl-6 pr-2 text-sm text-muted-foreground opacity-50"
      >
        <LuFolderX aria-hidden className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{basenameOf(member.path)}</span>
      </div>
    </Tooltip>
  );
}

// ── Workspace accordion item ──────────────────────────────────────────────────

export function WorkspaceItem({
  workspace,
  repos,
  memberCount,
  onToggleCollapseAll,
  allCollapsed,
  onFetchAll,
  isFetching,
  onError,
  children,
}: {
  workspace: WorkspaceDescriptor;
  repos?: readonly RepoDescriptor[];
  memberCount: number;
  onToggleCollapseAll?: () => void;
  allCollapsed?: boolean;
  onFetchAll?: () => void;
  isFetching?: boolean;
  onError?: (message: string) => void;
  children: ReactNode;
}) {
  const collapsed = useUiStore((s) => s.collapsedWorkspaces.includes(workspace.id));
  const toggleWorkspace = useUiStore((s) => s.toggleWorkspace);
  const active = useUiStore((s) => s.activeWorkspaceId === workspace.id);
  const setActiveWorkspace = useUiStore((s) => s.setActiveWorkspace);
  const open = !collapsed;

  const bodyId = `workspace-body-${workspace.id}`;

  return (
    <section>
      <WorkspaceHeader
        workspace={workspace}
        repos={repos}
        repoCount={memberCount}
        open={open}
        active={active}
        onToggle={() => toggleWorkspace(workspace.id)}
        onToggleActive={() => setActiveWorkspace(active ? null : workspace.id)}
        onToggleCollapseAll={onToggleCollapseAll}
        allCollapsed={allCollapsed}
        onFetchAll={onFetchAll}
        isFetching={isFetching}
        onError={onError}
      />
      <Collapse open={open} id={bodyId} aria-label={workspace.name}>
        {children}
      </Collapse>
    </section>
  );
}

// ── Favourites section ────────────────────────────────────────────────────────

export function RepoFavouritesSection({
  repos,
  onToggleCollapseAll,
  allCollapsed,
  onFetchAll,
  isFetching,
  children,
}: {
  repos: RepoDescriptor[];
  onToggleCollapseAll?: () => void;
  allCollapsed?: boolean;
  onFetchAll?: () => void;
  isFetching?: boolean;
  children: ReactNode;
}) {
  const collapsed = useUiStore((s) => s.collapsedWorkspaces.includes('favourites'));
  const toggleWorkspace = useUiStore((s) => s.toggleWorkspace);
  const open = !collapsed;

  return (
    <section data-testid="repo-favourites-section">
      <div className="group flex h-7 items-center gap-1 border-t border-border/60 bg-background px-1 pr-2">
        {/* Collapse toggle */}
        <button
          type="button"
          onClick={() => toggleWorkspace('favourites')}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded pl-1 text-left transition-colors hover:text-foreground"
        >
          <LuChevronRight
            aria-hidden
            className={`h-3 w-3 shrink-0 text-muted-foreground transition-transform duration-150 ease-in-out ${
              open ? 'rotate-90' : ''
            }`}
          />
          <LuStar
            aria-hidden
            className="h-3.5 w-3.5 shrink-0 text-amber-500 fill-amber-500/20"
          />
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Favourites
          </span>
          <span className="text-[11px] tabular-nums text-muted-foreground/70">{repos.length}</span>
        </button>

        {/* Collapse / Expand All toggle */}
        {onToggleCollapseAll ? (
          <IconButton
            icon={allCollapsed ? LuChevronsUpDown : LuChevronsDownUp}
            label={
              allCollapsed
                ? 'Expand all repositories in Favourites'
                : 'Collapse all repositories in Favourites'
            }
            size="sm"
            disabled={repos.length === 0}
            disabledReason="No repositories in Favourites"
            className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
            onClick={(event) => {
              event.stopPropagation();
              onToggleCollapseAll();
            }}
          />
        ) : null}

        {/* Fetch All button */}
        {onFetchAll ? (
          <IconButton
            icon={LuCloudDownload}
            label="Fetch all repositories in Favourites"
            size="sm"
            busy={isFetching}
            disabled={repos.length === 0}
            disabledReason="No repositories in Favourites"
            className={
              isFetching
                ? 'opacity-100'
                : 'opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100'
            }
            onClick={(event) => {
              event.stopPropagation();
              onFetchAll();
            }}
          />
        ) : null}
      </div>
      <Collapse open={open} id="group-body-favourites" aria-label="Favourites">
        {children}
      </Collapse>
    </section>
  );
}

// ── Workspace "+ menu" button ─────────────────────────────────────────────────

export async function promptCreateWorkspace(
  dialogs: ReturnType<typeof useDialogs>,
  options?: { addRepoId?: string; onError?: (message: string) => void },
): Promise<void> {
  const folderPath = await bridge()?.repos.pickDirectory();
  if (!folderPath) return;
  const defaultName = basenameOf(folderPath);
  dialogs.prompt({
    title: 'New workspace',
    label: 'Workspace name',
    initialValue: defaultName,
    confirmLabel: 'Create',
    onConfirm: (name: string) => {
      void createWorkspace(folderPath, name).then((res) => {
        const msg = gitOpErrorMessage(res);
        if (msg) {
          options?.onError?.(msg);
          return;
        }
        if (!res.ok || !options?.addRepoId) return;
        void addRepoToWorkspace(res.value.id, options.addRepoId).then((addRes) => {
          const addMsg = gitOpErrorMessage(addRes);
          if (addMsg) options.onError?.(addMsg);
        });
      });
    },
  });
}

export function WorkspaceMenuButton({ onError }: { onError?: (message: string) => void }) {
  const dialogs = useDialogs();

  const handleOpenWorkspace = async () => {
    const res = await openWorkspace();
    const msg = gitOpErrorMessage(res);
    if (msg) onError?.(msg);
  };

  return (
    <IconButton
      icon={LuFolderPlus}
      label="Workspaces…"
      size="sm"
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        dialogs.openMenu(
          {
            clientX: event.clientX || rect.left,
            clientY: event.clientY || rect.bottom,
          },
          [
            {
              label: 'New workspace…',
              icon: LuFolderPlus,
              onSelect: () => {
                void promptCreateWorkspace(dialogs, { onError });
              },
            },
            {
              label: 'Open workspace file…',
              icon: LuFolderOpen,
              onSelect: () => {
                void handleOpenWorkspace();
              },
            },
          ],
        );
      }}
    />
  );
}
