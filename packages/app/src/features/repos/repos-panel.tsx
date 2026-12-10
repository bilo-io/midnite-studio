import { Fragment, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { bridge } from '../../services/bridge';
import { keys } from '../../services/queries';

import type {
  Ref,
  Remote,
  RepoDescriptor,
  StashEntry,
  StatusResult,
  Worktree,
} from '@midnite/studio-shared';
import { forgeProjectUrl, isSupportedForgeKind, pickForgeRemote } from '@midnite/studio-shared';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { restrictToParentElement, restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import {
  LuArrowRightLeft,
  LuChevronRight,
  LuChevronsDownUp,
  LuChevronsUpDown,
  LuCloud,
  LuCloudDownload,
  LuFolderCheck,
  LuFolderGit2,
  LuFolderInput,
  LuFolderMinus,
  LuFolderPlus,
  LuFolderX,
  LuGitBranch,
  LuGripVertical,
  LuLayers,
  LuListFilter,
  LuEllipsisVertical,
  LuPackage,
  LuPlus,
  LuSearch,
  LuSquareArrowOutUpRight,
  LuStar,
  LuTag,
  LuX,
} from 'react-icons/lu';
import { AiOutlineDiff } from 'react-icons/ai';
import { VscTerminalGitBash } from 'react-icons/vsc';

import type { MenuItem } from '../../components/context-menu';
import { ChangeCountPill } from '../../components/change-count-pill';
import { usePopoutHeaderActions } from '../../components/detached-window-frame';
import { Collapse } from '@bilo-io/ui';
import { SortableList, useSortableRow } from '../../components/sortable-list';
import { useDialogs } from '../../components/dialog-host';
import { IconButton } from '../../components/icon-button';
import { Tooltip } from '../../components/tooltip';
import { TREE_INDENT } from '../../components/tree-indent';
import { TreeSection } from '../../components/tree-section';
import {
  useCascadeReveal,
  useRevealCount,
  type CascadeReveal,
} from '../../lib/use-cascade-reveal';
import { useNow } from '../../lib/use-now';
import { relativeAgeFromIso as relativeAge } from '@midnite/studio-frame';
import {
  useForgeRuns,
  useRefs,
  useRemotes,
  useReorderRepos,
  useRepos,
  useStashes,
} from '../../services/queries';
import { openInMidnite } from '../../services/open-in-midnite';
import { AddRepoModal } from './add-repo-modal';
import {
  useRepoStatus,
  useWorktreeStatuses,
  type WorktreeStatuses,
} from '../../services/use-status';
import { useUiStore } from '../../store/ui-store';
import { MidniteMenu } from '../agent/midnite-menu';
import { SyncControls } from '../status/sync-controls';
import { BranchDot } from './branch-dot';
import { branchHealth, worktreeHealth, type BranchHealth } from './branch-health';
import { checksVerdict } from './checks-verdict';
import { ActionsSection, IssuesSection, ReviewsSection } from './forge-sections';
import { useAccountScopedRepos } from './forge-account-scope';
import { TestsSection } from './tests-section';
import {
  ALL_SECTIONS,
  SECTION_TREE,
  toggleRepoSection,
  useViewSections,
  type RefSectionKey,
  type SectionKey,
  type SectionNode,
  type ViewSections,
} from './view-sections';
import { RepoLifecycleMenu } from './repo-lifecycle-actions';
import {
  MissingWorkspaceMemberRow,
  RepoFavouritesSection,
  WorkspaceItem,
  WorkspaceMenuButton,
  workspaceSortableId,
} from './workspaces-section';
import {
  addRepoToWorkspace,
  createWorkspace,
  gitOpErrorMessage,
  orderWorkspaces,
  removeRepoFromWorkspace,
  useWorkspacesSync,
  useWorkspacesStore,
} from './workspaces-store';
import { primaryTarget, useRepoActions } from './use-repo-actions';

/**
 * What the sidebar's narrowing toggle says it will do.
 *
 * Kept exact for the dirty-checkout case: "Showing only changed checkouts" is
 * the accessible name Phase 17's Changes filter shipped with, and it is what
 * the user has been reading since. The views that hide whole sections rather
 * than clean checkouts need their own wording — "showing only changed
 * checkouts" would be a lie in Actions — and `dirtyOnly` is what tells the two
 * apart, so the view id itself is never needed here.
 */
function sectionFilterLabel(sections: ViewSections): string {
  if (!sections.filtered) return 'Show every ref and checkout';
  return sections.dirtyOnly ? 'Showing only changed checkouts' : 'Show all sections';
}

/**
 * Does a repository match what was typed in the filter box?
 *
 * Name AND path, because both are how a repository is identified in this panel:
 * every row's tooltip is its path, and two checkouts of the same project share
 * a name while differing only in where they live. Whitespace splits the query
 * into independent terms that must all match somewhere, so `mid api` finds
 * `~/Dev/api/midnite` without the user having to recall which part came first.
 *
 * The two fields are joined by a NUL so a term cannot match across the seam and
 * claim a repo whose name ends where its path begins.
 */
export function matchesRepoQuery(
  repo: Pick<RepoDescriptor, 'name' | 'path'>,
  query: string,
): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = `${repo.name}\u0000${repo.path}`.toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

/**
 * Which repositories are folded shut.
 *
 * Lifted out of the rows and into the panel because "collapse all" is a
 * question about the whole list, and a per-row `useState` cannot be asked it.
 * Held as the set of CLOSED repos, the same way `useSectionToggles` does one
 * level down: a repository that has just been opened shows its tree without
 * having to be listed anywhere first.
 */
function useRepoFolds() {
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());

  return useMemo(
    () => ({
      collapsed: (id: string) => closed.has(id),
      toggle: (id: string) =>
        setClosed((prev) => {
          const next = new Set(prev);
          if (!next.delete(id)) next.add(id);
          return next;
        }),
      setAll: (ids: readonly string[], collapse: boolean) =>
        setClosed((prev) => {
          const next = new Set(prev);
          for (const id of ids) {
            if (collapse) next.add(id);
            else next.delete(id);
          }
          return next;
        }),
    }),
    [closed],
  );
}

type WorkspaceRenderEntry =
  | { kind: 'repo'; repo: RepoDescriptor }
  | { kind: 'missing'; member: { path: string; repoId: string | null; missing: boolean } };

/**
 * How repos are distributed across `.code-workspace` workspaces.
 *
 * Returns workspaces in their persisted order, each paired with its resolved
 * repos and missing members; and the flat list of repos that belong to no
 * workspace. A repo may belong to several workspaces and is listed under each.
 */
function useWorkspaceRepos(repos: readonly RepoDescriptor[], query: string) {
  const workspaces = useWorkspacesStore((s) => s.workspaces);
  const workspaceOrder = useUiStore((s) => s.workspaceOrder);
  const favouriteRepoIds = useUiStore((s) => s.favouriteRepoIds);

  const matched = useMemo(
    () => repos.filter((repo) => matchesRepoQuery(repo, query)),
    [repos, query],
  );

  const grouped = useMemo(() => {
    const orderedWorkspaces = orderWorkspaces(workspaces, workspaceOrder);
    const favouriteIdSet = new Set(favouriteRepoIds);
    const favourites = matched.filter((repo) => favouriteIdSet.has(repo.id));
    const matchedById = new Map(matched.map((r) => [r.id, r]));

    const assignedRepoIds = new Set<string>();
    for (const ws of orderedWorkspaces) {
      for (const m of ws.members) {
        if (m.repoId) assignedRepoIds.add(m.repoId);
      }
    }

    const ungrouped = matched.filter((repo) => !assignedRepoIds.has(repo.id));
    const trimmedQuery = query.trim().toLowerCase();

    const workspaceSections = orderedWorkspaces.map((workspace) => {
      const entries: WorkspaceRenderEntry[] = [];
      const memberRepos: RepoDescriptor[] = [];
      for (const member of workspace.members) {
        if (member.repoId && matchedById.has(member.repoId)) {
          const repo = matchedById.get(member.repoId)!;
          entries.push({ kind: 'repo', repo });
          memberRepos.push(repo);
        } else if (member.missing || member.repoId === null) {
          if (!trimmedQuery || member.path.toLowerCase().includes(trimmedQuery)) {
            entries.push({ kind: 'missing', member });
          }
        }
      }
      return { workspace, entries, repos: memberRepos };
    });

    return { favourites, ungrouped, workspaceSections };
  }, [matched, workspaces, workspaceOrder, favouriteRepoIds, query]);

  return { matched, ...grouped };
}

/**
 * The repositories sidebar, modelled on VS Code's SCM view crossed with
 * GitKraken's ref tree.
 *
 * Each repository owns its labelled subsections — Local, Remotes, Tags,
 * Worktrees, and (for a GitHub remote) Actions and Reviews — because "which
 * ref", "which checkout" and "what does CI say" are different questions and the
 * app answers all of them. Every one of them folds independently: a repo with
 * two hundred tags and three worktrees is unusable if the tags cannot be got
 * out of the way. A linked worktree is nested under the repository that owns
 * it, never listed as a sibling: git treats every checkout as a worktree,
 * including the main one, so the list is uniform with the primary checkout
 * marked rather than special-cased.
 *
 * Selecting a worktree, not just a repo, is the point of the panel: staging,
 * committing and status are all per-checkout, so "which worktree" is the app's
 * primary context — and since Phase 17 every checkout carries its own change
 * count, so the tree answers "where did I leave off" without being opened.
 */
export function ReposPanel() {
  // This exact panel renders inside the Repos popout too (`DetachedRoot`
  // reuses it verbatim) — the detach button would otherwise advertise
  // "detach me into a window" while already being one.
  const isPopout = (bridge()?.windowRole ?? 'main') !== 'main';
  // Set only once popped out AND the window has a frameless title bar to
  // merge into (`DetachedWindowFrame`) — otherwise this falls back to the
  // header row below, same as a plain, un-merged popout always has.
  const portalTarget = usePopoutHeaderActions();
  useWorkspacesSync();
  const { data: repos = [], isLoading } = useRepos();
  const reorderRepos = useReorderRepos();
  const setWorkspaceOrder = useUiStore((s) => s.setWorkspaceOrder);
  const selectedRepoId = useUiStore((s) => s.selectedRepoId);
  const showAllRepos = useUiStore((s) => s.showAllRepos);
  const toggleShowAllRepos = useUiStore((s) => s.toggleShowAllRepos);
  const [error, setError] = useState<string | null>(null);
  const [addRepoOpen, setAddRepoOpen] = useState(false);
  const [query, setQuery] = useState('');
  const sections = useViewSections();
  const folds = useRepoFolds();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  /*
    Phase 90 Theme C: a repo whose remote doesn't belong to the active
    account is hidden here, not closed — `repo-registry.ts`'s own list
    (`repos` above) is untouched, so switching back needs no re-picking of
    folders. Every OTHER read of `repos` in this component (toolbar button
    visibility, the "no repos open" empty state) deliberately stays on the
    unscoped list: those answer "is anything registered at all", which
    account scoping has no opinion on.
  */
  const { visible: scopedRepos } = useAccountScopedRepos(repos);
  const visibleRepos = useMemo(() => {
    if (showAllRepos || !selectedRepoId) return scopedRepos;
    const active = scopedRepos.filter((repo) => repo.id === selectedRepoId);
    return active.length > 0 ? active : scopedRepos;
  }, [scopedRepos, showAllRepos, selectedRepoId]);
  const { matched, favourites, ungrouped, workspaceSections } = useWorkspaceRepos(
    visibleRepos,
    query,
  );
  const singleRepo =
    workspaceSections.length === 0 && favourites.length === 0 && matched.length === 1
      ? matched[0]
      : undefined;
  const client = useQueryClient();
  /*
    Theme K.2: `ReposPanel` fully unmounts whenever the sidebar closes
    (`app.tsx` only renders it while `reposTween.mounted`), so a plain,
    never-changing key is enough — each remount is its own reveal, and there
    is nothing else this panel needs to key on: it lists every registered
    repo at once, so there is no per-repo "switch" for it to react to, and a
    status/branch refresh changes `repos`/`matched`, never this key.
  */
  const cascade = useCascadeReveal({ revealKey: 'repos-panel' });

  const [fetchingGroupIds, setFetchingGroupIds] = useState<ReadonlySet<string>>(() => new Set());

  const fetchAll = useMutation({
    mutationFn: async () => {
      const api = bridge();
      if (!api) return;
      await Promise.all(
        matched.map((repo) => api.ops.fetch({ repoId: repo.id, worktreePath: repo.path })),
      );
    },
    onSettled: async () => {
      await Promise.all(
        matched.map((repo) => client.invalidateQueries({ queryKey: keys.repo(repo.id) })),
      );
    },
  });

  const fetchGroupRepos = async (groupId: string, targetRepos: readonly RepoDescriptor[]) => {
    if (targetRepos.length === 0 || fetchingGroupIds.has(groupId)) return;
    setFetchingGroupIds((prev) => new Set(prev).add(groupId));
    try {
      const api = bridge();
      if (api) {
        await Promise.all(
          targetRepos.map((repo) => api.ops.fetch({ repoId: repo.id, worktreePath: repo.path })),
        );
      }
    } finally {
      await Promise.all(
        targetRepos.map((repo) => client.invalidateQueries({ queryKey: keys.repo(repo.id) })),
      );
      setFetchingGroupIds((prev) => {
        const next = new Set(prev);
        next.delete(groupId);
        return next;
      });
    }
  };

  const parseRepoSortableId = (id: string): string | null => {
    if (id.startsWith('flat:')) return id.slice('flat:'.length);
    if (id.startsWith('fav:')) return id.slice('fav:'.length);
    if (id.startsWith('ws-repo:')) {
      const sep = id.indexOf('::');
      return sep >= 0 ? id.slice(sep + 2) : null;
    }
    return null;
  };

  const parseWorkspaceDndId = (id: string): string | null => {
    if (id.startsWith('ws:')) return id.slice('ws:'.length);
    if (id.startsWith('ws-drop:')) return id.slice('ws-drop:'.length);
    return null;
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    if (activeId === overId) return;

    if (activeId.startsWith('ws:')) {
      const fromId = activeId.slice('ws:'.length);
      const toId = parseWorkspaceDndId(overId);
      if (!toId || fromId === toId) return;
      const ids = workspaceSections.map((s) => s.workspace.id);
      const from = ids.indexOf(fromId);
      const to = ids.indexOf(toId);
      if (from === -1 || to === -1) return;
      const next = [...ids];
      const [moved] = next.splice(from, 1);
      if (moved !== undefined) next.splice(to, 0, moved);
      setWorkspaceOrder(next);
      return;
    }

    const repoId = parseRepoSortableId(activeId);
    if (!repoId) return;

    const targetWorkspaceId = parseWorkspaceDndId(overId);
    if (targetWorkspaceId) {
      void addRepoToWorkspace(targetWorkspaceId, repoId).then((res) => {
        const msg = gitOpErrorMessage(res);
        if (msg) setError(msg);
      });
      return;
    }

    const overRepoId = parseRepoSortableId(overId);
    if (!overRepoId || repoId === overRepoId) return;
    const ids = repos.map((r) => r.id);
    const from = ids.indexOf(repoId);
    const to = ids.indexOf(overRepoId);
    if (from === -1 || to === -1) return;
    const next = [...ids];
    const [moved] = next.splice(from, 1);
    if (moved !== undefined) next.splice(to, 0, moved);
    reorderRepos(next);
  };

  /*
    "All collapsed" is asked of what is ON SCREEN, not of the registry — and so
    is the button's action. A filter narrowed to one repository whose tree is
    open should offer to collapse it, even if the eleven repos the filter hid
    are already shut.
  */
  const allCollapsed = matched.length > 0 && matched.every((repo) => folds.collapsed(repo.id));

  /*
    One toolbar cluster, not two controls spread by `justify-between`. The
    filter and "open a repository" are both things done TO the list, so they
    belong together at the trailing edge; floating the filter mid-header
    read as a third column of the title row.
  */
  const toolbar = (
    <>
      {repos.length > 0 ? (
        <IconButton
          icon={LuLayers}
          label={showAllRepos ? 'Showing all repositories — show current only' : 'Show all repositories'}
          aria-pressed={showAllRepos}
          size="sm"
          onClick={toggleShowAllRepos}
          className={showAllRepos ? 'text-primary' : ''}
        />
      ) : null}
      {/*
        One button for both directions, not two.

        "Expand all" with everything already expanded is a control that can
        only do nothing, and the pair would have spent two thirds of their
        life with one of them inert — in a toolbar where the two neighbours
        are always live. As a toggle it always has a job, and it says which
        one in words: the chevrons close inward to collapse and open outward
        to expand, matching the direction the tree is about to move.

        It acts on the FILTERED list, so the button never quietly reaches
        past what the panel is showing.
      */}
      {repos.length > 0 ? (
        <IconButton
          icon={allCollapsed ? LuChevronsUpDown : LuChevronsDownUp}
          label={allCollapsed ? 'Expand all repositories' : 'Collapse all repositories'}
          size="sm"
          disabled={matched.length === 0}
          disabledReason="No repository matches the filter."
          onClick={() =>
            folds.setAll(
              matched.map((repo) => repo.id),
              !allCollapsed,
            )
          }
        />
      ) : null}
      {repos.length > 0 ? (
        <IconButton
          icon={LuCloudDownload}
          label="Fetch all listed repositories"
          size="sm"
          busy={fetchAll.isPending}
          disabled={matched.length === 0}
          disabledReason="No repository matches the filter."
          onClick={() => fetchAll.mutate()}
        />
      ) : null}
      {/*
        The narrowing is visible whenever it is on, and reversible from
        here. Arriving in a view to find two thirds of the tree missing is
        only acceptable if the thing that did it is on screen saying so — a
        hidden mode that eats rows is indistinguishable from data loss.

        The label names the STATE while narrowed and the ACTION while not,
        which is the pairing the Changes filter shipped with; the views that
        hide sections rather than checkouts get their own wording, because
        "showing only changed checkouts" would be a lie in Actions.
      */}
      <IconButton
        icon={LuListFilter}
        label={sectionFilterLabel(sections)}
        aria-pressed={sections.filtered}
        size="sm"
        onClick={sections.toggle}
        /*
          NOTE: this tint does not currently read.

          `--primary` is a near-black in this theme (`240 5.9% 10%`), within
          a point of `--muted-foreground` on every channel, so the pressed
          icon computes to rgb(93,93,100) against a resting rgb(93,93,101).
          Tinted backgrounds fare no better — `bg-accent` and `bg-primary/10`
          both resolve to alpha ≈0.03 here. It is a token problem rather than
          a problem with this control, it predates Phase 19 (Phase 17 shipped
          the same line), and chasing it belongs with the appearance tokens,
          not in the nav shell.

          The STATE is not lost meanwhile: `aria-pressed` is correct, the
          label says which mode is on in words, and both are asserted by
          `nav-shell.spec.ts`.
        */
        className={sections.filtered ? 'text-primary' : ''}
      />
      <WorkspaceMenuButton onError={(message) => setError(message || null)} />
      <IconButton
        icon={LuPlus}
        label="Add a repository…"
        size="sm"
        onClick={() => setAddRepoOpen(true)}
      />
    </>
  );

  return (
    <div className="flex h-full min-h-0 flex-col border-r border-border bg-card/40">
      {isPopout && portalTarget ? (
        // Merged into the window's own title bar (`DetachedWindowFrame`'s
        // `left` already carries the mark and "Git Repos") — the toolbar
        // moves here verbatim; nothing renders in this panel's own header
        // row, because there is no such row left to draw.
        createPortal(<>{toolbar}</>, portalTarget)
      ) : (
        <header className="group flex h-9 items-center gap-2 px-3">
          {/*
            "Git Repos", with the Git mark — word for word and glyph for glyph
            what the status bar's `ReposToggle` says, because that button is what
            summons this panel and the two reading differently made them look like
            two features — the same ambiguity plain "Repos" already had in the
            status bar, which is why the button says "Git Repos" there.

            `VscTerminalGitBash` is the Git logo in Git's own `#F05032`, the same pairing
            `IconButton`'s `git` tone uses for the per-repo git menu further down
            this file. It is deliberately not one of lucide's folders: the three
            folder variants in this panel already mean "worktree", "main worktree"
            and "missing worktree" a few rows down, and a fourth would have said
            the panel was a checkout. (See CLAUDE.md on react-icons fronting
            several sets.)
          */}
          <h2 className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <div className="relative flex h-6 w-6 shrink-0 items-center justify-center normal-case">
              <span
                aria-hidden
                className="pointer-events-none absolute flex items-center justify-center transition-opacity group-hover:opacity-0"
              >
                <VscTerminalGitBash className="h-3.5 w-3.5 shrink-0 text-[#F05032]" />
              </span>
              {!isPopout && (
                <IconButton
                  icon={LuSquareArrowOutUpRight}
                  label="Detach Git Repos into its own window"
                  size="sm"
                  className="opacity-0 transition-opacity group-hover:opacity-100"
                  onClick={() => bridge()?.window.detach({ role: 'repos' })}
                />
              )}
            </div>
            <span className="truncate">Git Repos</span>
          </h2>
          <div className="flex shrink-0 items-center gap-0.5">{toolbar}</div>
        </header>
      )}

      {/*
        A standing box, not a magnifier that swaps itself for an input. The
        panel is the app's primary navigation and the list grows monotonically —
        by the time a filter is worth having, a control the user has to discover
        by clicking the right 24px of toolbar is a filter they do not know they
        have. It costs one row, and only for a panel that has something to
        filter: over an empty registry it would be furniture.

        Name and path, not refs. Refs are fetched per repo and only while it is
        expanded (see `RepoItem`), so matching on a branch name would either
        report nothing for every folded repository or make the filter mean
        "run `for-each-ref` over everything you have ever opened".
      */}
      {repos.length > 0 ? (
        <div className={`px-3 pb-2 ${isPopout && portalTarget ? 'pt-2' : ''}`}>
          <div className="relative gradient-border rounded-md">
            <LuSearch
              aria-hidden
              className="pointer-events-none absolute left-2 top-1/2 z-10 h-3 w-3 -translate-y-1/2 text-muted-foreground"
            />
            <input
              // `search` for the semantics and the Escape-to-clear the platform
              // gives it; its native cancel button is suppressed because this
              // renders its own, which can carry a label.
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter repos…"
              aria-label="Filter repositories by name or path"
              className="block h-7 w-full rounded-md border-0 bg-background pl-7 pr-7 text-xs outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:appearance-none"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear the repository filter"
                title="Clear the repository filter"
                className="absolute right-1 top-1/2 z-10 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
              >
                <LuX aria-hidden className="h-3 w-3" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="mx-3 mb-2 animate-fade-in rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
          {error}
        </p>
      ) : null}

      <div className="hide-scrollbar min-h-0 flex-1 overflow-y-auto pb-2">
        {isLoading ? (
          <p className="px-3 py-2 text-xs text-muted-foreground">Loading…</p>
        ) : repos.length === 0 && workspaceSections.length === 0 ? (
          <p className="px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            No repositories yet. <span className="text-foreground">Open</span> one to get started —
            a linked worktree works too, and nests under the repository that owns it.
          </p>
        ) : matched.length === 0 && workspaceSections.length === 0 ? (
          <p className="px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            No repository matches <span className="text-foreground">{query.trim()}</span>. The
            filter reads names and paths.
          </p>
        ) : singleRepo ? (
          <SortableList ids={repos.map((repo) => repo.id)} onReorder={reorderRepos}>
            <RepoItem
              key={singleRepo.id}
              repo={singleRepo}
              first
              cascading={cascade.active}
              cascadeStyle={cascade.styleFor(0)}
              sections={sections}
              expanded={!folds.collapsed(singleRepo.id)}
              onToggleExpanded={() => folds.toggle(singleRepo.id)}
              onError={(message) => setError(message || null)}
            />
          </SortableList>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis, restrictToParentElement]}
            onDragEnd={handleDragEnd}
          >
            {/*
              Favourites section — only appears when there is at least one favourite repo.
              Rendered at the top as a collapsible group accordion with star icon.
            */}
            {favourites.length > 0 ? (
              <RepoFavouritesSection
                repos={favourites}
                allCollapsed={favourites.every((repo) => folds.collapsed(repo.id))}
                onToggleCollapseAll={() => {
                  const allCol = favourites.every((repo) => folds.collapsed(repo.id));
                  folds.setAll(
                    favourites.map((repo) => repo.id),
                    !allCol,
                  );
                }}
                onFetchAll={() => fetchGroupRepos('favourites', favourites)}
                isFetching={fetchingGroupIds.has('favourites')}
              >
                <SortableContext
                  items={favourites.map((repo) => `fav:${repo.id}`)}
                  strategy={verticalListSortingStrategy}
                >
                  {favourites.map((repo, index) => (
                    <RepoItem
                      key={`fav-${repo.id}`}
                      sortableId={`fav:${repo.id}`}
                      repo={repo}
                      first={index === 0}
                      cascading={cascade.active}
                      cascadeStyle={cascade.styleFor(index)}
                      sections={sections}
                      expanded={!folds.collapsed(repo.id)}
                      onToggleExpanded={() => folds.toggle(repo.id)}
                      onError={(message) => setError(message || null)}
                    />
                  ))}
                </SortableContext>
              </RepoFavouritesSection>
            ) : null}

            {/* Flat list — repos not belonging to any workspace. */}
            <SortableContext
              items={ungrouped.map((repo) => `flat:${repo.id}`)}
              strategy={verticalListSortingStrategy}
            >
              {ungrouped.map((repo, index) => (
                <RepoItem
                  key={repo.id}
                  sortableId={`flat:${repo.id}`}
                  repo={repo}
                  first={index === 0}
                  cascading={cascade.active}
                  cascadeStyle={cascade.styleFor(index)}
                  sections={sections}
                  expanded={!folds.collapsed(repo.id)}
                  onToggleExpanded={() => folds.toggle(repo.id)}
                  onError={(message) => setError(message || null)}
                />
              ))}
            </SortableContext>

            {/* Workspaces — one collapsible section per .code-workspace */}
            {workspaceSections.length > 0 ? (
              <SortableContext
                items={workspaceSections.map((s) => workspaceSortableId(s.workspace.id))}
                strategy={verticalListSortingStrategy}
              >
                {workspaceSections.map(({ workspace, entries, repos: memberRepos }) => {
                  const wsAllCollapsed =
                    memberRepos.length > 0 && memberRepos.every((repo) => folds.collapsed(repo.id));
                  const isFetchingWs = fetchingGroupIds.has(workspace.id);

                  return (
                    <WorkspaceItem
                      key={workspace.id}
                      workspace={workspace}
                      repos={repos}
                      memberCount={entries.length}
                      allCollapsed={wsAllCollapsed}
                      onToggleCollapseAll={() =>
                        folds.setAll(
                          memberRepos.map((repo) => repo.id),
                          !wsAllCollapsed,
                        )
                      }
                      onFetchAll={() => fetchGroupRepos(workspace.id, memberRepos)}
                      isFetching={isFetchingWs}
                      onError={(message) => setError(message || null)}
                    >
                      <SortableContext
                        items={memberRepos.map((repo) => `ws-repo:${workspace.id}::${repo.id}`)}
                        strategy={verticalListSortingStrategy}
                      >
                        {entries.map((entry, index) =>
                          entry.kind === 'repo' ? (
                            <RepoItem
                              key={`ws-${workspace.id}-${entry.repo.id}`}
                              sortableId={`ws-repo:${workspace.id}::${entry.repo.id}`}
                              repo={entry.repo}
                              first={index === 0}
                              cascading={cascade.active}
                              cascadeStyle={cascade.styleFor(index)}
                              sections={sections}
                              expanded={!folds.collapsed(entry.repo.id)}
                              onToggleExpanded={() => folds.toggle(entry.repo.id)}
                              onError={(message) => setError(message || null)}
                            />
                          ) : (
                            <MissingWorkspaceMemberRow
                              key={`ws-${workspace.id}-missing-${entry.member.path}`}
                              member={entry.member}
                            />
                          ),
                        )}
                      </SortableContext>
                    </WorkspaceItem>
                  );
                })}
              </SortableContext>
            ) : null}
          </DndContext>
        )}
      </div>
      {addRepoOpen ? <AddRepoModal onClose={() => setAddRepoOpen(false)} /> : null}
    </div>
  );
}

function RepoItem({
  repo,
  sortableId,
  first,
  cascading,
  cascadeStyle,
  sections,
  expanded,
  onToggleExpanded,
  onError,
}: {
  repo: RepoDescriptor;
  sortableId?: string;
  first: boolean;
  /** Theme K.2: whether `ReposPanel`'s shared cascade is currently playing. */
  cascading: boolean;
  /** Precomputed per-row stagger — `{}` while `!cascading`. */
  cascadeStyle: CSSProperties;
  sections: ViewSections;
  /** Owned by `ReposPanel` — see `useRepoFolds` for why it is not local. */
  expanded: boolean;
  onToggleExpanded: () => void;
  onError: (message: string) => void;
}) {
  const dialogs = useDialogs();
  const selectedRepoId = useUiStore((s) => s.selectedRepoId);
  const selectRepo = useUiStore((s) => s.selectRepo);
  const drag = useSortableRow(sortableId ?? repo.id);
  const workspaces = useWorkspacesStore((s) => s.workspaces);
  const isFavourite = useUiStore((s) => s.favouriteRepoIds.includes(repo.id));
  const toggleFavouriteRepo = useUiStore((s) => s.toggleFavouriteRepo);
  const memberOf = workspaces.filter((ws) => ws.members.some((m) => m.repoId === repo.id));
  const notMemberOf = workspaces.filter((ws) => !ws.members.some((m) => m.repoId === repo.id));

  /**
   * Refs are fetched per repo, but only while it is expanded.
   *
   * `useRefs` runs one `for-each-ref` over heads, remotes and tags; doing that
   * eagerly for every open repository would cost a subprocess per repo on every
   * watcher invalidation, to populate a tree nobody has opened.
   */
  const { data: refs = [] } = useRefs(expanded ? repo.id : null);
  const { data: remotes = [] } = useRemotes(expanded ? repo.id : null);
  const { data: stashes = [] } = useStashes(expanded ? repo.id : null);

  /**
   * Status, on the other hand, is fetched whether the repo is expanded or not:
   * the header's whole job is to answer "does this repo need a push?" without
   * being opened. It is the same query key the title bar uses for the same
   * checkout, so selecting the repo costs no second `git status`.
   *
   * `isPlaceholderData` is load-bearing. The placeholder is an EMPTY status —
   * no upstream, nothing ahead — and `syncAffordances` reads that as a branch
   * that has never been published, i.e. it would offer a live "Publish branch"
   * for a repository whose real state has not arrived yet.
   */
  const { data: status, isPlaceholderData } = useRepoStatus(primaryTarget(repo));
  const loaded = isPlaceholderData ? undefined : status;

  /**
   * Every checkout's status — one `git status` per worktree.
   *
   * Gated the same way refs are, with one exception that is the whole point of
   * the filter: in "changed only" mode the panel has to know each checkout's
   * count BEFORE it can decide whether to show the repository at all, so the
   * queries run for a folded repo too. That is the cost of the mode, and it is
   * bounded — `staleTime: Infinity` plus the watcher means each one is paid
   * once and refreshed only when the filesystem actually changes.
   */
  const statuses = useWorktreeStatuses(repo, expanded || sections.dirtyOnly);

  const changedByWorktree = useMemo(() => {
    const map = new Map<string, number>();
    for (const [path, result] of statuses.byPath) map.set(path, result.entries.length);
    return map;
  }, [statuses.byPath]);

  const actions = useRepoActions(repo, onError, { changedByWorktree, remotes });
  const {
    refMenu,
    repoMenu,
    worktreeMenu,
    sectionMenu,
    parentSectionMenu,
    stashMenu,
    promptStashPush,
    checkout,
    report,
    viewAllChanges,
  } = actions;

  const openRepoMenu = (at: { clientX: number; clientY: number }) => {
    const gitItems = repoMenu(refs, loaded);
    const promptNewWorkspace = () => {
      void bridge()?.repos.pickDirectory().then((folderPath) => {
        if (!folderPath) return;
        const trimmed = folderPath.replaceAll('\\', '/').replace(/\/+$/, '');
        const idx = trimmed.lastIndexOf('/');
        const defaultName = idx >= 0 ? trimmed.slice(idx + 1) || trimmed : trimmed;
        dialogs.prompt({
          title: 'New workspace',
          label: 'Workspace name',
          initialValue: defaultName,
          confirmLabel: 'Create',
          onConfirm: (name) => {
            void createWorkspace(folderPath, name).then((res) => {
              const msg = gitOpErrorMessage(res);
              if (msg) {
                onError(msg);
                return;
              }
              if (!res.ok) return;
              void addRepoToWorkspace(res.value.id, repo.id).then((addRes) => {
                const addMsg = gitOpErrorMessage(addRes);
                if (addMsg) onError(addMsg);
              });
            });
          },
        });
      });
    };

    const workspaceItems: MenuItem[] = [
      {
        label: 'Add to workspace',
        icon: LuFolderInput,
        submenu: [
          { label: '+ New workspace…', icon: LuFolderPlus, onSelect: promptNewWorkspace },
          ...(notMemberOf.length > 0
            ? [
                { type: 'separator' as const },
                ...notMemberOf.map((ws) => ({
                  label: ws.name,
                  icon: LuLayers,
                  onSelect: () => {
                    void addRepoToWorkspace(ws.id, repo.id).then((res) => {
                      const msg = gitOpErrorMessage(res);
                      if (msg) onError(msg);
                    });
                  },
                })),
              ]
            : []),
        ],
      },
      ...memberOf.map((ws) => ({
        label: `Remove from ${ws.name}`,
        icon: LuFolderMinus,
        onSelect: () => {
          void removeRepoFromWorkspace(ws.id, repo.id).then((res) => {
            const msg = gitOpErrorMessage(res);
            if (msg) onError(msg);
          });
        },
      })),
    ];
    const favouriteItem: MenuItem = {
      label: isFavourite ? 'Remove from Favourites' : 'Add to Favourites',
      icon: LuStar,
      onSelect: () => toggleFavouriteRepo(repo.id),
    };
    dialogs.openMenu(at, [...gitItems, { type: 'separator' as const }, ...workspaceItems, favouriteItem]);
  };

  /*
    A repo with nothing changed drops out of the filtered tree — but never
    while its counts are still arriving. Hiding on missing data would make the
    panel flicker repos out and back in on every refetch, and would hide a
    dirty checkout on the strength of a number that had not landed yet.
  */
  if (sections.dirtyOnly && !statuses.isLoading && statuses.total === 0) return null;

  return (
    <section
      ref={drag.setNodeRef}
      /*
        The drag transform has to win over the entrance animation's own
        transform, so the two are merged rather than one replacing the other —
        a row picked up mid-cascade would otherwise snap back to its start.
      */
      style={{ ...cascadeStyle, ...drag.style }}
      className={`${cascading ? 'animate-fade-in-up cascade-delay' : ''} ${drag.isDragging ? 'opacity-80' : ''} ${
        // A delimiter between repositories, not above the first one — a rule at
        // the top of a list reads as a header separator that lost its header.
        //
        // No padding around the rule: the repo row and the tree below it carry
        // their own, and adding more here left the selected row's highlight
        // floating a few pixels clear of the delimiter above it.
        first ? '' : 'border-t border-border/60'
      }`}
    >
      <div
        onContextMenu={(event) => {
          event.preventDefault();
          openRepoMenu(event);
        }}
        /*
          Fixed height for the same reason `TreeSection`'s heading has one: the
          sync cluster only renders once status has loaded, so a padded row
          grew by a few pixels the moment the first `git status` came back and
          every repo below it shifted down.
        */
        /*
          `pl-1`, not `pl-2`: this row is the ROOT of the tree below it, and the
          grip ahead of the chevron already spends one indent step's worth of
          width on something that is not nesting. Left at the panel's own 8px
          gutter the chevron sat at 26px — further right than the Local/Remotes
          headings underneath it, so a repository read as a sibling of its own
          sections. The grip lives in the gutter, which is what gutters are for.
        */
        className={`group flex h-8 items-center gap-1 pl-1 pr-2 text-sm transition-colors ${
          selectedRepoId === repo.id ? 'bg-accent/60' : 'hover:bg-accent/30'
        }`}
      >
        {/*
          The drag handle, not the whole row — a repo row already carries three
          click targets (expand, select, the actions ellipsis), and dnd-kit's
          own attributes put a `role="button"` + keyboard handling on whatever
          they land on. Spread across the row those would have doubled up on
          the row's own semantics; here they own one small, purpose-built grip.
        */}
        <span
          {...drag.attributes}
          {...drag.listeners}
          aria-label={`Reorder ${repo.name}`}
          title="Drag to reorder"
          className="shrink-0 cursor-grab text-muted-foreground/40 opacity-0 transition-opacity hover:text-muted-foreground focus-visible:opacity-100 group-hover:opacity-100 active:cursor-grabbing"
        >
          <LuGripVertical aria-hidden className="h-3.5 w-3.5" />
        </span>

        <button
          type="button"
          onClick={onToggleExpanded}
          className="shrink-0 text-muted-foreground"
          aria-label={expanded ? `Collapse ${repo.name}` : `Expand ${repo.name}`}
          aria-expanded={expanded}
        >
          <LuChevronRight
            aria-hidden
            className={`h-3.5 w-3.5 transition-transform duration-150 ease-in-out ${
              expanded ? 'rotate-90' : ''
            }`}
          />
        </button>

        <Tooltip label={repo.path}>
          <button
            type="button"
            onClick={() => selectRepo(repo.id)}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          >
            {/*
              The selected repository's name takes the accent colour. The row's
              `bg-accent/60` alone is a faint tint — at a glance a folded list
              of eight repos reads as eight identical rows — and the accent is
              the one colour in the theme that already means "this is the one
              you picked", so the name says it in the place the eye lands.
            */}
            <span
              className={`truncate font-medium ${selectedRepoId === repo.id ? 'text-primary' : ''}`}
            >
              {repo.name}
            </span>
            {/*
              Folded, the row has to stand in for the whole tree below it, so it
              carries the branch and the repository's TOTAL uncommitted count.
              Expanded, both are said better a few pixels down — the Local list
              names the branch and marks it with the live dot, and each worktree
              carries its own count — and at the 288px default repeating them
              here truncated the repository's own name to "midnite-…", which is
              the one string on the row that has to survive. `shrink-[6]` backs
              that up at narrower widths: the branch gives up its space six
              times faster than the name does.
            */}
            {expanded ? null : (
              /*
                Pushed to the trailing edge rather than trailing the name.
                Folded rows are scanned as a column: branch and count line up
                under each other and sit directly left of the sync control they
                explain, instead of starting at a different x on every row
                because repository names differ in length.
              */
              /*
                No `min-w-0` here, deliberately — that utility is what tells
                flexbox this item's minimum size is 0 rather than its content's
                natural size, and this item's own un-shrinkable content (the
                branch icon and the count pill, both `shrink-0`) has a real
                floor above 0. With `min-w-0` set, the OUTER shrink distribution
                (this span vs. the repo name) could squeeze this span below
                that floor at narrow widths, and — since nothing here clips
                overflow — the pill then visibly bled a couple of px past this
                span's own box and the name button's trailing edge, which is
                the "hangs off the trailing edge" bug the sibling caught.
                Leaving the floor in place means the SIBLING (the repo name,
                which has its own `.truncate` and legitimately has nothing to
                lose by shrinking to near-zero) gives up the space instead —
                which is what `shrink-[6]` already intended.
              */
              <span className="ml-auto flex shrink-[6] items-center gap-1.5">
                <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                  <LuGitBranch aria-hidden className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {loaded?.branch.head ?? repo.headRef ?? 'detached'}
                  </span>
                </span>
                <ChangeCountPill count={statuses.total} what={repo.name} />
              </span>
            )}
          </button>
        </Tooltip>

        {/*
          The sync control, per repository. Syncing is a per-repo question, and
          answering it only for the selected one means opening each repo in turn
          to find out which needs attention. The counts stay visible at `↑0 ↓0`
          — "in sync" and "no upstream" must not look alike — and they now sit
          inside the button that acts on them.
        */}
        {loaded ? (
          <span className="flex shrink-0 items-center text-[11px]">
            <SyncControls
              target={primaryTarget(repo)}
              branch={loaded.branch}
              size="sm"
              onError={onError}
            />
          </span>
        ) : null}
        <span aria-hidden className="h-4 w-px shrink-0 bg-border" />

        {/*
          Three menus, three marks, and the order is midnite → git → ellipsis:
          widest scope first. The midnite mark holds what you ask *this app* to
          do with the repository, the Git logo holds what you ask *git*, and the
          ellipsis holds the repository's own tooling — Setup and Update, then
          Install/Build/Test/Launch, four of which used to stand here as
          separate buttons ahead of the sync control. Two identical ellipses
          came before all three, saying only "more" while hiding which one held
          what.

          Every one of them targets the main worktree: a folded row already
          reports the repo's own state rather than any one checkout's, and these
          run at the same "primary checkout" `primaryTarget` resolves everywhere
          else.
        */}
        <MidniteMenu
          repoId={repo.id}
          repoName={repo.name}
          cwd={primaryTarget(repo).worktreePath ?? repo.path}
        />

        <IconButton
          icon={VscTerminalGitBash}
          label={`Git actions for ${repo.name}`}
          size="sm"
          tone="git"
          className="opacity-50 hover:opacity-100"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            // A keyboard activation reports 0,0 — fall back to the button's own
            // box so the menu opens under the control rather than in the corner.
            openRepoMenu({
              clientX: event.clientX || rect.left,
              clientY: event.clientY || rect.bottom,
            });
          }}
        />

        <RepoLifecycleMenu
          repoId={repo.id}
          repoName={repo.name}
          cwd={primaryTarget(repo).worktreePath ?? repo.path}
        />
      </div>

      <Collapse open={expanded} id={`repo-tree-${repo.id}`} aria-label={repo.name}>
        <RepoTree
          repo={repo}
          refs={refs}
          remotes={remotes}
          stashes={stashes}
          statuses={statuses}
          sections={sections}
          expanded={expanded}
          refMenu={refMenu}
          worktreeMenu={worktreeMenu}
          sectionMenu={sectionMenu}
          parentSectionMenu={parentSectionMenu}
          stashMenu={stashMenu}
          onStashPush={promptStashPush}
          onViewAllChanges={viewAllChanges}
          onCheckout={(ref) => void checkout.mutateAsync({ target: ref.name }).then(report)}
        />
      </Collapse>
    </section>
  );
}

/** Beyond this a tag list stops being a list and becomes a wall. */
const TAG_PREVIEW = 50;

/**
 * Every section's heading text, keyed by the full `SectionKey` — a compile
 * error rather than an `undefined` heading the moment a new key joins
 * `SECTION_TREE` without one. `branches` and `forge` are parent headings;
 * `stashes` is labelled here even though nothing renders it yet (Phase 22).
 */
const SECTION_TITLE: Record<SectionKey, string> = {
  local: 'Local',
  remotes: 'Remotes',
  tags: 'Tags',
  worktrees: 'Worktrees',
  branches: 'Branches',
  stashes: 'Stashes',
  forge: 'Forge',
  actions: 'Actions',
  reviews: 'Reviews',
  issues: 'Issues',
  tests: 'Tests',
};

/** Forge's four children, in the order `SECTION_TREE` declares them (Phase 28 Theme F). */
const FORGE_CHILDREN: readonly SectionKey[] = ['actions', 'reviews', 'issues', 'tests'];

/**
 * Fold state for a repo's subsections, persisted in the ui-store as one shared
 * config (`collapsedRepoSections`) applied to whichever repo is shown in
 * single-repo view and to all repos simultaneously in all-repos view.
 *
 * Defaults to everything collapsed except `tags` and `forge`.
 */
function useSectionToggles() {
  const closed = useUiStore((s) => s.collapsedRepoSections);
  const toggleKey = useUiStore((s) => s.toggleRepoSectionKey);

  const section = (key: SectionKey) => ({
    collapsible: true,
    open: !closed.includes(key),
    onToggle: () => toggleRepoSection(key),
  });

  /**
   * `RemoteGroup`'s own fold, one composite key per remote (`remotes:origin`)
   * rather than a `SectionKey` — there is one `remotes` section but many
   * remotes, each with its own fold. Joins the same shared config as `section`
   * above so persistence covers it for free.
   */
  const remoteGroup = (name: string) => {
    const key = `remotes:${name}`;
    return { open: !closed.includes(key), onToggle: () => toggleKey(key) };
  };

  return { section, remoteGroup };
}

export function RepoTree({
  repo,
  refs,
  remotes,
  stashes,
  statuses,
  sections,
  expanded,
  refMenu,
  worktreeMenu,
  sectionMenu,
  parentSectionMenu,
  stashMenu,
  onStashPush,
  onViewAllChanges,
  onCheckout,
}: {
  repo: RepoDescriptor;
  refs: Ref[];
  remotes: Remote[];
  stashes: StashEntry[];
  statuses: WorktreeStatuses;
  sections: ViewSections;
  /**
   * Theme K.2: whether `RepoItem`'s `<Collapse>` around this tree is open —
   * this component itself never unmounts (`Collapse` only clips it), so a
   * re-expand needs its own reveal signal rather than a free mount/unmount.
   */
  expanded: boolean;
  refMenu: (ref: Ref) => MenuItem[];
  worktreeMenu: (worktree: Worktree) => MenuItem[];
  sectionMenu: (kind: RefSectionKey, refs: readonly Ref[]) => MenuItem[];
  parentSectionMenu: (kind: 'branches') => MenuItem[];
  stashMenu: (entry: StashEntry) => MenuItem[];
  onStashPush: () => void;
  onViewAllChanges: (worktreePath: string, label: string) => void;
  onCheckout: (ref: Ref) => void;
}) {
  const [showAllTags, setShowAllTags] = useState(false);
  const { section, remoteGroup } = useSectionToggles();
  const dialogs = useDialogs();
  // Theme K.2: re-expanding replays the cascade; a status/branch refresh
  // while already expanded (same `repo.id`, same reveal count) never does.
  const revealCount = useRevealCount(expanded);
  const cascade = useCascadeReveal({ revealKey: `${repo.id}:${revealCount}` });

  useEffect(() => subscribePointerTracking(), []);

  const { branches, remotes: remoteGroups, tags } = useMemo(() => partitionRefs(refs), [refs]);

  const forgeByName = useMemo(
    () => new Map(remotes.map((remote: Remote) => [remote.name, remote.forge])),
    [remotes],
  );

  /**
   * Whether Forge's whole subtree has anything to say — until Theme H lands,
   * "supported kind" is the gate; after it, the capability matrix decides.
   * Computed once here rather than inside each child (Theme F): the generic
   * parent-wrapping walk in `renderSection` has no way to tell, after the
   * fact, whether a child it rendered actually produced content, so the forge
   * node is skipped before the walk ever reaches it.
   */
  const hasSupportedForge = (() => {
    const kind = pickForgeRemote(remotes)?.forge?.kind;
    return kind !== undefined && isSupportedForgeKind(kind);
  })();

  // The main worktree is listed alongside the linked ones: git models it as a
  // worktree too, so the list is uniform with the primary checkout flagged.
  const worktrees = useMemo(
    () => [...repo.worktrees].sort((a, b) => Number(b.isMain) - Number(a.isMain)),
    [repo.worktrees],
  );

  /**
   * CI verdicts for the branch dots — from cache only, never fetched for.
   *
   * `enabled: false` is doing real work here. It closes the loop
   * `.midnite/tasks/outstanding.md` left open ("Branch checks — the RAG dot's real
   * source") without paying for it: if the user has opened Actions on this
   * repo, the runs are already in the query cache and every branch tip that
   * matches one gets a real red/amber/green. If they have not, this fetches
   * nothing, `runs` is undefined, and every branch reports `unknown` and shows
   * no dot — which is the behaviour the dot was designed around. A green dot
   * meaning "no data" is worse than no dot; a `gh` subprocess per repo just to
   * colour a 6px circle is worse than both.
   */
  const { data: cachedRuns } = useForgeRuns(repo.id, false);

  const changedOf = (path: string): number => statuses.byPath.get(path)?.entries.length ?? 0;
  const conflictedOf = (path: string): number =>
    statuses.byPath.get(path)?.entries.filter((entry) => entry.conflicted).length ?? 0;

  /*
    In filter mode the tree shows only what the mode is about. Local, Remotes,
    Tags, Actions and Reviews are all answers to questions the Changes view is
    not asking, and leaving them in place would mean the filter had removed
    repositories while keeping two hundred tags.
  */
  const visibleWorktrees = sections.dirtyOnly
    ? worktrees.filter((worktree) => changedOf(worktree.path) > 0)
    : worktrees;

  const visibleTags = showAllTags ? tags : tags.slice(0, TAG_PREVIEW);

  /** One builder for both affordances, so right-click and the ellipsis agree. */
  const headingAction = (kind: RefSectionKey, count: number) => ({
    icon: LuEllipsisVertical,
    label: `${SECTION_TITLE[kind]} section actions`,
    onClick: () => {
      const items = sectionMenu(kind, refs);
      if (items.length === 0) return;
      dialogs.openMenu(lastPointer(), items);
    },
    count,
  });

  /** The equivalent of `headingAction` for a parent heading — `sectionMenu`'s
   * `refs` argument has nothing to give a parent, so this calls
   * `parentSectionMenu` instead. */
  const parentHeadingAction = (kind: 'branches') => ({
    icon: LuEllipsisVertical,
    label: `${SECTION_TITLE[kind]} section actions`,
    onClick: () => {
      const items = parentSectionMenu(kind);
      if (items.length === 0) return;
      dialogs.openMenu(lastPointer(), items);
    },
  });

  /**
   * A parent heading's count and action, keyed by `SectionKey` and read by
   * `renderSection`'s generic parent-wrapping branch below. `branches`'s count
   * matches what `Local` and `Remotes` already show on their own headings
   * rather than inventing a third arithmetic; `forge`'s (Theme F) is simpler
   * still — how many of its four children the active view currently shows,
   * 0–4, since most of them only know their own item count once opened (a
   * closed Reviews section has no `gh pr list` result to contribute) and a
   * count of visible *sections* is the one unit every child can always answer.
   * `forge` gets no `SECTION_ACTIONS` entry: unlike `Branches`, it has no
   * heading-level verb to offer.
   */
  const SECTION_COUNT: Partial<Record<SectionKey, number>> = {
    branches: branchesCount(branches, remoteGroups),
    forge: FORGE_CHILDREN.filter((key) => sections.visible(key)).length,
  };
  const SECTION_ACTIONS: Partial<Record<SectionKey, ReturnType<typeof parentHeadingAction>>> = {
    branches: parentHeadingAction('branches'),
  };

  /**
   * How many rows Forge's `cascadeStyle` entrance animation should count as
   * already having played, so its rows keep staggering in sequence rather than
   * all restarting at 0. Derived from `ALL_SECTIONS`' own order — the same
   * declaration the tree renders from — rather than a positional guess, so a
   * future reordering of what comes before Forge cannot leave this stale the
   * way `worktrees.length` was when Worktrees was fourth, not first.
   */
  const rowsBeforeForge: Partial<Record<SectionKey, number>> = {
    worktrees: visibleWorktrees.length,
    local: branches.length,
    remotes: remoteGroups.reduce((sum, group) => sum + group.refs.length, 0),
    tags: visibleTags.length,
  };
  const forgeIndex = ALL_SECTIONS.slice(0, ALL_SECTIONS.indexOf('forge'))
    .filter((key) => sections.visible(key))
    .reduce((sum, key) => sum + (rowsBeforeForge[key] ?? 0), 0);

  /**
   * A leaf's own renderer, keyed by `SectionKey` — a move, not a rewrite: each
   * body is the same JSX the four literal blocks used to hold. `branches` and
   * `forge` have none, which is what tells `renderSection` to wrap their
   * children in a generic parent heading instead; `stashes` is a leaf too,
   * rendering the `StashRow` list Phase 22 Theme B added below. Forge's four
   * (Theme F) are leaves exactly like
   * Worktrees/Local/Remotes/Tags above them — `renderSection` gates their
   * visibility and passes their `depth` the same way, so none of them checks
   * its own visibility anymore.
   */
  const SECTION_BODY: Partial<Record<SectionKey, (depth: 1 | 2) => ReactNode>> = {
    worktrees: (depth) => (
      <TreeSection
        title="Worktrees"
        count={visibleWorktrees.length}
        depth={depth}
        {...section('worktrees')}
        action={headingAction('worktrees', visibleWorktrees.length)}
      >
        {visibleWorktrees.map((worktree, i) => (
          <WorktreeRow
            key={worktree.id}
            repo={repo}
            worktree={worktree}
            cascading={cascade.active}
            cascadeStyle={cascade.styleFor(i)}
            // Every checkout now speaks for itself. This used to be
            // `isMain`-only — the primary's status was the only one fetched,
            // so attributing it to a linked worktree would have reported the
            // wrong directory's dirt. The invariant survives; the data caught
            // up.
            health={worktreeHealth(statuses.byPath.get(worktree.path))}
            changed={changedOf(worktree.path)}
            conflicted={conflictedOf(worktree.path)}
            menu={worktreeMenu}
            onViewAllChanges={onViewAllChanges}
          />
        ))}
      </TreeSection>
    ),
    local: (depth) => (
      /*
        "Local", not "Branches" — the parent heading now says "Branches" for
        the whole pair, and this child still says which HALF of it a row
        belongs to. `repos-panel.tsx`'s old comment argued against a rename;
        this is a parent, not one, and both children stay exactly as labelled.
      */
      <TreeSection
        title="Local"
        count={branches.length}
        depth={depth}
        {...section('local')}
        action={headingAction('local', branches.length)}
      >
        {branches.map((ref, i) => (
          <RefRow
            key={ref.fullName}
            refItem={ref}
            icon={LuGitBranch}
            cascading={cascade.active}
            cascadeStyle={cascade.styleFor(i)}
            depth={(depth + 1) as 2 | 3}
            health={branchHealth({
              ref,
              status: liveStatus(ref, statuses, repo),
              checks: checksVerdict(cachedRuns?.runs, ref.sha),
            })}
            changed={ref.worktreePath ? changedOf(ref.worktreePath) : 0}
            conflicted={ref.worktreePath ? conflictedOf(ref.worktreePath) : 0}
            menu={refMenu}
            onCheckout={onCheckout}
            onViewAllChanges={onViewAllChanges}
          />
        ))}
      </TreeSection>
    ),
    remotes: (depth) => (
      <TreeSection
        title="Remotes"
        count={remoteGroups.length}
        depth={depth}
        {...section('remotes')}
        action={headingAction('remotes', remoteGroups.length)}
      >
        {remoteGroups.map((group) => (
          <RemoteGroup
            key={group.name}
            name={group.name}
            refs={group.refs}
            forge={forgeByName.get(group.name) ?? null}
            originRepoId={repo.id}
            menu={refMenu}
            depth={(depth + 1) as 2 | 3}
            cascade={cascade}
            {...remoteGroup(group.name)}
          />
        ))}
      </TreeSection>
    ),
    tags: (depth) => (
      <TreeSection
        title="Tags"
        count={tags.length}
        depth={depth}
        {...section('tags')}
        action={
          tags.length > TAG_PREVIEW
            ? {
                label: showAllTags ? 'Show fewer' : `Show all ${tags.length}`,
                onClick: () => setShowAllTags((v) => !v),
              }
            : undefined
        }
      >
        {visibleTags.map((ref, i) => (
          <RefRow
            key={ref.fullName}
            refItem={ref}
            icon={LuTag}
            cascading={cascade.active}
            cascadeStyle={cascade.styleFor(i)}
            depth={(depth + 1) as 2 | 3}
            menu={refMenu}
          />
        ))}
      </TreeSection>
    ),
    stashes: (depth) => (
      <TreeSection
        title="Stashes"
        count={stashes.length}
        depth={depth}
        // A repo with none is the case the action exists for: pushing the
        // FIRST stash. Hiding on an empty count (`TreeSection`'s default)
        // would remove the only way to reach it from here.
        hideWhenEmpty={false}
        {...section('stashes')}
        action={{ label: 'Stash changes', onClick: onStashPush }}
      >
        {stashes.map((entry, i) => (
          <StashRow
            key={entry.selector}
            repo={repo}
            entry={entry}
            cascading={cascade.active}
            cascadeStyle={cascade.styleFor(i)}
            depth={(depth + 1) as 2 | 3}
            menu={stashMenu}
          />
        ))}
      </TreeSection>
    ),
    actions: (depth) => <ActionsSection repoId={repo.id} index={forgeIndex} depth={depth} />,
    reviews: (depth) => <ReviewsSection repoId={repo.id} index={forgeIndex + 1} depth={depth} />,
    issues: (depth) => <IssuesSection repoId={repo.id} index={forgeIndex + 2} depth={depth} />,
    tests: (depth) => <TestsSection repoId={repo.id} depth={depth} />,
  };

  /**
   * The walk that deletes the coincidence: `SECTION_TREE` is the only thing
   * that decides what renders and in what order now, so a section the
   * declaration does not contain cannot appear here by accident. A node with
   * its own `SECTION_BODY` entry renders that (a leaf's rows — `stashes`
   * included, since Phase 22 Theme B); a childless node with none renders
   * nothing; anything else is a parent wrapping its own recursively rendered
   * children one rung deeper — `Branches` and `Forge`, matching the
   * load-bearing visibility rule Theme A already gives them via
   * `sections.visible`.
   *
   * `forge` gets one more gate before that: `gh` speaks GitHub only, so
   * without a GitHub remote none of its four children — Tests included, since
   * it is nested here rather than left as a fifth top-level section (Theme
   * F's own open decision) — has anything to say, and the generic
   * parent-wrapping branch below has no way to know that after the fact.
   */
  function renderSection(node: SectionNode, depth: 1 | 2): ReactNode {
    if (!sections.visible(node.key)) return null;
    if (node.key === 'forge' && !hasSupportedForge) return null;
    const body = SECTION_BODY[node.key];
    if (body) return <Fragment key={node.key}>{body(depth)}</Fragment>;
    if (node.children && node.children.length > 0) {
      return (
        <TreeSection
          key={node.key}
          title={SECTION_TITLE[node.key]}
          count={SECTION_COUNT[node.key]}
          depth={depth}
          hideWhenEmpty={false}
          action={SECTION_ACTIONS[node.key]}
          {...section(node.key)}
        >
          {node.children.map((child) => renderSection(child, (depth + 1) as 1 | 2))}
        </TreeSection>
      );
    }
    return null;
  }

  return <div className="pb-1">{SECTION_TREE.map((node) => renderSection(node, 1))}</div>;
}

/**
 * The status of the checkout a branch is actually live in.
 *
 * The rule this preserves: only a checkout's OWN status may speak for it.
 * `branchHealth` would happily fold the primary checkout's dirt into a branch
 * living in another worktree, and the row would then report a directory the
 * user is not looking at.
 */
function liveStatus(
  ref: Ref,
  statuses: WorktreeStatuses,
  repo: RepoDescriptor,
): StatusResult | undefined {
  if (ref.worktreePath) return statuses.byPath.get(ref.worktreePath);
  if (!ref.isHead) return undefined;
  const main = repo.worktrees.find((worktree) => worktree.isMain);
  return main ? statuses.byPath.get(main.path) : undefined;
}

/**
 * Where the last pointer event landed, for a menu opened from a heading.
 *
 * `TreeSection`'s `action` is a bare `onClick: () => void` — it never sees the
 * event — and widening that prop for one caller would push a menu concern into
 * a layout primitive that four other places use. Tracking the pointer is the
 * smaller intrusion, and it degrades correctly: a keyboard activation with no
 * prior pointer opens the menu at the top-left rather than nowhere.
 */
let pointer = { clientX: 0, clientY: 0 };
let pointerListenerRefCount = 0;

function onPointerDown(event: PointerEvent): void {
  pointer = { clientX: event.clientX, clientY: event.clientY };
}

/**
 * Ref-counted so every `RepoTree` instance shares one `pointerdown` listener
 * instead of leaking a fresh module-scope one per hot-reload or test render.
 */
function subscribePointerTracking(): () => void {
  if (pointerListenerRefCount === 0) {
    window.addEventListener('pointerdown', onPointerDown, true);
  }
  pointerListenerRefCount += 1;
  return () => {
    pointerListenerRefCount -= 1;
    if (pointerListenerRefCount === 0) {
      window.removeEventListener('pointerdown', onPointerDown, true);
    }
  };
}
const lastPointer = () => pointer;

/**
 * One remote's branches, with a link out to the project when we can build one.
 *
 * The button is absent rather than disabled for a remote we cannot resolve — a
 * local-path remote or an unrecognised host. A disabled control implies the
 * action exists and is currently unavailable; here there is simply no web page
 * to open, and that is permanent for that remote.
 */
function RemoteGroup({
  name,
  refs,
  forge,
  originRepoId,
  menu,
  depth,
  open,
  onToggle,
  cascade,
}: {
  name: string;
  refs: Ref[];
  forge: Remote['forge'];
  /** Feeds `openInMidnite`'s derived tab group for the project link below. */
  originRepoId: string;
  menu: (ref: Ref) => MenuItem[];
  /** This group heading's own rung; its refs render one rung deeper. */
  depth: 2 | 3;
  /** Fold state, lifted to the ui-store — see `useSectionToggles`'s `remoteGroup`. */
  open: boolean;
  onToggle: () => void;
  /** Theme K.2 — the parent `RepoTree`'s own shared cascade instance. */
  cascade: CascadeReveal;
}) {
  const projectUrl = forge ? forgeProjectUrl(forge) : null;

  return (
    <TreeSection
      title={name}
      count={refs.length}
      icon={<LuCloud aria-hidden className="h-3 w-3 shrink-0 text-muted-foreground" />}
      collapsible
      open={open}
      onToggle={onToggle}
      depth={depth}
      action={
        projectUrl === null || forge === null
          ? undefined
          : {
              icon: LuSquareArrowOutUpRight,
              label: `Open ${forge.owner}/${forge.repo} on ${forge.host}`,
              onClick: () => openInMidnite(projectUrl, { originRepoId }),
            }
      }
    >
      {refs.map((ref, i) => (
        <RefRow
          key={ref.fullName}
          refItem={ref}
          icon={LuGitBranch}
          cascading={cascade.active}
          cascadeStyle={cascade.styleFor(i)}
          depth={(depth + 1) as 3 | 4}
          menu={menu}
        />
      ))}
    </TreeSection>
  );
}

/**
 * One ref row — a branch, a remote branch, or a tag.
 *
 * Three affordances, deliberately overlapping: right-click and a hover ellipsis
 * open the same menu (a context menu alone is an affordance nobody finds), and
 * the two verbs worth a dedicated button get one — switching this repository's
 * primary checkout, and reading the whole checkout's diff.
 */
function RefRow({
  refItem,
  icon: Icon,
  cascading,
  cascadeStyle,
  depth,
  health,
  changed = 0,
  conflicted = 0,
  menu,
  onCheckout,
  onViewAllChanges,
}: {
  refItem: Ref;
  icon: typeof LuGitBranch;
  cascading: boolean;
  cascadeStyle: CSSProperties;
  /** The `TREE_INDENT` rung this row renders at — see `tree-indent.ts`'s ladder. */
  depth: 2 | 3 | 4;
  health?: BranchHealth;
  changed?: number;
  conflicted?: number;
  menu: (ref: Ref) => MenuItem[];
  onCheckout?: (ref: Ref) => void;
  onViewAllChanges?: (worktreePath: string, label: string) => void;
}) {
  const dialogs = useDialogs();
  const ahead = refItem.upstream?.ahead ?? 0;
  const behind = refItem.upstream?.behind ?? 0;

  // Checked out somewhere else: git refuses to check the same branch out twice,
  // so the row says why rather than looking merely inert.
  const elsewhere = refItem.worktreePath !== null && !refItem.isHead;
  const switchable =
    onCheckout !== undefined && refItem.kind === 'localBranch' && !refItem.isHead && !elsewhere;

  // The dot is the checked-out marker first and a health readout second, so a
  // branch nobody knows anything about shows nothing at all rather than a
  // fourth, meaningless colour on every row.
  const dot = health && (refItem.isHead || health.level !== 'unknown') ? health : null;

  const openMenu = (at: { clientX: number; clientY: number }) =>
    dialogs.openMenu(at, menu(refItem));

  // "Actions for main" is ambiguous the moment a worktree is also called main
  // — which is the common case, not an edge one.
  const kindWord = refItem.kind === 'tag' ? 'tag' : 'branch';

  const row = (
    <div
      onContextMenu={(event) => {
        event.preventDefault();
        openMenu(event);
      }}
      style={cascadeStyle}
      className={`group flex items-center gap-1.5 py-0.5 pr-2 text-[13px] transition-colors hover:bg-accent/30 ${
        cascading ? 'animate-fade-in-up cascade-delay' : ''
      } ${TREE_INDENT[depth]} ${elsewhere ? 'text-muted-foreground' : ''}`}
    >
      <Icon aria-hidden className="h-3 w-3 shrink-0 text-muted-foreground" />
      <span className="truncate">{shortName(refItem)}</span>
      {dot ? (
        <BranchDot
          health={dot}
          what={refItem.isHead ? 'Primary checkout' : refItem.name}
          pulse={refItem.isHead}
        />
      ) : null}
      {refItem.upstream?.gone ? (
        <span className="shrink-0 text-[10px] uppercase tracking-wide text-destructive">gone</span>
      ) : null}
      <ChangeCountPill count={changed} conflicted={conflicted} what={refItem.name} />

      {/*
        The counts sit right, and everything that only appears on hover shares
        that edge. `ml-auto` on the first of them is what pushes the group
        there without a spacer element.
      */}
      {ahead > 0 || behind > 0 ? (
        <span className="ml-auto shrink-0 tabular-nums text-[10px] text-muted-foreground">
          {ahead > 0 ? `↑${ahead}` : ''}
          {behind > 0 ? `↓${behind}` : ''}
        </span>
      ) : null}

      <span className="ml-auto flex shrink-0 items-center opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        {onViewAllChanges && refItem.worktreePath ? (
          <IconButton
            icon={AiOutlineDiff}
            label={`View all changes in branch ${refItem.name}`}
            size="sm"
            onClick={() => onViewAllChanges(refItem.worktreePath!, refItem.name)}
          />
        ) : null}
        {switchable ? (
          <IconButton
            icon={LuArrowRightLeft}
            label={`Switch primary checkout to ${refItem.name}`}
            size="sm"
            onClick={() => onCheckout?.(refItem)}
          />
        ) : null}
        <IconButton
          icon={LuEllipsisVertical}
          label={`Actions for ${kindWord} ${refItem.name}`}
          size="sm"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            openMenu({
              clientX: event.clientX || rect.left,
              clientY: event.clientY || rect.bottom,
            });
          }}
        />
      </span>
    </div>
  );

  return elsewhere ? (
    <Tooltip label={`Checked out in ${refItem.worktreePath}`}>{row}</Tooltip>
  ) : (
    row
  );
}

/**
 * One entry in the Stashes section (Phase 22 Theme B) — `%gs`'s own message
 * as the primary text, a relative timestamp, and the row menu on right-click
 * or the hover ellipsis, matching `RefRow`'s own grammar exactly.
 *
 * No file-count chip: `StashEntry` (the git-engine contract Theme A shipped)
 * carries no per-entry file count, and `git stash list` has no `--format`
 * token for one — adding it would mean a second subprocess per row, which is
 * a worse cost than the chip the doc asked for is worth. Left for a later
 * pass if it turns out to matter in practice.
 */
function StashRow({
  repo,
  entry,
  cascading,
  cascadeStyle,
  depth,
  menu,
}: {
  repo: RepoDescriptor;
  entry: StashEntry;
  cascading: boolean;
  cascadeStyle: CSSProperties;
  depth: 2 | 3;
  menu: (entry: StashEntry) => MenuItem[];
}) {
  const dialogs = useDialogs();
  const now = useNow();
  const selectedRepoId = useUiStore((s) => s.selectedRepoId);
  const graphSelection = useUiStore((s) => s.graphSelection);
  const selectRepo = useUiStore((s) => s.selectRepo);
  const selectStash = useUiStore((s) => s.selectStash);

  const active =
    selectedRepoId === repo.id &&
    graphSelection?.kind === 'stash' &&
    graphSelection.selector === entry.selector;

  const openMenu = (at: { clientX: number; clientY: number }) => dialogs.openMenu(at, menu(entry));

  return (
    <div
      onContextMenu={(event) => {
        event.preventDefault();
        openMenu(event);
      }}
      style={cascadeStyle}
      className={`group flex items-center gap-1.5 py-0.5 pr-2 text-[13px] transition-colors ${
        cascading ? 'animate-fade-in-up cascade-delay' : ''
      } ${active ? 'bg-accent/60' : 'hover:bg-accent/30'} ${TREE_INDENT[depth]}`}
    >
      {/*
        Selecting a stash opens the graph's inspector on it (Phase 22 Theme
        D) — the same panel Theme C's pseudo-rows open, so there is one place
        a stash is ever read from, whichever list it was clicked in.
      */}
      <button
        type="button"
        onClick={() => {
          if (selectedRepoId !== repo.id) selectRepo(repo.id);
          selectStash(entry.selector);
        }}
        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
      >
        <LuPackage aria-hidden className="h-3 w-3 shrink-0 text-muted-foreground" />
        <span className="truncate">{entry.message}</span>
      </button>
      <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
        {relativeAge(new Date(entry.authoredAt * 1000).toISOString(), now.getTime())}
      </span>
      <span className="ml-auto flex shrink-0 items-center opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <IconButton
          icon={LuEllipsisVertical}
          label={`Actions for stash ${entry.selector}`}
          size="sm"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            openMenu({
              clientX: event.clientX || rect.left,
              clientY: event.clientY || rect.bottom,
            });
          }}
        />
      </span>
    </div>
  );
}

function WorktreeRow({
  repo,
  worktree,
  cascading,
  cascadeStyle,
  health,
  changed,
  conflicted,
  menu,
  onViewAllChanges,
}: {
  repo: RepoDescriptor;
  worktree: Worktree;
  cascading: boolean;
  cascadeStyle: CSSProperties;
  health?: BranchHealth;
  changed: number;
  conflicted: number;
  menu: (worktree: Worktree) => MenuItem[];
  onViewAllChanges: (worktreePath: string, label: string) => void;
}) {
  const dialogs = useDialogs();
  const selectedWorktreePath = useUiStore((s) => s.selectedWorktreePath);
  const selectedRepoId = useUiStore((s) => s.selectedRepoId);
  const selectRepo = useUiStore((s) => s.selectRepo);
  const selectWorktree = useUiStore((s) => s.selectWorktree);

  const active = selectedRepoId === repo.id && selectedWorktreePath === worktree.path;
  const label = worktree.branch ?? 'detached';

  const onSelect = () => {
    if (selectedRepoId !== repo.id) selectRepo(repo.id);
    selectWorktree(worktree.path);
  };

  const openMenu = (at: { clientX: number; clientY: number }) =>
    dialogs.openMenu(at, menu(worktree));

  /**
   * A folder glyph, deliberately unlike the branch's `GitBranch`.
   *
   * A worktree is a directory on disk that happens to have a branch checked
   * out; a branch is a line of history. They were both `⑂` before, which made
   * the two halves of the tree read as one repeated list.
   */
  const Icon = worktree.prunable ? LuFolderX : worktree.isMain ? LuFolderCheck : LuFolderGit2;

  return (
    <div
      onContextMenu={(event) => {
        event.preventDefault();
        openMenu(event);
      }}
      style={cascadeStyle}
      className={`group flex items-center gap-1.5 py-0.5 ${TREE_INDENT[2]} pr-2 text-[13px] transition-colors ${
        cascading ? 'animate-fade-in-up cascade-delay' : ''
      } ${active ? 'bg-accent/60' : 'hover:bg-accent/30'}`}
    >
      <Tooltip label={worktree.path}>
        <button
          type="button"
          onClick={onSelect}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <Icon
            aria-hidden
            className={`h-3 w-3 shrink-0 ${
              worktree.prunable ? 'text-destructive' : 'text-muted-foreground'
            }`}
          />
          <span className="truncate">{label}</span>
          {/*
            No pulse here. The breathing dot marks the live checkout in the
            Local list; repeating it a few rows down would put two animations on
            one repository, drawing the eye to the least informative of them.
          */}
          {health && health.level !== 'unknown' ? (
            <BranchDot health={health} what={worktree.branch ?? worktree.path} />
          ) : null}
          <ChangeCountPill count={changed} conflicted={conflicted} what={label} />
          {worktree.isMain ? (
            <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground">
              main
            </span>
          ) : null}
          {worktree.prunable ? (
            <span className="shrink-0 text-[10px] uppercase tracking-wide text-destructive">
              missing
            </span>
          ) : null}
          {worktree.locked ? (
            <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground">
              locked
            </span>
          ) : null}
        </button>
      </Tooltip>

      {/*
        The bare `X` that used to live here is gone, and with it the inline
        "Remove / Cancel" swap it opened. Removal now goes through the shared
        confirm dialog: it can say how many uncommitted changes are at stake
        BEFORE the click, which two unlabelled buttons appearing in a 20px-tall
        row cannot.
      */}
      <span className="flex shrink-0 items-center opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <IconButton
          icon={AiOutlineDiff}
          label={`View all changes in worktree ${label}`}
          disabled={changed === 0}
          disabledReason="This checkout has no uncommitted changes."
          size="sm"
          onClick={() => onViewAllChanges(worktree.path, label)}
        />
        <IconButton
          icon={LuEllipsisVertical}
          label={`Actions for worktree ${label}`}
          size="sm"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            openMenu({
              clientX: event.clientX || rect.left,
              clientY: event.clientY || rect.bottom,
            });
          }}
        />
      </span>
    </div>
  );
}

/**
 * The `Branches` parent heading's count — local branches plus remote-tracking
 * groups, matching the two numbers `Local` and `Remotes` already show on
 * their own headings (`branches.length`, `remoteGroups.length`) rather than
 * inventing a third arithmetic (e.g. every remote-tracking ref, which neither
 * child counts).
 */
export function branchesCount(
  branches: readonly Ref[],
  remoteGroups: readonly { name: string; refs: Ref[] }[],
): number {
  return branches.length + remoteGroups.length;
}

/** `origin/feat/x` displays as `feat/x` under its `origin` group. */
const shortName = (ref: Ref): string =>
  ref.kind === 'remoteBranch' ? ref.name.slice(ref.name.indexOf('/') + 1) : ref.name;

/**
 * Split a repo's refs into the tree's three ref sections.
 *
 * Remote branches group by the segment before the first `/` — `origin/main`
 * and `upstream/main` are different branches on different remotes, and a flat
 * list of them is unreadable the moment a second remote exists.
 */
export function partitionRefs(refs: readonly Ref[]): {
  branches: Ref[];
  remotes: { name: string; refs: Ref[] }[];
  tags: Ref[];
} {
  const branches: Ref[] = [];
  const tags: Ref[] = [];
  const byRemote = new Map<string, Ref[]>();

  for (const ref of refs) {
    if (ref.kind === 'localBranch') branches.push(ref);
    else if (ref.kind === 'tag') tags.push(ref);
    else if (ref.kind === 'remoteBranch') {
      const slash = ref.name.indexOf('/');
      // A remote ref with no `/` cannot be attributed to a remote; bucket it
      // under its own name rather than dropping it silently.
      const remote = slash === -1 ? ref.name : ref.name.slice(0, slash);
      const bucket = byRemote.get(remote);
      if (bucket) bucket.push(ref);
      else byRemote.set(remote, [ref]);
    }
  }

  return {
    // HEAD first, then alphabetical — the branch you are on is the one you look
    // for, and it should not move as the list grows.
    branches: branches.sort(
      (a, b) => Number(b.isHead) - Number(a.isHead) || a.name.localeCompare(b.name),
    ),
    remotes: [...byRemote.entries()]
      .map(([name, list]) => ({ name, refs: list.sort((a, b) => a.name.localeCompare(b.name)) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    tags: tags.sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true })),
  };
}
