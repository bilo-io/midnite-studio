import { useQueryClient } from '@tanstack/react-query';

import type { CommandId } from '@midnite/studio-shared';

import { LuLayers } from 'react-icons/lu';
import { useDialogs } from '../../components/dialog-host';
import { navCommandDisabledReason, withFeatureToggles } from '../../components/nav-visibility';
import { activePanelBack, activePanelForward } from '../../components/panel-stack/active-panel';
import { isAgentUnconfigured } from '../../features/agent/agent-install-status';
import { useDevServerFor } from '@midnite/studio-feature-browser/renderer';
import { openReportIssue } from '@midnite/studio-feature-report/renderer';
import { toggleNotes } from '../../features/notes/notes-window';
import { useDisabledFeatures, useGraphStore, type CommandEntry } from '@midnite/studio-frame';
import { useSetupStore } from '../../features/setup/setup-store';
import { useSlidesStore } from '@midnite/studio-feature-slides/renderer';
import { syncAffordances } from '../../features/status/sync-availability';
import { repaintAllTerminals } from '@midnite/studio-feature-terminal/renderer';
import { runCleanSystemWith } from '../../features/monitor/clean-system';
import { runFreeRamWith } from '../../features/monitor/free-ram';
import { runFullRecovery } from '../../features/monitor/full-recovery';
import { closeSessionWithConfirm } from '../../features/terminal/close-session';
import { isOutputSession, onMainSurface, useTerminalStore } from '../../features/terminal/terminal-store';
import { useAgents } from '../../features/terminal/use-agents';
import {
  clampZoomFactor,
  originOf,
  useBrowserStore,
  ZOOM_STEP,
  type BrowserTab,
  devServerUrl,
} from '@midnite/studio-feature-browser/renderer/store';
import { useCommitBoxStore } from '../../store/commit-box-store';
import { useFileEditorStore } from '../../store/file-editor-store';
import { useThemeImportCommandStore } from '../../features/themes/theme-import-command-store';
import {
  openAccountsSettings,
  useAccountSwitcherStore,
} from '../../components/account-switcher-store';
import { usePaletteStore } from '../../store/palette-store';
import {
  isCompanionPanelDocked,
  isFabPanelDocked,
  useUiStore,
  type ViewId,
} from '../../store/ui-store';
import { useWorkflowRunCommandStore } from '@midnite/studio-feature-workflows/renderer';
import { orderWorkspaces, useWorkspacesStore } from '../../features/repos/workspaces-store';
import { bridge } from '../bridge';
import { openInMidnite } from '../open-in-midnite';
import { useCloseRepo, usePickAndOpenRepo, useRepos } from '../queries';
import { useFetch, usePull, usePush, useStatus } from '../use-status';
import { invalidateForWatchKind } from '../watch-invalidation';

export type { CommandEntry };

/**
 * Studio's runtime is total over `CommandId` — the frame's `CommandRuntime` (Phase 123 Theme D) is
 * the `Partial` a suite app binds, and this record is assignable to it.
 */
export type CommandRuntime = Record<CommandId, CommandEntry>;

const NO_REPO = 'Open a repository first';

function withNavVisibility(
  navVisibility: ReturnType<typeof useUiStore.getState>['navVisibility'],
  commandId: CommandId,
  entry: CommandEntry,
): CommandEntry {
  const reason = navCommandDisabledReason(navVisibility, commandId);
  if (reason === undefined) return entry;
  return { ...entry, enabled: false, disabledReason: reason };
}

// Views that can ever register a `panel-stack` instance (`active-panel.ts`)
// — Councils (Phase 42) and, since Phase 50 Theme D, a board's card detail.
// `Mod+[`/`Mod+]` stay disabled everywhere else rather than firing a silent
// no-op through the registry.
const PANEL_HISTORY_VIEWS = new Set<ViewId>(['councils', 'tasks', 'files']);

/**
 * The one dispatcher every source reads: the keyboard, the native menu, and
 * the palette (Theme C+).
 *
 * Rebuilt every render, deliberately — it closes over current state (which
 * repo is selected, what the branch looks like) rather than a stale snapshot
 * taken once. `op.abort`/`op.continue` are present, per `CommandRuntime` being
 * a total map over `CommandId`, but stay disabled: Phase 22 owns operation
 * state and wiring them here would collide with the larger phase for two rows.
 */
export function useCommandHandlers(): CommandRuntime {
  const dialogs = useDialogs();
  const queryClient = useQueryClient();

  const selectedRepoId = useUiStore((s) => s.selectedRepoId);
  const selectedWorktreePath = useUiStore((s) => s.selectedWorktreePath);
  // The Mod+T switcher's own option count — "Terminal" plus every INSTALLED
  // agent, the same roster `TerminalSwitcherOverlay` renders and the same
  // predicate the `+` picker greys a row with (`new-session-menu.ts`'s
  // `buildAgentSections`). Read here too, rather than left to the overlay
  // alone, because advancing the highlight on each repeated Mod+T tap has to
  // wrap against the SAME count the overlay is about to render, or the two
  // would cycle out of step.
  const { agents: agentRoster, status: agentStatus } = useAgents();
  const terminalSwitcherOptionCount =
    1 + agentRoster.filter((a) => !isAgentUnconfigured(a, agentStatus)).length;
  const activeView = useUiStore((s) => s.activeView);
  const navVisibility = useUiStore((s) => s.navVisibility);
  const disabledFeatures = useDisabledFeatures();
  const browserOpen = useUiStore((s) => s.browserOpen);
  // The browser feature's dev-server query, under the same key the new-tab tile uses (Phase 113 Theme L).
  const devServer = useDevServerFor(selectedRepoId, selectedWorktreePath);
  const terminalOpen = useUiStore((s) => s.terminalOpen);
  const fabPanelOpen = useUiStore((s) => s.fabPanelOpen);
  const reposOpen = useUiStore((s) => s.reposOpen);
  const terminalDetached = useUiStore((s) => s.terminalDetached);
  const reposDetached = useUiStore((s) => s.reposDetached);
  const fabDetached = useUiStore((s) => s.fabDetached);
  const companionEnabled = useUiStore((s) => s.companionEnabled);
  const companionPanelOpen = useUiStore((s) => s.companionPanelOpen);
  const companionDetached = useUiStore((s) => s.companionDetached);
  const browserDetached = useUiStore((s) => s.browserDetached);
  // `isFabPanelDocked`/`isCompanionPanelDocked` (`ui-store.ts`) — the same
  // "open, and not off in its own detached window" check `app.tsx` and
  // `assistant-menu.tsx` already needed, hoisted once `fab.toggle`/
  // `companion.toggle` below made it a third call site.
  const fabPanelDocked = isFabPanelDocked({ fabPanelOpen, fabDetached });
  const companionDocked = isCompanionPanelDocked({
    companionPanelOpen,
    companionEnabled,
    companionDetached,
  });
  // The four *Detached flags and the panel-open flags below are main's own
  // — a popout's own ui-store instance never reflects them (see ui-store.ts).
  const isMainWindow = (bridge()?.windowRole ?? 'main') === 'main';
  // `window.detachActive`'s target — the first open, undetached panel in a
  // fixed priority order. There is no hover/focus tracking to say which
  // panel a user actually means by "active", so this covers the common
  // single-panel case rather than adding new state for it.
  const activeDetachRole =
    terminalOpen && !terminalDetached
      ? ('terminal' as const)
      : browserOpen && !browserDetached
        ? ('browser' as const)
        : fabPanelOpen && !fabDetached
          ? ('fab' as const)
          : reposOpen && !reposDetached
            ? ('repos' as const)
            : null;
  // Theme G's chrome commands (find/zoom/devtools) need the ACTIVE tab's
  // `kind` to know whether there is anything to find/zoom/inspect —
  // subscribed reactively, unlike `browserTabCommands`' own tab actions,
  // which only ever read `getState()` inside `run` since they don't need to
  // know the tab's kind to decide whether they are enabled.
  const activeBrowserTab = useBrowserStore(
    (s) => s.tabs.find((t) => t.id === s.activeTabId) ?? null,
  );
  const { data: repos } = useRepos();
  const selectedRepo = repos?.find((repo) => repo.id === selectedRepoId) ?? null;

  const terminalSessions = useTerminalStore((s) => s.sessions);
  const terminalActiveId = useTerminalStore((s) => s.activeId);
  const activeTerminalSession =
    terminalSessions.find((s) => s.id === terminalActiveId && (onMainSurface(s) || isOutputSession(s))) ?? null;

  const { pickAndOpen } = usePickAndOpenRepo();
  const closeRepo = useCloseRepo();

  const { data: status } = useStatus();
  const hasUpstream = status?.branch.upstream != null;
  const fetch = useFetch();
  const pull = usePull();
  const push = usePush();
  // `useStatus` returns `EMPTY_STATUS` as placeholder data even with no repo
  // selected — gate on `selectedRepoId`, not on `status` being truthy, or
  // sync.fetch (always `on`, regardless of branch) reads as available with
  // nothing open.
  const sync = selectedRepoId && status ? syncAffordances(status.branch) : null;

  // The working tree's commit box lives in the graph: the inline working-copy
  // panel, or — in an unborn repo, with no history to hang it on — the panel
  // the graph shows in place of its "No commits yet" state.
  const graphWorkingTreeOpen = useUiStore((s) => s.graphSelection?.kind === 'working-tree');
  const firstCommit = status?.branch.unborn === true && status.entries.length > 0;
  const onWorkingTree = activeView === 'graph' && (graphWorkingTreeOpen || firstCommit);

  const editorTarget = useFileEditorStore((s) => s.target);
  const editorDirty = useFileEditorStore((s) => s.target !== null && s.content !== s.savedContent);

  const activeMarkdown = useSlidesStore((s) => s.activeMarkdown);

  return withFeatureToggles(disabledFeatures, {
    'file.save': editorTarget
      ? {
          enabled: editorDirty,
          ...(editorDirty ? {} : { disabledReason: 'No unsaved changes' }),
          run: () => void useFileEditorStore.getState().save(),
        }
      : { enabled: false, disabledReason: 'No file open for editing', run: () => {} },

    'terminal.toggle': { enabled: true, run: () => useUiStore.getState().toggleTerminal() },
    'terminal.toggleHalfMaximized': {
      enabled: true,
      run: () => useUiStore.getState().toggleTerminalHalfMaximized(),
    },
    'terminal.toggleDock': { enabled: true, run: () => useUiStore.getState().toggleTerminalDock() },
    'terminal.focus': { enabled: true, run: () => useUiStore.getState().setTerminalOpen(true) },
    'terminal.repaint': { enabled: true, run: () => repaintAllTerminals() },
    // Mod+T is an App-Switcher-style HUD now (`TerminalSwitcherOverlay`), the
    // same shape `browser.toggle` uses for Mod+B: a bare tap opens the
    // overlay highlighted on "Terminal" rather than acting immediately, and
    // releasing Mod is what actually starts the session — see the overlay's
    // own `commit` for that half. A REPEATED tap while the overlay is
    // already up (held Mod, second+ press of T) advances the highlight
    // instead of reopening it, mirroring `browser.toggle`'s own
    // `browserSwitcherOpen` branch. The net effect for a quick tap-and-release
    // is unchanged from before this overlay existed — a plain shell opens —
    // because "Terminal" is index 0.
    'terminal.new':
      selectedRepoId && selectedWorktreePath
        ? {
            enabled: true,
            run: () => {
              const store = useUiStore.getState();
              if (store.terminalSwitcherOpen) {
                store.cycleTerminalSwitcher(1, terminalSwitcherOptionCount);
              } else {
                store.openTerminalSwitcher();
              }
            },
          }
        : { enabled: false, disabledReason: NO_REPO, run: () => {} },
    'terminal.close': activeTerminalSession
      ? {
          enabled: true,
          run: () => closeSessionWithConfirm(dialogs, activeTerminalSession),
        }
      : { enabled: false, disabledReason: 'No terminal selected', run: () => {} },
    'terminal.recoverDetached': {
      enabled: true,
      run: () => {
        runFullRecovery(dialogs).catch((error: unknown) =>
          dialogs.notify({
            title: 'Could not recover sessions',
            body: error instanceof Error ? error.message : String(error),
          }),
        );
      },
    },
    'system.cleanSystem': { enabled: true, run: () => runCleanSystemWith(dialogs) },
    'system.freeRam': { enabled: true, run: () => runFreeRamWith(dialogs) },
    'repos.toggle': { enabled: true, run: () => useUiStore.getState().toggleRepos() },
    'browser.toggle': {
      enabled: true,
      run: () => {
        const store = useUiStore.getState();
        if (store.browserSwitcherOpen) {
          store.cycleBrowserSwitcher(1);
        } else if (store.browserOpen) {
          // Mirrors the pre-switcher `toggleBrowser()`: an already-open pane
          // closes immediately on a bare Mod+B, the same instant hide these
          // two things always gave. The HUD is for *opening into* a layout —
          // it never reaches for an already-open pane's own layout, which the
          // toolbar's picker (`browser-layout-pick-*`) already owns.
          store.toggleBrowser();
        } else {
          store.openBrowserSwitcher();
        }
      },
    },
    // Re-pointed (Phase 58 Theme F): `fab.toggle` used to open the Loops panel
    // directly; it now opens the quick-access menu the panel sits behind
    // (Theme E), which is what its `L` row opens the Loops panel via.
    //
    // Ad hoc (this task): EXCEPT when the Loops panel is already open and
    // docked in this window — the chord then closes it instead of reopening
    // the menu on top of it, so `Mod+l` takes you in and back out with the
    // same keystroke. `fabPanelDocked` excludes a detached panel on purpose:
    // it lives in its own window and is not showing here, so this chord
    // opening the menu for it is still the right (and only) behaviour.
    'fab.toggle': {
      enabled: true,
      run: () =>
        fabPanelDocked
          ? useUiStore.getState().setFabPanelOpen(false)
          : useUiStore.getState().toggleQuickAccess(),
    },
    'notes.toggle': { enabled: true, run: () => toggleNotes() },
    /*
      Phase 79 Theme C. Disabled — with a reason, so the palette row explains
      itself — while the companion is switched off: the panel would render
      nothing (`CompanionPanelSlot` gates on the same flag), and a command that
      opens an empty column is worse than one that says why it will not.

      Ad hoc (this task): the same close-when-docked treatment as `fab.toggle`
      above, for the identical reason.
    */
    'companion.toggle': companionEnabled
      ? {
          enabled: true,
          run: () =>
            companionDocked
              ? useUiStore.getState().setCompanionPanelOpen(false)
              : useUiStore.getState().toggleCompanionPanel(),
        }
      : {
          enabled: false,
          disabledReason: 'Enable the companion in Settings \u25b8 Companion',
          run: () => {},
        },
    /*
      Flips `linkTarget` between the embedded browser and the system one
      (Phase 71 Theme A) — the fallback a plain click on a link with no
      native in-app view uses (ad hoc click-modifier theme); Mod/Ctrl,
      Alt/Option and Shift stay fixed regardless of this preference. Enabled
      unconditionally: it needs no repo, no open pane and no browser tab — it
      changes one persisted preference, and Settings ▸ Browser shows and
      undoes it.
    */
    'link.toggleTarget': { enabled: true, run: () => useUiStore.getState().toggleLinkTarget() },
    /*
      Phase 90 Theme L. Opens the account switcher wherever
      `forgeSwitcherPlacement` mounted it — the switcher itself answers the
      request (`account-switcher-store.ts`), anchoring the menu to its own
      button. `'hidden'` mounts no switcher to answer, so it goes to
      Settings ▸ Accounts instead — the same page the menu's "Manage
      accounts…" opens.
    */
    'account.switcher.open': {
      enabled: true,
      run: () => {
        if (useUiStore.getState().forgeSwitcherPlacement === 'hidden') openAccountsSettings();
        else useAccountSwitcherStore.getState().requestOpen();
      },
    },
    /*
      Phase 155 Theme C. Opens a filterable quick-pick of workspaces plus "None"
      to set or clear `activeWorkspaceId` without changing `selectedRepoId`.
    */
    'workspace.activate': {
      enabled: true,
      run: () => {
        const { workspaces } = useWorkspacesStore.getState();
        const { activeWorkspaceId, workspaceOrder, setActiveWorkspace } = useUiStore.getState();
        const ordered = orderWorkspaces(workspaces, workspaceOrder);
        dialogs.openMenu(
          {
            clientX: Math.max(24, Math.round(window.innerWidth / 2 - 140)),
            clientY: 80,
          },
          [
            {
              label: 'None',
              checked: activeWorkspaceId === null || !workspaces.some((w) => w.id === activeWorkspaceId),
              checkKind: 'radio',
              onSelect: () => setActiveWorkspace(null),
            },
            ...(ordered.length > 0 ? [{ type: 'separator' } as const] : []),
            ...ordered.map((ws) => ({
              label: ws.name,
              icon: LuLayers,
              keywords: ws.folderPath,
              checked: activeWorkspaceId === ws.id,
              checkKind: 'radio' as const,
              onSelect: () => setActiveWorkspace(ws.id),
            })),
          ],
          {
            filterable: true,
            filterThreshold: 0,
            searchPlaceholder: 'Activate workspace…',
          },
        );
      },
    },
    /*
      Phase 98 Theme A. Opens the setup overlay at its intro — the one way in
      for a profile that has already finished or left setup, since the
      overlay opens by itself only on a first run. Enabled unconditionally:
      it needs no repo, and every page in it is optional.
    */
    'setup.open': { enabled: true, run: () => useSetupStore.getState().openSetup() },
    /*
      Phase 71 Theme C. Forced `target: 'in-app'` and tagged with the repo it
      was detected for: a dev server is the one URL whose whole point is the
      embedded pane beside the code, and honouring a "system browser"
      preference here would send it to Safari for no gain.

      Disabled — and, uniquely, HIDDEN from the palette rather than greyed out
      (`providers.ts`) — when nothing was detected. Detection is a hint, and an
      offer to open a port that is not listening is worse than no offer.
    */
    'browser.openDevServer': devServer
      ? {
          enabled: true,
          run: () =>
            openInMidnite(devServerUrl(devServer), {
              target: 'in-app',
              ...(selectedRepoId ? { originRepoId: selectedRepoId } : {}),
            }),
        }
      : { enabled: false, disabledReason: 'No dev server detected', run: () => {} },
    /*
      Multi-window (Phase 55). `detach<Role>` is enabled only while that panel
      is docked — a detached panel's row is disabled with the standard
      "already open" reason, same shape as every other disabled command here.
      `detachActive` has no explicit notion of "which panel has focus" yet
      (that needs hover/focus tracking the phase doc left open), so it picks
      the first OPEN, undetached panel in a fixed priority order — terminal,
      browser, loops, repos — which covers the common single-panel case
      without new state.

      All five are disabled outright OUTSIDE the main window: they read and
      write main's OWN `ui-store` flags (`terminalOpen`, `*Detached`, …), which
      a popout's own separate store instance never reflects. Without this
      gate, `Mod+Shift+D` fired inside a popout resolves `activeDetachRole`
      against that popout's stale, frozen-at-mount snapshot and can detach an
      entirely different, still-docked panel the user never meant to touch.
    */
    'window.detachTerminal': !isMainWindow
      ? { enabled: false, disabledReason: 'Only available in the main window', run: () => {} }
      : terminalDetached
        ? { enabled: false, disabledReason: 'Already open in a detached window', run: () => {} }
        : { enabled: true, run: () => bridge()?.window.detach({ role: 'terminal' }) },
    'window.detachRepos': !isMainWindow
      ? { enabled: false, disabledReason: 'Only available in the main window', run: () => {} }
      : reposDetached
        ? { enabled: false, disabledReason: 'Already open in a detached window', run: () => {} }
        : { enabled: true, run: () => bridge()?.window.detach({ role: 'repos' }) },
    'window.detachFab': !isMainWindow
      ? { enabled: false, disabledReason: 'Only available in the main window', run: () => {} }
      : fabDetached
        ? { enabled: false, disabledReason: 'Already open in a detached window', run: () => {} }
        : { enabled: true, run: () => bridge()?.window.detach({ role: 'fab' }) },
    'window.detachBrowser': !isMainWindow
      ? { enabled: false, disabledReason: 'Only available in the main window', run: () => {} }
      : browserDetached
        ? { enabled: false, disabledReason: 'Already open in a detached window', run: () => {} }
        : { enabled: true, run: () => bridge()?.window.detach({ role: 'browser' }) },
    'window.detachCompanion': !isMainWindow
      ? { enabled: false, disabledReason: 'Only available in the main window', run: () => {} }
      : companionDetached
        ? { enabled: false, disabledReason: 'Already open in a detached window', run: () => {} }
        : { enabled: true, run: () => bridge()?.window.detach({ role: 'companion' }) },
    'window.detachActive': !isMainWindow
      ? { enabled: false, disabledReason: 'Only available in the main window', run: () => {} }
      : activeDetachRole
        ? { enabled: true, run: () => bridge()?.window.detach({ role: activeDetachRole }) }
        : { enabled: false, disabledReason: 'No open panel to detach', run: () => {} },
    'activity.toggle': {
      enabled: true,
      run: () => useUiStore.getState().toggleActivityTimeline(),
    },
    ...browserTabCommands(browserOpen),
    ...browserChromeCommands(browserOpen, activeBrowserTab),
    /*
      The host window's own zoom (Theme G) — what `Mod+=`/`Mod+-`/`Mod+0`
      resolve to while the browser reading does not win (see the identical
      chords' comment in `keybindings.ts`). Always enabled: it acts on
      whichever window this renderer is running in, which is always a valid
      target.
    */
    'app.zoomIn': { enabled: true, run: () => bridge()?.window.zoom({ action: 'in' }) },
    'app.zoomOut': { enabled: true, run: () => bridge()?.window.zoom({ action: 'out' }) },
    'app.zoomReset': { enabled: true, run: () => bridge()?.window.zoom({ action: 'reset' }) },
    /*
      Wipes the whole `persist:browser` partition — the same confirm
      `browser-page.tsx`'s settings control shows, reachable from the
      palette too now (Theme G). Enabled unconditionally, like that
      control: it needs no open pane and no active tab, only a partition
      to clear. Stays OUT of `PALETTE_SAFE` on purpose (`safety.ts`).
    */
    'browser.clearData': {
      enabled: true,
      run: () =>
        dialogs.confirm({
          title: 'Clear browsing data?',
          body: 'Removes every cookie, cache entry and stored login for the embedded browser — including any signed-in GitHub or Figma session. Open tabs stay open, but any page that needed a login will show it again on its next load.',
          confirmLabel: 'Clear browsing data',
          danger: true,
          blastRadius: null,
          onConfirm: () => {
            void bridge()?.browser.clearData();
          },
        }),
    },
    'search.open': withNavVisibility(navVisibility, 'search.open', {
      enabled: true,
      run: () => useUiStore.getState().setActiveView('search'),
    }),

    /*
      Always enabled, like `search.open` — it just opens Workflows if nothing
      more specific applies. `workflow-run-command-store.ts`'s handle exists
      only while a workflow is actually open in the view, so `.handle?.run()`
      is a harmless no-op the rest of the time rather than a second gate this
      runtime would need its own state to compute.
    */
    'workflow.run': withNavVisibility(navVisibility, 'workflow.run', {
      enabled: true,
      run: () => {
        useUiStore.getState().setActiveView('workflows');
        useWorkflowRunCommandStore.getState().handle?.run();
      },
    }),

    'repo.open': {
      enabled: true,
      run: () => {
        void pickAndOpen().then((result) => {
          if (result && !result.ok) {
            dialogs.notify({ title: 'Could not open repository', body: result.message });
          }
        });
      },
    },
    'repo.close': selectedRepoId
      ? {
          enabled: true,
          run: () =>
            dialogs.confirm({
              title: `Close ${selectedRepo?.name ?? 'repository'}?`,
              // Matches the sidebar's own confirm verbatim (use-repo-actions.ts):
              // one safety UX for closing a repo, not a second one for this path.
              body: 'The repository is removed from this list only. Nothing on disk is touched, and you can open it again at any time.',
              confirmLabel: 'Close repository',
              danger: true,
              blastRadius: null,
              onConfirm: () => closeRepo.mutate(selectedRepoId),
            }),
        }
      : { enabled: false, disabledReason: NO_REPO, run: () => {} },

    'view.refresh': selectedRepoId
      ? {
          enabled: true,
          run: () => {
            const { restreamGraph } = invalidateForWatchKind(queryClient, selectedRepoId, 'head');
            if (restreamGraph) useGraphStore.getState().requestRestream();
          },
        }
      : { enabled: false, disabledReason: NO_REPO, run: () => {} },

    /*
      Reload the window, and reload it bypassing the HTTP cache — the same two
      calls the title bar's reload button makes on left-click and from its
      right-click menu, routed here so the chord, the menu item and the palette
      row all resolve through the one runtime. `enabled: true` unconditionally:
      a reload needs no repo, and is the one command that still has to work
      when the app has wedged itself.
    */
    'app.reload': { enabled: true, run: () => bridge()?.window.reload(false) },
    'app.hardReload': { enabled: true, run: () => bridge()?.window.reload(true) },

    'view.graph': withNavVisibility(navVisibility, 'view.graph', {
      enabled: true,
      run: () => useUiStore.getState().setActiveView('graph'),
    }),
    'view.files': withNavVisibility(navVisibility, 'view.files', {
      enabled: true,
      run: () => useUiStore.getState().setActiveView('files'),
    }),
    // Kept as an alias once Issues folded into Tasks: Tasks, on Repo issues.
    'view.issues': withNavVisibility(navVisibility, 'view.issues', {
      enabled: true,
      run: () => useUiStore.getState().openRepoIssues(),
    }),
    'view.media': withNavVisibility(navVisibility, 'view.media', {
      enabled: true,
      run: () => useUiStore.getState().openMedia(),
    }),
    // Phase 99 Theme A — kept as an alias: Media, on its Video tab.
    'view.video': withNavVisibility(navVisibility, 'view.video', {
      enabled: true,
      run: () => useUiStore.getState().openMedia('video'),
    }),
    'media.tab.doc': { enabled: true, run: () => useUiStore.getState().openMedia('doc') },
    'media.tab.image': { enabled: true, run: () => useUiStore.getState().openMedia('image') },
    'media.tab.video': { enabled: true, run: () => useUiStore.getState().openMedia('video') },
    'media.tab.audio': { enabled: true, run: () => useUiStore.getState().openMedia('audio') },
    'media.tab.model': { enabled: true, run: () => useUiStore.getState().openMedia('model') },
    'media.audio.editor': {
      enabled: true,
      run: () => {
        const ui = useUiStore.getState();
        ui.openMedia('audio');
        if (ui.selectedRepoId) ui.setAudioTab(ui.selectedRepoId, 'editor');
      },
    },
    'media.audio.generator': {
      enabled: true,
      run: () => {
        const ui = useUiStore.getState();
        ui.openMedia('audio');
        if (ui.selectedRepoId) ui.setAudioTab(ui.selectedRepoId, 'generator');
      },
    },
    'view.models': withNavVisibility(navVisibility, 'view.models', {
      enabled: true,
      run: () => useUiStore.getState().setActiveView('models'),
    }),
    'view.chats': withNavVisibility(navVisibility, 'view.chats', {
      enabled: true,
      run: () => useUiStore.getState().setActiveView('chats'),
    }),
    'view.apiClient': withNavVisibility(navVisibility, 'view.apiClient', {
      enabled: true,
      run: () => useUiStore.getState().setActiveView('apiClient'),
    }),
    'graph.focus': withNavVisibility(navVisibility, 'graph.focus', {
      enabled: true,
      run: () => useUiStore.getState().setActiveView('graph'),
    }),
    'status.focus': withNavVisibility(navVisibility, 'status.focus', {
      enabled: true,
      run: () => useUiStore.getState().openWorkingCopyInGraph(),
    }),
    'status.commit':
      selectedRepoId && onWorkingTree
        ? { enabled: true, run: () => useCommitBoxStore.getState().handle?.run() }
        : {
            enabled: false,
            disabledReason: selectedRepoId
              ? 'Open the working copy in the graph to commit'
              : NO_REPO,
            run: () => {},
          },

    // Accelerators and menu items were inert until this theme — no scope:
    // these act on whatever is checked out, which is what they have always
    // meant. The ref badges pass a scope instead — see `SyncScope` in
    // use-status.
    'guard.sweep': { enabled: true, run: () => void bridge()?.guardSweepNow?.() },
    'sync.fetch': sync
      ? {
          enabled: sync.fetch.enabled,
          ...(sync.fetch.reason ? { disabledReason: sync.fetch.reason } : {}),
          run: () => void fetch.mutateAsync({}),
        }
      : { enabled: false, disabledReason: NO_REPO, run: () => {} },
    'sync.pull': sync
      ? {
          enabled: sync.pull.enabled,
          ...(sync.pull.reason ? { disabledReason: sync.pull.reason } : {}),
          run: () => void pull.mutateAsync({}),
        }
      : { enabled: false, disabledReason: NO_REPO, run: () => {} },
    'sync.push': sync
      ? {
          enabled: sync.push.enabled,
          ...(sync.push.reason ? { disabledReason: sync.push.reason } : {}),
          run: () => void push.mutateAsync({ setUpstream: !hasUpstream }),
        }
      : { enabled: false, disabledReason: NO_REPO, run: () => {} },

    // Declared, unbound in the registry, and left that way here too: Phase 22
    // rebuilds operation state across its Themes A–D and owns wiring these.
    'op.abort': { enabled: false, disabledReason: 'Coming in Phase 22', run: () => {} },
    'op.continue': { enabled: false, disabledReason: 'Coming in Phase 22', run: () => {} },

    'palette.open': { enabled: true, run: () => usePaletteStore.getState().open() },
    // Pins the mode rather than typing a sigil for it: there is no file sigil
    // in the query grammar (see `parsePaletteQuery`), because the finder is
    // reached by chord, not by typing '?' or similar.
    'palette.files': { enabled: true, run: () => usePaletteStore.getState().open('files') },

    'app.lock': { enabled: true, run: () => useUiStore.getState().lockScreen() },
    'automate.kill': { enabled: true, run: () => useUiStore.getState().openKillSwitch() },
    'app.screensaver': {
      enabled: true,
      run: () => useUiStore.getState().setScreensaverOpen(true, false),
    },
    'app.reportIssue': { enabled: true, run: openReportIssue },
    // Phase 123 Theme D: `Mod+,`. Settings is never hidden from the rail, so no nav-visibility gate.
    'view.settings': { enabled: true, run: () => useUiStore.getState().setActiveView('settings') },

    'markdown.presentAsSlides': activeMarkdown
      ? { enabled: true, run: () => useSlidesStore.getState().presentActive() }
      : { enabled: false, disabledReason: 'No markdown in view', run: () => {} },

    // Phase 64 Theme F. Always enabled, like `workflow.run`: navigating to
    // Settings ▸ Appearance needs no repo and nothing else to be true first.
    'theme.select': {
      enabled: true,
      run: () => {
        useUiStore.getState().setActiveView('settings');
        useUiStore.getState().setSettingsPage('appearance');
      },
    },
    // Also calls the Palette accordion's own handle, if it is already
    // mounted, to open its file picker directly — the same
    // navigate-then-call-handle shape `workflow.run` uses for the canvas's
    // Run button.
    'theme.import': {
      enabled: true,
      run: () => {
        useUiStore.getState().setActiveView('settings');
        useUiStore.getState().setSettingsPage('appearance');
        useThemeImportCommandStore.getState().handle?.run();
      },
    },

    // Panel-local (Phase 42 Theme D, joined by Phase 50 Theme D's board card
    // panel). `activePanelBack`/`Forward` route to whichever `panel-stack` a
    // mounted view registered (see `active-panel.ts`); gating `enabled` on
    // one of the views that can ever register one is what stops `Mod+[`
    // firing silently from every other view, since the registry itself would
    // no-op there anyway.
    'panel.back': PANEL_HISTORY_VIEWS.has(activeView)
      ? { enabled: true, run: () => activePanelBack() }
      : {
          enabled: false,
          disabledReason: 'Open Councils, Files or a Projects card first',
          run: () => {},
        },
    'panel.forward': PANEL_HISTORY_VIEWS.has(activeView)
      ? { enabled: true, run: () => activePanelForward() }
      : {
          enabled: false,
          disabledReason: 'Open Councils, Files or a Projects card first',
          run: () => {},
        },
  });
}

const NO_BROWSER = 'Open the browser first';

/**
 * The browser's own tab commands — only enabled while the pane is open,
 * matching `use-keybindings.ts`'s chord collision rule: a chord like Mod+w
 * means `repo.close` unless the browser owns it right now.
 */
function browserTabCommands(
  browserOpen: boolean,
): Record<
  | 'browser.newTab'
  | 'browser.closeTab'
  | 'browser.nextTab'
  | 'browser.prevTab'
  | 'browser.reopenTab'
  | 'browser.selectTab1'
  | 'browser.selectTab2'
  | 'browser.selectTab3'
  | 'browser.selectTab4'
  | 'browser.selectTab5'
  | 'browser.selectTab6'
  | 'browser.selectTab7'
  | 'browser.selectTab8'
  | 'browser.selectTab9',
  CommandEntry
> {
  if (!browserOpen) {
    const disabled = { enabled: false, disabledReason: NO_BROWSER, run: () => {} };
    return {
      'browser.newTab': disabled,
      'browser.closeTab': disabled,
      'browser.nextTab': disabled,
      'browser.prevTab': disabled,
      'browser.reopenTab': disabled,
      'browser.selectTab1': disabled,
      'browser.selectTab2': disabled,
      'browser.selectTab3': disabled,
      'browser.selectTab4': disabled,
      'browser.selectTab5': disabled,
      'browser.selectTab6': disabled,
      'browser.selectTab7': disabled,
      'browser.selectTab8': disabled,
      'browser.selectTab9': disabled,
    };
  }

  const selectTab = (n: number) => ({
    enabled: true,
    run: () => useBrowserStore.getState().activateNth(n),
  });
  return {
    'browser.newTab': { enabled: true, run: () => useBrowserStore.getState().openTab() },
    'browser.closeTab': {
      enabled: true,
      run: () => {
        const { activeTabId, closeTab } = useBrowserStore.getState();
        if (activeTabId) closeTab(activeTabId);
      },
    },
    'browser.nextTab': { enabled: true, run: () => useBrowserStore.getState().cycleTab(1) },
    'browser.prevTab': { enabled: true, run: () => useBrowserStore.getState().cycleTab(-1) },
    'browser.reopenTab': { enabled: true, run: () => useBrowserStore.getState().reopenClosed() },
    'browser.selectTab1': selectTab(1),
    'browser.selectTab2': selectTab(2),
    'browser.selectTab3': selectTab(3),
    'browser.selectTab4': selectTab(4),
    'browser.selectTab5': selectTab(5),
    'browser.selectTab6': selectTab(6),
    'browser.selectTab7': selectTab(7),
    'browser.selectTab8': selectTab(8),
    'browser.selectTab9': selectTab(9),
  };
}

const NO_PAGE_TAB = 'Open a page in the browser first';

/**
 * The browser's chrome commands (Theme G) — find, the tab's own zoom, and
 * DevTools. Unlike `browserTabCommands`' tab actions (always enabled once
 * the pane is open, since there is always at least one tab), all four of
 * these need the ACTIVE tab to actually be a loaded page: finding or
 * zooming a blank new-tab page, or opening DevTools for it, has nothing to
 * act on.
 */
function browserChromeCommands(
  browserOpen: boolean,
  activeTab: BrowserTab | null,
): Record<
  'browser.find' | 'browser.zoomIn' | 'browser.zoomOut' | 'browser.zoomReset' | 'browser.devtools',
  CommandEntry
> {
  if (!browserOpen || !activeTab || activeTab.kind !== 'page') {
    const disabled = {
      enabled: false,
      disabledReason: browserOpen ? NO_PAGE_TAB : NO_BROWSER,
      run: () => {},
    };
    return {
      'browser.find': disabled,
      'browser.zoomIn': disabled,
      'browser.zoomOut': disabled,
      'browser.zoomReset': disabled,
      'browser.devtools': disabled,
    };
  }

  const tabId = activeTab.id;
  const origin = originOf(activeTab.url);
  const zoomBy = (delta: number) => {
    if (!origin) return;
    const store = useBrowserStore.getState();
    const current = store.zoomByOrigin[origin] ?? 1;
    const next = clampZoomFactor(delta === 0 ? 1 : current + delta);
    store.setZoomForOrigin(origin, next);
    bridge()?.browser.zoom({ tabId, factor: next });
  };

  return {
    'browser.find': { enabled: true, run: () => useBrowserStore.getState().toggleFind() },
    'browser.zoomIn': { enabled: true, run: () => zoomBy(ZOOM_STEP) },
    'browser.zoomOut': { enabled: true, run: () => zoomBy(-ZOOM_STEP) },
    'browser.zoomReset': { enabled: true, run: () => zoomBy(0) },
    'browser.devtools': {
      enabled: true,
      run: () => bridge()?.browser.devtools({ tabId, mode: 'detach' }),
    },
  };
}
