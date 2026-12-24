import { useEffect, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';

import type { IconType } from 'react-icons';
import {
  LuArrowLeft,
  LuArrowRight,
  LuChevronRight,
  LuCloud,
  LuFolderGit2,
  LuGitBranch,
  LuGitCommitHorizontal,
  LuLayers,
  LuPlus,
  LuRotateCw,
  LuStar,
  LuZap,
} from 'react-icons/lu';

import type { RepoDescriptor, WorkspaceDescriptor } from '@midnite/studio-shared';

import { AddRepoModal } from '../features/repos/add-repo-modal';
import { WORKSPACE_COLORS } from '../features/repos/workspaces-section';
import {
  orderWorkspaces,
  resolveWorkspaceIconUrl,
  useWorkspacesStore,
} from '../features/repos/workspaces-store';
import { chordFor, displayChord } from '../features/status-bar/chord-hint';
import { bridge } from '../services/bridge';
import { reportFailure } from '../services/bridge-result';
import { useRefs, useRepoLogo, useRepos } from '../services/queries';
import { useStatus, useTargetedGitOp } from '../services/use-status';
import { SETTINGS_PAGES, useUiStore, type ViewId } from '../store/ui-store';
import type { MenuItem } from './context-menu';
import { useDialogs } from './dialog-host';
import { IconButton } from './icon-button';
import { SETTINGS_PAGE_ICON, VIEW_ICON } from './nav-icons';

/**
 * Short labels for the rail's views, duplicated from `app.tsx`'s `NAV_ITEMS`
 * rather than imported: that module also carries the rail's ordering and forge
 * gating, and a breadcrumb only ever needs these eight short strings. The
 * glyphs beside them are NOT duplicated — they come from the shared
 * `nav-icons` map, so a view wears one icon everywhere.
 */
const VIEW_LABELS: Record<ViewId, string> = {
  landing: 'Home',
  dashboard: 'Dashboard',
  books: 'Books',
  startup: 'Startup',
  notes: 'Notes',
  chats: 'Chats',
  knowledge: 'Knowledge',
  files: 'Explorer',
  search: 'Search',
  tests: 'Tests',
  database: 'Database',
  graph: 'Timeline',
  actions: 'Actions',
  reviews: 'Reviews',
  tasks: 'Tasks',
  history: 'History',
  'git-host': 'Self-Hosted',
  councils: 'Councils',
  workflows: 'Graphs',
  prompts: 'Prompts',
  media: 'Media',
  assets: 'Assets',
  environments: 'Environments',
  'game-engine': 'Game Engine',
  science: 'Science',
  health: 'Health',
  browser: 'Browser',
  models: 'Models',
  agents: 'Agents',
  sessions: 'Sessions',
  optimizer: 'Optimizer',
  monitor: 'Monitor',
  vault: 'Vault',
  capture: 'Capture',
  vanguard: 'Guardian',
  apiClient: 'API Client',
  settings: 'Settings',
};


function HistoryButtons() {
  const canGoBack = useUiStore((s) => s.viewHistoryIndex > 0);
  const canGoForward = useUiStore((s) => s.viewHistoryIndex < s.viewHistory.length - 1);

  return (
    <div className="flex shrink-0 items-center">
      <IconButton
        icon={LuArrowLeft}
        label="Back"
        size="sm"
        disabled={!canGoBack}
        onClick={() => useUiStore.getState().goBack()}
      />
      <IconButton
        icon={LuArrowRight}
        label="Forward"
        size="sm"
        disabled={!canGoForward}
        onClick={() => useUiStore.getState().goForward()}
      />
    </div>
  );
}

/**
 * Left-click reloads the way a plain browser refresh does; right-click opens
 * a menu for the hard-refresh variant that bypasses the HTTP cache — the same
 * split a browser's own reload button makes.
 *
 * Both rows carry their chord as a `description`, read from the keymap rather
 * than written out here: this button is where someone discovers that the app
 * reloads at all, and `Mod+R`/`Mod+Shift+R` are the gesture they will reach
 * for the second time.
 */
export function ReloadButton() {
  const dialogs = useDialogs();

  const softChord = displayChord(chordFor('app.reload', 'Mod+r'));
  const hardChord = displayChord(chordFor('app.hardReload', 'Mod+Shift+r'));

  const items: MenuItem[] = [
    {
      label: 'Reload',
      icon: LuRotateCw,
      description: softChord,
      onSelect: () => bridge()?.window.reload(false),
    },
    {
      label: 'Hard Reload',
      icon: LuZap,
      description: hardChord,
      onSelect: () => bridge()?.window.reload(true),
      danger: true,
    },
  ];

  return (
    <div
      className="shrink-0"
      onContextMenu={(event) => {
        event.preventDefault();
        dialogs.openMenu(event, items);
      }}
    >
      <IconButton
        icon={LuRotateCw}
        label={`Reload window (${softChord} · right-click for hard reload)`}
        size="sm"
        onClick={() => bridge()?.window.reload(false)}
      />
    </div>
  );
}

type Crumb = {
  key: string;
  label: string;
  /**
   * Whether the label folds away once it has been read. True for the crumbs
   * that name the page you are already on — they are the ones whose text is
   * redundant a few seconds after arrival; the repo and branch crumbs answer
   * "which of my things is this?", which never stops being worth showing.
   */
  collapsible?: boolean;
  /**
   * The glyph shown ahead of the label. Every crumb has one: a breadcrumb where
   * only some segments carry an icon reads as a ragged list rather than a path,
   * and the glyph is what says *what kind of thing* a truncated name is when
   * the label alone has been cut to "midnite-…".
   */
  icon: IconType;
  onSelect?: (event: ReactMouseEvent<HTMLButtonElement>) => void;
};

/**
 * The repo switcher's rows, grouped the way the repos panel groups them:
 * Favourites, then repos in no workspace, then one group per workspace in its
 * persisted order. Each group opens with a `header` row carrying its logo (a
 * star, the workspace's own image or tinted layers glyph). With no favourites
 * and no workspaces it stays the flat list it always was — a lone
 * "Repositories" heading over everything says nothing. The current repo is
 * left out of every group: this menu switches *to* a repo.
 */
export function buildRepoSwitcherItems({
  repos,
  selectedRepoId,
  favouriteRepoIds,
  workspaces,
}: {
  repos: readonly RepoDescriptor[];
  selectedRepoId: string | null;
  favouriteRepoIds: readonly string[];
  workspaces: readonly WorkspaceDescriptor[];
}): MenuItem[] {
  const others = repos.filter((r) => r.id !== selectedRepoId);
  const byId = new Map(others.map((r) => [r.id, r]));
  const row = (repo: RepoDescriptor, group: string): MenuItem => ({
    id: `${group}:${repo.id}`,
    label: repo.name,
    icon: LuFolderGit2,
    // Matched by the filter box in addition to the label, so two repos
    // checked out under the same folder name (a fork and its upstream, say)
    // are still distinguishable by path without printing one on every row.
    keywords: repo.path,
    onSelect: () => useUiStore.getState().selectRepo(repo.id),
  });

  const favouriteIds = new Set(favouriteRepoIds);
  const favourites = others.filter((r) => favouriteIds.has(r.id));
  const assigned = new Set<string>();
  const workspaceGroups = workspaces
    .map((workspace) => {
      const members: RepoDescriptor[] = [];
      for (const member of workspace.members) {
        if (member.repoId) assigned.add(member.repoId);
        const repo = member.repoId ? byId.get(member.repoId) : undefined;
        if (repo) members.push(repo);
      }
      return { workspace, members };
    })
    .filter((group) => group.members.length > 0);
  // Favourites already have their own group; repeating one under
  // "Repositories" would only make the switcher longer.
  const ungrouped = others.filter((r) => !assigned.has(r.id) && !favouriteIds.has(r.id));

  if (favourites.length === 0 && workspaceGroups.length === 0) {
    return others.map((repo) => row(repo, 'repos'));
  }

  const items: MenuItem[] = [];
  if (favourites.length > 0) {
    items.push({
      type: 'header',
      id: 'hdr:favourites',
      label: 'Favourites',
      icon: LuStar,
      iconStyle: { color: 'rgb(245 158 11)' },
    });
    items.push(...favourites.map((repo) => row(repo, 'fav')));
  }
  if (ungrouped.length > 0) {
    items.push({ type: 'header', id: 'hdr:repos', label: 'Repositories', icon: LuFolderGit2 });
    items.push(...ungrouped.map((repo) => row(repo, 'repos')));
  }
  for (const { workspace, members } of workspaceGroups) {
    const color = WORKSPACE_COLORS.find((c) => c.id === workspace.color);
    const iconUrl = resolveWorkspaceIconUrl(workspace, repos);
    items.push({
      type: 'header',
      id: `hdr:ws:${workspace.id}`,
      label: workspace.name,
      icon: LuLayers,
      ...(color ? { iconStyle: { color: color.swatch } } : {}),
      ...(iconUrl ? { iconUrl } : {}),
    });
    items.push(...members.map((repo) => row(repo, `ws:${workspace.id}`)));
  }
  return items;
}

/**
 * Repo → branch → view/settings-page, built from state the app already
 * tracks rather than a route. The parts a plain breadcrumb would leave inert
 * act: the repo crumb opens a switcher (a sideways jump a strict "ancestor
 * path" breadcrumb couldn't offer) that ends in the repos panel's own "Add a
 * repository…" entry, and the branch crumb opens a searchable picker that
 * checks a branch out.
 */
function useBreadcrumbs(onAddRepo: () => void): Crumb[] {
  const activeView = useUiStore((s) => s.activeView);
  const settingsPage = useUiStore((s) => s.settingsPage);
  const selectedRepoId = useUiStore((s) => s.selectedRepoId);
  const { data: repos } = useRepos();
  const favouriteRepoIds = useUiStore((s) => s.favouriteRepoIds);
  const workspaceOrder = useUiStore((s) => s.workspaceOrder);
  const workspaces = useWorkspacesStore((s) => s.workspaces);
  const { data: status } = useStatus();
  const dialogs = useDialogs();
  const selectedWorktreePath = useUiStore((s) => s.selectedWorktreePath);
  const { data: refs } = useRefs(selectedRepoId);
  const checkout = useTargetedGitOp<{ target: string }>(
    { repoId: selectedRepoId, ...(selectedWorktreePath ? { worktreePath: selectedWorktreePath } : {}) },
    'checkout',
    (api, args, ctx) => api.ops.checkout({ ...ctx, target: args.target, detach: false }),
  );

  /**
   * The branch picker: every local branch, plus each remote-tracking branch
   * with no local namesake (checking `origin/x` out by its short name makes git
   * create the tracking branch rather than detach). Same filterable menu as
   * the repo switcher. The result is the normal `GitOpResult` envelope — a
   * dirty tree or conflict toasts/banners, it never throws.
   */
  const openBranchPicker = (event: ReactMouseEvent<HTMLButtonElement>) => {
    const all = refs ?? [];
    const locals = all.filter((r) => r.kind === 'localBranch');
    const localNames = new Set(locals.map((r) => r.name));
    const remotes = all.filter(
      (r) =>
        r.kind === 'remoteBranch' &&
        !r.name.endsWith('/HEAD') &&
        !localNames.has(r.name.slice(r.name.indexOf('/') + 1)),
    );
    const pick = (target: string) => () => void checkout.mutateAsync({ target }).then(reportFailure);
    const items: MenuItem[] = [
      ...locals.map(
        (ref): MenuItem => ({
          label: ref.name,
          icon: LuGitBranch,
          checked: ref.isHead,
          checkKind: 'radio',
          disabled: !ref.isHead && ref.worktreePath !== null,
          disabledReason: `Checked out in ${ref.worktreePath} — a branch can only be checked out once.`,
          onSelect: pick(ref.name),
        }),
      ),
      ...remotes.map(
        (ref): MenuItem => ({
          label: ref.name,
          icon: LuCloud,
          checked: false,
          checkKind: 'radio',
          keywords: 'remote',
          onSelect: pick(ref.name.slice(ref.name.indexOf('/') + 1)),
        }),
      ),
    ];
    dialogs.openMenu(event, items, {
      filterable: true,
      searchPlaceholder: 'Find a branch…',
      filterThreshold: 0,
    });
  };

  const crumbs: Crumb[] = [];
  const repo = repos?.find((r) => r.id === selectedRepoId);

  if (repo) {
    // Excludes the current repo deliberately: this menu is a switcher, and the
    // repo already named by the crumb that opens it has nowhere to switch
    // *to* — a row for it would only be a no-op with a checkmark nobody asked
    // for.
    const repoItems = buildRepoSwitcherItems({
      repos: repos ?? [],
      selectedRepoId,
      favouriteRepoIds,
      workspaces: orderWorkspaces(workspaces, workspaceOrder),
    });
    const items: MenuItem[] = [
      ...repoItems,
      ...(repoItems.length > 0 ? [{ type: 'separator' } as const] : []),
      // The same entry as the repos panel's "+" button, opening the same
      // modal — so a repo can be added without opening the sidebar first.
      {
        label: 'Add a repository…',
        icon: LuPlus,
        keywords: 'add new clone open local',
        onSelect: onAddRepo,
      },
    ];
    crumbs.push({
      key: 'repo',
      label: repo.name,
      icon: LuFolderGit2,
      onSelect: (event) =>
        dialogs.openMenu(
          event,
          items,
          // `repos-panel.tsx`'s sidebar has its own "Filter repos…" search
          // box, filtering the tree already on screen — a different job from
          // this one, which finds a repo to switch *to*, so it gets its own
          // wording rather than reusing that placeholder verbatim.
          { filterable: true, searchPlaceholder: 'Find a repo…' },
        ),
    });

    const branch = status?.branch;
    if (branch?.head) {
            crumbs.push({
        key: 'branch',
        label: branch.head,
        icon: LuGitBranch,
        onSelect: openBranchPicker,
      });
    } else if (branch?.detached && branch.oid) {
      // A commit glyph, not the branch one: detached HEAD is precisely the
      // state of standing on a commit rather than on a branch.
      crumbs.push({
        key: 'branch',
        label: `${branch.oid.slice(0, 7)} (detached)`,
        icon: LuGitCommitHorizontal,
        onSelect: openBranchPicker,
      });
    }
  }

  if (activeView === 'settings') {
    crumbs.push({
      key: 'settings',
      label: 'Settings',
      icon: VIEW_ICON.settings,
      collapsible: true,
      onSelect: () => useUiStore.getState().setSettingsPage('appearance'),
    });
    crumbs.push({
      key: 'settings-page',
      label: SETTINGS_PAGES.find((p) => p.id === settingsPage)?.label ?? 'Settings',
      icon: SETTINGS_PAGE_ICON[settingsPage],
      collapsible: true,
    });
  } else {
    crumbs.push({
      key: 'view',
      label: VIEW_LABELS[activeView],
      icon: VIEW_ICON[activeView],
      collapsible: true,
    });
  }

  return crumbs;
}

/**
 * How long a freshly-navigated page keeps its name on screen before the label
 * folds away and leaves only the glyph. Three seconds is long enough to read a
 * one-word label without being long enough to feel like a stuck banner.
 */
export const PAGE_LABEL_REVEAL_MS = 3000;

/**
 * `true` for the first {@link PAGE_LABEL_REVEAL_MS} after each navigation.
 *
 * Keyed on the page itself rather than on the crumb list, so re-selecting a
 * repo or landing on a new branch does not re-announce a page you never left.
 */
function usePageLabelReveal(): boolean {
  const activeView = useUiStore((s) => s.activeView);
  const settingsPage = useUiStore((s) => s.settingsPage);
  const pageKey = activeView === 'settings' ? `settings:${settingsPage}` : activeView;

  const [revealed, setRevealed] = useState(true);

  useEffect(() => {
    setRevealed(true);
    const timer = window.setTimeout(() => setRevealed(false), PAGE_LABEL_REVEAL_MS);
    return () => window.clearTimeout(timer);
  }, [pageKey]);

  return revealed;
}

/** The repo's own favicon/logo; renders nothing (no gap) when none was found. */
function RepoLogo({ repoId }: { repoId: string | undefined }) {
  const { data: dataUrl } = useRepoLogo(repoId);
  if (!dataUrl) return null;
  return (
    <img
      src={dataUrl}
      alt=""
      aria-hidden
      data-testid="breadcrumb-repo-logo"
      className="mr-1 h-4 w-4 shrink-0 rounded-sm object-contain"
    />
  );
}

export function Breadcrumbs() {
  const selectedRepoId = useUiStore((s) => s.selectedRepoId);
  const [addRepoOpen, setAddRepoOpen] = useState(false);
  const crumbs = useBreadcrumbs(() => setAddRepoOpen(true));
  const revealed = usePageLabelReveal();

  return (
    <nav aria-label="Location" className="flex min-w-0 items-center text-xs">
      {addRepoOpen ? <AddRepoModal onClose={() => setAddRepoOpen(false)} /> : null}
      {crumbs.map((crumb, index) => {
        const isLast = index === crumbs.length - 1;
        const isRepo = crumb.key === 'repo';
        const isBranch = crumb.key === 'branch';
        const Icon = crumb.icon;
        /*
          `shrink-0` on the glyph and `truncate` on the label, not the other way
          round: when the strip runs out of room it is the long repo or branch
          NAME that should give way, and a half-clipped icon would read as a
          rendering fault.
        */
        const icon = (
          <Icon
            aria-hidden
            className={`h-3 w-3 shrink-0 ${isBranch ? 'text-primary' : ''}`}
          />
        );

        /*
          The label carries its own left margin (via `ml-1`, or via
          `.breadcrumb-page-label` for the folding ones) instead of the row
          using a flex `gap`: a gap survives its label collapsing to zero
          width and leaves a hanging space after the icon.
        */
        const emphasis = isBranch ? 'font-bold text-primary' : '';
        const label = crumb.collapsible ? (
          <span className={`breadcrumb-page-label ${emphasis}`} data-revealed={revealed}>
            {crumb.label}
          </span>
        ) : (
          <span className={`ml-1 max-w-[9rem] truncate ${emphasis}`}>{crumb.label}</span>
        );

        const base = 'breadcrumb-crumb flex min-w-0 items-center';
        let buttonClass = `${base} rounded px-1 py-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground`;
        let spanClass = `${base} px-1 py-0.5 ${
          isLast ? 'font-medium text-foreground' : 'text-muted-foreground'
        }`;

        if (isRepo) {
          buttonClass = `breadcrumb-repo-pill ${base} cursor-pointer rounded-full px-2 py-0.5 text-foreground transition-all`;
          spanClass = `breadcrumb-repo-pill ${base} rounded-full px-2 py-0.5 text-foreground transition-all`;
        } else if (isBranch) {
          buttonClass = `${base} rounded px-1 py-0.5 font-bold text-primary transition-colors hover:bg-accent/50`;
          spanClass = `${base} px-1 py-0.5 font-bold text-primary`;
        }

        return (
          <span key={crumb.key} className="flex min-w-0 items-center">
            {index > 0 ? (
              <LuChevronRight
                aria-hidden
                className="h-2.5 w-2.5 shrink-0 text-muted-foreground/60"
              />
            ) : null}
            {isRepo ? <RepoLogo repoId={selectedRepoId ?? undefined} /> : null}
            {crumb.onSelect ? (
              <button type="button" onClick={crumb.onSelect} className={buttonClass}>
                {icon}
                {label}
              </button>
            ) : (
              <span aria-current={isLast ? 'page' : undefined} className={spanClass}>
                {icon}
                {label}
              </span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

/**
 * The title bar's navigation cluster — back/forward, reload, breadcrumbs —
 * and, since the wordmark left the title bar, the first thing in its `left`
 * slot. There is no leading divider any more for the same reason: it was
 * separating this cluster from the brand, not opening the bar.
 */
export function TitleBarNav({ afterControls }: { afterControls?: ReactNode } = {}) {
  return (
    <div className="flex min-w-0 items-center">
      <HistoryButtons />
      <ReloadButton />
      {/*
        The account switcher's `'titlebar-left'` slot (Phase 90 Theme L):
        straight after the reload and history cluster, ahead of the divider
        that opens the breadcrumbs — so it reads as one more control, not as
        the first crumb.
      */}
      {afterControls}
      <div aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />
      <Breadcrumbs />
    </div>
  );
}
