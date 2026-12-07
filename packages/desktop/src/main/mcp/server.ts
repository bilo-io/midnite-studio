import { join } from 'node:path';

import { isMcpToolId, isStartupMcpToolId, PLACEMENT_APP_IDS, STARTUP_OPEN_APP_MESSAGE } from '@midnite/studio-shared';

import {
  createMcpToolListing,
  installedAppsFromLauncherFile,
  launcherInstalledFile,
  startMcpSocketServer,
  studioInstalledApps,
  type McpToolListing,
} from '@midnite/studio-runtime';

import { defaultLogger, type Logger } from '../log';
import { mcpSocketName } from '../socket-name';
import { createRunToolGuard, evaluateHookCall, POLICY_EVALUATE_TOOL } from '../tool-policy-wiring';
import { mcpToolOffMessage } from '../feature-gate';
import { recordMcpCall } from './audit';
import { dispatchMcpCall, type McpDispatchResult } from './dispatch';
import { MCP_TOOL_MANIFESTS } from './tool-manifests';

/**
 * The Unix-socket server behind Midnite Studio's MCP tools (Phase 57 Theme B). The transport — a
 * build-fingerprinted socket under `userData`, `0o600`, the broker's frame decoder, the caps and the
 * connection limit — is the runtime's `startMcpSocketServer` since Phase 113 Theme S slice 3, shared with
 * GameDev's per-run game-agent server; this file is Studio's side of it: the default socket path, the tool
 * listing per installed app, and the audit ring.
 *
 * Dispatches directly to the services behind `ipcMain` (via `dispatch.ts`), never through `ipcMain` itself:
 * `handle.ts`'s seam expects a renderer `event.sender` to resolve a window against, and an MCP call has no
 * window (Decision 2).
 */

export { MCP_MAX_CONNECTIONS } from '@midnite/studio-runtime';

export type McpServerHandle = {
  socketPath: string;
  close: () => Promise<void>;
};

export type StartMcpServerOptions = {
  userDataDir: string;
  appVersion: string;
  buildId: string;
  isPackaged: boolean;
  log?: Logger;
  /**
   * A private server (Media ▸ Models' iterative runs, Media ▸ Games' agent runs): listen here instead of the
   * fingerprinted default, and answer through `dispatch` instead of the full tool registry. Everything else —
   * the 0o600 socket, the frame limits, the audit ring — is the same code.
   */
  socketPath?: string;
  dispatch?: (tool: string, input: unknown) => Promise<McpDispatchResult>;
  /**
   * Phase 154 Theme G — a custom agent's private socket. Asked before anything else; a non-null answer is
   * the reply and the call goes no further (its allowlist wall). `null` lets the call through to the same
   * registry, listing, feature-gate and policy checks the global server runs.
   */
  gate?: (tool: string, input: unknown) => McpDispatchResult | null;
  /** Phase 154 Theme G: the terminal session this socket serves, once bound; stamped on every audit record. */
  sessionId?: () => string | undefined;
  /**
   * Which tools this server serves (Phase 113 Theme D): a tool whose app is not installed is refused as well
   * as unlisted. Defaults to Studio's — every app installed. Applies to the default tool registry only; a
   * private `dispatch` answers for itself.
   */
  listing?: McpToolListing;
  /**
   * The OS appData dir the launcher's `installed.json` lives under. When set, the default listing is Studio's
   * composed apps plus the bundles recorded there (re-read on change); unset (tests, private servers) it is
   * Studio's every-app default.
   */
  launcherAppDataDir?: string;
};

export type StartMcpServerResult = { ok: true; handle: McpServerHandle } | { ok: false; message: string };

/** Every `MCP_TOOLS` input is `McpRepoTarget` or extends it — this is the one field the audit ring is allowed to keep. */
function auditRepoPath(input: unknown): string {
  if (input && typeof input === 'object' && 'repoPath' in input) {
    const value = (input as { repoPath?: unknown }).repoPath;
    if (typeof value === 'string') return value;
  }
  return '';
}

export async function startMcpServer(opts: StartMcpServerOptions): Promise<StartMcpServerResult> {
  const { userDataDir, appVersion, buildId, isPackaged } = opts;
  const log = opts.log ?? defaultLogger;
  const socketPath = opts.socketPath ?? join(userDataDir, 'mcp', mcpSocketName(appVersion, buildId, isPackaged));
  const listing =
    opts.listing ??
    createMcpToolListing({
      installed: opts.launcherAppDataDir
        ? installedAppsFromLauncherFile({
            file: launcherInstalledFile(opts.launcherAppDataDir),
            // Studio composes every app, so it provides every app itself.
            provided: PLACEMENT_APP_IDS,
          })
        : studioInstalledApps,
      manifests: MCP_TOOL_MANIFESTS,
    });
  /*
    Phase 121 Theme B. The global tool registry is judged inside `dispatchMcpCall`, before every handler. A private
    run's server answers through its own `dispatch`, which does not pass there, so it gets a guard of its own (its own
    session approvals), released when the server closes. `policy.evaluate` is how a CLI's PreToolUse hook asks the same
    policy about a call the app never sees: answered here, ahead of both, and not an MCP tool.
  */
  const privateGuard = opts.dispatch ? createRunToolGuard() : null;
  const inner =
    opts.dispatch && privateGuard
      ? privateGuard.wrap(opts.dispatch)
      : async (tool: string, input: unknown): Promise<McpDispatchResult> => {
          if (isMcpToolId(tool) && !listing.isListed(tool)) {
            // Startup's tools are served from Startup's own socket (Phase 153 Theme C): a call that lands here means it is not running.
            if (isStartupMcpToolId(tool)) return { ok: false, kind: 'refused', message: STARTUP_OPEN_APP_MESSAGE };
            return { ok: false, kind: 'refused', message: `"${tool}" belongs to an app that is not installed.` };
          }
          // Phase 135 Theme E: a switched-off feature's tools refuse rather than run.
          const off = mcpToolOffMessage(tool);
          return off ? { ok: false, kind: 'refused', message: off } : dispatchMcpCall(tool, input);
        };
  const dispatch = async (tool: string, input: unknown): Promise<McpDispatchResult> => {
    const refused = opts.gate?.(tool, input);
    if (refused) return refused;
    return tool === POLICY_EVALUATE_TOOL && !opts.dispatch ? evaluateHookCall(input) : inner(tool, input);
  };

  const started = await startMcpSocketServer({
    socketPath,
    dispatch,
    // Phase 115 Theme E: only a process that can read the owner's token file may dial in.
    requireToken: true,
    log: (line) => log(line),
    /*
      Theme E's audit ring, plus one `[mcp]` line through the one log seam — only for a recognised tool id
      (an unknown-tool call never reached a handler). `repoPath` is whatever the caller passed as that field
      and nothing deeper, so no payload body or path beyond the repo root is ever kept.
    */
    onCall: ({ tool, input, result, ms }) => {
      if (!isMcpToolId(tool)) return;
      const repoPath = auditRepoPath(input);
      const sessionId = opts.sessionId?.();
      recordMcpCall({ at: Date.now(), tool, repoPath, ok: result.ok, ms, ...(sessionId ? { sessionId } : {}) });
      log(`[mcp] ${tool} ${result.ok ? 'ok' : 'err'} ${ms}ms ${repoPath || '-'}`);
    },
  });
  if (!started.ok) {
    privateGuard?.release();
    return started;
  }
  return {
    ok: true,
    handle: {
      socketPath: started.handle.socketPath,
      close: async () => {
        privateGuard?.release();
        await started.handle.close();
      },
    },
  };
}
