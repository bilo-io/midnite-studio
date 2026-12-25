import { lazy, Suspense, useEffect, useRef, useState } from 'react';

import { ShellProviders } from '@bilo-io/shell';
import { QueryClient } from '@tanstack/react-query';
import type { WebAppId, WindowRole } from '@midnite/studio-shared';

import { DelayedFallback } from './components/delayed-fallback';
import { DetachedWindowFrame } from './components/detached-window-frame';
import { PAGE_ROLE_TITLE } from './components/page-detach-mark';
import { VIEW_COMPONENT } from './components/view-registry';
import { DialogHost } from './components/dialog-host';
import { StudioProviders } from './compose/studio-providers';
import { ErrorBoundary } from './components/error-boundary';
import { PaletteHost } from './components/palette-host';
import { ToastHost } from './components/toast-host';
import { BrowserPane, WebAppPane } from '@midnite/studio-feature-browser/renderer';
import { FabPanel } from './components/fab-panel';
import { CompanionPanel, useCompanionEnabledSync } from '@midnite/studio-feature-companion/renderer';
import { ReposPanel } from './features/repos/repos-panel';
import { TerminalPanel } from './features/terminal/terminal-panel';
import { DetachedOutputTabs } from './features/terminal/use-output-sessions';
import { useBroadcastSync } from './services/broadcast-sync';
import { useCommandHandlers } from './services/keybindings/use-command-handlers';
import { useKeybindings } from './services/keybindings/use-keybindings';
import { useLivenessTracking } from './services/use-liveness-tracking';
import { useRepos } from './services/queries';
import { useReportWindowRepo } from './services/use-report-window-repo';
import { useWatchInvalidation } from './services/watch-invalidation';
import { primaryTarget } from './features/repos/use-repo-actions';
import { resolveActiveWorkspace, resolveTerminalWorkspaceTarget } from './features/repos/active-workspace';
import { useWorkspacesStore, useWorkspacesSync } from './features/repos/workspaces-store';
import { useAppearanceSync } from './store/appearance-store';
import { useUiStore } from './store/ui-store';

// Its own chunk (Phase 84 Theme H): the companion's voice/audio bootstrap
// (real recorder/WAV-encoding machinery) is only relevant to the ONE popout
// role that can ever show a mic button — see the component's own doc.
const loadCompanionBootstrap = () => import('@midnite/studio-feature-companion/renderer');
const CompanionBootstrap = lazy(() =>
  loadCompanionBootstrap().then((m) => ({ default: m.CompanionBootstrap })),
);

// Its own chunk too: only the `game` popout (Phase 107 Theme B) ever renders it.
const GamePopoutPane = lazy(() => import('./compose/media-game-popout'));

/**
 * How long an unused query stays in a popout's cache after its last observer
 * unmounts (Phase 84 Theme H.3) — an explicit, documented number rather than
 * TanStack Query's own default, so a page popout left open across a long day
 * cannot quietly accumulate every PR/run/issue detail it was ever pointed at.
 * Well short of a day and well past any real in-session revisit; `staleTime`
 * below already means nothing here refetches on its own regardless of this.
 */
const POPOUT_QUERY_GC_TIME_MS = 10 * 60 * 1000;

/**
 * A QueryClient per popout — a second renderer process has no access to the
 * main window's cache, so this window fetches its own (staleTime infinite,
 * no window-focus refetch, same as `app.tsx`'s own client). `useBroadcastSync`
 * (Theme E) keeps `selectedRepoId`/`selectedWorktreePath` current from the
 * moment it mounts, and `useWatchInvalidation` (Phase 84 Theme A, mounted in
 * `DetachedShell` below) invalidates this client directly off main's
 * `broadcastToAllWindows(watchEvent)` — no relay involved, since main already
 * sends the event to this window along with every other one.
 *
 * `DetachedContent` below renders exactly one role's panel, so only that
 * role's own queries are ever created here in the first place (Theme H.3) —
 * `gcTime` bounds how long an unused one survives once something (closing a
 * tab, navigating within a page role) stops observing it.
 */
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: false,
      staleTime: Number.POSITIVE_INFINITY,
      gcTime: POPOUT_QUERY_GC_TIME_MS,
    },
  },
});

/** Bumps on the popout's own resize — the equivalent of the docked panel's tween settle count. */
function usePopoutFitSignal(): number {
  const [signal, setSignal] = useState(0);
  useEffect(() => {
    const onResize = () => setSignal((s) => s + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return signal;
}

function useWindowWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return width;
}

const ROLE_TITLE: Record<Exclude<WindowRole, 'main'>, string> = {
  terminal: 'Terminal',
  repos: 'Git Repos',
  fab: 'Midnyte Loops',
  companion: 'Midnyte Companion',
  browser: 'Browser',
  // Titles for the three apps-rail roles (Phase 83 Theme A); `DetachedContent`
  // below wires their actual rendering (Theme D).
  'apps-spotify': 'Spotify',
  'apps-google-calendar': 'Google Calendar',
  'apps-youtube': 'YouTube',
  game: 'Game',
  ...PAGE_ROLE_TITLE,
};

function DetachedContent({ role }: { role: Exclude<WindowRole, 'main'> }) {
  const fitSignal = usePopoutFitSignal();
  const width = useWindowWidth();
  const selectedRepoId = useUiStore((s) => s.selectedRepoId);
  const selectedWorktreePath = useUiStore((s) => s.selectedWorktreePath);
  const activeWorkspaceId = useUiStore((s) => s.activeWorkspaceId);
  useWorkspacesSync();
  const workspaces = useWorkspacesStore((s) => s.workspaces);
  const activeWorkspace = resolveActiveWorkspace(activeWorkspaceId, workspaces);
  const { data: repos } = useRepos();
  const selectedRepo = repos?.find((repo) => repo.id === selectedRepoId) ?? null;

  if (role === 'terminal') {
    const fallbackCwd =
      selectedWorktreePath ?? (selectedRepo ? (primaryTarget(selectedRepo).worktreePath ?? null) : null);
    const resolvedTerminal = resolveTerminalWorkspaceTarget(activeWorkspace, fallbackCwd);
    return (
      <TerminalPanel
        cwd={resolvedTerminal.cwd}
        repoId={selectedRepoId}
        repoName={selectedRepo?.name ?? 'terminal'}
        workspace={resolvedTerminal.workspace}
        fitSignal={fitSignal}
      />
    );
  }

  if (role === 'repos') return <ReposPanel />;

  if (role === 'fab') return <FabPanel isOpen width={width} />;

  if (role === 'companion') return <CompanionPanel width={width} />;

  if (role === 'browser') {
    return (
      <div className="relative h-full w-full">
        <BrowserPane shown />
      </div>
    );
  }

  if (role === 'apps-spotify' || role === 'apps-google-calendar' || role === 'apps-youtube') {
    // Phase 83 Theme D: the same host-div-and-native-view split `browser`
    // uses above, via the shared `WebAppPane` (also used by the flyout, Theme
    // C) — `window-handlers.ts`'s `windowDetach` already reparented the
    // `WebContentsView` itself into this popout before this even mounts, so
    // there is nothing to construct here beyond the measured host div.
    const appId: WebAppId =
      role === 'apps-spotify' ? 'spotify' : role === 'apps-google-calendar' ? 'google-calendar' : 'youtube';
    return <WebAppPane appId={appId} />;
  }

  if (role === 'game') {
    // Phase 107 Theme B: `gamesPopOut` moved the game's sandboxed view into
    // this window before it opened; the pane asks main which game that is.
    return (
      <Suspense fallback={<DelayedFallback />}>
        <GamePopoutPane />
      </Suspense>
    );
  }

  /*
    A page role: the SAME component `app.tsx` renders for that `ViewId`, from
    the one registry, mounted a second time in this window's own renderer
    process. Not a bespoke copy — a page whose popout drifted from its docked
    self would be a second implementation of the view, which is the failure
    mode `VIEW_COMPONENT` exists to prevent.

    `Suspense` because most entries in that registry are `React.lazy`, and this
    window has no `<Shell>` boundary above it to catch the promise. The `global`
    flag is not consulted: `app.tsx` uses it to decide whether a view yields to
    `EmptyWorkspace` with no repository selected, and a popout has no workspace
    to fall back to — the five detachable pages each say their own "select a
    repository" piece.
  */
  const { Component } = VIEW_COMPONENT[role];
  return (
    <Suspense fallback={<DelayedFallback />}>
      <Component />
    </Suspense>
  );
}

/**
 * The renderer tree a popout window mounts instead of `<App />` (Phase 55).
 *
 * A separate provider stack, not a subtree of `App` — a popout is a distinct
 * renderer process with its own module state, so it needs its own
 * `QueryClient`. It mounts the SAME command dispatcher and palette as the
 * main window (`useKeybindings(useCommandHandlers())`, `<PaletteHost>`) so
 * `Mod+K`, the reload pair and `window.detachActive` all work identically in
 * a popout — most navigation commands are simply no-ops here, since a
 * popout renders one panel rather than the multi-view Shell.
 *
 * The seam Phase 60 Theme B filled: `<DetachedShell>` below is the root render
 * this window has, and an error thrown under it blanks a window with no nav
 * rail to navigate away with — so the boundary goes around it, with no
 * `resetKey` (there is no view to switch to and back from) and the Try-again
 * button doing the whole job.
 */
function DetachedShell({ role }: { role: Exclude<WindowRole, 'main'> }) {
  useKeybindings(useCommandHandlers());
  // Each popout is its own renderer process with its own `appearance-store`
  // instance — without this it never applies the accent/density/font/
  // background/effects/shimmer the main window already carries, boot-time
  // `localStorage` hydration notwithstanding (E.3).
  useAppearanceSync();
  useBroadcastSync();
  /*
    Same reason as `useAppearanceSync` above: this window has its own
    `companion-store` instance, whose machine starts `off` and would stay there
    — so a detached companion would render "Off" in its own header while the
    main window's said otherwise. `companionEnabled` reaches here through
    `ui-store`'s persisted state and `useBroadcastSync`.
  */
  useCompanionEnabledSync();
  // Tells main which repo THIS popout is showing (Phase 84 Theme D.1) — same
  // hook `app.tsx` mounts for the main window.
  useReportWindowRepo();
  /*
    Phase 84 Theme A: the fix for "I have to reload the other window". Main
    fans `watchEvent` out to every window (`broadcastToAllWindows`), but until
    this call the only subscriber was `app.tsx`'s main-window mount — a
    detached Graph or Changes window received the event on its own
    `webContents` and simply had nothing listening for it. `selectedRepoId`
    comes from `ui-store`, kept current in this window by `useBroadcastSync`
    above, so a page popout re-streams only when the event is for the repo it
    is actually showing, exactly like the main window.
  */
  useWatchInvalidation(useUiStore((s) => s.selectedRepoId));
  // Feeds this popout's own liveness dot (Phase 84 Theme I) — same hook
  // `app.tsx` mounts for the main window.
  useLivenessTracking(useUiStore((s) => s.selectedRepoId));
  return (
    <DetachedWindowFrame role={role} title={ROLE_TITLE[role]}>
      {/*
        Only the companion popout ever needs its voice/audio bootstrap
        (Phase 84 Theme H) — rendered here, a sibling of the content rather
        than inside it, since it has no UI of its own (`CompanionBootstrap`
        returns `null`) and outlives nothing about which content is showing.
      */}
      {role === 'companion' ? (
        <Suspense fallback={null}>
          <CompanionBootstrap />
        </Suspense>
      ) : null}
      {role === 'terminal' ? <DetachedOutputTabs /> : null}
      <DetachedContent role={role} />
    </DetachedWindowFrame>
  );
}

export function DetachedRoot({ role }: { role: WindowRole }) {
  const popoutRole = useRef(role === 'main' ? 'terminal' : role).current as Exclude<
    WindowRole,
    'main'
  >;
  return (
    <ShellProviders queryClient={queryClient}>
      <DialogHost>
        <ToastHost>
          <PaletteHost>
            {/*
              No `resetKey`: a popout has one panel and no rail, so there is
              nothing to navigate away to and back from. Try again — which
              remounts `DetachedShell` — is the whole recovery this window has
              short of closing it.

              `label` is the panel's own title, so the card says "Terminal
              stopped rendering" rather than naming a view this window does not
              have.
            */}
            <ErrorBoundary label={ROLE_TITLE[popoutRole]}>
              <StudioProviders>
                <DetachedShell role={popoutRole} />
              </StudioProviders>
            </ErrorBoundary>
          </PaletteHost>
        </ToastHost>
      </DialogHost>
    </ShellProviders>
  );
}
