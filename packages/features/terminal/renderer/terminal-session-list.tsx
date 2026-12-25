import {
  useFrameChrome,
  ExplorerGroup,
  SortableList,
  useSortableRow,
  useCollapsedGroups,
  StateDot,
  RingSpinner as Spinner,
  useActivityGlow,
  type ActivityGlowSessionInput,
  ConfinedBadge,
  useGraphStore,
  appLogoUrl,
} from '@midnite/studio-frame';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import {
  commitsForLiveSession,
  sessionAppId,
  type AgentDefinition,
  type AgentProfile,
  type AgentStatus,
  type SuiteAppId,
  type TerminalSession,
} from '@midnite/studio-shared';
import { IoIosGitNetwork } from 'react-icons/io';
import {
  LuCheck,
  LuExternalLink,
  LuFolderGit2,
  LuHistory,
  LuLayers,
  LuMoon,
  LuOctagonX,
  LuPanelLeft,
  LuPanelRight,
  LuPencil,
  LuPin,
  LuPower,
  LuRepeat,
  LuRotateCcw,
  LuShieldCheck,
  LuX,
} from 'react-icons/lu';

import {
  graphRunCollapseKey,
  GRAPHS_GROUP,
  groupSessionsByFolder,
  groupSessionsByGraphRun,
  groupSessionsByWorkspace,
  isGraphSession,
  LOOPS_GROUP,
  OUTPUT_GROUP,
  normalizeFolderPath,
  reorderSessionsByGroupOrder,
  workspaceCollapseKey,
  type FolderGroup,
  type GraphRunGroup,
  type WorkspaceGroup,
} from './group-sessions';
import { useShowAllApps, visibleInApp } from './app-filter';
import { useTerminalHost, type TerminalGraphRuns, type TerminalWorkspace, type TerminalWorkspacePins } from './host';
import { closeSessionWithConfirm } from './close-session';
import { LoopSessionLabel } from './loop-session-label';
import { endSessionsWithConfirm, previousBuildSessions } from './end-sessions';
import { NewSessionPicker } from './new-session-picker';
import { isLocalAgent, openLocalModelSession, useOpenUnchecked } from './local-model-session';
import { launchProfileSession } from './profile-launch';
import { resolveSessionAgent } from './session-agent';
import { resolveRepoForPath } from './resolve-repo-for-path';
import { TerminalNotices } from './terminal-notices';
import { terminalPanelElement } from './terminal-panel-element';
import {
  inMainPanel,
  isAgentRow,
  isLoopSession,
  isOutputSession,
  resolveSessionAgentId,
  sessionLabel,
  sessionPhase,
  useTerminalStore,
  type SessionActivity,
} from './terminal-store';

/** A stable empty `sessions` array — `useActivityGlow` does no memoising of its own, so a fresh `[]` literal every render would defeat nothing here, but a shared reference costs nothing to reach for either. */
const EMPTY_GLOW_SESSIONS: readonly ActivityGlowSessionInput[] = [];
const EMPTY_WORKSPACES: readonly TerminalWorkspace[] = [];
const NO_PINS: TerminalWorkspacePins = { ids: [], toggle: () => undefined, reorder: () => undefined };
const NO_GRAPH_RUNS: TerminalGraphRuns = { names: undefined };
const NO_RUN_IDS: ReadonlySet<string> = new Set();

/** Where a group header's "+" opens its session. */
type SessionTarget = { repoId: string; title: string; cwd: string };

/**
 * A workspace header's controls stay out of sight until that header is hovered or holds keyboard focus
 * (or the control's own menu is open). Opacity, so the header never reflows.
 */
const REVEAL_ON_HEADER =
  'opacity-0 group-hover/explorer-header:opacity-100 group-focus-visible/explorer-header:opacity-100 group-has-[:focus-visible]/explorer-header:opacity-100 data-[open=true]:opacity-100';

export { groupSessionsByFolder, groupSessionsByWorkspace, LOOPS_GROUP, normalizeFolderPath, reorderSessionsByGroupOrder };

/**
 * The list of open terminals, VS Code style.
 *
 * Rendered only past one session (or with a pinned workspace): a list of one
 * is chrome that explains nothing. Its existence is also what earns the reversal of Phase 9's
 * unmount-when-hidden rule — a background shell is only defensible when there
 * is somewhere to see it and stop it.
 */
export function TerminalSessionList({
  agents,
  agentStatus = [],
  width,
  showNotices = true,
}: {
  agents: AgentDefinition[];
  agentStatus?: AgentStatus[];
  width: number;
  /** Dock the notices stack under the rows; the panel turns it off when the list isn't shown. */
  showNotices?: boolean;
}) {
  const host = useTerminalHost();
  const { useDialogs } = useFrameChrome();
  const dialogs = useDialogs();
  const repos = host.useRepos();
  // Every surface lists here; loop sessions under their own "Loops" group.
  const panelSessions = useTerminalStore((s) => s.sessions).filter(inMainPanel);
  const activeId = useTerminalStore((s) => s.activeId);
  const activeRepoId = useGraphStore((s) => s.repoId);
  /*
    Each app lists its own sessions; "Show all apps" lists every one the broker
    holds (Phase 123 Theme E). The toggle only appears once another app's
    session is actually here — with none, it would switch nothing.
  */
  const [showAllApps, setShowAllApps] = useShowAllApps();
  const hasForeign = panelSessions.some((s) => sessionAppId(s) !== host.appId);
  const sessions = useMemo(
    () => panelSessions.filter((s) => visibleInApp(s, host.appId, showAllApps)),
    [panelSessions, host.appId, showAllApps],
  );
  const tagApps = hasForeign && showAllApps;
  const liveCwd = useTerminalStore((s) => s.liveCwd);
  /*
    Loop sessions are pulled out of the folder groups into one "Loops" group:
    a loop is dispatched from the Loops panel rather than opened in a folder,
    and one loop can run several sessions at once (each on its own feature),
    so they read as a set of their own.
  */
  const loopSessions = useMemo(() => sessions.filter(isLoopSession), [sessions]);
  // A graph node's session belongs to its run, not to the folder it happened to start in.
  const graphRuns = useMemo(() => groupSessionsByGraphRun(sessions), [sessions]);
  const folderSessions = useMemo(
    () => sessions.filter((s) => !isLoopSession(s) && !isOutputSession(s) && !isGraphSession(s)),
    [sessions],
  );
  // A Guardian action's run is not a shell in a folder: its tabs read as a set of their own, newest first.
  const outputSessions = useMemo(() => sessions.filter(isOutputSession).reverse(), [sessions]);
  const workspaces = host.useWorkspaces?.() ?? EMPTY_WORKSPACES;
  const repoGroups = useMemo(
    () => groupSessionsByFolder(folderSessions, liveCwd),
    [folderSessions, liveCwd],
  );
  const pins = host.useWorkspacePins?.();
  const { ids: pinnedIds, reorder: reorderPins } = pins ?? NO_PINS;
  const { workspaces: workspaceGroups, ungrouped: ungroupedFolders } = useMemo(
    () => groupSessionsByWorkspace(repoGroups, workspaces, pinnedIds),
    [repoGroups, workspaces, pinnedIds],
  );
  const { isOpen, toggle } = useCollapsedGroups();
  const visibleSessions = useMemo(
    () => [
      ...(outputSessions.length > 0 && isOpen(OUTPUT_GROUP) ? outputSessions : []),
      ...(loopSessions.length > 0 && isOpen(LOOPS_GROUP) ? loopSessions : []),
      ...(isOpen(GRAPHS_GROUP) ? graphRuns.filter((run) => isOpen(graphRunCollapseKey(run))).flatMap((run) => run.items) : []),
      ...workspaceGroups.flatMap((ws) =>
        isOpen(workspaceCollapseKey(ws.id))
          ? ws.folders.filter((g) => isOpen(g.repoId)).flatMap((g) => g.items)
          : [],
      ),
      ...ungroupedFolders.filter((g) => isOpen(g.repoId)).flatMap((g) => g.items),
    ],
    [outputSessions, loopSessions, graphRuns, workspaceGroups, ungroupedFolders, isOpen],
  );

  /*
    Subscribed once for the whole list rather than per row: the probe reports a
    change for one session at a time, and the map is a stable reference between
    those, so a row only re-renders when its own entry moves.
  */
  const liveAgentId = useTerminalStore((s) => s.liveAgentId);
  const { side } = host.usePanelPrefs();

  const border = side === 'left' ? 'border-r' : 'border-l';

  /**
   * Docking lives in a context menu rather than a header button.
   *
   * It is set once and then never again; spending permanent chrome on it would
   * cost more attention than the preference is worth.
   */
  const showDockMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    const previous = previousBuildSessions();
    dialogs.openMenu?.(event, [
      {
        label: side === 'left' ? 'Move to right' : 'Move to left',
        icon: side === 'left' ? LuPanelRight : LuPanelLeft,
        onSelect: () => host.actions.setSidebarSide(side === 'left' ? 'right' : 'left'),
      },
      // Only offered while one exists — an always-present, always-disabled entry is noise.
      ...(previous.length > 0
        ? [
            { type: 'separator' as const },
            {
              label: `End all previous-build sessions (${previous.length})…`,
              icon: LuPower,
              onSelect: () => endSessionsWithConfirm(dialogs, previous),
            },
          ]
        : []),
    ]);
  };

  /**
   * Up/down moves the active session; the arrow pointing at the terminal pane
   * hands focus over to it. Which key that is depends on the dock side — the
   * pane is always on the OTHER side from the list, never a fixed direction.
   *
   * Left/right in the other direction is deliberately not handled here: that
   * key belongs to the shell (cursor movement, agent UIs) once focus is
   * actually in the terminal, not to this list.
   */
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // Keys typed in a header's "+" menu bubble here, even from a portal: they move that menu, not this list.
    const target = event.target as Element;
    if (!event.currentTarget.contains(target) || target.closest('[data-header-controls]')) return;
    if (visibleSessions.length === 0) return;
    const index = visibleSessions.findIndex((s) => s.id === activeId);

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next =
        visibleSessions[Math.min(Math.max(index + delta, 0), visibleSessions.length - 1)];
      if (next) useTerminalStore.getState().setActiveFromListNav(next.id);
      return;
    }

    const towardPanel = side === 'left' ? 'ArrowRight' : 'ArrowLeft';
    if (event.key === towardPanel) {
      event.preventDefault();
      useTerminalStore.getState().focusActiveSession();
    }
  };

  const legacy = useTerminalStore((s) => s.legacy);

  const guardLocalLaunch = (host.useLocalLaunchGuard ?? useOpenUnchecked)();

  const openInFolder = ({ repoId, title, cwd }: SessionTarget, agent?: AgentDefinition) => {
    if (!cwd) return;
    if (isLocalAgent(agent)) return openLocalModelSession(agent, { cwd, repoId }, guardLocalLaunch);
    useTerminalStore.getState().openSession({
      kind: agent ? 'agent' : 'shell',
      ...(agent ? { agentId: agent.id } : {}),
      title,
      cwd,
      repoId,
    });
  };

  /** A workspace's own folder, attributed to the repository it stands in or else to its first member's. */
  const workspaceTarget = (ws: WorkspaceGroup): SessionTarget => {
    const members = workspaces.find((w) => w.id === ws.id)?.memberPaths ?? [];
    const repo = [ws.folderPath, ...members].map((path) => resolveRepoForPath(path, repos)).find(Boolean);
    return { repoId: repo?.repoId ?? ws.folderPath, title: ws.name, cwd: ws.folderPath };
  };

  /** Unfold the workspace and its own folder, so a session started from the header is in view. */
  const revealWorkspaceFolder = (ws: WorkspaceGroup) => {
    const folderKey = normalizeFolderPath(ws.folderPath)?.key;
    for (const key of [workspaceCollapseKey(ws.id), folderKey]) {
      if (key && !isOpen(key)) toggle(key);
    }
  };

  const renderFolderGroup = (group: FolderGroup) => {
    const resolvedRepoId =
      resolveRepoForPath(group.cwd, repos)?.repoId ?? group.items[0]?.repoId;
    const isActiveRepo =
      activeRepoId !== null
        ? resolvedRepoId === activeRepoId
        : group.items.some((s) => s.id === activeId);
    return (
      <RepoGroupRow
        key={group.repoId}
        group={group}
        resolvedRepoId={resolvedRepoId}
        isActiveRepo={isActiveRepo}
        open={isOpen(group.repoId)}
        onToggle={() => toggle(group.repoId)}
        activeId={activeId}
        agents={agents}
        agentStatus={agentStatus}
        liveAgentId={liveAgentId}
        legacy={legacy}
        tagApps={tagApps}
        sessions={sessions}
        onOpenInFolder={openInFolder}
      />
    );
  };

  return (
    <div
      /*
        Named for the e2e suite, which has to tell this column apart from the
        repos sidebar and from the pane beside it — both are plain divs, and
        which SIDE this one sits on is exactly what the docking test asserts.
      */
      data-session-list
      tabIndex={0}
      /*
        pb-1 only, not py-1: `TerminalHeader` sits directly above this and
        already carries its own `py-1` plus a `border-b` — a matching `pt-1`
        here stacked on top of that, opening a visible gap between the
        header's rule and the first row that no other edge of the list gets.
        `repos-panel.tsx`'s sidebar list is the same shape (a bordered list
        under its own header row) and settles it the same way, with `pb-2`
        and no top pad — this keeps that convention rather than inventing a
        new one. The bottom keeps its own 4px so the last row does not sit
        flush against the pane's raw edge.
      */
      className={`flex h-full shrink-0 flex-col ${border} border-border outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring`}
      style={{ width }}
      onContextMenu={showDockMenu}
      onKeyDown={onKeyDown}
    >
      <div className="hide-scrollbar min-h-0 flex-1 overflow-y-auto pb-1">
        {outputSessions.length > 0 ? (
          <ExplorerGroup
            title="Guardian"
            count={outputSessions.length}
            open={isOpen(OUTPUT_GROUP)}
            onToggle={() => toggle(OUTPUT_GROUP)}
            bodyId="terminal-guardian-runs"
            guideLine={outputSessions.some((s) => s.id === activeId) ? 'active' : 'muted'}
            leading={<LuShieldCheck aria-hidden className="h-3 w-3 shrink-0" />}
          >
            {outputSessions.map((session) => (
              <OutputRow key={session.id} session={session} active={session.id === activeId} />
            ))}
          </ExplorerGroup>
        ) : null}
        {loopSessions.length > 0 ? (
          <LoopsGroupRow
            items={loopSessions}
            open={isOpen(LOOPS_GROUP)}
            onToggle={() => toggle(LOOPS_GROUP)}
            activeId={activeId}
            agents={agents}
            liveAgentId={liveAgentId}
            legacy={legacy}
            tagApps={tagApps}
            sessions={sessions}
          />
        ) : null}
        {graphRuns.length > 0 ? (
          <GraphsGroupRow
            runs={graphRuns}
            isOpen={isOpen}
            onToggle={toggle}
            activeId={activeId}
            agents={agents}
            liveAgentId={liveAgentId}
            legacy={legacy}
            tagApps={tagApps}
            sessions={sessions}
          />
        ) : null}
        {workspaceGroups.length > 0 ? (
          <SortableList
            ids={workspaceGroups.map((ws) => workspaceCollapseKey(ws.id))}
            onReorder={(reorderedWsKeys) => {
              // Pinned groups keep their order in the pins (they may hold no sessions), the rest in the sessions.
              const orderedPins = reorderedWsKeys.flatMap(
                (key) => workspaceGroups.find((ws) => ws.pinned && workspaceCollapseKey(ws.id) === key)?.id ?? [],
              );
              if (orderedPins.length > 0) reorderPins(orderedPins);
              const wsRepoGroups = workspaceGroups.map((ws) => ({
                repoId: workspaceCollapseKey(ws.id),
                items: ws.folders.flatMap((f) => f.items),
              }));
              reorderWithinGroup(
                sessions,
                reorderSessionsByGroupOrder(wsRepoGroups, reorderedWsKeys),
              );
            }}
          >
            {workspaceGroups.map((ws) => {
              const wsKey = workspaceCollapseKey(ws.id);
              const isActiveWorkspace = ws.folders.some((group) => {
                const resolvedRepoId =
                  resolveRepoForPath(group.cwd, repos)?.repoId ?? group.items[0]?.repoId;
                return activeRepoId !== null
                  ? resolvedRepoId === activeRepoId
                  : group.items.some((s) => s.id === activeId);
              });
              return (
                <WorkspaceGroupRow
                  key={wsKey}
                  workspace={ws}
                  wsKey={wsKey}
                  isActive={isActiveWorkspace}
                  open={isOpen(wsKey)}
                  onToggle={() => toggle(wsKey)}
                  sessions={sessions}
                  agents={agents}
                  agentStatus={agentStatus}
                  target={workspaceTarget(ws)}
                  onTogglePin={pins ? () => pins.toggle(ws.id) : undefined}
                  onStartSession={() => revealWorkspaceFolder(ws)}
                  onOpenInFolder={openInFolder}
                  renderFolderGroup={renderFolderGroup}
                />
              );
            })}
          </SortableList>
        ) : null}
        <SortableList
          ids={ungroupedFolders.map((group) => group.repoId)}
          onReorder={(reorderedGroupIds) => {
            reorderWithinGroup(
              sessions,
              reorderSessionsByGroupOrder(ungroupedFolders, reorderedGroupIds),
            );
          }}
        >
          {ungroupedFolders.map(renderFolderGroup)}
        </SortableList>
      </div>
      {hasForeign ? (
        <button
          type="button"
          aria-pressed={showAllApps}
          data-testid="terminal-show-all-apps"
          className={`flex shrink-0 items-center gap-1.5 border-t border-border px-2 py-1 text-left text-[11px] ${
            showAllApps ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
          }`}
          onClick={() => setShowAllApps(!showAllApps)}
        >
          <LuLayers aria-hidden className="h-3 w-3 shrink-0" />
          Show all apps
        </button>
      ) : null}
      {showNotices ? <TerminalNotices sessions={sessions} /> : null}
    </div>
  );
}

/** Workspace accordion wrapping its member folder accordions (Phase 155 Theme D). */
function WorkspaceGroupRow({
  workspace,
  wsKey,
  isActive,
  open,
  onToggle,
  sessions,
  agents,
  agentStatus,
  target,
  onTogglePin,
  onStartSession,
  onOpenInFolder,
  renderFolderGroup,
}: {
  workspace: WorkspaceGroup;
  wsKey: string;
  isActive: boolean;
  open: boolean;
  onToggle: () => void;
  sessions: TerminalSession[];
  agents: AgentDefinition[];
  agentStatus: AgentStatus[];
  /** The workspace's own folder. */
  target: SessionTarget;
  /** Absent where the app keeps no pins: no pin button. */
  onTogglePin: (() => void) | undefined;
  onStartSession: () => void;
  onOpenInFolder: (target: SessionTarget, agent?: AgentDefinition) => void;
  renderFolderGroup: (group: FolderGroup) => ReactNode;
}) {
  const { IconButton } = useFrameChrome();
  const drag = useSortableRow(wsKey);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [workspace.iconUrl]);

  const totalSessions = workspace.folders.reduce((sum, f) => sum + f.items.length, 0);

  return (
    <ExplorerGroup
      title={workspace.name}
      count={totalSessions}
      open={open}
      onToggle={onToggle}
      bodyId={`terminal-workspace-${workspace.id}`}
      wrapperRef={drag.setNodeRef}
      style={drag.style}
      headerAttributes={drag.attributes}
      headerListeners={drag.listeners}
      isDragging={drag.isDragging}
      guideLine={isActive ? 'active' : 'muted'}
      leading={
        workspace.iconUrl && !imgError ? (
          <img
            src={workspace.iconUrl}
            alt=""
            aria-hidden
            data-testid="terminal-workspace-icon"
            onError={() => setImgError(true)}
            className="h-3 w-3 shrink-0 rounded-[2px] object-contain"
          />
        ) : (
          <LuLayers
            aria-hidden
            data-testid="terminal-workspace-glyph"
            className="h-3 w-3 shrink-0"
            style={workspace.color ? { color: workspace.color } : undefined}
          />
        )
      }
      trailing={
        <HeaderControls>
          {onTogglePin ? (
            <IconButton
              icon={LuPin}
              size="sm"
              label={workspace.pinned ? `Unpin ${workspace.name}` : `Pin ${workspace.name}`}
              aria-pressed={workspace.pinned}
              className={`${REVEAL_ON_HEADER} [&_svg]:h-3 [&_svg]:w-3 [&_svg]:stroke-[1.5] ${
                workspace.pinned
                  ? 'text-primary/80 hover:text-primary [&_svg]:fill-primary/20'
                  : 'text-muted-foreground/75 hover:text-foreground'
              }`}
              onClick={onTogglePin}
            />
          ) : null}
          {target.cwd ? (
            <HeaderNewSession
              agents={agents}
              agentStatus={agentStatus}
              target={target}
              testId={`workspace-new-session-${workspace.name}`}
              className={REVEAL_ON_HEADER}
              onStart={onStartSession}
              onOpenInFolder={onOpenInFolder}
            />
          ) : null}
        </HeaderControls>
      }
    >
      <div className="pl-3">
        {workspace.folders.length === 0 ? (
          <p className="py-1.5 pl-3 text-xs text-muted-foreground">No open sessions</p>
        ) : null}
        <SortableList
          ids={workspace.folders.map((g) => g.repoId)}
          onReorder={(reorderedGroupIds) => {
            reorderWithinGroup(
              sessions,
              reorderSessionsByGroupOrder(workspace.folders, reorderedGroupIds),
            );
          }}
        >
          {workspace.folders.map(renderFolderGroup)}
        </SortableList>
      </div>
    </ExplorerGroup>
  );
}

/**
 * The controls at a group header's right edge. The header is a drag handle and React bubbles a menu's events
 * to it, so without this a press on a control, or inside its open menu, could drag the group.
 */
function HeaderControls({ children }: { children: ReactNode }) {
  return (
    <span
      data-header-controls
      className="flex shrink-0 items-center gap-1"
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {children}
    </span>
  );
}

/** A group header's "+": a terminal, agent, local model or custom agent in the group's folder. */
function HeaderNewSession({
  agents,
  agentStatus,
  target,
  testId,
  className = '',
  onStart,
  onOpenInFolder,
}: {
  agents: AgentDefinition[];
  agentStatus: AgentStatus[];
  target: SessionTarget;
  testId: string;
  className?: string;
  /** Called just before a session is started, whichever kind it is. */
  onStart?: () => void;
  onOpenInFolder: (target: SessionTarget, agent?: AgentDefinition) => void;
}) {
  const host = useTerminalHost();
  const profiles = host.useAgentProfiles?.();
  const prepareProfileLaunch = host.prepareProfileLaunch;
  const open = (agent?: AgentDefinition) => {
    onStart?.();
    onOpenInFolder(target, agent);
  };
  return (
    <NewSessionPicker
      agents={agents}
      status={agentStatus}
      hasWorktree
      label={`New session in ${target.title}`}
      testId={testId}
      triggerClassName={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground transition hover:bg-accent hover:text-foreground data-[open=true]:bg-accent ${className}`}
      onNewTerminal={() => open()}
      onNewAgent={open}
      onConfigure={(candidate) => host.actions.configureAgent?.(candidate.id)}
      {...(profiles && prepareProfileLaunch
        ? {
            profiles,
            onNewProfile: (profile: AgentProfile) => {
              onStart?.();
              void launchProfileSession(prepareProfileLaunch, profile, target);
            },
          }
        : {})}
    />
  );
}

function RepoGroupRow({
  group,
  resolvedRepoId,
  isActiveRepo,
  open,
  onToggle,
  activeId,
  agents,
  agentStatus,
  liveAgentId,
  legacy,
  tagApps,
  sessions,
  onOpenInFolder,
}: {
  group: { repoId: string; title: string; cwd: string; items: TerminalSession[] };
  resolvedRepoId: string | undefined;
  isActiveRepo: boolean;
  open: boolean;
  onToggle: () => void;
  activeId: string | null;
  agents: AgentDefinition[];
  agentStatus: AgentStatus[];
  liveAgentId: Record<string, string | null>;
  legacy: Record<string, boolean>;
  tagApps: boolean;
  sessions: TerminalSession[];
  onOpenInFolder: (target: SessionTarget, agent?: AgentDefinition) => void;
}) {
  const host = useTerminalHost();
  const profiles = host.useAgentProfiles?.();
  const logoUrl = host.useRepoLogo?.(resolvedRepoId) ?? null;
  const drag = useSortableRow(group.repoId);

  return (
    <ExplorerGroup
      title={group.title}
      count={group.items.length}
      open={open}
      onToggle={onToggle}
      bodyId={`terminal-repo-${group.repoId}`}
      wrapperRef={drag.setNodeRef}
      style={drag.style}
      headerAttributes={drag.attributes}
      headerListeners={drag.listeners}
      isDragging={drag.isDragging}
      guideLine={isActiveRepo ? 'active' : 'muted'}
      leading={
        logoUrl ? (
          <img
            src={logoUrl}
            alt=""
            aria-hidden
            data-testid="terminal-repo-logo"
            className="h-3 w-3 shrink-0 rounded-[2px] object-contain"
          />
        ) : (
          <LuFolderGit2 aria-hidden className="h-3 w-3 shrink-0" />
        )
      }
      trailing={
        group.cwd ? (
          <HeaderControls>
            <HeaderNewSession
              agents={agents}
              agentStatus={agentStatus}
              target={{ repoId: group.items[0]?.repoId ?? group.repoId, title: group.title, cwd: group.cwd }}
              testId={`folder-new-session-${group.title}`}
              onOpenInFolder={onOpenInFolder}
            />
          </HeaderControls>
        ) : undefined
      }
    >
      <SortableList
        ids={group.items.map((s) => s.id)}
        onReorder={(reordered) => reorderWithinGroup(sessions, reordered)}
      >
        {group.items.map((session) => (
          <SessionRow
            key={session.id}
            session={session}
            active={session.id === activeId}
            agent={resolveSessionAgent(session, agents, profiles)}
            runningAgent={resolveSessionAgent(session, agents, profiles, resolveSessionAgentId(session, liveAgentId) ?? null)}
            resolvedAgentId={resolveSessionAgentId(session, liveAgentId)}
            isAgentRow={isAgentRow(session, liveAgentId)}
            legacy={Boolean(legacy[session.id])}
            appTag={tagApps ? sessionAppId(session) : undefined}
          />
        ))}
      </SortableList>
    </ExplorerGroup>
  );
}

/** Move a group's reordered ids back into the store's flat order, leaving every other row where it was. */
function reorderWithinGroup(
  sessions: readonly TerminalSession[],
  reordered: readonly string[],
): void {
  const inGroup = new Set(reordered);
  let idx = 0;
  const next = sessions.map((s) => (inGroup.has(s.id) ? reordered[idx++]! : s.id));
  useTerminalStore.getState().reorder(next);
}

/**
 * The "Loops" group: every session a loop dispatched, whatever folder it runs
 * in. Each row reads agent mark, then the loop's own mark (its icon in its
 * colour), then the name — so two runs of the same loop on different features
 * sit side by side and still say which loop they are.
 *
 * Not draggable as a group (it is pinned above the folders), and it offers no
 * "new session" picker: loops are dispatched from the Loops panel's form.
 */
function LoopsGroupRow({
  items,
  open,
  onToggle,
  activeId,
  agents,
  liveAgentId,
  legacy,
  tagApps,
  sessions,
}: {
  items: TerminalSession[];
  open: boolean;
  onToggle: () => void;
  activeId: string | null;
  agents: AgentDefinition[];
  liveAgentId: Record<string, string | null>;
  legacy: Record<string, boolean>;
  tagApps: boolean;
  sessions: TerminalSession[];
}) {
  const host = useTerminalHost();
  const profiles = host.useAgentProfiles?.();
  const states = useTerminalStore((s) => s.states);
  const anyLive = items.some((s) => sessionPhase(s, states[s.id]) === 'live');
  return (
    <div className="relative" data-testid="terminal-loops-group">
      {/*
        While a loop is live, the Loops panel's own rainbow border ring and
        inner rim glow orbit the group (`.loops-group-orbit` in styles.css) —
        the whole group expanded, the header alone collapsed. Drawn over the
        sticky header (z-20), never catching a click.
      */}
      {anyLive ? (
        <span
          aria-hidden
          data-testid="terminal-loops-arc"
          data-expanded={open ? 'true' : 'false'}
          className="loops-group-orbit pointer-events-none absolute inset-0 z-20"
        />
      ) : null}
      <ExplorerGroup
        title="Loops"
        count={items.length}
        open={open}
        onToggle={onToggle}
        bodyId="terminal-loops"
        guideLine={items.some((s) => s.id === activeId) ? 'active' : 'muted'}
        leading={<LuRepeat aria-hidden className="h-3 w-3 shrink-0" />}
      >
        <SortableList
          ids={items.map((s) => s.id)}
          onReorder={(reordered) => reorderWithinGroup(sessions, reordered)}
        >
          {items.map((session) => (
            <SessionRow
              key={session.id}
              session={session}
              active={session.id === activeId}
              agent={resolveSessionAgent(session, agents, profiles)}
              runningAgent={resolveSessionAgent(session, agents, profiles, resolveSessionAgentId(session, liveAgentId) ?? null)}
              resolvedAgentId={resolveSessionAgentId(session, liveAgentId)}
              isAgentRow={isAgentRow(session, liveAgentId)}
              legacy={Boolean(legacy[session.id])}
              appTag={tagApps ? sessionAppId(session) : undefined}
              loopMark={host.LoopMark ? <host.LoopMark session={session} /> : null}
            />
          ))}
        </SortableList>
      </ExplorerGroup>
    </div>
  );
}

/**
 * The "Graphs" group: every session a graph run's agent and script nodes
 * started, one nested accordion per run headed by the graph's name. Like
 * "Loops" it is pinned above the folders and offers no "new session" picker:
 * only running a graph puts a row here.
 */
function GraphsGroupRow({
  runs,
  isOpen,
  onToggle,
  activeId,
  agents,
  liveAgentId,
  legacy,
  tagApps,
  sessions,
}: {
  runs: GraphRunGroup[];
  isOpen: (key: string) => boolean;
  onToggle: (key: string) => void;
  activeId: string | null;
  agents: AgentDefinition[];
  liveAgentId: Record<string, string | null>;
  legacy: Record<string, boolean>;
  tagApps: boolean;
  sessions: TerminalSession[];
}) {
  const host = useTerminalHost();
  const { IconButton } = useFrameChrome();
  const profiles = host.useAgentProfiles?.();
  const { names, revealRun, openKillSwitch } = host.useGraphRuns?.() ?? NO_GRAPH_RUNS;
  const running = host.useRunningGraphRuns?.(runs) ?? NO_RUN_IDS;
  const open = isOpen(GRAPHS_GROUP);
  const holdsActive = (run: GraphRunGroup) => run.items.some((s) => s.id === activeId);

  return (
    <div className="relative" data-testid="terminal-graphs-group">
      {/*
        The Loops group's orbiting arc with a dashed ring. It follows the run,
        not its terminals: an agent's shell stays open after its step is done.
      */}
      {runs.some((run) => running.has(run.runId)) ? (
        <span
          aria-hidden
          data-testid="terminal-graphs-arc"
          data-expanded={open ? 'true' : 'false'}
          className="loops-group-orbit graphs-group-orbit pointer-events-none absolute inset-0 z-20"
        />
      ) : null}
      <ExplorerGroup
        title="Graphs"
        count={runs.reduce((sum, run) => sum + run.items.length, 0)}
        open={open}
        onToggle={() => onToggle(GRAPHS_GROUP)}
        bodyId="terminal-graphs"
        guideLine={runs.some(holdsActive) ? 'active' : 'muted'}
        leading={<IoIosGitNetwork aria-hidden className="h-3 w-3 shrink-0" />}
      >
        <div className="pl-3">
          {runs.map((run) => {
            const key = graphRunCollapseKey(run);
            const ref = { workflowId: run.workflowId, runId: run.runId };
            const title = names?.get(run.workflowId) ?? 'Graph';
            return (
              <ExplorerGroup
                key={key}
                title={title}
                count={run.items.length}
                open={isOpen(key)}
                onToggle={() => onToggle(key)}
                bodyId={`terminal-graph-run-${run.runId}`}
                guideLine={holdsActive(run) ? 'active' : 'muted'}
                leading={<IoIosGitNetwork aria-hidden className="h-3 w-3 shrink-0" />}
                trailing={
                  <>
                    {revealRun ? (
                      <IconButton
                        icon={LuExternalLink}
                        size="sm"
                        label={`Show this run of ${title} in Graphs`}
                        onClick={(event) => {
                          event.stopPropagation();
                          revealRun(ref);
                        }}
                      />
                    ) : null}
                    {openKillSwitch ? (
                      <IconButton
                        icon={LuOctagonX}
                        size="sm"
                        label={`Kill switch for ${title}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          openKillSwitch(ref);
                        }}
                      />
                    ) : null}
                  </>
                }
              >
                <SortableList
                  ids={run.items.map((s) => s.id)}
                  onReorder={(reordered) => reorderWithinGroup(sessions, reordered)}
                >
                  {run.items.map((session) => (
                    <SessionRow
                      key={session.id}
                      session={session}
                      active={session.id === activeId}
                      agent={resolveSessionAgent(session, agents, profiles)}
                      runningAgent={resolveSessionAgent(session, agents, profiles, resolveSessionAgentId(session, liveAgentId) ?? null)}
                      resolvedAgentId={resolveSessionAgentId(session, liveAgentId)}
                      isAgentRow={isAgentRow(session, liveAgentId)}
                      legacy={Boolean(legacy[session.id])}
                      appTag={tagApps ? sessionAppId(session) : undefined}
                    />
                  ))}
                </SortableList>
              </ExplorerGroup>
            );
          })}
        </div>
      </ExplorerGroup>
    </div>
  );
}

/** A read-only output tab's row: what ran, how it ended, and a close. No rename, sleep or drag. */
function OutputRow({ session, active }: { session: TerminalSession; active: boolean }) {
  const { IconButton } = useFrameChrome();
  const running = useTerminalStore((s) => s.states[session.id] === 'open');
  const exitCode = useTerminalStore((s) => s.exitCodes[session.id]);
  const name = session.name ?? session.title;
  return (
    <div
      data-session-row
      data-output-row={running ? 'running' : exitCode === 0 ? 'done' : 'failed'}
      className={`group flex w-full items-center gap-1.5 py-1.5 pl-6 pr-2 text-xs ${active ? 'bg-accent/60' : 'hover:bg-accent/30'}`}
    >
      {running ? (
        <Spinner className="h-3 w-3 shrink-0" />
      ) : exitCode === 0 ? (
        <LuCheck aria-label="Finished" className="h-3 w-3 shrink-0 text-emerald-500" />
      ) : (
        <LuX aria-label="Failed" className="h-3 w-3 shrink-0 text-destructive" />
      )}
      <button
        type="button"
        aria-current={active ? 'true' : undefined}
        onClick={() => useTerminalStore.getState().setActive(session.id)}
        className="min-w-0 flex-1 truncate text-left"
        data-session-name
      >
        {name}
      </button>
      <IconButton
        icon={LuX}
        size="sm"
        className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
        label={running ? `Close ${name} (the action keeps running)` : `Close ${name}`}
        onClick={() => useTerminalStore.getState().closeSession(session.id)}
      />
    </div>
  );
}

function SessionRow({
  session,
  active,
  agent,
  runningAgent,
  resolvedAgentId,
  isAgentRow: rowIsAgent,
  legacy,
  appTag,
  loopMark,
}: {
  session: TerminalSession;
  active: boolean;
  /**
   * The roster entry this session was *opened for*. Feeds the label only.
   *
   * Kept apart from `runningAgent` on purpose: the live probe drives icons and
   * nothing else this phase. `sessionLabel` already resolves four ways and a
   * fifth input into that ordering wants its own design pass — so a shell that
   * is running Codex shows Codex's mark and keeps the name it had.
   */
  agent: AgentDefinition | undefined;
  /** What is *actually running*, from main's process probe. Drives the mark. */
  runningAgent: AgentDefinition | undefined;
  /**
   * `resolveSessionAgentId(session, liveAgentId)` — the same resolved id
   * `runningAgent` was looked up from, kept apart because `useActivityGlow`
   * (Phase 95 Theme C) wants the bare id even when the roster has no
   * matching `AgentDefinition` for it (`runningAgent` would be `undefined`
   * either way, and that must not read as "plain shell").
   */
  resolvedAgentId: string | undefined;
  /** `isAgentRow(session, liveAgentId)` — gates the activity glyph. */
  isAgentRow: boolean;
  /** Whether a legacy broker peer answered this session's `list` — provenance, not lifecycle. */
  legacy: boolean;
  /** The owning app, shown as its logo — set only while the list mixes apps. */
  appTag?: SuiteAppId | undefined;
  /** A loop session's loop mark, drawn after the agent mark — set only in the "Loops" group. */
  loopMark?: React.ReactNode;
}) {
  const host = useTerminalHost();
  const { IconButton, useDialogs } = useFrameChrome();
  const dialogs = useDialogs();
  const state = useTerminalStore((s) => s.states[session.id] ?? 'idle');
  const activity = useTerminalStore((s) => s.activity[session.id]);
  const autoName = useTerminalStore((s) => s.autoNames[session.id]);
  const { side } = host.usePanelPrefs();
  const { setNodeRef, style, attributes, listeners, isDragging } = useSortableRow(session.id);

  const phase = sessionPhase(session, state);
  const live = phase === 'live';
  const name = sessionLabel(session, autoName, agent?.label);

  // Phase 95 Theme C — the row's own icon wears the ring, not the whole
  // row: `AgentAvatar` already IS this row's identity badge (its mark), so
  // the addition here is only the glow around it, sized down to the icon.
  const rowActivity = useActivityGlow(
    live
      ? { sessions: [{ sessionId: session.id, agentId: resolvedAgentId, activity, running: live }] }
      : { sessions: EMPTY_GLOW_SESSIONS },
  );

  const rowCount = useGraphStore((s) => s.rows.length);
  const commits = useMemo(
    () => useGraphStore.getState().rows.map((r) => r.commit),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rowCount],
  );

  const sessionCommits = useMemo(
    () => (rowIsAgent ? commitsForLiveSession(commits, session) : []),
    [rowIsAgent, commits, session],
  );
  const commitCount = sessionCommits.length;

  const [pulsing, setPulsing] = useState(false);
  const prevCountRef = useRef<number | null>(null);

  useEffect(() => {
    if (!rowIsAgent || !live) return;
    if (prevCountRef.current !== null && commitCount > prevCountRef.current) {
      const isReduced =
        typeof document !== 'undefined' &&
        document.documentElement.getAttribute('data-motion') === 'reduced';
      if (!isReduced) {
        setPulsing(true);
        const timer = setTimeout(() => setPulsing(false), 800);
        return () => clearTimeout(timer);
      }
    }
    prevCountRef.current = commitCount;
  }, [commitCount, rowIsAgent, live]);

  const rename = () => {
    dialogs.prompt?.({
      title: 'Rename session',
      label: 'Session name',
      initialValue: name,
      confirmLabel: 'Rename',
      container: terminalPanelElement(),
      onConfirm: (value) => useTerminalStore.getState().renameSession(session.id, value),
    });
  };

  const showMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    dialogs.openMenu?.(event, [
      { label: 'Rename session…', icon: LuPencil, onSelect: rename },
      // The prompt dialog itself cannot submit an empty value, so clearing a
      // custom name back to the live guess is a separate, explicit action
      // rather than "rename to nothing".
      {
        label: 'Reset to detected name',
        icon: LuRotateCcw,
        disabled: session.name === undefined,
        disabledReason: 'This session has no custom name.',
        onSelect: () => useTerminalStore.getState().renameSession(session.id, undefined),
      },
      { type: 'separator' },
      {
        label: 'Sleep session',
        icon: LuMoon,
        disabled: phase !== 'live',
        disabledReason: 'Only a live session can be slept.',
        onSelect: () => useTerminalStore.getState().sleepSession(session.id),
      },
      ...(legacy && live
        ? [
            {
              label: 'End session…',
              icon: LuPower,
              onSelect: () => endSessionsWithConfirm(dialogs, [session]),
            },
          ]
        : []),
      { type: 'separator' },
      {
        label: side === 'left' ? 'Move to right' : 'Move to left',
        icon: side === 'left' ? LuPanelRight : LuPanelLeft,
        onSelect: () => host.actions.setSidebarSide(side === 'left' ? 'right' : 'left'),
      },
    ]);
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      // A drag gesture needs a row to grab by; the close button and the label
      // are both inside it and neither is the drag handle.
      data-session-row
      data-phase={phase}
      className={`group flex w-full cursor-pointer select-none items-center gap-1.5 py-1.5 pl-6 pr-2 text-xs ${
        active ? 'bg-accent/60' : 'hover:bg-accent/30'
      } ${isDragging ? 'opacity-80' : ''} ${phase !== 'live' ? 'opacity-60' : ''} ${
        pulsing ? 'session-row-pulse' : ''
      }`}
      onContextMenu={showMenu}
      onClick={() => {
        useTerminalStore.getState().setActive(session.id);
        const currentCwd = useTerminalStore.getState().liveCwd[session.id] ?? session.cwd;
        host.onSelectRepo?.({ repoId: session.repoId, cwd: currentCwd });
      }}
      onDoubleClick={rename}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1 text-left">
        <host.AgentAvatar
          agent={runningAgent}
          live={live}
          activityStatus={rowActivity.status}
          ollamaBacked={session.backend === 'ollama'}
        />
        {loopMark}
        {appTag ? (
          <img
            src={appLogoUrl(appTag)}
            alt={appTag}
            title={appTag}
            data-testid="terminal-session-app"
            className="h-3 w-3 shrink-0 rounded-sm"
          />
        ) : null}
        {session.confined ? <ConfinedBadge /> : null}
        {
          // Provenance, not state (Phase 51 Theme G) — a legacy session can be
          // live (see `sessionPhase`'s own note), so this checks `legacy`
          // first and independently of `phase`. Falls back to the ordinary
          // asleep mark only when the row is neither.
          legacy ? (
            <LuHistory
              data-testid="terminal-session-previous-build"
              className="h-3 w-3 shrink-0 text-amber-400/80"
              aria-label="Running under a previous build"
              title="Running under a previous build — right-click to end it"
            />
          ) : phase === 'asleep' ? (
            <LuMoon className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="Asleep" />
          ) : null
        }
        <span
          /*
            Named for the e2e suite. Phase 19 split this row into a repo name
            AND a session name, both of them `truncate`, so a spec locator
            written as `span.truncate` quietly began matching two spans per row
            and asserting on whichever came first. A hook on the half that
            carries the session's own identity is what stops that recurring.
          */
          data-session-name
          className={`min-w-0 flex-1 truncate ${live ? '' : 'text-muted-foreground'}`}
        >
          {
            // A loop row reads "Provider (model · effort) > folder > gist" until the user renames it.
            isLoopSession(session) && !session.name ? (
              <LoopSessionLabel
                session={session}
                agentLabel={agent?.label}
                description={autoName}
                live={live}
              />
            ) : (
              name
            )
          }
        </span>
      </div>

      {rowIsAgent && live && commitCount > 0 ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            host.actions.showSessionCommits?.(
              session.id,
              sessionCommits.map((c) => c.sha),
            );
          }}
          data-testid="terminal-session-commit-count"
          aria-label={`${commitCount} commit${commitCount === 1 ? '' : 's'}`}
          title={`${commitCount} commit${commitCount === 1 ? '' : 's'} made during this session`}
          className={`shrink-0 rounded px-1 text-[10px] tabular-nums font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground ${
            pulsing ? 'session-row-pulse text-primary' : ''
          }`}
        >
          {commitCount}
        </button>
      ) : null}

      {/*
        Only a live agent gets one — gated on what is *running*
        (`isAgentRow`), not on what the session was opened as, so a plain
        shell running an agent typed by hand gets the glyph too. An exited
        row is a transcript — a blinking caret on it would be an invented
        signal.
      */}
      {rowIsAgent && live ? <ActivityIndicator activity={activity} /> : null}

      <div className="relative flex h-6 w-6 shrink-0 items-center justify-center">
        <span
          aria-hidden
          className="pointer-events-none absolute flex items-center justify-center transition-opacity group-hover:opacity-0"
        >
          <StateDot state={phase === 'asleep' ? 'asleep' : state} />
        </span>
        <IconButton
          icon={LuX}
          label="Close terminal"
          size="sm"
          className="opacity-0 transition-opacity group-hover:opacity-100"
          onClick={(event) => {
            event.stopPropagation();
            closeSessionWithConfirm(dialogs, session);
          }}
        />
      </div>
    </div>
  );
}

/**
 * Whether a live agent looks to be generating, back waiting on you, idle, or
 * simply unknown — a second, distinct glyph beside the connection dot, which
 * only ever says whether the PROCESS is alive.
 *
 * Four drawn shapes rather than four icons, because the state IS the motion:
 * an arc going round is work in progress, an ellipsis rolling is a question
 * left open, a caret ticking is a prompt with nobody at it, and a dim static
 * dot is "live, and the detector has not spoken" — a real fourth state, not a
 * synonym for idle. Drawing that unspoken case as a confident idle caret is
 * what let the detector sit broken from Claude Code 2.1.x onward without
 * anyone noticing; a quiet, visibly-unsure mark is what would have surfaced it
 * on day one. An icon has to be decoded; these are the same marks a terminal
 * already uses for the same things. The 14px slot is fixed so the row's
 * connection dot does not shift sideways each time the glyph under it changes.
 *
 * `data-activity` is the hook Playwright and the reduced-motion CSS rule both
 * need — the sibling of `data-phase` above it.
 */
export function ActivityIndicator({ activity }: { activity: SessionActivity | undefined }) {
  return (
    <span
      data-activity={activity ?? 'unknown'}
      className="flex size-3.5 shrink-0 items-center justify-center"
    >
      {activity === 'thinking' ? (
        <Spinner label="Thinking" />
      ) : activity === 'waiting' ? (
        <WaitingDots />
      ) : activity === 'idle' ? (
        <IdleCaret />
      ) : (
        <UnknownDot />
      )}
    </span>
  );
}

/**
 * "…" as three dots riding a wave, amber like the old question mark was: this
 * is still the one state that wants something from you.
 *
 * The delays are negative so the wave is already halfway through on the first
 * paint — a row that appears mid-answer should not have to wait a full cycle
 * before it looks like it is waiting.
 */
const WAVE_DOTS = [0, 1, 2];

function WaitingDots() {
  return (
    <span role="img" aria-label="Waiting for input" className="flex items-center gap-[1.5px]">
      {WAVE_DOTS.map((index) => (
        <span
          key={index}
          className="size-1 animate-dot-wave rounded-full bg-amber-500"
          style={{ animationDelay: `${(index - 2) * 160}ms` }}
        />
      ))}
    </span>
  );
}

/** A prompt with nobody typing at it: the terminal's own caret, blinking. */
function IdleCaret() {
  return (
    <span
      role="img"
      aria-label="Idle"
      className="h-2.5 w-[2px] animate-caret-blink rounded-[1px] bg-muted-foreground/70"
    />
  );
}

/**
 * "Live, and the detector has not spoken" — a real fourth state, deliberately
 * the quietest mark in the slot: a 4px dot at 35% opacity, smaller than the
 * `StateDot` beside it (`size-1.5`) so the pair never reads as two connection
 * dots. Shown for an agent with no marker set at all, or one main's detector
 * has explicitly said `null` about — never a guess.
 */
function UnknownDot() {
  return (
    <span
      role="img"
      aria-label="Activity unknown"
      className="size-1 rounded-full bg-muted-foreground/35"
    />
  );
}
