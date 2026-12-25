import type {
  AgentDefinition,
  SessionActivity,
  SuiteAppId,
  TerminalSession,
  TerminalSessionKind,
  TerminalSurface,
} from '@midnite/studio-shared';
import { sessionAppId } from '@midnite/studio-shared';
import { create } from 'zustand';

import {
  findAnyCardSession,
  findCardSession,
  resolveSessionAgentId,
  sessionPhase,
  type ConnectionState,
  type SessionPhase,
  bridge,
} from '@midnite/studio-frame';


// The pure session predicates moved to the frame (Phase 113 Theme O) — the Tasks feature reads
// them too. Re-exported so every existing import keeps working.
export { findAnyCardSession, findCardSession, resolveSessionAgentId, sessionPhase, type ConnectionState, type SessionPhase };

/**
 * Every terminal the user has open, and which one is showing.
 *
 * Deliberately *not* persisted to localStorage, unlike `ui-store`: the main
 * process owns durability here (`terminals.json` plus the scrollback logs), and
 * a second copy in the renderer would be a second source of truth that drifts
 * the moment a write fails on one side.
 *
 * The runtime half — pty ids, connection states, replay buffers — is keyed
 * alongside the rows rather than stored on them, because none of it survives a
 * quit and putting it on the row would invite persisting it by accident.
 */
/**
 * What a live agent session appears to be doing, guessed from its own output.
 *
 * Re-exported rather than declared here: the guess is made in MAIN now (Theme
 * G), at the single `pty:data` send site, so the status bar's agent count
 * stays right while the terminal panel is collapsed and every `TerminalView`
 * is unmounted. `SessionActivity` crosses the wire, so it lives in
 * `@midnite/studio-shared` beside `TerminalSessionSchema` — this re-export means
 * no renderer import has to change.
 *
 * `undefined` means "live, and the detector has not spoken" — a fourth thing
 * to draw, distinct from `'idle'`. `'idle'` is the at-prompt default (a frame
 * that ended with no spinner and no open question), `'waiting'` means a
 * question is actually on screen — an option sheet, a permission prompt.
 */
export type { SessionActivity };

export type NewSessionRequest = {
  kind: TerminalSessionKind;
  agentId?: string;
  title: string;
  /** An initial session name — e.g. the lifecycle action that opened it. */
  name?: string;
  cwd: string;
  repoId: string;
  /**
   * Which surface renders the session (Phase 35, Phase 41). `'fab'`/`'kanban'`
   * keep it out of the main panel and the session list — and out of
   * `activeId`: a loop or a card launching an agent must not steal the main
   * terminal's active session.
   */
  surface?: TerminalSurface;
  /** `{ projectId, itemId }` — set only for `surface: 'kanban'` (Phase 41 Theme D). */
  taskRef?: { projectId: string; itemId: string };
  /** The loop that dispatched this session — lists it under the session list's "Loops" group. */
  loopId?: string;
  /** The loop's model and effort ids at launch — the row's label reads them. */
  loopModel?: string;
  loopEffort?: string;
  /** Stamped at launch (Phase 95 Theme H) — see `TerminalSessionSchema`'s own docs. */
  projectRef?: { projectId: string; forge: string };
  workflowRunRef?: { workflowId: string; runId: string; nodeId: string };
  forgeAccountKey?: string;
  /** Session identity for an Ollama-backed launch (Phase 96 Theme H) — see `TerminalSessionSchema`'s own doc. */
  backend?: 'native' | 'ollama';
  ollamaModel?: string;
  /** The custom agent this session runs (Phase 154): its chrome, and what wake and Resume re-prepare. */
  profileId?: string;
};

type TerminalState = {
  sessions: TerminalSession[];
  activeId: string | null;
  /** False until `hydrate()` has heard back from main, so the UI can wait. */
  hydrated: boolean;
  /** How many sessions the last `hydrate()` bound to a live pty. */
  reattachedCount: number;
  /** `Date.now()` at the `hydrate()` that produced `reattachedCount`. */
  reattachedAt: number;
  /**
   * Which sessions those were (Phase 51 Theme G) — so the reattached note can
   * actually reveal one, rather than only stating a count with nowhere to
   * click. Same lifetime as `reattachedCount`: replaced wholesale by the
   * `hydrate()` that produced it, never accumulated across launches.
   */
  reattachedSessionIds: string[];
  /** Whether the reattached note badge was dismissed by the user. */
  reattachedDismissed: boolean;
  /** Backend broker status (broker vs fail-soft inproc). */
  /**
   * Backend broker status: serving, fail-soft in-process, or (Phase 123 Theme E)
   * `unreachable` — the restore itself failed, so nothing is known about the mode.
   */
  broker: { mode: 'broker' | 'inproc' | 'unreachable'; reason?: string };
  /**
   * The app this window is (Phase 123 Theme E), set by `TerminalHostProvider`.
   * `openSession` stamps it on every new record — except Studio's, which stays
   * absent so every Studio record reads exactly as it did before the field.
   */
  appId: SuiteAppId;
  setAppId: (appId: SuiteAppId) => void;
  /** Whether the legacy sessions banner has been dismissed for this launch. */
  legacyBannerDismissed: boolean;
  /**
   * The one live session whose xterm the Sessions page's detail pane is
   * hosting right now, or `null` (ad hoc follow-up to Phase 86 Theme D).
   *
   * Runtime only, never persisted, and process-local — a claim is a fact
   * about which React tree in THIS window has an xterm mounted, and a
   * detached window has its own tree and its own copy of this store.
   *
   * Two live xterms on one pty race each other over `pty.resize` (the read
   * side already fans out, see `live-session-terminal.tsx`), so exactly one
   * host may mount a session at a time. This is the lock: while it names a
   * session, the terminal panel (`terminal-panel.tsx`) and the Loops tab
   * (`loop-tab.tsx`) render `YieldedToSessionsPage` in that session's slot
   * instead of a `LazyTerminalView`, and their own "Focus it here" button
   * releases it — the mirror of the Sessions pane's button that claims it.
   */
  sessionsPaneSessionId: string | null;
  /** Legacy session markers keyed by sessionId. */
  legacy: Record<string, boolean>;

  /** Live pty per session; absent means the session has no process. */
  ptyIds: Record<string, string>;
  states: Record<string, ConnectionState>;
  /** Exit code received on process exit, per session. Cleared by bindPty. */
  exitCodes: Record<string, number>;
  /**
   * Bytes to replay into a session's xterm on first mount.
   *
   * Consumed once and dropped — a second replay would double the history, and
   * these are the largest things the store ever holds.
   */
  replay: Record<string, Uint8Array>;
  errors: Record<string, string>;
  /**
   * Text to type into a session's shell once its pty is up — WITHOUT a
   * trailing newline, so it sits at the prompt awaiting the user's Enter.
   * How the Agent settings page pastes an uninstall command (Phase 16):
   * pressing Enter is the confirmation, so the app never runs it itself.
   */
  pendingInput: Record<string, string>;
  /**
   * A custom agent's prepared launch id per session (Phase 154 Theme F), handed to `pty.create` as
   * `profileLaunchId` so main binds the agent's private MCP socket to this session. Never persisted —
   * a launch id is single-use — and cleared once the pty binds.
   */
  launchIds: Record<string, string>;
  /**
   * A guessed session name, per session — from the shell's own OSC title for
   * an agent, or the last command typed into a plain shell.
   *
   * Runtime only, never persisted: it is a live guess about a running process,
   * not something the user chose. `session.name` (persisted) always wins where
   * both exist — see `sessionLabel`.
   */
  autoNames: Record<string, string>;
  /** What a live agent session looks to be doing right now; absent otherwise. */
  activity: Record<string, SessionActivity>;
  /**
   * `Date.now()` at the last `setActivity` call that set a value (not the
   * ones that clear it) — read only by the Settings ▸ Terminal ▸ Agent
   * activity readout for its "last seen Ns ago" column, so a stuck detector
   * is diagnosable without a console.
   */
  activityAt: Record<string, number>;
  /**
   * Where a session's shell actually is, from the OSC 7 sequence it emits on
   * `cd` — as opposed to `session.cwd`, which is where it was opened.
   *
   * Runtime only, and deliberately never persisted: a path the shell wandered
   * into is not a path the user chose to open a session at, and writing it to
   * `terminals.json` would silently re-home the session on the next launch.
   * Absent for any shell that does not emit the sequence, which is macOS `zsh`
   * out of the box — everything reading this has to fall back to `session.cwd`.
   */
  liveCwd: Record<string, string>;
  /**
   * Which agent is *actually running* in a session, from main's process probe.
   *
   * A deliberate tri-state, and the distinction is the whole point:
   *
   * - **key absent** — never probed. Fall back to the session's stored
   *   `agentId`, which is what it was opened for.
   * - **`null`** — probed, and nothing recognised is running. An agent that has
   *   quit, so the row gets the plain terminal glyph back.
   * - **a string** — that agent, running now. `$ codex` typed into a plain shell
   *   lands here.
   *
   * Collapsing absent and `null` into one value would make every agent session
   * flash a terminal glyph before its first probe arrived — see
   * `resolveSessionAgentId`, which is where the three cases are actually read.
   *
   * Runtime only, never persisted: the stored `agentId` stays the record of what
   * the user asked for.
   */
  liveAgentId: Record<string, string | null>;
  /**
   * The shell's foreground process, named from the process tree (Theme E),
   * not reconstructed from keystrokes.
   *
   * `null` means "probed, and the shell is back at a bare prompt" — read by
   * the row's `X` confirm to decide whether a foreground command is running.
   * Naming (`autoNames`, via `setAutoName`) is a separate, HELD concern: a
   * `null` here never clears a session's auto-name, it only means nothing new
   * to name it after. Absent means never probed.
   */
  foregroundCommand: Record<string, string | null>;
  /** True while main last said the session's pty sits at its shell's prompt. Absent means not known to. */
  atPrompt: Record<string, boolean>;
  /**
   * Bumped to move keyboard focus into the active session's xterm without
   * changing which session is active.
   *
   * `setActive` alone does not do this: `TerminalView`'s focus effect only
   * fires when `active`/`ready` themselves change, so re-selecting the
   * already-active row (the session list's own "focus the panel" arrow key)
   * would otherwise be a no-op. A counter is the plainest thing to add to that
   * effect's dependency list that means "focus again" regardless of value.
   */
  focusSignal: number;
  /**
   * True for one render after the session list's own arrow-key navigation
   * changes `activeId`, so `TerminalView`'s focus-follows-selection effect
   * knows to skip stealing focus back out of the list.
   *
   * That effect (`if (active && ready) termRef.current?.focus()`) exists so a
   * *click* on a different row leaves you able to type immediately — but the
   * list's own up/down navigation wants the opposite: stay in the list until
   * an explicit sideways arrow hands focus to the pane. Consumed by the effect
   * the moment it sees it true, so it never leaks into the next real click.
   */
  suppressAutoFocus: boolean;

  hydrate: () => Promise<void>;
  /** Re-sync the session list and live PTYs from main without the one-shot `hydrated` guard. */
  refresh: () => Promise<void>;
  openSession: (request: NewSessionRequest) => TerminalSession;
  /**
   * Adopt a session **main already created and persisted** (Phase 95 Theme
   * J's `workflowNodeSessionStarted` push) — `openSession`'s mirror image.
   * `openSession` is the renderer minting a session and asking main to spawn
   * its pty; this is main having already done both and handing the result
   * over, so there is no `pty.create`/`terminal.save` round trip to make
   * here (main made them of itself). Idempotent against a duplicate delivery
   * (a StrictMode double-effect, a redundant event) — a session id already
   * in the store is left untouched rather than duplicated. Deliberately
   * never touches `activeId`: unlike a user pressing Play, a workflow node
   * starting in the background must not steal focus from whatever the
   * terminal panel is already showing.
   */
  adoptSession: (session: TerminalSession, ptyId: string) => void;
  /** Adopt a read-only output tab main opened (`output-sessions.ts`). It has no pty and is never saved. */
  adoptOutput: (session: TerminalSession, ended: { ok: boolean } | null) => void;
  /** The run behind an output tab ended; its text stays. */
  endOutput: (sessionId: string, ok: boolean) => void;
  queueInput: (sessionId: string, input: string) => void;
  /** Consumed on pty creation — one paste per queue, never on a revive. */
  clearPendingInput: (sessionId: string) => void;
  setLaunchId: (sessionId: string, launchId: string) => void;
  clearLaunchId: (sessionId: string) => void;
  /**
   * Send bytes straight to a session's bound pty (Phase 86 Theme D).
   *
   * `useTerminalIpc`'s own `sendInput` only exists once a `TerminalView` for
   * that session is mounted — fine for the terminal panel, which is the only
   * caller today, but not for the Sessions manager, which wants to type into
   * a session it did not itself put an xterm inside. Looked up through the
   * store's own `ptyIds` map rather than threading a ref through: a session
   * with no bound pty (asleep, or between `pty:exit` and a revive) is a
   * silent no-op, not a throw.
   */
  sendInput: (sessionId: string, data: string) => void;
  /**
   * Close a session for good. Main archives it — row, transcript and all — so
   * the Sessions view can show it afterwards.
   *
   * `intent` is the half main cannot infer: `'superseded'` marks a loop session
   * the FAB collected because a newer run replaced it, so history can tell that
   * apart from a session the user chose to close.
   */
  closeSession: (sessionId: string, intent?: 'closed' | 'superseded') => void;
  /**
   * Put a live session to sleep: kills its pty process, marks the session asleep,
   * sets connection state to 'exited', and persists asleep: true in terminals.json.
   */
  sleepSession: (sessionId: string) => void;
  /**
   * Clears the asleep flag on revive / wakeup.
   */
  awakeSession: (sessionId: string) => void;
  /**
   * Drop a `kanban` session back to the main surface (Phase 41 Theme H) —
   * its card is gone from the board that owned it, so it re-homes to the
   * main terminal panel rather than staying orphaned and invisible. Clears
   * `taskRef` too: a re-homed session is a plain session, not a dangling
   * pointer at a card that no longer resolves it.
   */
  rehomeSession: (sessionId: string) => void;
  /**
   * Drop a card's session back to the main surface on purpose (Phase 50
   * Theme A) — the user-initiated sibling of `rehomeSession` above, which
   * only ever fires automatically on board load to reconcile an orphaned
   * session. Same transition (`rehomeSession` is what this calls), different
   * trigger: a still-bound card whose agent has finished, dismissed by hand.
   * A no-op if the card never had a session, or its session already ended
   * and was rehomed by other means.
   */
  dismissCardSession: (taskRef: { projectId: string; itemId: string }) => void;
  setActive: (sessionId: string) => void;
  /** Same as `setActive`, but keeps keyboard focus in the session list. */
  setActiveFromListNav: (sessionId: string) => void;
  /** Consumes `suppressAutoFocus` once `TerminalView`'s effect has seen it. */
  clearSuppressAutoFocus: () => void;
  /** Moves keyboard focus into the active session's terminal. See `focusSignal`. */
  focusActiveSession: () => void;
  reorder: (sessionIds: string[]) => void;
  /** The user's own name for a session — persisted. `undefined` clears it. */
  renameSession: (sessionId: string, name: string | undefined) => void;
  setAutoName: (sessionId: string, name: string) => void;
  setActivity: (sessionId: string, activity: SessionActivity | undefined) => void;
  /**
   * From the OSC 7 handler in `terminal-view.tsx`. Never persisted.
   *
   * `undefined` clears it, which is what a pty exit does: the next shell is
   * spawned at `session.cwd`, not wherever the last one wandered to.
   */
  setLiveCwd: (sessionId: string, cwd: string | undefined) => void;
  /**
   * From `pty:agent-changed`. `undefined` clears it back to *never probed*,
   * which is what a pty exit does — the answer belonged to a dead process.
   */
  setLiveAgentId: (sessionId: string, agentId: string | null | undefined) => void;
  /**
   * From `pty:command-changed`. A non-null command also updates the
   * session's auto-name for a shell; `null` updates only this map, so the
   * displayed name is held rather than cleared when the shell returns to a
   * bare prompt.
   */
  setForegroundCommand: (sessionId: string, command: string | null, atPrompt?: boolean) => void;
  clearAtPrompt: (sessionId: string) => void;
  setExitCode: (sessionId: string, exitCode: number) => void;

  dismissReattachedNote: () => void;
  dismissLegacyBanner: () => void;
  /** The Sessions pane takes over a live session's xterm; other hosts yield. */
  claimSessionsPane: (sessionId: string) => void;
  /**
   * Hand the xterm back to its owning panel. Scoped to `sessionId` so a
   * stale unmount (the pane switching from A to B runs A's cleanup after
   * B's claim) can never clear a newer claim it did not make.
   */
  releaseSessionsPane: (sessionId: string) => void;
  bindPty: (sessionId: string, ptyId: string) => void;
  /** The pty came up under a sandbox profile (Phase 121 Theme E): stamp the session so the lock shows and persists. */
  markConfined: (sessionId: string) => void;
  unbindPty: (sessionId: string) => void;
  setState: (sessionId: string, state: ConnectionState, error?: string) => void;
  /**
   * The restored transcript for a session, or null.
   *
   * A read, not a take: each mount builds a fresh xterm, so replaying into it
   * is correct every time. It is cleared by `bindPty` instead — once a live
   * shell owns the screen, the saved transcript is history the pty is already
   * writing over.
   */
  peekReplay: (sessionId: string) => Uint8Array | null;
};

export const useTerminalStore = create<TerminalState>()((set, get) => ({
  sessions: [],
  activeId: null,
  hydrated: false,
  reattachedCount: 0,
  reattachedAt: 0,
  reattachedSessionIds: [],
  reattachedDismissed: false,
  broker: { mode: 'broker' },
  appId: 'studio',
  setAppId: (appId) => {
    if (get().appId !== appId) set({ appId });
  },
  legacyBannerDismissed: false,
  sessionsPaneSessionId: null,
  legacy: {},
  ptyIds: {},
  states: {},
  exitCodes: {},
  replay: {},
  errors: {},
  pendingInput: {},
  launchIds: {},
  autoNames: {},
  activity: {},
  activityAt: {},
  liveCwd: {},
  liveAgentId: {},
  foregroundCommand: {},
  atPrompt: {},
  focusSignal: 0,
  suppressAutoFocus: false,

  dismissReattachedNote: () => set({ reattachedDismissed: true }),
  dismissLegacyBanner: () => set({ legacyBannerDismissed: true }),
  claimSessionsPane: (sessionId) => set({ sessionsPaneSessionId: sessionId }),
  releaseSessionsPane: (sessionId) =>
    set((state) => (state.sessionsPaneSessionId === sessionId ? { sessionsPaneSessionId: null } : state)),

  /**
   * Load the saved sessions. Spawns nothing.
   *
   * Restored rows arrive `exited`: they are a transcript of what the terminal
   * printed before the last quit, and the shell behind them is long gone. That
   * is the point — reopening the app with a dozen saved terminals costs nothing
   * until the user asks one of them to run again.
   */
  hydrate: async () => {
    if (get().hydrated) return;
    await get().refresh();
  },

  refresh: async () => {
    const api = bridge();
    if (!api) {
      set({ hydrated: true });
      return;
    }

    let res: Awaited<ReturnType<typeof api.terminal.list>>;
    try {
      res = await api.terminal.list();
    } catch (error) {
      /*
        Phase 123 Theme E: a failed attach must read as a failed attach, not
        as a dock with nothing in it. The panel renders `broker.reason`
        (`brokerStatusText`) wherever it would otherwise say "no terminals".
        Logged once per failed restore.
      */
      const reason = error instanceof Error ? error.message : String(error);
      // eslint-disable-next-line no-console -- the one log line the phase asks for (E.6)
      console.warn(`[terminal] could not reach the terminal broker: ${reason}`);
      // `hydrated` stays false: no first-terminal auto-open over sessions that
      // were never read, and the next mount retries the restore.
      set({ broker: { mode: 'unreachable', reason } });
      return;
    }
    const sessions = res.sessions;
    const broker = res.broker ?? { mode: 'broker' };

    /*
      Merged, never replaced.

      A session can be opened while the restore is still in flight — the sync
      dialog's "resolve with Claude" does exactly that, from a cold terminal —
      and it is LIVE by the time this resolves, usually with a pty already
      attached. Overwriting `sessions` with the saved list dropped it from the
      store while its process kept running: an orphaned shell nothing holds an
      id for, and a panel that then auto-opened a second one because it saw an
      empty list.
    */
    set((state) => {
      const restored = sessions.map((entry) => ({
        ...entry.session,
        ...(entry.legacy ? { legacy: true } : {}),
        /*
          A FAB loop or Kanban card with no surviving pty comes back ASLEEP,
          not ended (Phase 35 Theme C, Phase 41 Theme D). Both surfaces draw
          a Start button, so the difference is invisible there — but
          `TerminalView` renders its `EndedStrip`, with "start shell" and
          "resume" buttons, over an `ended` session. Inside a loop pane or a
          card that is the wrong offer twice over: the surface's own Start is
          how you begin a run, and a restart is a fresh run rather than a
          resumed shell. Asleep says the true thing — the transcript is here,
          the process is not.
        */
        ...(!onMainSurface(entry.session) && !entry.live ? { asleep: true } : {}),
      }));
      const live = state.sessions.filter((open) => !restored.some((s) => s.id === open.id));
      const liveEntries = sessions.flatMap((e) =>
        e.live
          ? [
              {
                sessionId: e.session.id,
                ptyId: e.live.ptyId,
                activity: e.live.activity ?? null,
                agentId: e.live.agentId,
              },
            ]
          : [],
      );
      const legacyMap = Object.fromEntries(
        sessions.filter((e) => e.legacy).map((e) => [e.session.id, true]),
      );

      return {
        hydrated: true,
        broker,
        legacy: { ...state.legacy, ...legacyMap },
        sessions: [...restored, ...live],
        // A session opened by hand outranks the restored list for focus: the
        // user asked for it seconds ago, and the saved ones have no process.
        // FAB sessions are skipped: the main panel cannot show one, and an
        // activeId pointing into the FAB reads as an empty panel. A Kanban
        // one is fine — the panel renders those (`inMainPanel`).
        activeId:
          live.length > 0 && state.activeId !== null
            ? state.activeId
            : // This window's own app first (Theme E): a session another app owns
              // may be filtered out of this panel, and an active id it hides
              // reads as an empty panel.
              (restored.find((s) => inMainPanel(s) && sessionAppId(s) === get().appId)?.id ??
              restored.find((s) => inMainPanel(s))?.id ??
              live.find((s) => inMainPanel(s))?.id ??
              null),
        states: {
          ...Object.fromEntries(restored.map((s) => [s.id, 'exited' as const])),
          // A live row binds straight to 'open' — it survived whatever
          // happened to the renderer, and there is no process to revive.
          ...Object.fromEntries(liveEntries.map((e) => [e.sessionId, 'open' as const])),
          ...state.states,
        },
        ptyIds: {
          ...Object.fromEntries(liveEntries.map((e) => [e.sessionId, e.ptyId])),
          ...state.ptyIds,
        },
        /*
          Seeded from main's snapshot, because `pty:activity` announces
          CHANGES only: a renderer reloaded mid-turn would otherwise draw the
          "unknown" mark until the agent's next rung change — minutes, for a
          long turn. Anything this launch has already heard live wins over the
          snapshot, same as `states` and `ptyIds` above.
        */
        activity: {
          ...Object.fromEntries(
            liveEntries.flatMap((e) => (e.activity ? [[e.sessionId, e.activity]] : [])),
          ),
          ...state.activity,
        },
        activityAt: {
          ...Object.fromEntries(
            liveEntries.flatMap((e) => (e.activity ? [[e.sessionId, Date.now()]] : [])),
          ),
          ...state.activityAt,
        },
        liveAgentId: {
          ...Object.fromEntries(
            liveEntries.flatMap((e) => (e.agentId !== undefined ? [[e.sessionId, e.agentId]] : [])),
          ),
          ...state.liveAgentId,
        },
        replay: Object.fromEntries(
          sessions
            // A live row gets no replay entry: `terminal-view.tsx`'s mount
            // fetches the ring buffer itself (`pty:snapshot`, Theme A) rather
            // than replaying the disk-restored transcript this array holds —
            // that transcript predates whatever the still-running pty has
            // printed since.
            .filter((e) => e.live === null && e.scrollback.length > 0)
            .map((e) => [e.session.id, e.scrollback]),
        ),
        reattachedCount: liveEntries.length,
        reattachedAt: liveEntries.length > 0 ? Date.now() : state.reattachedAt,
        reattachedSessionIds:
          liveEntries.length > 0
            ? liveEntries.map((e) => e.sessionId)
            : state.reattachedSessionIds,
      };
    });
  },

  openSession: (request) => {
    const session: TerminalSession = {
      id: crypto.randomUUID(),
      kind: request.kind,
      ...(request.agentId === undefined ? {} : { agentId: request.agentId }),
      title: request.title,
      ...(request.name === undefined ? {} : { name: request.name }),
      cwd: request.cwd,
      repoId: request.repoId,
      createdAt: Date.now(),
      ...(request.surface === undefined ? {} : { surface: request.surface }),
      ...(request.taskRef === undefined ? {} : { taskRef: request.taskRef }),
      ...(request.loopId === undefined ? {} : { loopId: request.loopId }),
      ...(request.loopModel === undefined ? {} : { loopModel: request.loopModel }),
      ...(request.loopEffort === undefined ? {} : { loopEffort: request.loopEffort }),
      ...(request.projectRef === undefined ? {} : { projectRef: request.projectRef }),
      ...(request.workflowRunRef === undefined ? {} : { workflowRunRef: request.workflowRunRef }),
      ...(request.forgeAccountKey === undefined ? {} : { forgeAccountKey: request.forgeAccountKey }),
      ...(request.backend === undefined ? {} : { backend: request.backend }),
      ...(request.ollamaModel === undefined ? {} : { ollamaModel: request.ollamaModel }),
      ...(request.profileId === undefined ? {} : { profileId: request.profileId }),
      ...(get().appId === 'studio' ? {} : { appId: get().appId }),
    };

    set((state) => ({
      sessions: [...state.sessions, session],
      // A non-main session (FAB, Kanban) never takes over the main panel's selection.
      activeId: onMainSurface(session) ? session.id : state.activeId,
      states: { ...state.states, [session.id]: 'idle' },
    }));
    bridge()?.terminal.save({ session });
    return session;
  },

  adoptSession: (session, ptyId) => {
    set((state) => {
      if (state.sessions.some((s) => s.id === session.id)) return state;
      return {
        sessions: [...state.sessions, session],
        states: { ...state.states, [session.id]: 'open' },
        ptyIds: { ...state.ptyIds, [session.id]: ptyId },
      };
    });
  },

  adoptOutput: (session, ended) => {
    if (!isOutputSession(session)) return;
    set((state) =>
      state.sessions.some((s) => s.id === session.id)
        ? state
        : {
            sessions: [...state.sessions, session],
            states: { ...state.states, [session.id]: ended ? 'exited' : 'open' },
            ...(ended ? { exitCodes: { ...state.exitCodes, [session.id]: ended.ok ? 0 : 1 } } : {}),
          },
    );
  },

  endOutput: (sessionId, ok) => {
    if (!get().sessions.some((s) => s.id === sessionId && isOutputSession(s))) return;
    get().setExitCode(sessionId, ok ? 0 : 1);
    get().setState(sessionId, 'exited');
  },

  closeSession: (sessionId, intent = 'closed') => {
    const { ptyIds, sessions, activeId } = get();
    const closing = sessions.find((s) => s.id === sessionId);
    const ptyId = ptyIds[sessionId];
    if (closing && isOutputSession(closing)) {
      // Drops the tab's text. The run it was showing is main's and carries on.
      bridge()?.terminal.output?.close({ sessionId });
    } else {
      if (ptyId) killPty(closing, sessionId, ptyId);
      bridge()?.terminal.forget({ sessionId, reason: intent });
    }

    const remaining = sessions.filter((s) => s.id !== sessionId);
    set({
      sessions: remaining,
      // Fall back to the neighbour rather than to nothing: closing the middle of
      // three terminals should leave you in one, not on an empty panel.
      activeId: activeId === sessionId ? nextActiveId(sessions, sessionId) : activeId,
      ...dropKey(get(), sessionId),
    });
    // FAB rows do not count: the main panel with only a loop session left is
    // an empty panel, and an activeId pointing into one reads as a blank pane.
    if (!remaining.some(inMainPanel)) set({ activeId: null });
  },

  sleepSession: (sessionId) => {
    const { ptyIds, sessions } = get();
    const ptyId = ptyIds[sessionId];
    const session = sessions.find((s) => s.id === sessionId);
    // An output tab has no process to put to sleep.
    if (session && isOutputSession(session)) return;
    if (ptyId) killPty(session, sessionId, ptyId);
    if (!session) return;
    const nextSession: TerminalSession = { ...session, asleep: true };
    get().unbindPty(sessionId);
    get().setState(sessionId, 'exited');
    set((state) => ({
      sessions: state.sessions.map((s) => (s.id === sessionId ? nextSession : s)),
    }));
    bridge()?.terminal.save({ session: nextSession });
  },

  awakeSession: (sessionId) => {
    const session = get().sessions.find((s) => s.id === sessionId);
    if (!session || !session.asleep) return;
    const nextSession: TerminalSession = { ...session, asleep: false };
    set((state) => ({
      sessions: state.sessions.map((s) => (s.id === sessionId ? nextSession : s)),
    }));
    bridge()?.terminal.save({ session: nextSession });
  },

  rehomeSession: (sessionId) => {
    const session = get().sessions.find((s) => s.id === sessionId);
    if (!session) return;
    // Omit rather than set-to-undefined: a stripped key round-trips through
    // the IPC boundary's zod parse the same way `openSession` builds a
    // surface-less session in the first place.
    const { surface: _surface, taskRef: _taskRef, ...rest } = session;
    const nextSession: TerminalSession = rest;
    set((state) => ({
      sessions: state.sessions.map((s) => (s.id === sessionId ? nextSession : s)),
    }));
    bridge()?.terminal.save({ session: nextSession });
  },

  dismissCardSession: (taskRef) => {
    const session = findAnyCardSession(get().sessions, taskRef);
    if (!session) return;
    get().rehomeSession(session.id);
  },

  setActive: (activeId) => set({ activeId }),

  setActiveFromListNav: (activeId) => set({ activeId, suppressAutoFocus: true }),

  clearSuppressAutoFocus: () => set({ suppressAutoFocus: false }),

  focusActiveSession: () => set((state) => ({ focusSignal: state.focusSignal + 1 })),

  queueInput: (sessionId, input) =>
    set((state) => ({ pendingInput: { ...state.pendingInput, [sessionId]: input } })),

  clearPendingInput: (sessionId) =>
    set((state) => {
      if (!(sessionId in state.pendingInput)) return state;
      const pendingInput = { ...state.pendingInput };
      delete pendingInput[sessionId];
      return { pendingInput };
    }),

  setLaunchId: (sessionId, launchId) =>
    set((state) => ({ launchIds: { ...state.launchIds, [sessionId]: launchId } })),

  clearLaunchId: (sessionId) =>
    set((state) => {
      if (!(sessionId in state.launchIds)) return state;
      const launchIds = { ...state.launchIds };
      delete launchIds[sessionId];
      return { launchIds };
    }),

  sendInput: (sessionId, data) => {
    const ptyId = get().ptyIds[sessionId];
    if (ptyId) bridge()?.pty.input({ ptyId, data });
  },

  reorder: (sessionIds) => {
    set((state) => {
      const byId = new Map(state.sessions.map((s) => [s.id, s]));
      const ordered = sessionIds.flatMap((id) => {
        const session = byId.get(id);
        return session ? [session] : [];
      });
      /*
        The caller names only the rows it can SEE, and the session list shows
        main-surface rows only (Phase 35) — so rebuilding the list from the ids
        alone would delete every FAB session from the store the moment someone
        dragged a terminal row. Sessions the caller did not name keep their
        relative order and follow the ones it did, which is the same
        reconciliation `terminal-service.ts` does with the persisted file.
      */
      const named = new Set(sessionIds);
      const untouched = state.sessions.filter((session) => !named.has(session.id));
      return { sessions: [...ordered, ...untouched] };
    });
    bridge()?.terminal.reorder({ sessionIds });
  },

  renameSession: (sessionId, name) => {
    const session = get().sessions.find((s) => s.id === sessionId);
    if (!session) return;
    const trimmed = name?.trim();
    const next: TerminalSession = trimmed
      ? { ...session, name: trimmed }
      : // Falls back through to `undefined` explicitly, so a rename to '' clears
        // the override instead of persisting an empty string that would then
        // out-rank the auto-detected name forever.
        { ...session, name: undefined };
    set((state) => ({
      sessions: state.sessions.map((s) => (s.id === sessionId ? next : s)),
    }));
    if (!isOutputSession(next)) bridge()?.terminal.save({ session: next });
  },

  setAutoName: (sessionId, name) =>
    set((state) => {
      const cleaned = cleanAutoName(name);
      if (cleaned === undefined) return state;
      if (state.autoNames[sessionId] === cleaned) return state;
      return { autoNames: { ...state.autoNames, [sessionId]: cleaned } };
    }),

  setLiveCwd: (sessionId, cwd) =>
    set((state) => {
      if (state.liveCwd[sessionId] === cwd) return state;
      const next = { ...state.liveCwd };
      if (cwd === undefined) delete next[sessionId];
      else next[sessionId] = cwd;
      return { liveCwd: next };
    }),

  setLiveAgentId: (sessionId, agentId) =>
    set((state) => {
      const known = sessionId in state.liveAgentId;
      if (agentId === undefined ? !known : known && state.liveAgentId[sessionId] === agentId) {
        return state;
      }
      const next = { ...state.liveAgentId };
      if (agentId === undefined) delete next[sessionId];
      else next[sessionId] = agentId;
      return { liveAgentId: next };
    }),

  setForegroundCommand: (sessionId, command, atPrompt = false) =>
    set((state) => {
      if (state.foregroundCommand[sessionId] === command && (state.atPrompt[sessionId] ?? false) === atPrompt) return state;
      return {
        foregroundCommand: { ...state.foregroundCommand, [sessionId]: command },
        atPrompt: { ...state.atPrompt, [sessionId]: atPrompt },
      };
    }),

  clearAtPrompt: (sessionId) =>
    set((state) => (state.atPrompt[sessionId] ? { atPrompt: { ...state.atPrompt, [sessionId]: false } } : state)),

  setExitCode: (sessionId, exitCode) =>
    set((state) => ({ exitCodes: { ...state.exitCodes, [sessionId]: exitCode } })),

  setActivity: (sessionId, activity) =>
    set((state) => {
      if (state.activity[sessionId] === activity) return state;
      const next = { ...state.activity };
      const nextAt = { ...state.activityAt };
      if (activity === undefined) {
        delete next[sessionId];
        delete nextAt[sessionId];
      } else {
        next[sessionId] = activity;
        nextAt[sessionId] = Date.now();
      }
      return { activity: next, activityAt: nextAt };
    }),

  bindPty: (sessionId, ptyId) =>
    set((state) => {
      // The saved transcript retires here: a live shell now owns that screen,
      // and a later remount should replay what the pty wrote, not what the last
      // run did before it.
      const replay = { ...state.replay };
      delete replay[sessionId];
      const exitCodes = { ...state.exitCodes };
      delete exitCodes[sessionId];
      return { ptyIds: { ...state.ptyIds, [sessionId]: ptyId }, replay, exitCodes };
    }),

  markConfined: (sessionId) => {
    const current = get().sessions.find((s) => s.id === sessionId);
    if (!current || current.confined === true) return;
    const session = { ...current, confined: true };
    set((state) => ({ sessions: state.sessions.map((s) => (s.id === sessionId ? session : s)) }));
    bridge()?.terminal.save({ session });
  },

  unbindPty: (sessionId) =>
    set((state) => {
      const ptyIds = { ...state.ptyIds };
      delete ptyIds[sessionId];
      return { ptyIds };
    }),

  setState: (sessionId, connection, error) =>
    set((state) => ({
      states: { ...state.states, [sessionId]: connection },
      errors:
        error === undefined
          ? state.errors
          : { ...state.errors, [sessionId]: error },
    })),

  peekReplay: (sessionId) => get().replay[sessionId] ?? null,
}));

/**
 * Whether a session is one the main panel may make active BY ITSELF.
 *
 * The narrow of the two surface predicates, and the one that governs
 * `activeId` on open: a loop or a card launching an agent must not steal the
 * main panel's selection out from under whatever the user was typing in.
 * An **allowlist**, not a `!== 'fab'` denylist — the denylist shape is what
 * let a `'kanban'` session slip through unfiltered when that surface was
 * added, since it was neither `undefined` nor `'main'` but also not the one
 * value being excluded. Absent means `main` — every session from before the
 * field existed.
 *
 * For "does the panel RENDER it", use `inMainPanel` below. The two were one
 * predicate until a card's `>_` button needed somewhere to send you.
 */
/**
 * The panel's sentence for a broker that is not serving sessions, or `null`
 * when it is. The same words the header's warning glyph carries.
 */
export function brokerStatusText(broker: TerminalState['broker']): string | null {
  if (broker.mode === 'broker') return null;
  if (broker.mode === 'unreachable') {
    return `Could not reach the terminal broker${broker.reason ? ` — ${broker.reason}` : ''}`;
  }
  return broker.reason ? `Sessions will not survive quit — ${broker.reason}` : 'Sessions will not survive quit';
}

/**
 * Kill a session's pty — for a loop session, only once its run is finalised.
 *
 * A loop is ended from the terminal list now (sleep or close), the way every
 * session is; the Loops panel's own Stop is gone. So this is where the run
 * ledger hears "the user stopped it": `loopRuns.stop` marks the running record
 * `stopped`, and it is AWAITED before the kill, because main also finalises
 * off the pty's exit and the first one in wins — killing first would record a
 * stop as `exited`. A session with no running record makes `stop` a no-op.
 */
function killPty(session: TerminalSession | undefined, sessionId: string, ptyId: string): void {
  const api = bridge();
  if (!api) return;
  if (!session || !isLoopSession(session)) {
    api.pty.kill({ ptyId });
    return;
  }
  void Promise.resolve(api.loopRuns?.stop({ sessionId }))
    .catch(() => undefined)
    .finally(() => api.pty.kill({ ptyId }));
}

export function onMainSurface(session: Pick<TerminalSession, 'surface'>): boolean {
  return session.surface === undefined || session.surface === 'main';
}

/**
 * Whether the main terminal panel lists and renders a session.
 *
 * `onMainSurface` plus `'kanban'`. A card's agent had no view anywhere
 * before this: `'kanban'` sessions were excluded from the panel on the
 * reading that a card would grow its own inline transcript (Phase 41 Theme
 * E, never built), and until one existed the only way to reach a card's pty
 * was `rehomeSession` — which drops `taskRef`, so the card that launched it
 * loses its glow and its Stop in exchange for a terminal you can see. That
 * is a trade nobody asked for; the panel lists them instead, and the card
 * keeps its binding.
 *
 * A `'fab'` loop session is listed too. It used to be excluded because the
 * Loops panel drew its own xterm for it; that panel is now only the form that
 * dispatches loops, and every loop session — the main-surface ones it starts
 * today (tagged `loopId`) and any `'fab'` row persisted before — lives here,
 * under the session list's "Loops" group.
 */
export function inMainPanel(session: Pick<TerminalSession, 'surface'>): boolean {
  return onMainSurface(session) || session.surface === 'kanban' || session.surface === 'fab' || isOutputSession(session);
}

/** Whether a session is a read-only output tab: text main streams in, no pty, nothing to type at. */
export function isOutputSession(session: Pick<TerminalSession, 'surface'>): boolean {
  return session.surface === 'output';
}

/** Whether a session was dispatched by a loop — grouped under "Loops" in the session list. */
export function isLoopSession(session: Pick<TerminalSession, 'surface' | 'loopId'>): boolean {
  return session.loopId !== undefined || session.surface === 'fab';
}



/**
 * The row to show after closing one: the next along, else the previous.
 *
 * Main-surface rows only. A FAB session cannot be *shown* by the panel, so
 * selecting one leaves the panel blank with nothing highlighted in the list —
 * the same trap `openSession` and `hydrate` were already taught to avoid.
 */
function nextActiveId(sessions: TerminalSession[], closingId: string): string | null {
  const visible = sessions.filter(inMainPanel);
  const index = visible.findIndex((s) => s.id === closingId);
  if (index === -1) return visible[0]?.id ?? null;
  return visible[index + 1]?.id ?? visible[index - 1]?.id ?? null;
}

/** Clear every per-session runtime map for one id. */
function dropKey(
  state: TerminalState,
  sessionId: string,
): Pick<
  TerminalState,
  | 'ptyIds'
  | 'states'
  | 'exitCodes'
  | 'replay'
  | 'errors'
  | 'pendingInput'
  | 'launchIds'
  | 'autoNames'
  | 'activity'
  | 'activityAt'
  | 'liveCwd'
  | 'liveAgentId'
  | 'foregroundCommand'
  | 'atPrompt'
  | 'legacy'
> {
  const ptyIds = { ...state.ptyIds };
  const states = { ...state.states };
  const exitCodes = { ...state.exitCodes };
  const replay = { ...state.replay };
  const errors = { ...state.errors };
  const pendingInput = { ...state.pendingInput };
  const launchIds = { ...state.launchIds };
  const autoNames = { ...state.autoNames };
  const activity = { ...state.activity };
  const activityAt = { ...state.activityAt };
  const liveCwd = { ...state.liveCwd };
  const liveAgentId = { ...state.liveAgentId };
  const foregroundCommand = { ...state.foregroundCommand };
  const atPrompt = { ...state.atPrompt };
  const legacy = { ...state.legacy };
  delete ptyIds[sessionId];
  delete states[sessionId];
  delete exitCodes[sessionId];
  delete replay[sessionId];
  delete errors[sessionId];
  delete pendingInput[sessionId];
  delete launchIds[sessionId];
  delete autoNames[sessionId];
  delete activity[sessionId];
  delete activityAt[sessionId];
  delete liveCwd[sessionId];
  delete liveAgentId[sessionId];
  delete foregroundCommand[sessionId];
  delete atPrompt[sessionId];
  delete legacy[sessionId];
  return {
    ptyIds,
    states,
    exitCodes,
    replay,
    errors,
    pendingInput,
    launchIds,
    autoNames,
    activity,
    activityAt,
    liveCwd,
    liveAgentId,
    foregroundCommand,
    atPrompt,
    legacy,
  };
}


/**
 * Whether a row should be drawn as an agent row — the activity glyph, the
 * agent count — gated on what is **running**, not on what the session was
 * **opened as**. `session.kind` is fixed at creation; the `ps` probe already
 * reports the truth through `liveAgentId`, so typing `claude` into a plain
 * shell gets the same treatment as a session opened for it. One predicate so
 * the row, the view and the status-bar count cannot drift apart again.
 */
export function isAgentRow(
  session: Pick<TerminalSession, 'id' | 'agentId'>,
  liveAgentId: Record<string, string | null>,
): boolean {
  return resolveSessionAgentId(session, liveAgentId) !== undefined;
}

/**
 * Anything an agent's window title is decorating itself WITH rather than
 * naming itself by: Claude Code's spinner asterisk (`✳`), the emoji and
 * dingbats other CLIs reach for, and Nerd Font glyphs from the private use
 * area.
 *
 * The joiners come first, as alternatives rather than class members. A
 * variation selector or a ZWJ inside a character class is what
 * `no-misleading-character-class` exists to catch — they combine with the
 * neighbouring codepoint rather than standing as one — but they still have to
 * be removed: strip the parts of a multi-codepoint emoji and the glue left
 * behind renders as a stray box.
 */
const DECORATIVE_GLYPHS =
  /\u{FE0E}|\u{FE0F}|\u{200D}|\u{20E3}|[\u{1F000}-\u{1FAFF}\u{2190}-\u{2BFF}\u{E000}-\u{F8FF}]/gu;

/**
 * A window title, reduced to the words in it.
 *
 * An agent's OSC title is written for a terminal tab, not for this list: Claude
 * Code prefixes its own with the spinner glyph it animates in the TUI, which
 * arrives here as a coloured emoji square sitting where an icon already is —
 * the row's Claude mark says which agent this is, so the copy of it inside the
 * label was only noise. Nerd Font powerline separators come through the private
 * use area for the same reason and go the same way.
 *
 * Returns `undefined` when nothing legible survives, so a title that was ONLY
 * decoration leaves the previous guess standing rather than blanking the row.
 */
export function cleanAutoName(name: string): string | undefined {
  const stripped = name
    .replace(DECORATIVE_GLYPHS, '')
    // Collapse what the removal left behind — a stripped prefix leaves a
    // leading space, and `✳ ✳ name` left two.
    .replace(/\s+/g, ' ')
    .trim();
  return stripped === '' ? undefined : stripped;
}

/**
 * A session's own name — the part shown after the repo name in the terminal
 * list, and the value a rename dialog seeds itself with.
 *
 * The user's own choice (`session.name`, persisted) always outranks the live
 * guess (`autoName` — an agent's OSC title, or a shell's last command): once
 * someone names a session, a guess from its output should not overwrite that
 * choice. Absent both, an agent falls back to its roster label ("Claude")
 * rather than the repo name repeated a second time.
 */
export const sessionLabel = (
  session: TerminalSession,
  autoName: string | undefined,
  agentLabel?: string,
): string => session.name ?? autoName ?? agentLabel ?? 'Terminal';

/**
 * An agent id's roster label, or `undefined` for a plain shell (no id) or an
 * id the roster no longer names.
 *
 * The one place `agents.find((a) => a.id === agentId)?.label` is written for
 * the `sessionLabel` fallback chain — the palette's live source and the
 * closed-session history both feed it the same roster, and a session whose
 * agent has since been removed from `agents.json` degrades to no label
 * rather than a lookup failure.
 */
export function agentLabelFor(
  agentId: string | undefined,
  agents: readonly AgentDefinition[],
): string | undefined {
  if (agentId === undefined) return undefined;
  return agents.find((a) => a.id === agentId)?.label;
}
