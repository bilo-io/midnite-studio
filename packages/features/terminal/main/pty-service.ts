import type { PtyForeground } from '@midnite/studio-shared';
import { TextDecoder } from 'node:util';

import { EVENT_CHANNELS, SCROLLBACK_BYTES, type SessionActivity } from '@midnite/studio-shared';
import {
  createActivityClock,
  createActivityState,
  scrubHostAgentEnv,
  type ActivityDetector,
  type ActivityState,
  type BrokerClient,
  type BrokerStatus,
  type RuntimeWindow,
} from '@midnite/studio-runtime';
import { agentFingerprintEnv, agentKeyEnv } from './pty-env';
import type { PtyAgentWatcher, PtyPorts } from './pty-ports';

let ptyPorts: PtyPorts | null = null;

/** Bind the composer's services; desktop's `pty-service.ts` shim calls this once at load. */
export function setPtyPorts(next: PtyPorts | null): void {
  ptyPorts = next;
}

function ports(): PtyPorts {
  if (!ptyPorts) throw new Error('pty service used before setPtyPorts');
  return ptyPorts;
}

export function isPidAlive(pid: number): boolean {
  return ports().inproc.isPidAlive(pid);
}

type AgentWatcher = PtyAgentWatcher;

let agentWatcher: AgentWatcher | null = null;
let declaredAgentIdProvider: ((sessionId: string) => Promise<string | null> | string | null) | null = null;
let brokerClient: BrokerClient | null = null;
let getWindowThunk: () => RuntimeWindow | null = () => null;

// --- per-window pty output subscriptions (Phase 55) -------------------------
//
// `ptyData`/`ptyExit` used to reach exactly one window — whatever
// `getWindowThunk()` answered. A second window (a detached Terminal popout)
// rendering the SAME session got nothing. Broadcasting to every window was
// the simpler fix but would make every popout pay full output throughput for
// sessions it never renders, against Phase 51's WebGL/backpressure budgeting
// — so popouts are opt-in, keyed by ptyId (see `use-terminal-ipc.ts`).
//
// The main window is NOT opt-in, though it also calls `pty.subscribe` for
// symmetry: `use-session-exits.ts` (mounted for the app's whole life, exactly
// so a FAB loop's exit is never missed while its panel is collapsed) reads
// `pty.onExit` for a ptyId it never explicitly subscribed to (councils' live
// pty view did too, until Phase 133 replaced it with a thread), on the pre-Phase-55 guarantee that main
// always got everything. `subscribersFor` restores that guarantee by
// unioning the explicit set with the main window, rather than requiring
// every such consumer to learn about subscribe/unsubscribe.

const ptySubscribers = new Map<string, Set<number>>();

// One 'closed' listener per window, not one per subscribe call — a window
// that subscribes/unsubscribes across many sessions over its lifetime
// (ordinary terminal churn, or StrictMode's double-invoke) would otherwise
// accumulate an unbounded number of listeners on the same `BrowserWindow`.
const closedListenerBound = new Set<number>();

function dropWindowFromEverySubscription(windowId: number): void {
  for (const ids of ptySubscribers.values()) ids.delete(windowId);
}

export function subscribeWindowToPty(ptyId: string, win: RuntimeWindow): void {
  let ids = ptySubscribers.get(ptyId);
  if (!ids) {
    ids = new Set<number>();
    ptySubscribers.set(ptyId, ids);
  }
  ids.add(win.id);
  if (!closedListenerBound.has(win.id)) {
    closedListenerBound.add(win.id);
    win.once('closed', () => {
      closedListenerBound.delete(win.id);
      dropWindowFromEverySubscription(win.id);
    });
  }
}

export function unsubscribeWindowFromPty(ptyId: string, win: RuntimeWindow): void {
  const ids = ptySubscribers.get(ptyId);
  if (!ids) return;
  ids.delete(win.id);
  if (ids.size === 0) ptySubscribers.delete(ptyId);
}

/**
 * Every live, non-destroyed window that should receive `ptyId`'s output —
 * every explicit subscriber, plus the main window unconditionally (see the
 * block doc above for why).
 */
export function subscribersFor(ptyId: string): RuntimeWindow[] {
  const ids = new Set(ptySubscribers.get(ptyId) ?? []);
  const main = ports().windows.main();
  if (main) ids.add(main.id);

  const result: RuntimeWindow[] = [];
  for (const id of ids) {
    const win = ports().windows.fromId(id);
    if (win && !win.isDestroyed()) result.push(win);
  }
  return result;
}

function dropPtySubscribers(ptyId: string): void {
  ptySubscribers.delete(ptyId);
}

// --- per-ptyId listeners (Phase 34) -----------------------------------------
//
// `council-runner.ts` runs in main and needs a pty's own output/exit, but the
// renderer-facing `ptyData`/`ptyExit` broadcast above only reaches
// `ipcRenderer` — main cannot subscribe to its own `webContents.send`. These
// are a second, narrow dispatch point alongside that broadcast, keyed by
// ptyId, for a main-process caller that spawned a pty directly through
// `createPty` rather than through a `TerminalSession`.

const ptyDataListeners = new Map<string, (bytes: Uint8Array) => void>();
const ptyExitListeners = new Map<string, (exitCode: number, signal?: number) => void>();

// --- read-only output observers ------------------------------------------------
//
// A fan-out beside the ptyId-keyed listeners above, for main-side readers that watch every pty (Vanguard's
// terminal-paste sensor, Phase 120 D). They only ever see bytes the pty already produced; there is no write
// path here. Returns an unsubscribe.

type PtyOutputObserver = (ptyId: string, bytes: Uint8Array) => void;
const ptyOutputObservers = new Set<PtyOutputObserver>();

export function observePtyOutput(observer: PtyOutputObserver): () => void {
  ptyOutputObservers.add(observer);
  return () => void ptyOutputObservers.delete(observer);
}

// The same, for what is written *into* a pty (keystrokes, pastes) — read-only, for the audit trail's command
// lines (Phase 121 Theme G). Observers see the string as it was handed to `writePty`; they cannot change it.
type PtyInputObserver = (ptyId: string, data: string) => void;
const ptyInputObservers = new Set<PtyInputObserver>();

export function observePtyInput(observer: PtyInputObserver): () => void {
  ptyInputObservers.add(observer);
  return () => void ptyInputObservers.delete(observer);
}

function emitPtyOutput(ptyId: string, bytes: Uint8Array): void {
  for (const observer of ptyOutputObservers) {
    try {
      observer(ptyId, bytes);
    } catch {
      // An observer must never break a terminal.
    }
  }
}

/** Registers both; overwrites any previous registration for the same ptyId. */
export function onPty(
  ptyId: string,
  onData: (bytes: Uint8Array) => void,
  onExit: (exitCode: number, signal?: number) => void,
): void {
  ptyDataListeners.set(ptyId, onData);
  ptyExitListeners.set(ptyId, onExit);
}

/** Explicit unregister — also happens automatically on exit. */
export function offPty(ptyId: string): void {
  ptyDataListeners.delete(ptyId);
  ptyExitListeners.delete(ptyId);
}

// --- session-exit hooks (Phase 35) -------------------------------------------
//
// A second, session-keyed dispatch beside the ptyId-keyed one above: the loop
// ledger (`loop-runs.ts`) records runs against the SESSION — the durable half —
// and needs the exit even when the renderer that started the run is gone.
// Fires only when the exit could still be mapped to a session: an explicit
// `killPty` removes the mapping first, which is fine — the one caller of
// `killPty` for a loop (Stop) finalises its record through `stopLoopRun`
// before the kill lands.

type SessionExitHook = (sessionId: string, exitCode: number) => void;
const sessionExitHooks: SessionExitHook[] = [];

/**
 * Returns an unsubscribe. Added on the sweep that found this array is
 * append-only with no caller yet needing `off` — one boot-time registration
 * (`main/index.ts`) is not itself a leak, but an array with a `push` and no
 * `delete` is exactly the shape Phase 45's own rule flags, so the seam is
 * here before a second caller needs it rather than after.
 */
export function onSessionExit(hook: SessionExitHook): () => void {
  sessionExitHooks.push(hook);
  return () => {
    const index = sessionExitHooks.indexOf(hook);
    if (index !== -1) sessionExitHooks.splice(index, 1);
  };
}

/**
 * Phase 154 Theme G: an explicit `killPty` removes the pty → session mapping before the exit lands, so
 * `onSessionExit` never hears about it. What must be released whichever way a session's pty ends (a
 * custom agent's private MCP socket) listens here too. Fires with the session id, before the kill.
 */
type PtyKilledHook = (sessionId: string) => void;
const ptyKilledHooks: PtyKilledHook[] = [];

export function onPtyKilled(hook: PtyKilledHook): () => void {
  ptyKilledHooks.push(hook);
  return () => {
    const index = ptyKilledHooks.indexOf(hook);
    if (index !== -1) ptyKilledHooks.splice(index, 1);
  };
}

function notifySessionExit(sessionId: string | undefined, exitCode: number): void {
  if (sessionId === undefined) return;
  for (const hook of sessionExitHooks) hook(sessionId, exitCode);
}

async function trackWithWatcher(
  watcher: AgentWatcher,
  ptyId: string,
  pid: number,
  sessionId: string,
): Promise<void> {
  const declared = declaredAgentIdProvider ? await declaredAgentIdProvider(sessionId) : null;
  if (agentWatcher !== watcher || !sessions.has(ptyId)) return;
  watcher.track(ptyId, pid, declared);
  watcher.noteOutput(ptyId);
}

/** The agent currently tracked for `ptyId`, or `null` when none is recognised. */
export function agentIdFor(ptyId: string): string | null {
  return agentWatcher?.currentAgentId(ptyId) ?? null;
}

/** What holds `ptyId`'s foreground, or `undefined` when the probe cannot say. */
export function foregroundFor(ptyId: string): PtyForeground | undefined {
  return agentWatcher?.currentForeground?.(ptyId);
}

/** To the pty's subscribers as well as the main window: a detached panel turns modes off too. */
export function emitCommandChanged(event: { ptyId: string } & PtyForeground): void {
  for (const win of subscribersFor(event.ptyId)) {
    win.webContents.send(EVENT_CHANNELS.ptyCommandChanged, event);
  }
}

export function setAgentWatcher(watcher: AgentWatcher | null): void {
  agentWatcher = watcher;
  ports().inproc.setAgentWatcher(watcher);
  if (watcher) {
    for (const s of sessions.values()) {
      void trackWithWatcher(watcher, s.ptyId, s.pid, s.sessionId);
    }
  }
}

export function setWindowProvider(provider: () => RuntimeWindow | null): void {
  getWindowThunk = provider;
}

// --- activity detection (Theme G) ------------------------------------------

let activityDetector: ActivityDetector | null = null;

type ActivityTracking = {
  decoder: TextDecoder;
  state: ActivityState;
  clock: ReturnType<typeof createActivityClock>;
  /** The agent this ptyId was last seen running, refreshed every chunk. */
  agentId: string | null;
};

const activityTracking = new Map<string, ActivityTracking>();

function emitActivity(ptyId: string, activity: SessionActivity | null): void {
  const win = getWindowThunk();
  if (win && !win.isDestroyed()) {
    win.webContents.send(EVENT_CHANNELS.ptyActivity, { ptyId, activity });
  }
}

/**
 * Install the roster's compiled activity detector.
 *
 * A `null` agentId disable notification tells every pty currently running
 * that agent, rather than leaving their last guess stuck: without it, a
 * detector that trips its time budget mid-session would leave a spinner
 * turning forever for exactly the reason this phase exists.
 */
export function setActivityDetector(detector: ActivityDetector | null): void {
  activityDetector = detector;
}

/** One shared 1s tick drives every tracked pty's decay clock — not a timer each. */
export function tickActivityClocks(): void {
  for (const entry of activityTracking.values()) entry.clock.tick();
}

let activityTicker: ReturnType<typeof setInterval> | null = null;

/**
 * Run the decay tick only while something is actually being tracked
 * (Phase 36 E). `index.ts` used to arm this unconditionally at boot, so a
 * session with no agent running — the common case — still woke the main
 * process every second for the life of the app.
 *
 * Deliberately NOT gated on window focus, unlike the metrics sampler: an agent
 * keeps working while the window is blurred, and a paused clock would freeze
 * its activity glyph at whatever it last showed. The right gate is "is anyone
 * tracked", not "is anyone looking".
 *
 * Called after every mutation of `activityTracking`.
 */
function syncActivityTicker(): void {
  const wanted = activityTracking.size > 0;
  if (wanted && activityTicker === null) {
    activityTicker = setInterval(tickActivityClocks, 1000);
    // Bookkeeping must never hold the process open.
    activityTicker.unref?.();
  } else if (!wanted && activityTicker !== null) {
    clearInterval(activityTicker);
    activityTicker = null;
  }
}

/** Test seam — whether the shared decay tick is currently armed. */
export function __activityTickerArmed(): boolean {
  return activityTicker !== null;
}

/** Wired as `createActivityDetector`'s `onDisabled` from `index.ts`. */
export function notifyActivityDisabled(agentId: string): void {
  for (const [ptyId, entry] of activityTracking) {
    if (entry.agentId !== agentId) continue;
    entry.clock.dispose();
    activityTracking.delete(ptyId);
    emitActivity(ptyId, null);
  }
  syncActivityTicker();
}

export function disposeActivity(ptyId: string): void {
  activityTracking.get(ptyId)?.clock.dispose();
  activityTracking.delete(ptyId);
  syncActivityTicker();
}

/**
 * The detector's current guess for a pty — `null` when it is not tracked or
 * has said nothing yet. Read by `terminal:list` so `hydrate()` can seed the
 * session list: `pty:activity` events fire on a change only, and a renderer
 * that reloads mid-turn would otherwise draw "unknown" until the next change.
 */
export function activityFor(ptyId: string): SessionActivity | null {
  return activityTracking.get(ptyId)?.clock.current() ?? null;
}

/**
 * How many ptys are live, and how many of those the detector currently reads
 * as thinking or waiting — Phase 79 Theme B's `sessions` field.
 *
 * Counted here rather than composed in the companion handler because
 * `activityTracking` is this module's own state, and `listTerminals()` — the
 * other way to reach the same numbers — also reads scrollback off disk for
 * every session. A greeting must not pay for that.
 *
 * `live` comes from `activePtyPids()`, which answers for both the broker and
 * the in-process transports; `thinking`/`waiting` can only ever be a subset,
 * since a pty gets an `activityTracking` entry only once the roster has a
 * compiled detector for whatever agent is running in it.
 */
export function livePtyActivityCounts(): { live: number; thinking: number; waiting: number } {
  let thinking = 0;
  let waiting = 0;
  for (const ptyId of activityTracking.keys()) {
    const activity = activityFor(ptyId);
    if (activity === 'thinking') thinking += 1;
    else if (activity === 'waiting') waiting += 1;
  }
  return { live: activePtyPids().length, thinking, waiting };
}

/**
 * Read one chunk of pty output for its activity guess. A no-op unless a
 * detector is installed and the pty is currently running an agent with a
 * marker set — an agent with none, or a plain shell, is left entirely alone
 * rather than emitting a manufactured `null`.
 */
export function noteActivity(ptyId: string, bytes: Uint8Array): void {
  if (!activityDetector) return;
  const agentId = agentWatcher?.currentAgentId(ptyId) ?? null;
  if (!agentId || !activityDetector.hasDetector(agentId)) return;

  let entry = activityTracking.get(ptyId);
  if (!entry) {
    entry = {
      decoder: new TextDecoder(),
      state: createActivityState(),
      clock: createActivityClock({
        now: Date.now,
        onChange: (activity) => emitActivity(ptyId, activity),
      }),
      agentId,
    };
    activityTracking.set(ptyId, entry);
    syncActivityTicker();
  } else if (entry.agentId !== agentId) {
    /*
      A different agent is running in this pty now — a plain shell that ran
      one agent, exited it, and started another. Judging the new run's first
      chunks against the previous run's leftover frame buffer would credit or
      blame the wrong agent's output; start detection fresh instead.
    */
    entry.state = createActivityState();
  }
  entry.agentId = agentId;

  const text = entry.decoder.decode(bytes, { stream: true });
  const activity = activityDetector.guess(agentId, entry.state, text);
  if (activity) entry.clock.saw(activity);
}

type SessionInfo = {
  ptyId: string;
  sessionId: string;
  pid: number;
  cols: number;
  rows: number;
  /** Served by a legacy broker peer rather than the current primary — see `BrokerSessionInfo.legacy`. */
  legacy: boolean;
  /** The cwd the pty was spawned in, as the broker reported it — what a recovered row falls back to. */
  cwd: string;
  /** The app the broker stamped as the session's creator; `null` reads as Studio. */
  owner: string | null;
};

const sessions = new Map<string, SessionInfo>();
const sessionIdByPty = new Map<string, string>();

/**
 * Scrollback ownership, audited in Phase 36 F — three maps hold session bytes
 * and only one is authoritative at a time:
 *
 * - `broker/server.ts`'s own map owns the bytes whenever a broker is running.
 *   That process outlives the window, so it has to.
 * - `inproc-pty.ts`'s map owns them in the in-proc fallback
 *   (`MSTUDIO_PTY_INPROC=1`, or no broker available).
 * - *this* map is a read-through mirror, and only in broker mode: it is fed by
 *   the broker's data frames so `readScrollback` can answer the renderer
 *   without a socket round trip. `snapshotCache` below is its cold-start
 *   fallback, not a fourth copy — see `readScrollback`.
 *
 * So the steady-state cost is 2x per live session in broker mode (owner +
 * mirror), each independently capped at `SCROLLBACK_BYTES * 2` by
 * `appendScrollback`, and 1x in-proc. `dropScrollback` clears every holder —
 * including the broker's own, via `forgetScrollback` (Phase 45 Theme C; the
 * broker also self-cleans on pty exit/kill, so this is the explicit-forget
 * path, not the only one). Collapsing the mirror into the broker would save
 * that second copy but adds a socket round trip to every scrollback read —
 * measured as not worth it, see the phase doc's *Not in this phase*.
 */
const scrollbackBySession = new Map<string, Uint8Array>();

/** Bounded by live session count — `dropScrollback` deletes on close. Entries
 *  are only read within 200ms of being written (see `readScrollback`), so a
 *  stale one costs a copy of one session's bytes until that session ends. */
const snapshotCache = new Map<string, { bytes: Uint8Array; timestamp: number }>();

function appendScrollback(sessionId: string, chunk: Uint8Array): void {
  const previous = scrollbackBySession.get(sessionId) ?? new Uint8Array(0);
  const combined = new Uint8Array(previous.length + chunk.length);
  combined.set(previous, 0);
  combined.set(chunk, previous.length);

  const limit = SCROLLBACK_BYTES * 2;
  const kept = combined.length > limit ? combined.subarray(combined.length - limit) : combined;
  scrollbackBySession.set(sessionId, kept);
}

export function readScrollback(sessionId: string): Uint8Array {
  if (brokerClient && brokerClient.getStatus().mode === 'broker') {
    const mem = scrollbackBySession.get(sessionId);
    if (mem && mem.length > 0) return mem;
    const cached = snapshotCache.get(sessionId);
    if (cached && Date.now() - cached.timestamp < 200) {
      return cached.bytes;
    }
    return new Uint8Array(0);
  }
  return ports().inproc.readScrollback(sessionId);
}

export async function fetchScrollbackSnapshot(sessionId: string): Promise<Uint8Array> {
  if (brokerClient && brokerClient.getStatus().mode === 'broker') {
    const cached = snapshotCache.get(sessionId);
    if (cached && Date.now() - cached.timestamp < 200) {
      return cached.bytes;
    }
    const bytes = await brokerClient.snapshot(sessionId);
    if (bytes.length > 0) {
      scrollbackBySession.set(sessionId, bytes);
      snapshotCache.set(sessionId, { bytes, timestamp: Date.now() });
    }
    return bytes;
  }
  return ports().inproc.readScrollback(sessionId);
}

export function seedScrollback(sessionId: string, bytes: Uint8Array): void {
  scrollbackBySession.set(sessionId, bytes);
  ports().inproc.seedScrollback(sessionId, bytes);
}

export function scrollbackSessionIds(): string[] {
  if (brokerClient && brokerClient.getStatus().mode === 'broker') {
    return [...scrollbackBySession.keys()];
  }
  return ports().inproc.scrollbackSessionIds();
}

export function dropScrollback(sessionId: string): void {
  scrollbackBySession.delete(sessionId);
  snapshotCache.delete(sessionId);
  ports().inproc.dropScrollback(sessionId);
  if (brokerClient && brokerClient.getStatus().mode === 'broker') {
    brokerClient.forgetScrollback([sessionId]);
  }
}

export type CreateResult = { ok: true; ptyId: string; confined?: boolean; pid?: number } | { ok: false; message: string };

export async function initPtyService(deps: {
  userDataDir: string;
  appVersion: string;
  isPackaged: boolean;
  getWindow: () => RuntimeWindow | null;
  log?: (message: string) => void;
  declaredAgentId?: (sessionId: string) => Promise<string | null> | string | null;
}): Promise<void> {
  getWindowThunk = deps.getWindow;
  declaredAgentIdProvider = deps.declaredAgentId ?? null;
  brokerClient = ports().broker.create(deps);
  brokerLocation = ports().broker.location(deps);
  await brokerClient.init();

  brokerClient.onData((ptyId, bytes) => {
    const sessionId = sessionIdByPty.get(ptyId);
    if (sessionId) {
      appendScrollback(sessionId, bytes);
    }
    agentWatcher?.noteOutput(ptyId);
    noteActivity(ptyId, bytes);
    ptyDataListeners.get(ptyId)?.(bytes);
    emitPtyOutput(ptyId, bytes);

    for (const win of subscribersFor(ptyId)) {
      win.webContents.send(EVENT_CHANNELS.ptyData, { ptyId, data: bytes });
    }
  });

  brokerClient.onExit((ptyId, exitCode, signal) => {
    // Resolved before the maps are cleaned — after, the answer is gone.
    notifySessionExit(sessionIdByPty.get(ptyId), exitCode);
    sessions.delete(ptyId);
    sessionIdByPty.delete(ptyId);
    agentWatcher?.untrack(ptyId);
    disposeActivity(ptyId);
    ptyExitListeners.get(ptyId)?.(exitCode, signal);
    offPty(ptyId);

    for (const win of subscribersFor(ptyId)) {
      win.webContents.send(EVENT_CHANNELS.ptyExit, {
        ptyId,
        exitCode,
        ...(signal === undefined ? {} : { signal }),
      });
    }
    dropPtySubscribers(ptyId);
  });

  // Re-hydrate running sessions if any
  if (brokerClient.getStatus().mode === 'broker') await adoptBrokerSessions();
}

/** Record every pty the connected brokers report that this service does not hold yet; resolves with the new ones. */
async function adoptBrokerSessions(): Promise<number> {
  if (!brokerClient) return 0;
  const running = await brokerClient.listSessions();
  let adopted = 0;
  for (const r of running) {
    if (sessions.has(r.ptyId)) continue;
    sessions.set(r.ptyId, {
      ptyId: r.ptyId,
      sessionId: r.sessionId,
      pid: r.pid,
      cols: r.cols,
      rows: r.rows,
      legacy: r.legacy,
      cwd: r.cwd,
      owner: r.owner,
    });
    sessionIdByPty.set(r.ptyId, r.sessionId);
    adopted++;
    if (agentWatcher) {
      await trackWithWatcher(agentWatcher, r.ptyId, r.pid, r.sessionId);
    }
  }
  return adopted;
}

/**
 * Look for brokers this process is not yet connected to (one retired or re-bound since boot) and take
 * on every pty any connected broker holds — the first half of "recover detached sessions". No-op
 * in-process: there is no broker to have lost anything to.
 */
export async function rescanBrokerSessions(): Promise<void> {
  if (!brokerClient || brokerClient.getStatus().mode !== 'broker') return;
  await brokerClient.rescanPeers();
  await adoptBrokerSessions();
}

let brokerLocation: { socketPath: string; directory: string } | null = null;

/** Where the broker this service reached listens, for the runtime host record; null in-process. */
export function getSharedBrokerLocation(): { socketPath: string; directory: string } | null {
  return brokerClient?.getStatus().mode === 'broker' ? brokerLocation : null;
}

/** The socket paths of every broker this service is connected to (primary first); empty in-process. */
export function connectedBrokerSockets(): string[] {
  if (!brokerClient || brokerClient.getStatus().mode !== 'broker') return [];
  return brokerClient.peerPaths?.() ?? [];
}

/** The pid the primary broker reported in its handshake; `null` in-process or with no live primary. */
export function primaryBrokerPid(): number | null {
  if (!brokerClient || brokerClient.getStatus().mode !== 'broker') return null;
  return brokerClient.primaryPid?.() ?? null;
}

export function getBrokerStatus(): BrokerStatus {
  return brokerClient ? brokerClient.getStatus() : { mode: 'inproc', reason: 'uninitialized' };
}

/**
 * Phase 96 Theme F: `useOllamaKey` is a marker, never a value — the renderer
 * cannot read the vault (see `PtyCreateRequest`'s own doc comment), so it
 * asks main to substitute the real `ollama.apiKey` for the recipe's
 * `ANTHROPIC_AUTH_TOKEN` sentinel (`'ollama'`, from `OLLAMA_LOCAL_AUTH_TOKEN`)
 * right here — the one place both the broker and inproc paths merge env, and
 * the last thing that touches it before it reaches a real process. Only
 * `ANTHROPIC_AUTH_TOKEN` is resolved: `ollamaLaunchRecipe`'s copilot case
 * does not thread its `authToken` param through to `COPILOT_PROVIDER_API_KEY`
 * (a separate, pre-existing gap in Theme H's own recipe table, not this
 * marker's job to paper over). Council and workflow launches run in main
 * already and resolve the key directly into `resolveAgentLaunch`'s
 * `authToken` param instead — no marker needed there.
 */
async function withResolvedOllamaKey(
  env: Record<string, string> | undefined,
  useOllamaKey: boolean | undefined,
): Promise<Record<string, string> | undefined> {
  if (!useOllamaKey || !env || !('ANTHROPIC_AUTH_TOKEN' in env)) return env;
  const apiKey = await ports().readOllamaApiKey();
  if (!apiKey) return env;
  return { ...env, ANTHROPIC_AUTH_TOKEN: apiKey };
}

export async function createPty(options: {
  sessionId: string;
  kind?: string | undefined;
  cwd: string;
  cols: number;
  rows: number;
  agentId?: string | undefined;
  initialInput?: string | undefined;
  /** Per-session env overrides (Phase 96 Theme H) — merged in last, so these always win. */
  env?: Record<string, string> | undefined;
  /** See {@link withResolvedOllamaKey} (Phase 96 Theme F). */
  useOllamaKey?: boolean | undefined;
  /**
   * Phase 121 Theme E: run under a Seatbelt profile. Unset follows Settings ▸ Agents ▸ "Confine new
   * sessions"; `true` fails closed when confinement is unavailable, `false` opts out. Never on the wire
   * from the renderer: main decides.
   */
  confine?: boolean | undefined;
}): Promise<CreateResult> {
  const confinement = ports().confinement();
  const confined = (await confinement?.prepare(options.sessionId, options.cwd, options.confine)) ?? null;
  if (confined && !confined.ok) return { ok: false, message: confined.message };
  const result = await createPtyUnconfined(options, confined?.ok ? confined.profile : undefined);
  if (confined?.ok) {
    if (result.ok) {
      const pid = sessions.get(result.ptyId)?.pid ?? result.pid;
      if (pid !== undefined) confinement?.track(options.sessionId, pid);
      const off = onSessionExit((sessionId) => {
        if (sessionId !== options.sessionId) return;
        off();
        confined.release();
      });
    } else {
      confined.release();
    }
  }
  return result.ok && confined?.ok ? { ...result, confined: true } : result;
}

async function createPtyUnconfined(options: {
  sessionId: string;
  kind?: string | undefined;
  cwd: string;
  cols: number;
  rows: number;
  agentId?: string | undefined;
  initialInput?: string | undefined;
  env?: Record<string, string> | undefined;
  useOllamaKey?: boolean | undefined;
}, confineProfile: string | undefined): Promise<CreateResult> {
  const keyEnv = await agentKeyEnv(options.kind, options.agentId, options.useOllamaKey, ports().readAgentApiKey);
  // The session's own env wins over the vault's key: an explicit per-session override is deliberate.
  const resolvedEnv = await withResolvedOllamaKey(
    Object.keys(keyEnv).length > 0 ? { ...keyEnv, ...options.env } : options.env,
    options.useOllamaKey,
  );

  if (brokerClient && brokerClient.getStatus().mode === 'broker' && brokerClient.isAlive()) {
    const result = await brokerClient.createPty({
      ...options,
      ...(confineProfile ? { confine: { profile: confineProfile } } : {}),
      env: {
        // Never inherit the session markers of an agent that happened to launch Studio.
        ...scrubHostAgentEnv(process.env),
        COLORTERM: 'truecolor',
        TERM_PROGRAM: 'midnite-studio',
        GIT_TERMINAL_PROMPT: '1',
        ...agentFingerprintEnv(options.kind, options.sessionId, options.agentId),
        ...resolvedEnv,
      } as Record<string, string>,
    });

    if (result.ok && confineProfile && !result.confined) {
      // A broker that did not honour the profile is a broker that ran the shell bare: end it, fail closed.
      void brokerClient.killPty(result.ptyId);
      return { ok: false, message: 'The terminal backend did not confine this session, so it was ended.' };
    }
    if (result.ok) {
      sessions.set(result.ptyId, {
        ptyId: result.ptyId,
        sessionId: options.sessionId,
        pid: result.pid,
        cols: options.cols,
        rows: options.rows,
        // A pty this call just created is always on the primary — `createPty`
        // has no legacy-peer branch (see `broker-client.ts`'s own `createPty`).
        legacy: false,
        cwd: options.cwd,
        owner: null,
      });
      sessionIdByPty.set(result.ptyId, options.sessionId);
      agentWatcher?.track(result.ptyId, result.pid, options.agentId ?? null);
      return { ok: true, ptyId: result.ptyId, pid: result.pid };
    }
    return { ok: false, message: result.message };
  }

  // Fallback to inproc
  const inprocRes = ports().inproc.createPty(
    { ...options, env: resolvedEnv, ...(confineProfile ? { confine: { profile: confineProfile } } : {}) },
    (ptyId, bytes) => {
      noteActivity(ptyId, bytes);
      ptyDataListeners.get(ptyId)?.(bytes);
      emitPtyOutput(ptyId, bytes);
      for (const win of subscribersFor(ptyId)) {
        win.webContents.send(EVENT_CHANNELS.ptyData, { ptyId, data: bytes });
      }
    },
    (ptyId, exitCode, signal) => {
      // The inproc path has the sessionId in scope — no map lookup to race.
      notifySessionExit(options.sessionId, exitCode);
      disposeActivity(ptyId);
      ptyExitListeners.get(ptyId)?.(exitCode, signal);
      offPty(ptyId);
      for (const win of subscribersFor(ptyId)) {
        win.webContents.send(EVENT_CHANNELS.ptyExit, {
          ptyId,
          exitCode,
          ...(signal === undefined ? {} : { signal }),
        });
      }
      dropPtySubscribers(ptyId);
    },
  );

  return inprocRes;
}

export function writePty(ptyId: string, data: string): void {
  agentWatcher?.noteInput?.(ptyId, data);
  for (const observer of ptyInputObservers) {
    try {
      observer(ptyId, data);
    } catch {
      // An observer must never break a terminal.
    }
  }
  if (brokerClient && brokerClient.getStatus().mode === 'broker' && brokerClient.isAlive()) {
    brokerClient.writePty(ptyId, data);
  } else {
    ports().inproc.writePty(ptyId, data);
  }
}

export function resizePty(ptyId: string, cols: number, rows: number): void {
  const session = sessions.get(ptyId);
  if (session) {
    session.cols = Math.max(1, cols);
    session.rows = Math.max(1, rows);
  }
  if (brokerClient && brokerClient.getStatus().mode === 'broker' && brokerClient.isAlive()) {
    void brokerClient.resizePty(ptyId, cols, rows);
  } else {
    ports().inproc.resizePty(ptyId, cols, rows);
  }
}

export function sessionIdFor(ptyId: string): string | undefined {
  if (brokerClient && brokerClient.getStatus().mode === 'broker') {
    return sessionIdByPty.get(ptyId);
  }
  return ports().inproc.sessionIdFor(ptyId);
}

export function livePtyFor(
  sessionId: string,
): { ptyId: string; pid: number; cols: number; rows: number; legacy: boolean } | null {
  if (brokerClient && brokerClient.getStatus().mode === 'broker') {
    for (const session of sessions.values()) {
      if (session.sessionId === sessionId) {
        return {
          ptyId: session.ptyId,
          pid: session.pid,
          cols: session.cols,
          rows: session.rows,
          legacy: session.legacy,
        };
      }
    }
    return null;
  }
  return ports().inproc.livePtyFor(sessionId);
}

/**
 * Every pty a connected broker holds — the primary's and every legacy peer's — so the session list can
 * recover one whose row `terminals.json` lost. Broker mode only: an in-process pty dies with this process,
 * so it can never outlive its row.
 */
export function liveBrokerSessions(): {
  sessionId: string;
  ptyId: string;
  pid: number;
  cols: number;
  rows: number;
  cwd: string;
  legacy: boolean;
  owner: string | null;
}[] {
  if (!brokerClient || brokerClient.getStatus().mode !== 'broker') return [];
  return [...sessions.values()].map((s) => ({ ...s }));
}

export function activePtyPids(): number[] {
  if (brokerClient && brokerClient.getStatus().mode === 'broker') {
    return [...sessions.values()].map((s) => s.pid);
  }
  return ports().inproc.activePtyPids();
}

/**
 * Maps root PIDs of active PTY sessions to human-readable terminal labels
 * (Phase 85 Theme E).
 */
export function getPtySessionOwners(): Map<number, string> {
  if (brokerClient && brokerClient.getStatus().mode === 'broker') {
    const result = new Map<number, string>();
    for (const session of sessions.values()) {
      result.set(session.pid, `Terminal: ${session.sessionId.slice(0, 8)}`);
    }
    return result;
  }
  return ports().inproc.ptySessionOwners();
}

export function killPty(ptyId: string): void {
  const killedSessionId = sessionIdByPty.get(ptyId);
  if (killedSessionId !== undefined) for (const hook of ptyKilledHooks) hook(killedSessionId);
  sessions.delete(ptyId);
  sessionIdByPty.delete(ptyId);
  agentWatcher?.untrack(ptyId);
  disposeActivity(ptyId);

  if (brokerClient && brokerClient.getStatus().mode === 'broker' && brokerClient.isAlive()) {
    void brokerClient.killPty(ptyId);
  } else {
    ports().inproc.killPty(ptyId);
  }
}

/**
 * Detach from broker on window close / quit without killing backend sessions.
 * In inproc mode, kills pty processes.
 */
export function detachAll(): void {
  if (brokerClient && brokerClient.getStatus().mode === 'broker') {
    void brokerClient.disconnect();
  } else {
    ports().inproc.killAllPtys();
  }
}

export function ptySessionCount(): number {
  if (brokerClient && brokerClient.getStatus().mode === 'broker') {
    return sessions.size;
  }
  return ports().inproc.ptySessionCount();
}
