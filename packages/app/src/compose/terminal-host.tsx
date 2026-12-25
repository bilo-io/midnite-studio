import { useContext, useMemo, type ComponentType, type ReactElement } from 'react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { useShallow } from 'zustand/react/shallow';

import { FrameChromeProvider } from '@midnite/studio-frame';
import { EMPTY_OLLAMA_SETTINGS } from '@midnite/studio-shared';
import { TerminalHostProvider, type TerminalHost } from '@midnite/studio-feature-terminal/renderer';

import { AgentAvatar } from '../components/agent-avatar';
import { usePopoutHeaderActions, usePopoutHeaderLeading } from '../components/detached-window-frame';
import { resolveAgentIcon, resolveLocalModelIcon } from '../components/icons';
import { Popover } from '../components/popover';
import { Tooltip } from '../components/tooltip';
import { focusIsInOpenMenuTree } from '../components/use-dismissable';
import { usePaletteStore } from '../features/themes/palette-store';
import { resolveTerminalPalette } from '../features/themes/resolve-palette';
import { revealSession } from '../features/terminal/reveal-session';
import { resolveWorkspaceIconUrl, useWorkspacesStore } from '../features/repos/workspaces-store';
import { WORKSPACE_COLORS } from '../features/repos/workspaces-section';
import { bridge } from '../services/bridge';
import { openLinkFromEvent } from '../services/open-in-midnite';
import { useRepoLogo, useRepos } from '../services/queries';
import { DEFAULT_LAYOUT, LAYOUT_BOUNDS, useUiStore } from '../store/ui-store';
import { revealGraphRun, useGraphNames, useRunningGraphRuns } from './graph-runs';
import { useLocalLaunchGuard } from './local-launch-guard';
import { StudioLoopMark } from './loop-mark';
import { studioPrepareProfileLaunch, useStudioAgentProfiles } from './profile-launch';
import { selectRepoForSessionOrChat } from './select-repo-for-item';
import { STUDIO_CHROME } from './studio-chrome';

const FALLBACK_QUERY_CLIENT = new QueryClient();

/** Settings ▸ Ollama's preferred coding CLI, default model and host, for the picker's Local rows. */
function useStudioLocalLaunch() {
  const client = useContext(QueryClientContext);
  const { data } = useQuery(
    {
      // The Models feature's own key, so a change in Settings reaches an open picker.
      queryKey: ['ollama-settings'] as const,
      queryFn: async () => (await window.midniteStudio?.ollama.settings.get()) ?? EMPTY_OLLAMA_SETTINGS,
      enabled: Boolean(client),
    },
    client ?? FALLBACK_QUERY_CLIENT,
  );
  const cli = data?.launchCli ?? null;
  const defaultModel = data?.defaultModel ?? null;
  const host = data?.host ?? null;
  return useMemo(() => ({ cli, defaultModel, host }), [cli, defaultModel, host]);
}

function useStudioLocalModels() {
  const client = useContext(QueryClientContext);
  const { data: models } = useQuery(
    {
      queryKey: ['ollama-models'] as const,
      queryFn: async () => {
        const result = await window.midniteStudio?.ollama.list();
        return result?.ok ? result.value.models : [];
      },
      enabled: Boolean(client),
      staleTime: 0,
    },
    client ?? FALLBACK_QUERY_CLIENT,
  );
  return useMemo(() => {
    if (!client) return undefined;
    return (models ?? []).map((model) => {
      const visual = resolveLocalModelIcon(model.name);
      return { name: model.name, icon: visual.icon, accent: visual.accent };
    });
  }, [client, models]);
}

/**
 * Studio's side of the terminal feature's host port (Phase 123 Theme E): the
 * panel's layout and unload settings from `ui-store`, its repositories, the
 * palette, Studio's link router and its own chrome. Nothing about how a
 * session is stored moved — the store and the broker are the feature's.
 */
export const STUDIO_TERMINAL_HOST = {
  appId: 'studio',
  // Studio is the superset: it lists every app's sessions (Decision 1).
  showAllAppsByDefault: true,
  usePanelPrefs: () =>
    useUiStore(
      useShallow((s) => ({
        maximized: s.terminalMaximized,
        side: s.terminalSidebarSide,
        listOpen: s.terminalListOpen,
        dock: s.terminalDock,
        keepRecent: s.terminalKeepRecentSessions,
        disposeAfterMs: s.terminalDisposeAfterMs,
      })),
    ),
  useListWidth: () => {
    const width = useUiStore((s) => s.layout.terminalListWidth);
    const setLayout = useUiStore((s) => s.setLayout);
    return {
      width,
      setWidth: (value: number) => setLayout('terminalListWidth', value),
      initial: DEFAULT_LAYOUT.terminalListWidth,
      ...LAYOUT_BOUNDS.terminalListWidth,
    };
  },
  useFont: () =>
    useUiStore(
      useShallow((s) => ({
        fontFamily: s.terminalFontFamily,
        fontSize: s.terminalFontSize,
        lineHeight: s.terminalLineHeight,
      })),
    ),
  getFont: () => {
    const s = useUiStore.getState();
    return { fontFamily: s.terminalFontFamily, fontSize: s.terminalFontSize, lineHeight: s.terminalLineHeight };
  },
  actions: {
    toggleList: () => useUiStore.getState().toggleTerminalList(),
    toggleDock: () => useUiStore.getState().toggleTerminalDock(),
    toggleMaximized: () => useUiStore.getState().toggleTerminalMaximized(),
    close: () => useUiStore.getState().setTerminalOpen(false),
    setSidebarSide: (side) => useUiStore.getState().setTerminalSidebarSide(side),
    // Same "route to Settings ▸ Agents" the title bar's own picker uses.
    configureAgent: (agentId) => useUiStore.getState().focusAgentInSettings(agentId),
    openPermissions: () => {
      const ui = useUiStore.getState();
      ui.setActiveView('settings');
      ui.setSettingsPage('permissions');
    },
    revealSession: (sessionId) => {
      revealSession(sessionId);
    },
    showSessionCommits: (sessionId, shas) => {
      const ui = useUiStore.getState();
      ui.setGraphSessionFilter(sessionId);
      ui.setGraphShaFilter([...shas]);
      ui.setActiveView('graph');
    },
  },
  useRepos: () => useRepos().data,
  useRepoLogo: (repoId) => useRepoLogo(repoId).data ?? null,
  onSelectRepo: selectRepoForSessionOrChat,
  terminalTheme: (mode) => resolveTerminalPalette(mode).terminal,
  subscribeTheme: (listener) => usePaletteStore.subscribe(listener),
  openLink: (url, event) => openLinkFromEvent(url, event, { preferInAppRoute: true }),
  focusIsInOpenMenu: focusIsInOpenMenuTree,
  resolveAgentIcon,
  Tooltip,
  Popover,
  AgentAvatar,
  LoopMark: StudioLoopMark,
  usePopoutHeaderActions,
  usePopoutHeaderLeading,
  // Phase 154 Theme F: custom agents in the `+` menu and in each session's chrome.
  useAgentProfiles: useStudioAgentProfiles,
  prepareProfileLaunch: studioPrepareProfileLaunch,
  useLocalModels: useStudioLocalModels,
  useLocalLaunch: useStudioLocalLaunch,
  useLocalLaunchGuard,
  useGraphRuns: () => {
    const names = useGraphNames();
    // The Graphs view and the kill switch are mounted in the main window only.
    if ((bridge()?.windowRole ?? 'main') !== 'main') return { names };
    return { names, revealRun: revealGraphRun, openKillSwitch: (ref) => useUiStore.getState().openKillSwitch(ref) };
  },
  useRunningGraphRuns,
  useWorkspaces: () => {
    const workspaces = useWorkspacesStore((s) => s.workspaces);
    const reposData = useRepos().data;
    return useMemo(() => {
      const repos = reposData ?? [];
      return workspaces.map((ws) => ({
        id: ws.id,
        name: ws.name,
        folderPath: ws.folderPath,
        memberPaths: ws.members.map((m) => m.path),
        iconUrl: resolveWorkspaceIconUrl(ws, repos),
        color: WORKSPACE_COLORS.find((c) => c.id === ws.color)?.swatch ?? ws.color,
      }));
    }, [workspaces, reposData]);
  },
  useWorkspacePins: () =>
    useUiStore(
      useShallow((s) => ({
        ids: s.terminalPinnedWorkspaces,
        toggle: s.toggleTerminalWorkspacePin,
        reorder: s.reorderTerminalWorkspacePins,
      })),
    ),
} satisfies TerminalHost;

/**
 * Binds a terminal component to Studio's host — and to Studio's chrome, which
 * the panel's `IconButton` and dialogs come through. The old `features/terminal/*`
 * paths re-export their components through this, so every existing render
 * site — the dock, the popout, a Kanban card, a loop tab — keeps working with
 * no provider of its own.
 */
export function withStudioTerminalHost<P extends object>(
  Component: ComponentType<P>,
): ((props: P) => ReactElement) & { displayName?: string } {
  function StudioTerminalHosted(props: P) {
    return (
      <FrameChromeProvider chrome={STUDIO_CHROME}>
        <TerminalHostProvider host={STUDIO_TERMINAL_HOST}>
          <Component {...props} />
        </TerminalHostProvider>
      </FrameChromeProvider>
    );
  }
  StudioTerminalHosted.displayName = `StudioTerminalHosted(${Component.displayName ?? Component.name})`;
  return StudioTerminalHosted;
}
