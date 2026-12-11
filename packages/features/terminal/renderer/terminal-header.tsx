import { createPortal } from 'react-dom';

import {
  ConfinedBadge,
  useFrameChrome,
  StateDot,
  bridge,
} from '@midnite/studio-frame';

import type { AgentDefinition, AgentProfile, AgentStatus, RepoDescriptor } from '@midnite/studio-shared';
import {
  LuChevronDown,
  LuChevronUp,
  LuList,
  LuSquareArrowOutUpRight,
  LuTerminal,
  LuTriangleAlert,
  LuX,
} from 'react-icons/lu';
import { TbBoxAlignBottomFilled, TbBoxAlignRightFilled } from 'react-icons/tb';

import { useTerminalHost } from './host';
import { splitHeaderPath } from './header-path';
import { NewSessionPicker } from './new-session-picker';
import { resolveRepoForPath } from './resolve-repo-for-path';
import { useTerminalStore, type ConnectionState } from './terminal-store';

export type TerminalHeaderProps = {
  /** The active session's cwd, falling back to the selected worktree. */
  path: string | null;
  /** Workspace name shown in place of the path when the session cwd equals the workspace folder. */
  workspaceName?: string;
  /** The active session's connection state; `idle` when nothing is open. */
  state: ConnectionState;
  /**
   * What is running in the active session right now, from main's process probe
   * — falling back to what the session was opened for, and absent for a plain
   * shell. Drives the leading glyph only; the path beside it is Theme D's.
   */
  agent: AgentDefinition | undefined;
  /** The active session runs under a sandbox profile (Phase 121 Theme E) — draws the lock. */
  confined?: boolean;
  repos: readonly RepoDescriptor[] | undefined;
  /** False while there is at most one session — the list toggle governs nothing. */
  listable: boolean;
  showList: boolean;
  maximized: boolean;
  /** The `+` picker's own roster — see `NewSessionPicker`. */
  agents: AgentDefinition[];
  agentStatus: AgentStatus[];
  hasWorktree: boolean;
  onNewTerminal: () => void;
  onNewAgent: (agent: AgentDefinition) => void;
  /** Saved custom agents and how to start one (Phase 154); both absent outside Studio. */
  profiles?: readonly AgentProfile[];
  onNewProfile?: (profile: AgentProfile) => void;
};

/**
 * The terminal panel's top strip.
 *
 * It used to read `Terminal  /Users/you/Dev/midnite-studio` — a word that names
 * the pane you are already looking at, then a path with nothing to grab onto.
 * It now says the three things the pane cannot say for itself: that it is a
 * terminal (a glyph, in the width the word used to cost), whether the process
 * behind it is alive (the session list's own dot), and *where* it is — with the
 * checkout you navigate by picked out of the path around it.
 */
export function TerminalHeader({
  path,
  workspaceName,
  state,
  agent,
  confined,
  repos,
  listable,
  showList,
  maximized,
  agents,
  agentStatus,
  hasWorktree,
  onNewTerminal,
  onNewAgent,
  profiles,
  onNewProfile,
}: TerminalHeaderProps) {
  const broker = useTerminalStore((s) => s.broker);
  const host = useTerminalHost();
  const { IconButton } = useFrameChrome();
  const { Tooltip } = host;
  const { dock } = host.usePanelPrefs();
  // This exact header renders inside the Terminal popout too (`DetachedRoot`
  // reuses `<TerminalPanel>` verbatim) — the detach button would otherwise
  // advertise "detach me into a window" while already being one.
  const isPopout = (bridge()?.windowRole ?? 'main') !== 'main';
  // Set only once popped out AND the window actually has a frameless title
  // bar to merge into (`DetachedWindowFrame`) — a plain browser tab or a
  // non-mac popout falls back to the row below, unchanged.
  const actionsTarget = host.usePopoutHeaderActions();
  const leadingTarget = host.usePopoutHeaderLeading();

  const buttons = (
    <>
      <IconButton
        icon={LuList}
        label={showList ? 'Hide session list' : 'Show session list'}
        size="sm"
        aria-pressed={showList}
        {...(listable ? {} : { disabled: true, disabledReason: 'Only one session is open' })}
        onClick={host.actions.toggleList}
      />
      <NewSessionPicker
        agents={agents}
        status={agentStatus}
        hasWorktree={hasWorktree}
        onNewTerminal={onNewTerminal}
        onNewAgent={onNewAgent}
        {...(profiles && onNewProfile ? { profiles, onNewProfile } : {})}
        // Studio routes to Settings ▸ Agents, the same as the title bar's own
        // picker (`title-bar-primary-agent.tsx`); an app without that page omits it.
        onConfigure={(candidate) => host.actions.configureAgent?.(candidate.id)}
      />
      <IconButton
        // The glyph shows where the click sends the panel, matching the label.
        // Docked at bottom -> click docks to right (TbBoxAlignRightFilled).
        // Docked at right -> click docks to bottom (TbBoxAlignBottomFilled).
        icon={dock === 'right' ? TbBoxAlignBottomFilled : TbBoxAlignRightFilled}
        label={dock === 'right' ? 'Dock terminal to the bottom' : 'Dock terminal to the right'}
        size="sm"
        onClick={host.actions.toggleDock}
      />
      <IconButton
        icon={maximized ? LuChevronDown : LuChevronUp}
        label={maximized ? 'Restore terminal height' : 'Expand terminal'}
        size="sm"
        aria-pressed={maximized}
        onClick={host.actions.toggleMaximized}
      />
      <IconButton
        icon={LuX}
        label="Hide terminal"
        size="sm"
        onClick={host.actions.close}
      />
    </>
  );

  if (isPopout && actionsTarget) {
    // Merged into the window's own title bar: `DetachedWindowFrame`'s `left`
    // carries the dock mark, state dot, and path; the right action slot
    // carries the button cluster.
    const pathAndDot = (
      <>
        <StateDot state={state} />
        {confined ? <ConfinedBadge /> : null}
        <HeaderPath path={path} repos={repos} workspaceName={workspaceName} />
        {broker.mode === 'inproc' && broker.reason ? (
          <Tooltip label={`Sessions will not survive quit — ${broker.reason}`}>
            <div className="flex items-center text-amber-500" tabIndex={0} role="status">
              <LuTriangleAlert className="h-3.5 w-3.5" />
            </div>
          </Tooltip>
        ) : null}
      </>
    );

    return (
      <>
        {leadingTarget ? createPortal(pathAndDot, leadingTarget) : null}
        {createPortal(
          <>
            {!leadingTarget && pathAndDot}
            <div className="flex shrink-0 items-center gap-0.5">{buttons}</div>
          </>,
          actionsTarget,
        )}
      </>
    );
  }

  return (
    /*
      Named for the e2e suite: the one thing that must be true of this strip is
      that nothing else in the window is ever drawn on top of it, and that is
      asserted by hit-testing across its width.
    */
    <div
      data-terminal-header
      className="group flex shrink-0 items-center gap-2 border-b border-border px-3 py-1 text-xs text-muted-foreground"
    >
      <div className="relative flex h-6 w-6 shrink-0 items-center justify-center">
        <span
          aria-hidden
          className="pointer-events-none absolute flex items-center justify-center transition-opacity group-hover:opacity-0"
        >
          <HeaderMark agent={agent} />
        </span>
        {!isPopout && (
          <IconButton
            icon={LuSquareArrowOutUpRight}
            label="Detach Terminal into its own window"
            size="sm"
            className="opacity-0 transition-opacity group-hover:opacity-100"
            onClick={() => bridge()?.window.detach({ role: 'terminal' })}
          />
        )}
      </div>
      <StateDot state={state} />
      {confined ? <ConfinedBadge /> : null}
      <HeaderPath path={path} repos={repos} workspaceName={workspaceName} />

      {broker.mode === 'inproc' && broker.reason ? (
        <Tooltip label={`Sessions will not survive quit — ${broker.reason}`}>
          <div className="flex items-center text-amber-500" tabIndex={0} role="status">
            <LuTriangleAlert className="h-3.5 w-3.5" />
          </div>
        </Tooltip>
      ) : null}

      {/* `ml-auto` and shrink-0: the path is the only thing that gives ground. */}
      <div className="ml-auto flex shrink-0 items-center gap-0.5">{buttons}</div>
    </div>
  );
}

/**
 * The glyph at the head of the strip: the agent running here, or a terminal.
 *
 * It follows the *live* answer, so quitting Claude Code inside an agent session
 * gives the header a terminal glyph back and typing `codex` into a plain shell
 * gives it Codex's mark. Together with the path beside it, the left of this row
 * names the current repository and the current agent rather than whichever menu
 * item happened to open the session.
 */
function HeaderMark({ agent }: { agent: AgentDefinition | undefined }) {
  const { resolveAgentIcon } = useTerminalHost();
  if (!agent) return <LuTerminal aria-hidden className="size-3.5 shrink-0" />;

  const Icon = resolveAgentIcon(agent);
  return (
    <Icon
      aria-hidden
      className="size-3.5 shrink-0"
      // Inline for the same reason `SessionIcon` does it: a user-added agent's
      // accent is roster data, and Tailwind has never seen that colour.
      style={{ color: agent.accent }}
    />
  );
}

/**
 * The path, in two spans: the ancestors, then the part you must not lose.
 *
 * That split is also how the row truncates from the LEFT. The header shares a
 * line with four buttons, so something has to give — and the default
 * right-truncation throws away the tail, which is the only informative end of a
 * path. Making the ancestor span absorb essentially all the shrinkage
 * (`[flex-shrink:9999]`) while the tail keeps a shrink factor of 1 puts the
 * ellipsis at the front with no bidi tricks and no measurement:
 * `…/.worktrees/theme-f/packages/app` rather than `/Users/you/Dev/midni…`.
 *
 * The tail is not `shrink-0`, and the container clips. A tail long enough to
 * fill the row on its own — a deep path under a long branch name — would
 * otherwise run under the button cluster and out past the panel's right edge,
 * since nothing above it in this row establishes a clipping box.
 */
function HeaderPath({
  path,
  repos,
  workspaceName,
}: {
  path: string | null;
  repos: readonly RepoDescriptor[] | undefined;
  workspaceName?: string | undefined;
}) {
  if (!path) {
    return <span className="truncate italic">no worktree selected</span>;
  }

  if (workspaceName) {
    return (
      <span className="truncate font-medium text-foreground" title={path}>
        {workspaceName}
      </span>
    );
  }

  const { head, tail, emphasised } = splitHeaderPath(
    path,
    bridge()?.homeDir,
    resolveRepoForPath(path, repos),
  );

  return (
    <span className="flex min-w-0 items-baseline overflow-hidden" title={path}>
      {/*
        Dimmed only when there is a tail to be dimmer THAN. Outside every known
        repository the path has no emphasised segment, and a uniformly
        half-transparent row would read as disabled rather than as plain.
      */}
      <span
        className={`min-w-0 truncate [flex-shrink:9999] ${emphasised ? 'text-muted-foreground/60' : ''}`}
      >
        {head}
      </span>
      <span className={`min-w-0 truncate ${emphasised ? 'font-medium text-foreground' : ''}`}>
        {tail}
      </span>
    </span>
  );
}
