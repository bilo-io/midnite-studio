import { createHash } from 'node:crypto';

import { EVENT_CHANNELS, isLocalForgeHost, type Forge, type ForgeIssue, type ForgeProject, type ForgePull, type ForgeRun, type ForgeSubscriptionKind, type SyncStatusEvent } from '@midnite/studio-shared';

import { activeAccountFor } from './forge-accounts';
import { listIssues, listPulls, listRuns } from './github/gh-cli';
import { listProjects } from './github/gh-project';
import { adapterFor } from './registry';
import { repoForge, repoForges } from './repo-forge';

/** The two log levels the poller writes — the composer's logger, structurally. */
export type ForgePollerLogger = {
  info(message: string): void;
  error(message: string, err?: unknown): void;
};

/**
 * What only the composer knows about its windows (Phase 113 Theme O): whether
 * any is visible, the OS idle state, and how to reach the windows that have a
 * given repository open.
 */
export type ForgePollerWindows = {
  anyWindowVisible: () => boolean;
  idleState: () => 'active' | 'idle' | 'locked' | 'unknown';
  broadcastOnRepo: (repoId: string, channel: string, payload: unknown) => void;
};

/**
 * Interest-based forge polling (Phase 84 Theme C).
 *
 * Every forge query in `queries.ts` sits on a 60-second `staleTime` with no
 * push and no poll behind it — freshness is whatever navigation happens to
 * trigger. This is the missing push: a window subscribes a `{repoId, kind}`
 * pair while a forge view (Actions, Reviews, Issues, Projects, the status-bar
 * chip) is mounted; the last unsubscribe — including an implicit one from the
 * window closing — stops the poll. Zero subscribers costs zero `gh` calls,
 * which is what keeps a repo nobody is looking at out of the idle-CPU budget
 * `idle-cpu.mjs` asserts against (Theme J.4).
 *
 * Structured exactly like `fetch-scheduler.ts`: every external effect is
 * injected (`ForgePollerDeps`), so `forge-poller.test.ts` can drive the
 * subscription lifecycle, the clock and the poll result deterministically.
 * `index.ts` builds the one real instance with {@link createForgePoller}.
 */

export const FORGE_POLL_MS = 60_000;
/**
 * The local forge (Phase 119 Theme F) is polled this often instead: it is on this Mac, so a poll costs no API quota
 * and no network, and a push to it should show its run in seconds. A repository with a local forge ticks at this
 * interval; its other forges are still polled at most once per {@link FORGE_POLL_MS}.
 */
export const FORGE_LOCAL_POLL_MS = 15_000;

/** A local forge: Forgejo on a loopback host, the one Midnite Git runs. */
export const isLocalForge = (forge: Forge): boolean => forge.kind === 'forgejo' && isLocalForgeHost(forge.host);
export const FORGE_POLL_BACKOFF_BASE_MS = 30_000;
export const FORGE_POLL_BACKOFF_MAX_MS = 10 * 60_000;

/** Doubles the previous backoff (or starts at the base), capped at the ceiling. */
export function nextForgePollBackoffMs(previousMs: number): number {
  if (previousMs <= 0) return FORGE_POLL_BACKOFF_BASE_MS;
  return Math.min(previousMs * 2, FORGE_POLL_BACKOFF_MAX_MS);
}

/** A poll result's `error` text naming a rate limit, the one signal `gh`'s wrapped commands expose. */
export function looksRateLimited(message: string): boolean {
  return /rate limit|403/i.test(message);
}

/** C.3's "same visibility gate as B.2" — no `enabled` flag of its own: zero subscribers already means zero polling. */
export function computeForgePollGateOpen(input: {
  anyWindowVisible: boolean;
  idleState: 'active' | 'idle' | 'locked' | 'unknown';
}): boolean {
  if (!input.anyWindowVisible) return false;
  return input.idleState !== 'idle' && input.idleState !== 'locked';
}

/**
 * A compact projection per kind — ids plus whatever field a status change
 * shows up in, never titles or bodies. Deterministic (stable field order) so
 * two polls of an unchanged listing hash identically.
 */
export function forgeProjection(kind: ForgeSubscriptionKind, payload: {
  runs?: readonly ForgeRun[];
  pulls?: readonly ForgePull[];
  issues?: readonly ForgeIssue[];
  projects?: readonly ForgeProject[];
}): unknown {
  switch (kind) {
    case 'runs':
      return (payload.runs ?? []).map((run) => ({
        id: run.id,
        status: run.status,
        conclusion: run.conclusion,
        updatedAt: run.updatedAt,
      }));
    case 'pulls':
      return (payload.pulls ?? []).map((pull) => ({
        number: pull.number,
        state: pull.state,
        isDraft: pull.isDraft,
        reviewDecision: pull.reviewDecision,
        checks: pull.checks,
        mergedAt: pull.mergedAt,
        closedAt: pull.closedAt,
      }));
    case 'issues':
      return (payload.issues ?? []).map((issue) => ({
        number: issue.number,
        state: issue.state,
        updatedAt: issue.updatedAt,
      }));
    case 'projects':
      return (payload.projects ?? []).map((project) => ({
        id: project.id,
        number: project.number,
        title: project.title,
        closed: project.closed,
      }));
  }
}

/** A stable hash of a projection — order-sensitive, which is fine: `gh` lists in one consistent order per query. */
export function hashProjection(projection: unknown): string {
  return createHash('sha1').update(JSON.stringify(projection)).digest('hex');
}

export type PollOutcome =
  | { ok: true; hash: string }
  | { ok: false; message: string; rateLimited: boolean };

export type ForgePollerDeps = {
  now: () => number;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
  /** Same visibility/idle gate as `fetch-scheduler.ts`'s B.2 (C.3) — a paused tick is skipped, not a failure. */
  anyWindowVisible: () => boolean;
  idleState: () => 'active' | 'idle' | 'locked' | 'unknown';
  /** Resolve a repo's GitHub remote, or `null` when it has none. */
  resolveForge: (repoId: string) => Promise<Forge | null>;
  /**
   * Every forge of the repo, primary first (Phase 119 Theme F: an `origin` on GitHub and a `midnite` remote on the
   * local forge). When present it replaces `resolveForge`, and each forge is polled and hashed on its own.
   */
  resolveForges?: (repoId: string) => Promise<Forge[]>;
  /** Run the one `gh` listing this kind needs and hash a compact projection of it. */
  poll: (forge: Forge, kind: ForgeSubscriptionKind) => Promise<PollOutcome>;
  /** Ping every window subscribed to `{repoId, kind}` (narrowed further by repo via `broadcastToWindowsOnRepo`). */
  broadcastChanged: (repoId: string, kind: ForgeSubscriptionKind) => void;
  broadcastSyncStatus: (event: SyncStatusEvent) => void;
  log: ForgePollerLogger;
};

type KeyState = {
  repoId: string;
  kind: ForgeSubscriptionKind;
  subscribers: Set<number>;
  timer: unknown;
  /** The interval the timer runs at: {@link FORGE_POLL_MS}, or the local one once a local forge is seen. */
  intervalMs: number;
  /** Each forge's last hash, by `kind|host|owner|repo`. */
  hashes: Map<string, string>;
  /** When each remote (non-local) forge was last polled, so a fast tick polls it at most once a minute. */
  polledAt: Map<string, number>;
  /** Per-forge backoff on a repo with more than one forge, so a rate-limited GitHub never stalls the local forge. */
  forgeBackoff: Map<string, { ms: number; until: number }>;
  backoffMs: number;
  backoffUntil: number | null;
  lastError: string | null;
};

const keyOf = (repoId: string, kind: ForgeSubscriptionKind): string => `${repoId}::${kind}`;

/** A `{repoId, kind}` hash change, as handed to a non-window listener — see {@link ForgePoller.onChanged}. */
export type ForgeChangeListener = (repoId: string, kind: ForgeSubscriptionKind) => void;

/** Registered once, real at boot — see `index.ts`. Tests build their own. */
export class ForgePoller {
  private readonly keys = new Map<string, KeyState>();
  private readonly changeListeners = new Set<ForgeChangeListener>();

  constructor(private readonly deps: ForgePollerDeps) {}

  /**
   * A main-side (non-window) listener for "this repoId/kind's projection hash
   * changed" (Phase 97 Theme H's `trigger-scheduler.ts`) — the exact same
   * subscribe/interval/hash/backoff/visibility-gate machinery every window's
   * `EVENT_CHANNELS.forgeChanged` subscription already runs on, just also
   * notified here instead of only broadcast to `BrowserWindow`s. A caller
   * still has to `subscribe` a `{repoId, kind}` pair (with any reserved,
   * never-a-real-window id) for this to ever fire — zero subscribers still
   * costs zero polling, unchanged. Returns the unsubscribe function.
   */
  onChanged(listener: ForgeChangeListener): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  /** A window subscribes interest in one `{repoId, kind}` pair. */
  subscribe(repoId: string, kind: ForgeSubscriptionKind, windowId: number): void {
    const key = keyOf(repoId, kind);
    let state = this.keys.get(key);
    if (!state) {
      state = {
        repoId,
        kind,
        subscribers: new Set(),
        timer: null,
        intervalMs: FORGE_POLL_MS,
        hashes: new Map(),
        polledAt: new Map(),
        forgeBackoff: new Map(),
        backoffMs: 0,
        backoffUntil: null,
        lastError: null,
      };
      this.keys.set(key, state);
    }
    const wasEmpty = state.subscribers.size === 0;
    state.subscribers.add(windowId);
    if (wasEmpty) this.arm(key, state);
  }

  /** Drop one window's interest. The last one stops the poll entirely. */
  unsubscribe(repoId: string, kind: ForgeSubscriptionKind, windowId: number): void {
    this.dropOne(keyOf(repoId, kind), windowId);
  }

  /** A window closed — drop it from every key it ever subscribed to. */
  dropWindow(windowId: number): void {
    for (const key of [...this.keys.keys()]) this.dropOne(key, windowId);
  }

  private dropOne(key: string, windowId: number): void {
    const state = this.keys.get(key);
    if (!state) return;
    state.subscribers.delete(windowId);
    if (state.subscribers.size === 0) {
      if (state.timer !== null) this.deps.clearInterval(state.timer);
      this.keys.delete(key);
    }
  }

  private arm(key: string, state: KeyState): void {
    if (state.timer !== null) this.deps.clearInterval(state.timer);
    state.timer = this.deps.setInterval(() => void this.poll(key), state.intervalMs);
    // Poll immediately on the first subscriber rather than waiting a full
    // interval — a view that just mounted wants its first ping soon, not a
    // minute from now.
    void this.poll(key);
  }

  private async poll(key: string): Promise<void> {
    const state = this.keys.get(key);
    if (!state) return;
    if (state.backoffUntil !== null && this.deps.now() < state.backoffUntil) return;
    // A paused tick (no visible window, or the machine idle/locked) is
    // silent, exactly like B.2's fetch-scheduler rule — not a failure, and
    // it does not accumulate; the next interval just checks again.
    if (
      !computeForgePollGateOpen({
        anyWindowVisible: this.deps.anyWindowVisible(),
        idleState: this.deps.idleState(),
      })
    ) {
      return;
    }

    let forges: Forge[];
    if (this.deps.resolveForges) forges = await this.deps.resolveForges(state.repoId);
    else {
      const forge = await this.deps.resolveForge(state.repoId);
      forges = forge ? [forge] : [];
    }
    if (forges.length === 0) return; // No forge remote — nothing to poll, not a failure.

    // A repo with a local forge ticks fast; the first poll that sees one re-arms the timer (once).
    const wanted = forges.some(isLocalForge) ? FORGE_LOCAL_POLL_MS : FORGE_POLL_MS;
    if (wanted !== state.intervalMs && this.keys.get(key) === state) {
      state.intervalMs = wanted;
      if (state.timer !== null) this.deps.clearInterval(state.timer);
      state.timer = this.deps.setInterval(() => void this.poll(key), wanted);
    }

    const now = this.deps.now();
    let changed = false;
    let outcome: PollOutcome = { ok: true, hash: '' };
    const several = forges.length > 1;
    for (const forge of forges) {
      const id = `${forge.kind}|${forge.host}|${forge.owner}|${forge.repo}`.toLowerCase();
      // A remote forge on a fast tick is polled at most once per FORGE_POLL_MS (a little slack for timer jitter).
      const last = state.polledAt.get(id);
      const fastTick = state.intervalMs < FORGE_POLL_MS;
      if (fastTick && !isLocalForge(forge) && last !== undefined && now - last < FORGE_POLL_MS - 1_000) continue;
      const backoff = state.forgeBackoff.get(id);
      if (several && backoff && now < backoff.until) continue;
      const result = await this.deps.poll(forge, state.kind);
      if (!result.ok) {
        // One forge failing neither hides another's change nor (with several forges) backs the others off.
        outcome = result;
        if (several) {
          const ms = nextForgePollBackoffMs(backoff?.ms ?? 0);
          state.forgeBackoff.set(id, { ms, until: now + ms });
        }
        continue;
      }
      state.forgeBackoff.delete(id);
      state.polledAt.set(id, now);
      const previous = state.hashes.get(id);
      if (previous !== undefined && previous !== result.hash) changed = true;
      state.hashes.set(id, result.hash);
    }

    if (changed) {
      this.deps.broadcastChanged(state.repoId, state.kind);
      for (const listener of this.changeListeners) listener(state.repoId, state.kind);
    }

    if (!outcome.ok) {
      if (several) {
        // The failed forge carries its own backoff; the key keeps ticking for the others.
        const until = Math.max(...[...state.forgeBackoff.values()].map((b) => b.until));
        state.backoffMs = 0;
        state.backoffUntil = null;
        if (state.lastError === null) this.deps.log.error(`[forge-poller] repo=${state.repoId} kind=${state.kind} one forge failed: ${outcome.message}`);
        state.lastError = outcome.message;
        this.deps.broadcastSyncStatus({ repoId: state.repoId, source: 'forge', backoffUntil: until, error: outcome.message });
        return;
      }
      state.backoffMs = nextForgePollBackoffMs(state.backoffMs);
      state.backoffUntil = this.deps.now() + state.backoffMs;
      const firstFailure = state.lastError === null;
      state.lastError = outcome.message;
      if (firstFailure) {
        const reason = outcome.rateLimited ? 'rate-limited' : 'failed';
        this.deps.log.error(
          `[forge-poller] repo=${state.repoId} kind=${state.kind} ${reason}: ${outcome.message}`,
        );
      }
      this.deps.broadcastSyncStatus({
        repoId: state.repoId,
        source: 'forge',
        backoffUntil: state.backoffUntil,
        error: outcome.message,
      });
      return;
    }

    if (state.lastError !== null) {
      this.deps.log.info(`[forge-poller] repo=${state.repoId} kind=${state.kind} recovered`);
      this.deps.broadcastSyncStatus({ repoId: state.repoId, source: 'forge', backoffUntil: null, error: null });
    }
    state.backoffMs = 0;
    state.backoffUntil = null;
    state.lastError = null;
  }

  /** Test/diagnostics only. */
  activeKeyCountForTests(): number {
    return this.keys.size;
  }
}

/** How many rows each listing asks for — enough to notice a change, not a full page render. */
const POLL_LIMIT = 50;

const failed = (message: string): PollOutcome => ({ ok: false, message, rateLimited: looksRateLimited(message) });

/**
 * Any forge but GitHub polls through its adapter (Phase 119 Theme F): the listing its views read, hashed the same
 * way. A provider with no boards answers `projects` with an empty, unchanging listing.
 */
async function pollThroughAdapter(forge: Forge, kind: ForgeSubscriptionKind): Promise<PollOutcome> {
  const adapter = adapterFor(forge, await activeAccountFor(forge));
  if (!adapter) return { ok: true, hash: hashProjection([]) };
  switch (kind) {
    case 'runs': {
      const result = await adapter.listRuns(forge, { limit: POLL_LIMIT });
      return result.error !== null ? failed(result.error) : { ok: true, hash: hashProjection(forgeProjection('runs', { runs: result.runs })) };
    }
    case 'pulls': {
      const result = await adapter.listPulls(forge, { limit: POLL_LIMIT, state: 'all' });
      return result.error !== null ? failed(result.error) : { ok: true, hash: hashProjection(forgeProjection('pulls', { pulls: result.pulls })) };
    }
    case 'issues': {
      const result = await adapter.listIssues(forge, { limit: POLL_LIMIT, state: 'all' });
      return result.error !== null ? failed(result.error) : { ok: true, hash: hashProjection(forgeProjection('issues', { issues: result.issues })) };
    }
    case 'projects': {
      const result = await adapter.listBoards(forge);
      return { ok: true, hash: hashProjection(forgeProjection('projects', { projects: result.projects ?? [] })) };
    }
  }
}

async function pollOnce(forge: Forge, kind: ForgeSubscriptionKind): Promise<PollOutcome> {
  if (forge.kind !== 'github') return pollThroughAdapter(forge, kind);
  switch (kind) {
    case 'runs': {
      const result = await listRuns(forge, { limit: POLL_LIMIT });
      if (result.error !== null) return { ok: false, message: result.error, rateLimited: looksRateLimited(result.error) };
      return { ok: true, hash: hashProjection(forgeProjection('runs', { runs: result.runs })) };
    }
    case 'pulls': {
      const result = await listPulls(forge, { limit: POLL_LIMIT, state: 'all' });
      if (result.error !== null) return { ok: false, message: result.error, rateLimited: looksRateLimited(result.error) };
      return { ok: true, hash: hashProjection(forgeProjection('pulls', { pulls: result.pulls })) };
    }
    case 'issues': {
      const result = await listIssues(forge, { limit: POLL_LIMIT, state: 'all' });
      if (result.error !== null) return { ok: false, message: result.error, rateLimited: looksRateLimited(result.error) };
      return { ok: true, hash: hashProjection(forgeProjection('issues', { issues: result.issues })) };
    }
    case 'projects': {
      const result = await listProjects(forge);
      if (result.error !== null) return { ok: false, message: result.error, rateLimited: looksRateLimited(result.error) };
      return { ok: true, hash: hashProjection(forgeProjection('projects', { projects: result.projects })) };
    }
  }
}

/**
 * The real wiring — `gh-cli.ts`/`gh-project.ts`'s listings (which already
 * cache and probe through `gh-shell.ts`) and `window-manager.ts`'s repo-scoped
 * broadcast. `index.ts` builds exactly one of these at boot.
 *
 * **Rate limits** (C.4): `gh run list`/`gh pr list`/`gh issue list`/`gh
 * project list` are wrapped CLI subcommands, not `gh api` — they do not
 * surface `x-ratelimit-remaining`/`reset` headers the way a raw `gh api` call
 * would. What they DO surface, in the CLI's own stderr, is the 403 body's
 * text once the limit is actually hit, which `looksRateLimited` matches; the
 * backoff below reacts to that the same way it reacts to any other repeated
 * failure. A numeric remaining/reset pair would need `gh api rate_limit`
 * polled alongside every listing — recorded in `outstanding.md` rather than
 * silently assumed away.
 */
export function createForgePoller(log: ForgePollerLogger, windows: ForgePollerWindows): ForgePoller {
  return new ForgePoller({
    now: () => Date.now(),
    setInterval: (fn, ms) => {
      const timer = setInterval(fn, ms);
      (timer as { unref?: () => void }).unref?.();
      return timer;
    },
    clearInterval: (handle) => clearInterval(handle as NodeJS.Timeout),
    anyWindowVisible: windows.anyWindowVisible,
    idleState: windows.idleState,
    resolveForge: (repoId) => repoForge(repoId),
    resolveForges: (repoId) => repoForges(repoId),
    poll: (forge, kind) => pollOnce(forge, kind),
    broadcastChanged: (repoId, kind) => {
      windows.broadcastOnRepo(repoId, EVENT_CHANNELS.forgeChanged, { repoId, kind, at: Date.now() });
    },
    broadcastSyncStatus: (event) => {
      windows.broadcastOnRepo(event.repoId, EVENT_CHANNELS.syncStatus, event);
    },
    log,
  });
}
