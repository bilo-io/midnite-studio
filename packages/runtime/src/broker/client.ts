import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import * as net from 'node:net';
import { basename, join } from 'node:path';

import type { RuntimeAppId } from '../app-id';
import {
  createFrameDecoder,
  encodeControl,
  encodeData,
  PROTOCOL,
  type ControlMessage,
  type ControlReply,
  type Frame,
} from './protocol';
import { readSocketToken, removeSocketToken, writeSocketToken } from '../security/socket-token';
import { brokerSocketName, fingerprintFile, isSocketPathTooLong } from './socket-name';
import { createQueuedSocketWriter, type QueuedSocketWriter } from './socket-write-queue';
import { isPidAlive, staleBrokerFiles, type BrokerDirEntry } from './stale-files';

/**
 * The pty broker client — `desktop/src/main/broker-client.ts` until Phase 113
 * Theme D moved it into the runtime, so that every app process attaches to
 * the runtime's one broker through the same code (see `service.ts`).
 *
 * Moved, not rewritten: the connect/spawn/legacy/stale logic below is the
 * code that was in desktop, line for line. What changed is only where its
 * inputs come from. Everything it used to derive from Studio — `__dirname`
 * for the broker script, `userData` for the socket directory, desktop's log
 * rotation — is now an explicit {@link BrokerIdentity} field or an injected
 * function, because "whose broker is this" is the runtime's answer to give,
 * not whichever app happens to be asking. Studio's
 * `desktop/src/main/broker-client.ts` is the binding that fills them in
 * exactly as before, and its test suite runs against this code unchanged.
 *
 * Electron-free and node-pty-free: the broker *server* (which loads node-pty)
 * stays in desktop's bundle; this side only speaks the socket protocol.
 */

export type BrokerStatus = {
  mode: 'broker' | 'inproc';
  reason?: string;
};

/**
 * Which broker a client belongs to. Two clients with the same identity reach
 * the same broker process — that is what makes it one broker for every app.
 */
export type BrokerIdentity = {
  /** The directory holding broker sockets and the broker's log (Studio: `<userData>/broker`). */
  brokerDir: string;
  /** Handed to the broker as `--user-data`; where it keeps scrollback (Studio: `userData`). */
  dataDir: string;
  /** The runtime's version — part of the socket name. */
  appVersion: string;
  isPackaged: boolean;
  /** The bundled broker entry the client spawns, already resolved out of `app.asar`. */
  brokerScriptPath: string;
  /**
   * Fingerprint of the build this client belongs to; defaults to a content
   * hash of {@link brokerScriptPath}. Part of the socket name — see
   * {@link brokerSocketName} for why.
   */
  buildId?: string;
};

export type BrokerClientOptions = BrokerIdentity & {
  log?: (message: string) => void;
  spawnBrokerProcess?: (scriptPath: string, args: string[], logFd: number) => ChildProcess;
  connectSocket?: (path: string) => net.Socket;
  spawnMaxAttempts?: number;
  spawnConnectTimeoutMs?: number;
  /**
   * Rotate the broker's log before a spawn opens it (Phase 65 Theme A); the
   * composer passes its log sink's `capFile`. Omitted, the log is not capped.
   */
  capLogFile?: (directory: string, fileName: string, maxBytes: number, generations: number) => void;
  /**
   * `host` (the default) owns the broker: it spawns one when none answers, retires a stale one and
   * shuts down empty legacy peers. A `guest` is another app attached to a broker it did not start
   * (`attachSharedBroker`): it connects to {@link socketPath} and to any live peer in `brokerDir`,
   * and never spawns, retires, unlinks or shuts down — a guest that tidied up would stop the host's
   * own broker the first time it found it empty. It may create a session on the host's broker (stamped
   * with {@link appId}) and kill only the sessions stamped with its own id; the broker server enforces
   * both (`desktop/src/broker/server.ts`), this client only avoids asking.
   */
  role?: 'host' | 'guest';
  /** Which app this connection speaks for — declared in `hello`, the `owner` of what it creates. */
  appId?: RuntimeAppId;
  /** The socket to connect to, overriding the name derived from version and build — a guest's. */
  socketPath?: string;
};

/** What a guest's `createPty` says when no host broker is reachable — it never starts one itself. */
export const GUEST_NO_SHARED_BROKER = 'No shared terminal broker is running — open Midnite Studio to start one.';

export type BrokerSessionInfo = {
  ptyId: string;
  sessionId: string;
  pid: number;
  cols: number;
  rows: number;
  cwd: string;
  /**
   * Whether the peer that answered `list` for this session is a legacy
   * broker (an older build's, kept reachable only until its sessions end —
   * see {@link brokerSocketName}) rather than the current primary.
   *
   * Stamped here, not read off the wire: the broker server has no concept of
   * "legacy," that is purely this client's view of which peer answered. A
   * session with `legacy: true` is real and still running — it is what lets
   * `listTerminals()` (`terminal-service.ts`) tell main's `livePtyFor` to mark
   * it so, which the renderer's `sessionPhase` reads as `asleep` rather than
   * offering a live pane over a process the current build no longer owns.
   */
  legacy: boolean;
  /**
   * The app id the session was created as, read off the wire — `null` from a broker that predates
   * owners or a creator that named none. A guest may kill a session only when this is its own id.
   */
  owner: string | null;
};

export type BrokerClient = {
  init: () => Promise<void>;
  getStatus: () => BrokerStatus;
  createPty: (options: {
    sessionId: string;
    cwd: string;
    cols: number;
    rows: number;
    env: Record<string, string>;
    initialInput?: string | undefined;
    /** Spawn under `sandbox-exec -f <profile>` (Phase 121 Theme E). */
    confine?: { profile: string } | undefined;
  }) => Promise<{ ok: true; ptyId: string; pid: number; confined: boolean } | { ok: false; message: string }>;
  writePty: (ptyId: string, data: string) => void;
  resizePty: (ptyId: string, cols: number, rows: number) => Promise<boolean>;
  killPty: (ptyId: string) => Promise<boolean>;
  listSessions: () => Promise<BrokerSessionInfo[]>;
  /**
   * Look in the broker dir again for live brokers this client is not yet connected to — one retired or
   * re-bound since boot — and adopt them as legacy peers. Resolves with how many it adopted.
   */
  rescanPeers: () => Promise<number>;
  /**
   * The socket paths of every broker this client is connected to right now, primary first — what the
   * lost-process inventory (Phase 148 Theme B) reads to tell a reachable broker from one nothing reaches.
   * Optional so a hand-rolled fake client need not carry it.
   */
  peerPaths?: () => string[];
  /**
   * The pid the current primary broker reported in its `hello` reply, or `null` with no live primary
   * (or one too old to report it). The kill guard refuses it whatever the inventory classifier says.
   */
  primaryPid?: () => number | null;
  /**
   * Whether a connected broker still runs this pty. Turns false on its exit and when that broker's socket
   * closes, so a `pid` from an earlier listing is still the pty's shell while this holds.
   */
  serves: (ptyId: string) => boolean;
  snapshot: (sessionId: string) => Promise<Uint8Array>;
  /** Tell the broker to drop its own `scrollbackBySession` entries — Phase 45 Theme C. */
  forgetScrollback: (sessionIds: string[]) => void;
  flush: () => Promise<void>;
  disconnect: () => Promise<void>;
  onData: (listener: (ptyId: string, bytes: Uint8Array) => void) => () => void;
  onExit: (listener: (ptyId: string, exitCode: number, signal?: number | undefined) => void) => () => void;
  isAlive: () => boolean;
};

/** One connected broker process: the primary that takes new ptys, or a legacy one serving out its old ones. */
type Peer = {
  path: string;
  socket: net.Socket;
  legacy: boolean;
  /** The broker's own pid, from its `hello` reply; `null` when it did not report one. */
  pid: number | null;
  /** ptyIds this broker owns, from `list` and `create`, minus `exit`. */
  ptys: Set<string>;
  /**
   * Queues `writePty` input frames while this peer's socket is backpressured
   * (Phase 51 Theme F) — set in `attach()`, disposed on `'close'`. `control`
   * frames (`sendRequest`, `broadcastControl`'s own equivalent here) stay
   * direct `socket.write()` calls: they are low-volume and, for `create`,
   * already round-trip-awaited, so there is nothing for a queue to protect.
   */
  inputQueue: QueuedSocketWriter;
};

/** The broker's own stdout log: 2 MB × 2 generations, checked at spawn. */
const BROKER_LOG_MAX_BYTES = 2 * 1024 * 1024;
const BROKER_LOG_GENERATIONS = 2;

/** Bytes of queued-but-unsent pty input a backpressured peer may hold before the oldest is dropped. */
const INPUT_QUEUE_CAP_BYTES = 8 * 1024 * 1024;

/** Open one client connection on a broker identity. Apps go through `service.ts`'s `attach`. */
export function openBrokerClient(deps: BrokerClientOptions): BrokerClient {
  const {
    brokerDir,
    dataDir,
    appVersion,
    isPackaged,
    log = () => {},
    spawnBrokerProcess,
    connectSocket = (p) => net.connect(p),
  } = deps;

  function getBrokerScript(): string {
    return deps.brokerScriptPath;
  }

  const guest = deps.role === 'guest';
  const buildId = deps.buildId ?? (guest ? 'guest' : fingerprintFile(getBrokerScript()));
  const socketPath = deps.socketPath ?? join(brokerDir, brokerSocketName(appVersion, buildId, isPackaged));
  const socketName = basename(socketPath);
  const logPath = join(brokerDir, `${appVersion}${isPackaged ? '' : '-dev'}.log`);

  let status: BrokerStatus = { mode: 'broker' };
  let primary: Peer | null = null;
  const legacy = new Map<string, Peer>();
  let legacyKeySeq = 0;

  /** Which broker owns each pty and each session — the routing table for everything below. */
  const ptyOwner = new Map<string, Peer>();
  const sessionOwner = new Map<string, Peer>();
  const ptySession = new Map<string, string>();
  /** The app each pty was created as, from `list` and `create` — a guest kills only its own. */
  const ptyApp = new Map<string, string | null>();

  let nextRequestId = 1;
  const pendingRequests = new Map<
    number,
    {
      resolve: (value: ControlReply) => void;
      reject: (err: Error) => void;
      timeout: NodeJS.Timeout;
    }
  >();

  const dataListeners = new Set<(ptyId: string, bytes: Uint8Array) => void>();
  const exitListeners = new Set<(ptyId: string, exitCode: number, signal?: number) => void>();

  function defaultSpawnBroker(scriptPath: string, args: string[], logFd: number): ChildProcess {
    // Pty broker carve-out: hosts interactive terminals which must inherit the user's ambient locale.
    return spawn(process.execPath, [scriptPath, ...args], {
      detached: true,
      stdio: ['ignore', logFd, logFd],
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
      },
    });
  }

  function peers(): Peer[] {
    return [...(primary ? [primary] : []), ...legacy.values()];
  }

  async function sendRequest<T extends ControlReply = ControlReply>(
    msg: ControlMessage & { id?: number },
    timeoutMs = 5000,
    target: Peer | null = primary,
  ): Promise<T> {
    if (!target || target.socket.destroyed) {
      throw new Error('Broker socket not connected');
    }

    const id = nextRequestId++;
    msg.id = id;

    return new Promise<T>((resolve, reject) => {
      const timeout = setTimeout(() => {
        pendingRequests.delete(id);
        reject(new Error(`Broker request ${msg.t} timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      pendingRequests.set(id, {
        resolve: resolve as (value: ControlReply) => void,
        reject,
        timeout,
      });

      try {
        target.socket.write(encodeControl(msg));
      } catch (err) {
        clearTimeout(timeout);
        pendingRequests.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  function forgetPty(ptyId: string): void {
    const owner = ptyOwner.get(ptyId);
    owner?.ptys.delete(ptyId);
    ptyOwner.delete(ptyId);
    const sessionId = ptySession.get(ptyId);
    ptySession.delete(ptyId);
    ptyApp.delete(ptyId);
    if (sessionId !== undefined && sessionOwner.get(sessionId) === owner) sessionOwner.delete(sessionId);
  }

  function recordPty(peer: Peer, ptyId: string, sessionId: string, app: string | null): void {
    ptyApp.set(ptyId, app);
    peer.ptys.add(ptyId);
    ptyOwner.set(ptyId, peer);
    ptySession.set(ptyId, sessionId);
    sessionOwner.set(sessionId, peer);
  }

  /**
   * Ask a legacy broker to go away once it has nothing left to serve. Without
   * this it would live forever: our own connection counts as a client, so its
   * idle exit never fires.
   */
  function retireLegacy(peer: Peer): void {
    // A guest never shuts a broker down: it did not start it, and "empty" is the host's call.
    if (guest || !legacy.has(peer.path)) return;
    legacy.delete(peer.path);
    log(`[broker] legacy broker at ${peer.path} has no sessions left, shutting it down`);
    try {
      peer.socket.write(encodeControl({ t: 'shutdown', id: nextRequestId++ }), () => peer.socket.destroy());
    } catch {
      peer.socket.destroy();
    }
  }

  function handleIncomingFrame(peer: Peer, frame: Frame): void {
    if (frame.type === 0x00) {
      const msg = frame.message;
      if (msg.t === 'reply' && msg.id !== undefined) {
        const pending = pendingRequests.get(msg.id);
        if (pending) {
          clearTimeout(pending.timeout);
          pendingRequests.delete(msg.id);
          pending.resolve(msg);
        }
      } else if (msg.t === 'exit') {
        forgetPty(msg.ptyId);
        for (const l of exitListeners) {
          l(msg.ptyId, msg.exitCode, msg.signal);
        }
        if (peer.legacy && peer.ptys.size === 0) retireLegacy(peer);
      }
    } else if (frame.type === 0x01) {
      for (const l of dataListeners) {
        l(frame.ptyId, frame.data);
      }
    }
  }

  async function tryConnect(targetPath: string, timeoutMs: number): Promise<net.Socket> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const s = connectSocket(targetPath);

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          s.destroy();
          reject(new Error(`Connection to ${targetPath} timed out after ${timeoutMs}ms`));
        }
      }, timeoutMs);

      s.once('connect', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(s);
        }
      });

      s.once('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          s.destroy();
          reject(err);
        }
      });
    });
  }

  type Handshake = { stale: boolean; buildId: string | undefined; pid: number | null };

  /**
   * `hello` on a fresh socket; `null` on a protocol mismatch, a garbled reply,
   * or silence. A broker running code from before `stale`/`buildId` existed
   * answers without them, which reads as a healthy broker of unknown build —
   * exactly right for a legacy one.
   */
  async function attemptHandshake(s: net.Socket, timeoutMs = 1000, token: string | null = null): Promise<Handshake | null> {
    const decoder = createFrameDecoder();
    return new Promise((resolve) => {
      let settled = false;

      const finish = (result: Handshake | null): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        s.removeListener('data', onData);
        resolve(result);
      };

      const timer = setTimeout(() => finish(null), timeoutMs);

      const onData = (chunk: Buffer): void => {
        try {
          const frames = decoder.push(chunk);
          for (const f of frames) {
            if (f.type === 0x00 && f.message.t === 'reply' && f.message.id === 1) {
              if (f.message.ok !== true) {
                finish(null);
                return;
              }
              const reply = f.message as { stale?: unknown; buildId?: unknown; pid?: unknown };
              finish({
                stale: reply.stale === true,
                buildId: typeof reply.buildId === 'string' ? reply.buildId : undefined,
                pid: typeof reply.pid === 'number' && Number.isInteger(reply.pid) && reply.pid > 1 ? reply.pid : null,
              });
              return;
            }
          }
        } catch {
          finish(null);
        }
      };

      s.on('data', onData);

      try {
        s.write(
          encodeControl({
            t: 'hello',
            id: 1,
            protocol: PROTOCOL,
            appVersion,
            pid: process.pid,
            buildId,
            role: guest ? 'guest' : 'host',
            ...(deps.appId ? { appId: deps.appId } : {}),
            ...(token !== null ? { token } : {}),
          }),
        );
      } catch {
        finish(null);
      }
    });
  }

  /**
   * Connect and shake hands. `gone` means nothing is listening (`ECONNREFUSED` / `ENOENT`) — the
   * only outcome that proves a socket file is dead. A timeout or a failed handshake is
   * `unreachable`: a busy broker looks exactly like that, and unlinking its file would strand it.
   */
  async function probeExisting(
    path: string,
    connectTimeoutMs: number,
  ): Promise<
    { kind: 'live'; socket: net.Socket; handshake: Handshake } | { kind: 'gone' } | { kind: 'unreachable' }
  > {
    let s: net.Socket;
    try {
      s = await tryConnect(path, connectTimeoutMs);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      return code === 'ECONNREFUSED' || code === 'ENOENT' ? { kind: 'gone' } : { kind: 'unreachable' };
    }
    const handshake = await attemptHandshake(s, 1000, readSocketToken(path));
    if (!handshake) {
      s.destroy();
      return { kind: 'unreachable' };
    }
    return { kind: 'live', socket: s, handshake };
  }

  /** Connect and shake hands, or `null` (with the socket destroyed) if either fails. */
  async function connectExisting(
    path: string,
    connectTimeoutMs: number,
  ): Promise<{ socket: net.Socket; handshake: Handshake } | null> {
    const r = await probeExisting(path, connectTimeoutMs);
    return r.kind === 'live' ? { socket: r.socket, handshake: r.handshake } : null;
  }

  function attach(peer: Peer): void {
    const decoder = createFrameDecoder();

    peer.socket.on('data', (chunk) => {
      try {
        const frames = decoder.push(chunk);
        for (const frame of frames) {
          handleIncomingFrame(peer, frame);
        }
      } catch (err) {
        log(`[broker] decoder error: ${err instanceof Error ? err.message : String(err)}`);
      }
    });

    peer.socket.on('close', () => {
      log(`[broker] ${peer.legacy ? 'legacy ' : ''}broker socket closed (${peer.path})`);
      if (primary === peer) primary = null;
      legacy.delete(peer.path);
      peer.inputQueue.dispose();
      for (const ptyId of [...peer.ptys]) forgetPty(ptyId);
    });

    peer.socket.on('error', (err) => {
      log(`[broker] socket error: ${err.message}`);
    });
  }

  function inputQueueFor(socket: net.Socket): QueuedSocketWriter {
    return createQueuedSocketWriter(socket, {
      capBytes: INPUT_QUEUE_CAP_BYTES,
      onOverflow: (droppedBytes) =>
        log(`[broker] input queue overflow: dropped ${droppedBytes} bytes of unsent pty input`),
    });
  }

  function adoptPrimary(socket: net.Socket, pid: number | null): Peer {
    const peer: Peer = {
      path: socketPath,
      socket,
      legacy: false,
      pid,
      ptys: new Set(),
      inputQueue: inputQueueFor(socket),
    };
    primary = peer;
    attach(peer);
    return peer;
  }

  function adoptLegacy(path: string, socket: net.Socket, pid: number | null): Peer {
    const peer: Peer = {
      path,
      socket,
      legacy: true,
      pid,
      ptys: new Set(),
      inputQueue: inputQueueFor(socket),
    };
    legacy.set(path, peer);
    attach(peer);
    return peer;
  }

  /**
   * The stale primary stops taking new ptys but keeps serving the ones it has.
   *
   * It is asked to `retire` FIRST — to close its listener and move to a
   * `-retired-<pid>` path — and only then is a fresh broker spawned on the
   * original path. The order is load-bearing: Node unlinks a Unix socket's file
   * when the server that bound it closes, so a stale broker that closed *after*
   * the successor bound the same path would delete the successor's socket.
   * Retiring also leaves the old broker reachable by the next app start, which
   * finds `-retired-` sockets like any other legacy `.sock`.
   */
  async function retireStalePrimary(): Promise<void> {
    if (guest || !primary) return;
    const peer = primary;
    primary = null;
    peer.legacy = true;
    try {
      const reply = await sendRequest({ t: 'retire' }, 5000, peer);
      const retiredPath = reply.ok ? reply['socketPath'] : undefined;
      if (typeof retiredPath === 'string') {
        peer.path = retiredPath;
      } else {
        log(`[broker] stale broker declined to retire; its socket path will be taken over`);
        peer.path = `${peer.path}#${++legacyKeySeq}`;
      }
    } catch (err) {
      log(`[broker] retire failed: ${err instanceof Error ? err.message : String(err)}`);
      peer.path = `${peer.path}#${++legacyKeySeq}`;
    }
    legacy.set(peer.path, peer);
    if (peer.ptys.size === 0) retireLegacy(peer);
  }

  /** Spawn a broker on `socketPath` and adopt it as primary; `false` after every attempt fails. */
  async function spawnFresh(): Promise<boolean> {
    if (guest) return false;
    const spawner = spawnBrokerProcess ?? defaultSpawnBroker;
    const script = getBrokerScript();
    const args = [
      '--socket',
      socketPath,
      '--user-data',
      dataDir,
      '--version',
      appVersion,
      '--build-id',
      buildId,
    ];

    let logFd = 1;
    try {
      /*
        Capped before it is opened — Phase 65 Theme A.

        This is the one file in the repo that has grown without bound: it is
        opened `'a'` and handed to a DETACHED child that outlives every reload,
        window close and relaunch of the app, so nothing has ever truncated it.
        Spawn is the only moment no writer holds it, which is why the check is
        here and not on a timer. Same rotate helper as the main sink, because
        "one sink rather than two" is the instruction this phase is following
        and a second unbounded file is exactly what that phrase is about.
      */
      deps.capLogFile?.(brokerDir, basename(logPath), BROKER_LOG_MAX_BYTES, BROKER_LOG_GENERATIONS);
      logFd = openSync(logPath, 'a');
    } catch {
      // Use stdout
    }

    /*
      Phase 115 Theme E: the broker's secret, written (0600) before the child exists so it is there when the
      child reads it at start. Only a fresh spawn mints one — connecting to a live broker reads the file it
      already has — and a retired stale primary's was copied to its new path before this point.
    */
    try {
      writeSocketToken(socketPath);
    } catch (err) {
      log(`[broker] could not write the socket token: ${err instanceof Error ? err.message : String(err)}`);
    }

    const maxAttempts = deps.spawnMaxAttempts ?? 3;
    const connectTimeout = deps.spawnConnectTimeoutMs ?? 2000;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        log(`[broker] spawning broker attempt ${attempt}/${maxAttempts}`);
        const child = spawner(script, args, logFd);
        child.unref?.();

        // Retry connect every 50ms up to connectTimeout
        const deadline = Date.now() + connectTimeout;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 50));
          const found = await connectExisting(socketPath, 300);
          if (found) {
            adoptPrimary(found.socket, found.handshake.pid);
            log(`[broker] spawned and connected successfully on ${socketPath}`);
            return true;
          }
        }
      } catch (err) {
        log(`[broker] spawn attempt ${attempt} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    log(`[broker] failed to start broker after ${maxAttempts} attempts`);
    return false;
  }

  /** `list` one broker and record what it owns. */
  async function syncPeerSessions(peer: Peer): Promise<BrokerSessionInfo[]> {
    try {
      const reply = await sendRequest({ t: 'list' }, 5000, peer);
      const raw =
        (reply.ok
          ? (reply['sessions'] as (Omit<BrokerSessionInfo, 'legacy' | 'owner'> & { owner?: unknown })[] | undefined)
          : undefined) ?? [];
      // The wire reply carries no `legacy` bit — the server doesn't know it
      // is a legacy peer, only this client does, from which `Peer` answered.
      // `owner` is absent from a broker that predates it: that reads as nobody's.
      const list = raw.map((s) => ({ ...s, legacy: peer.legacy, owner: typeof s.owner === 'string' ? s.owner : null }));
      for (const s of list) recordPty(peer, s.ptyId, s.sessionId, s.owner);
      return list;
    } catch {
      return [];
    }
  }

  /**
   * Every other `.sock` in the broker dir is a broker from another build — a
   * previous install, or a retired one from this build. Adopt the live ones so
   * their terminals reattach; unlink the dead ones; shut down the empty ones.
   */
  async function runLegacyProbe(): Promise<number> {
    let adopted = 0;
    try {
      if (!existsSync(brokerDir)) return 0;
      const entries = readdirSync(brokerDir);
      for (const entry of entries) {
        if (!entry.endsWith('.sock') || entry === socketName) continue;
        const legacyPath = join(brokerDir, entry);
        // Already connected (a rescan after boot, or the primary that retired to this path itself).
        if (legacy.has(legacyPath) || primary?.path === legacyPath) continue;
        const probe = await probeExisting(legacyPath, 500);
        if (probe.kind !== 'live') {
          // Only a refused or missing socket is dead. A timeout is a busy broker: leave its file be,
          // or its sessions become unreachable for good. Unlinking is the host's job, never a guest's.
          if (guest || probe.kind === 'unreachable') continue;
          try {
            unlinkSync(legacyPath);
          } catch {
            // Ignore
          }
          removeSocketToken(legacyPath);
          continue;
        }
        const peer = adoptLegacy(legacyPath, probe.socket, probe.handshake.pid);
        const list = await syncPeerSessions(peer);
        log(`[broker] connected to legacy broker at ${legacyPath} (${list.length} session(s))`);
        if (list.length === 0) retireLegacy(peer);
        else adopted++;
      }
      if (!guest) removeStaleBrokerFiles();
    } catch {
      // Ignore
    }
    return adopted;
  }

  /** One probe at a time: overlapping rescans share it instead of connecting to a peer twice. */
  let probing: Promise<number> | null = null;
  function probeLegacyBrokers(): Promise<number> {
    probing ??= runLegacyProbe().finally(() => {
      probing = null;
    });
    return probing;
  }

  /** Delete the pid and token files no live broker owns — see `stale-files.ts`. Host only. */
  function removeStaleBrokerFiles(): void {
    const entries: BrokerDirEntry[] = [];
    for (const name of readdirSync(brokerDir)) {
      if (!name.endsWith('.sock.pid') && !name.endsWith('.sock.token') && !name.endsWith('.sock')) continue;
      try {
        const path = join(brokerDir, name);
        const pid = name.endsWith('.pid') ? Number.parseInt(readFileSync(path, 'utf8').trim(), 10) : NaN;
        entries.push({ name, mtimeMs: statSync(path).mtimeMs, pid: Number.isInteger(pid) ? pid : null });
      } catch {
        // Gone between the listing and the stat — nothing to clean.
      }
    }
    const stale = staleBrokerFiles(entries, {
      ownSocketName: socketName,
      isPidAlive,
      now: Date.now(),
    });
    let removed = 0;
    for (const name of stale) {
      try {
        unlinkSync(join(brokerDir, name));
        removed++;
      } catch {
        // Already gone.
      }
    }
    if (removed > 0) log(`[broker] removed ${removed} stale broker file(s) from dead brokers`);
  }

  async function connectOrSpawn(): Promise<boolean> {
    if (process.env['MSTUDIO_PTY_INPROC'] === '1') {
      status = { mode: 'inproc', reason: 'MSTUDIO_PTY_INPROC=1' };
      return false;
    }

    if (isSocketPathTooLong(socketPath)) {
      status = { mode: 'inproc', reason: 'socket path too long' };
      log(`[broker] socket path too long (${socketPath}), falling back to in-process`);
      return false;
    }

    if (guest) {
      // Attach to what the host runs — stale or not, its sessions are still served — or report none.
      const shared = await connectExisting(socketPath, 500);
      if (shared) {
        adoptPrimary(shared.socket, shared.handshake.pid);
        log(`[broker] attached to the shared broker on ${socketPath}`);
        return true;
      }
      status = { mode: 'inproc', reason: 'no shared terminal broker is running' };
      return false;
    }

    mkdirSync(brokerDir, { mode: 0o700, recursive: true });

    // Step 1: Try connecting to existing socket (1s handshake timeout per decision #3)
    const existing = await connectExisting(socketPath, 500);
    if (existing) {
      if (!existing.handshake.stale) {
        adoptPrimary(existing.socket, existing.handshake.pid);
        log(`[broker] connected to existing broker on ${socketPath}`);
        return true;
      }
      /*
        Same build, but the broker says it can no longer spawn — its bundle was
        replaced in place under it. Keep its sessions reachable as a legacy
        peer, have it step off the path, and start a fresh broker there.
      */
      log(`[broker] existing broker on ${socketPath} is stale, keeping its sessions and respawning`);
      adoptPrimary(existing.socket, existing.handshake.pid);
      await syncPeerSessions(primary!);
      await retireStalePrimary();
    }

    // Step 2: Spawn broker process, with up to 3 retries (decision #1)
    if (await spawnFresh()) return true;

    status = { mode: 'inproc', reason: 'failed to spawn or connect to broker' };
    log(`[broker] falling back to in-process`);
    return false;
  }

  return {
    async init(): Promise<void> {
      await connectOrSpawn();
      await probeLegacyBrokers();
    },

    rescanPeers: () => probeLegacyBrokers(),

    peerPaths: () => peers().filter((peer) => !peer.socket.destroyed).map((peer) => peer.path),

    primaryPid: () => (primary && !primary.socket.destroyed ? primary.pid : null),

    serves: (ptyId) => ptyOwner.get(ptyId)?.socket.destroyed === false,

    getStatus(): BrokerStatus {
      return status;
    },

    /** Something is reachable — the primary, or a legacy broker still serving old ptys. */
    isAlive(): boolean {
      return (primary !== null && !primary.socket.destroyed) || legacy.size > 0;
    },

    async createPty(options): Promise<{ ok: true; ptyId: string; pid: number; confined: boolean } | { ok: false; message: string }> {
      // A guest starts sessions only on the host's broker; it never spawns one of its own.
      if (guest && (!primary || primary.socket.destroyed)) return { ok: false, message: GUEST_NO_SHARED_BROKER };
      if (!primary && !(await spawnFresh())) {
        return { ok: false, message: 'The terminal backend is not running and could not be restarted.' };
      }

      const request = (): Promise<ControlReply> =>
        sendRequest({
          t: 'create',
          sessionId: options.sessionId,
          cwd: options.cwd,
          cols: options.cols,
          rows: options.rows,
          env: options.env,
          initialInput: options.initialInput,
          ...(options.confine ? { confine: options.confine } : {}),
        });

      try {
        let reply = await request();

        if (!reply.ok && reply.code === 'stale-broker') {
          /*
            The broker outlived its build (see broker/staleness.ts). Its
            existing ptys keep working through the demoted connection; new ones
            need a broker started from the bundle now on disk. One retry: if the
            respawn fails too, the user gets the broker's own explanation plus
            the one thing that always works.
          */
          log(`[broker] primary is stale: ${reply.message} — respawning`);
          await retireStalePrimary();
          if (await spawnFresh()) {
            reply = await request();
          } else {
            return { ok: false, message: `${reply.message} Restart Midnite Studio to start a fresh one.` };
          }
        }

        if (reply.ok) {
          const ptyId = reply['ptyId'] as string;
          if (primary) recordPty(primary, ptyId, options.sessionId, deps.appId ?? null);
          return { ok: true, ptyId, pid: reply['pid'] as number, confined: reply['confined'] === true };
        }
        return { ok: false, message: reply.message };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : String(err) };
      }
    },

    writePty(ptyId: string, data: string): void {
      const target = ptyOwner.get(ptyId) ?? primary;
      if (target && !target.socket.destroyed) {
        target.inputQueue.write(encodeData(ptyId, new TextEncoder().encode(data)));
      }
    },

    async resizePty(ptyId: string, cols: number, rows: number): Promise<boolean> {
      try {
        const reply = await sendRequest(
          {
            t: 'resize',
            ptyId,
            cols,
            rows,
          },
          5000,
          ptyOwner.get(ptyId) ?? primary,
        );
        return reply.ok === true;
      } catch {
        return false;
      }
    },

    async killPty(ptyId: string): Promise<boolean> {
      // Ending a session is its owner's call: a guest asks only for its own (the server refuses the
      // rest anyway). An older broker stamps no owner, so a guest never kills on one that cannot check.
      if (guest && (deps.appId === undefined || ptyApp.get(ptyId) !== deps.appId)) return false;
      try {
        const reply = await sendRequest({ t: 'kill', ptyId }, 5000, ptyOwner.get(ptyId) ?? primary);
        return reply.ok === true;
      } catch {
        return false;
      }
    },

    /** Every live pty across every connected broker, primary first. */
    async listSessions(): Promise<BrokerSessionInfo[]> {
      const all: BrokerSessionInfo[] = [];
      for (const peer of peers()) {
        if (peer.socket.destroyed) continue;
        all.push(...(await syncPeerSessions(peer)));
      }
      return all;
    },

    async snapshot(sessionId: string): Promise<Uint8Array> {
      // The broker holding the live pty has the freshest bytes; the primary can
      // still answer for a dead session from the scrollback it flushed to disk.
      const target = sessionOwner.get(sessionId) ?? primary;
      if (!target || target.socket.destroyed) return new Uint8Array(0);
      try {
        const reply = await sendRequest({ t: 'snapshot', sessionId }, 5000, target);
        if (reply.ok && reply['bytesBase64']) {
          return new Uint8Array(Buffer.from(reply['bytesBase64'] as string, 'base64'));
        }
      } catch {
        // Fall back to empty
      }
      return new Uint8Array(0);
    },

    /**
     * Fire-and-forget, no `id` — a reply with no id is dropped by
     * `handleIncomingFrame` above rather than mismatched, and this is cleanup
     * that already happened locally (`dropScrollback`'s caller has moved on);
     * nothing here should block on the broker's answer, only ask for it.
     * Grouped by owning peer, same as `snapshot`, since a legacy handover can
     * leave sessions split across brokers.
     */
    forgetScrollback(sessionIds: string[]): void {
      if (guest) return;
      const byTarget = new Map<Peer, string[]>();
      for (const sessionId of sessionIds) {
        const target = sessionOwner.get(sessionId) ?? primary;
        if (!target || target.socket.destroyed) continue;
        const list = byTarget.get(target) ?? [];
        list.push(sessionId);
        byTarget.set(target, list);
      }
      for (const [target, ids] of byTarget) {
        try {
          target.socket.write(encodeControl({ t: 'forget', sessionIds: ids }));
        } catch {
          // Ignore — a dead socket has nothing left to forget for.
        }
      }
    },

    async flush(): Promise<void> {
      for (const peer of peers()) {
        if (peer.socket.destroyed) continue;
        try {
          await sendRequest({ t: 'flush' }, 5000, peer);
        } catch {
          // Ignore
        }
      }
    },

    async disconnect(): Promise<void> {
      for (const peer of peers()) {
        if (!peer.socket.destroyed) {
          try {
            await sendRequest({ t: 'detach' }, 5000, peer);
          } catch {
            // Ignore
          }
          peer.socket.destroy();
        }
      }
      primary = null;
      legacy.clear();
      ptyOwner.clear();
      sessionOwner.clear();
      ptySession.clear();
      ptyApp.clear();
    },

    onData(listener: (ptyId: string, bytes: Uint8Array) => void): () => void {
      dataListeners.add(listener);
      return () => dataListeners.delete(listener);
    },

    onExit(listener: (ptyId: string, exitCode: number, signal?: number | undefined) => void): () => void {
      exitListeners.add(listener);
      return () => exitListeners.delete(listener);
    },
  };
}
