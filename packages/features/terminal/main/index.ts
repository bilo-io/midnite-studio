import { defineFeatureMain } from '@midnite/studio-runtime';
import { CHANNELS, SCROLLBACK_BYTES, schemas } from '@midnite/studio-shared';

import { terminalManifest } from '../manifest';
import {
  createPty,
  fetchScrollbackSnapshot,
  killPty,
  foregroundFor,
  livePtyFor,
  resizePty,
  sessionIdFor,
  subscribeWindowToPty,
  unsubscribeWindowFromPty,
  writePty,
} from './pty-service';
import {
  endPreviousBuildSessions,
  endSessions,
  forgetTerminal,
  listAgents,
  listTerminals,
  recoverDetachedSessions,
  reorderTerminals,
  saveTerminal,
} from './terminal-service';
import { trimScrollback } from './terminal-store';

export { terminalManifest, type TerminalManifest } from '../manifest';
export { agentFingerprintEnv, agentKeyEnv } from './pty-env';
export * from './pty-service';
export type * from './pty-ports';
export {
  createOutputSessions,
  outputSessionsMain,
  type OutputSessions,
  type OutputSessionsDeps,
  type OutputSessionsServices,
  type OutputTab,
} from './output-sessions';
export { createAgentsStore, mergeAgents, type AgentsStore } from './agents-store';
export {
  createSessionHistoryStore,
  evictClosed,
  nullSessionHistoryStore,
  parseHistoryState,
  transcriptPath,
  type SessionHistoryStore,
} from './session-history-store';
export {
  createTerminalStore,
  nullTerminalStore,
  parseStoredSessions,
  safeId,
  scrollbackPath,
  trimScrollback,
  type TerminalStore,
} from './terminal-store';
export {
  agentSessionDetail,
  configureTerminals,
  declaredAgentIdFor,
  endSessions,
  flushScrollback,
  forgetTerminal,
  getOrLocateConversationId,
  getTerminal,
  listAgents,
  listSessionIds,
  listTerminals,
  liveAgentSessions,
  noteSessionExitForTest,
  reorderTerminals,
  resetTerminalsForTest,
  saveTerminal,
  saveTerminalNow,
  setTerminalPorts,
  shutdownTerminals,
  startTerminalFlush,
  watchSessionExits,
  whenArchivesSettle,
  type ConfigureTerminalsOptions,
  type ForgetIntent,
  type TerminalPorts,
  type TerminalPtyPort,
} from './terminal-service';

/**
 * What the terminal's durable half needs from its composer (Phase 123 Theme E.3).
 *
 * The roster probe and the broker status come from the composer because the probe shells out through
 * the app's login-shell environment and the broker status is the pty service's, which stays in
 * `packages/desktop` while it reaches `electron`, the window manager and confinement.
 */
export type TerminalMainServices = {
  /** The pty service's broker status (`getBrokerStatus`). */
  brokerStatus(): unknown;
  /** The agent probe: `started`/`start` and the last `snapshot` to ship beside the roster. */
  agentProbe(): {
    started(): boolean;
    start(options?: { force?: boolean }): Promise<unknown> | unknown;
    snapshot(): Record<string, unknown>;
  };
  /** Where a malformed one-way payload is reported; dropped when absent. */
  warn?: (issue: string) => void;
  /**
   * Phase 154 Theme G: ties a custom agent's prepared launch (its private MCP socket) to the session whose
   * pty is being created. Studio's composer binds it; a host without custom-agent launches leaves it out.
   * Returns false for an unknown launch id (a parked one is revived until app quit, #1713).
   */
  bindProfileLaunch?: (launchId: string, sessionId: string) => boolean | Promise<boolean>;
  /** Closes a launch whose pty never started, so its socket does not outlive the failed create. */
  releaseProfileLaunch?: (launchId: string) => void;
  /** #1697: after a detached-session recovery, bring back the private sockets of the sessions it adopted. */
  restoreProfileLaunches?: () => Promise<unknown>;
};

/**
 * The terminal's session rows — not processes. `list` and the agent roster are `invoke`s because the
 * renderer cannot start without their answers; save, forget and reorder are one-way sends, since a
 * dropped one costs an ordering, not correctness: the next change rewrites the whole list anyway.
 * The pty channels register here too: `create`/`snapshot` are `invoke`s, input/resize/kill are one-way
 * sends fired on every keystroke (a round-trip per key would add typing latency for nothing), and
 * subscribe/unsubscribe are sender-aware (Phase 55) — a popout subscribes ITSELF to a ptyId's output.
 */
export const terminalMain = defineFeatureMain<TerminalMainServices>({
  feature: terminalManifest.feature,
  channels: [
    CHANNELS.terminalList,
    CHANNELS.terminalRecoverDetached,
    CHANNELS.terminalEndSessions,
    CHANNELS.terminalEndPreviousBuild,
    CHANNELS.agentList,
    CHANNELS.agentRecheck,
    CHANNELS.ptyCreate,
    CHANNELS.ptySnapshot,
  ],
  register(ctx, services) {
    const { ipc } = ctx;
    const warn = (issue: string): void => services.warn?.(issue);
    // Sender-aware: the composer must provide `sendFromSender`; refusing loudly beats a silently dead popout.
    // Checked before anything registers, so a refusal leaves no half-registered channels behind.
    const fromSender = ipc.sendFromSender?.bind(ipc);
    if (!fromSender) throw new Error('terminalMain needs an ipc with sendFromSender');

    ipc.handleBare(CHANNELS.terminalList, async () => ({
      sessions: await listTerminals(),
      broker: services.brokerStatus(),
    }));
    /*
      The roster and what this machine has of it, in one answer. `status` may be shorter than `agents`, or
      empty outright — a probe that could not resolve an entry omits it rather than calling it missing, and
      one that has not answered yet ships `probe: 'checking'` rather than making a file read wait on a login
      shell. The renderer shows that as "checking…" and never as installed or missing; the answer follows on
      the `agentStatus` event.
    */
    ipc.handleBare(CHANNELS.agentList, async () => {
      const agents = await listAgents();
      const probe = services.agentProbe();
      // A list before anything has probed (tests, a very early renderer) starts one; it never waits on
      // it — the answer arrives on `agentStatus`.
      if (!probe.started()) void probe.start();
      return { agents, ...probe.snapshot() };
    });
    ipc.handleBare(CHANNELS.agentRecheck, () => services.agentProbe().start({ force: true }));

    ipc.send(CHANNELS.terminalSave, schemas.TerminalSaveRequest, ({ session }) => saveTerminal(session), warn);
    ipc.send(
      CHANNELS.terminalForget,
      schemas.TerminalForgetRequest,
      ({ sessionId, reason }) => forgetTerminal(sessionId, reason ?? 'closed'),
      warn,
    );
    ipc.send(CHANNELS.terminalReorder, schemas.TerminalReorderRequest, ({ sessionIds }) => reorderTerminals(sessionIds), warn);

    // Recovery and ending, as envelopes: a broker that is down is an answer to render, not a throw.
    const failed = (error: unknown) => ({
      ok: false as const,
      kind: 'error' as const,
      message: error instanceof Error ? error.message : String(error),
    });
    ipc.handleBare(CHANNELS.terminalRecoverDetached, async () => {
      try {
        const recovered = await recoverDetachedSessions();
        await services.restoreProfileLaunches?.().catch((error: unknown) => warn(`profile sockets: ${String(error)}`));
        return { ok: true as const, ...recovered };
      } catch (error) {
        return failed(error);
      }
    });
    ipc.handle(
      CHANNELS.terminalEndSessions,
      schemas.TerminalEndSessionsRequest,
      async ({ sessionIds }) => {
        try {
          return { ok: true as const, ended: await endSessions(sessionIds) };
        } catch (error) {
          return failed(error);
        }
      },
      (issue) => failed(issue),
    );
    ipc.handleBare(CHANNELS.terminalEndPreviousBuild, async () => {
      try {
        return { ok: true as const, ended: await endPreviousBuildSessions() };
      } catch (error) {
        return failed(error);
      }
    });

    ipc.handle(CHANNELS.ptyCreate, schemas.PtyCreateRequest, async (req) => {
      // Bound before the pty starts, so the agent's very first call is already attributed to this session.
      const launchId = req.profileLaunchId;
      if (launchId && (await services.bindProfileLaunch?.(launchId, req.sessionId)) === false) {
        warn(`profile launch ${launchId} was not bound (unknown, already bound, or not kept across a restart): its agent starts without its midnite tools`);
      }
      const result = await createPty(req);
      if (!result.ok && launchId) services.releaseProfileLaunch?.(launchId);
      return result;
    }, (issue) => ({
      ok: false as const,
      message: issue,
    }));
    ipc.send(CHANNELS.ptyInput, schemas.PtyInputRequest, ({ ptyId, data }) => writePty(ptyId, data), warn);
    ipc.send(CHANNELS.ptyResize, schemas.PtyResizeRequest, ({ ptyId, cols, rows }) => resizePty(ptyId, cols, rows), warn);
    ipc.send(CHANNELS.ptyKill, schemas.PtyKillRequest, ({ ptyId }) => killPty(ptyId), warn);
    ipc.handle(
      CHANNELS.ptySnapshot,
      schemas.PtySnapshotRequest,
      async ({ ptyId }) => {
        const sessionId = sessionIdFor(ptyId);
        if (!sessionId) return { bytes: new Uint8Array(0) };
        // Copied onto a fresh ArrayBuffer: the snapshot can be a Buffer over a pooled ArrayBufferLike,
        // the reply wants Uint8Array<ArrayBuffer>, and IPC structured-clones it anyway.
        const bytes = new Uint8Array(trimScrollback(await fetchScrollbackSnapshot(sessionId), SCROLLBACK_BYTES));
        // The size the pty last had, so the renderer parses these bytes at the width they were written for.
        const live = livePtyFor(sessionId);
        // Asked after the bytes are in hand: output since then would make the answer unknown.
        const foreground = foregroundFor(ptyId);
        return { bytes, ...(live ? { cols: live.cols, rows: live.rows } : {}), ...(foreground ? { foreground } : {}) };
      },
      () => ({ bytes: new Uint8Array(0) }),
    );

    fromSender(CHANNELS.ptySubscribe, schemas.PtySubscribeRequest, ({ ptyId }, win) => {
      if (win) subscribeWindowToPty(ptyId, win);
    }, warn);
    fromSender(CHANNELS.ptyUnsubscribe, schemas.PtyUnsubscribeRequest, ({ ptyId }, win) => {
      if (win) unsubscribeWindowFromPty(ptyId, win);
    }, warn);
  },
});
