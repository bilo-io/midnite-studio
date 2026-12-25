import { randomUUID } from 'node:crypto';

import { MAX_STORED_LOOP_RUNS, nullLoopRunsStore, type LoopRunsStore } from '@midnite/studio-runtime';
import { EVENT_CHANNELS, type AgentRunVerdict, type LoopModel, type LoopRunFindingsSummary, type LoopRunRecord } from '@midnite/studio-shared';
import type { BrowserWindow } from 'electron';


/**
 * The loop-run ledger (Phase 35).
 *
 * The renderer announces a Start (it owns session creation); this module owns
 * every END. A natural exit is finalised off the pty's own exit — wired from
 * `pty-service.ts`'s `onSessionExit` — so a renderer that reloads, or a window
 * that closes, mid-run cannot lose the record's `endedAt`/`exitCode`. A run
 * still `running` when the store loads belongs to a process that died with the
 * last quit, and is finalised `stopped` on load — the same honest posture the
 * broker takes with a dead session.
 *
 * State is one in-memory array + this app's own JSON file under the runtime's
 * `loop-runs/` directory (one writer per file, so apps never race), serialised through a single
 * mutation queue (`withLock`) the way `council-runner.ts` learned to: two
 * finalisations racing (a Stop and the exit it causes) must not clobber each
 * other's write.
 */

let store: LoopRunsStore = nullLoopRunsStore;
let getWindowThunk: () => BrowserWindow | null = () => null;
let runs: LoopRunRecord[] = [];
let loaded: Promise<void> | null = null;
let lock: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = lock.then(fn, fn);
  lock = next.catch(() => undefined);
  return next;
}

const changeListeners = new Set<() => void>();

/** Hear every ledger change this module announces — Runs (Phase 94 Theme D) folds it into `runs:changed`. */
export function onLoopRunsChanged(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

export function emitChanged(): void {
  const win = getWindowThunk();
  if (win && !win.isDestroyed()) {
    win.webContents.send(EVENT_CHANNELS.loopRunsChanged);
  }
  for (const listener of changeListeners) listener();
}

export function configureLoopRuns(
  nextStore: LoopRunsStore,
  getWindow: () => BrowserWindow | null,
): void {
  store = nextStore;
  getWindowThunk = getWindow;
  loaded = null;
}

async function ensureLoaded(): Promise<void> {
  loaded ??= (async () => {
    const restored = await store.load();
    // A run this file says is `running` outlived nothing: its pty died with
    // the app that spawned it. Finalise rather than pretend.
    let dangling = false;
    runs = restored.map((run) => {
      if (run.status !== 'running') return run;
      dangling = true;
      return { ...run, status: 'stopped' as const };
    });
    if (dangling) await store.save(runs);
  })();
  await loaded;
}

/**
 * Every suite app's runs, merged and newest first, each tagged with its `appId`
 * (Phase 123 Theme G) — the store reads the whole `loop-runs/` directory. A store
 * with no `loadAll` (a test's, the null one) lists just this app's own.
 */
export async function listLoopRuns(): Promise<LoopRunRecord[]> {
  await ensureLoaded();
  // Through the mutation queue, so a read never lands between a mutation and its save.
  const loadAll = store.loadAll;
  if (loadAll) return withLock(() => loadAll());
  return [...runs];
}

/**
 * Where a Guard run's findings summary comes from (Phase 122): main's own latest sweep, so the renderer never has
 * to know the counts. Set by `guard-sweep-wiring.ts` at boot; absent in tests.
 */
let guardSummaryProvider: (() => Promise<LoopRunFindingsSummary | undefined>) | null = null;
export function setGuardSummaryProvider(provider: (() => Promise<LoopRunFindingsSummary | undefined>) | null): void {
  guardSummaryProvider = provider;
}

/**
 * The Check a verifiable loop's run gets when it ends (Phase 94 Theme B) — the
 * tests feature's `createRunVerifier`, set at boot; absent in tests and in an
 * app without the tests feature, where a run with a suite simply never gains a
 * verdict. Fire-and-forget: the verdict lands on the run through
 * {@link setLoopRunVerdict} whenever the suite finishes.
 */
type LoopRunVerifier = (req: { runId: string; repoId: string; suiteId: string; cwd?: string }) => Promise<unknown>;
let verifier: LoopRunVerifier | null = null;
export function setLoopRunVerifier(next: LoopRunVerifier | null): void {
  verifier = next;
}

/** Write a Check's verdict onto its run. A no-op when the run has aged out of the ledger. */
export async function setLoopRunVerdict(runId: string, verdict: AgentRunVerdict): Promise<void> {
  await withLock(async () => {
    await ensureLoaded();
    const index = runs.findIndex((run) => run.id === runId);
    const current = runs[index];
    if (index === -1 || !current) return;
    runs = [...runs.slice(0, index), { ...current, verdict }, ...runs.slice(index + 1)];
    await store.save(runs);
    emitChanged();
  });
}

export async function startLoopRun(req: {
  loopId: string;
  sessionId: string;
  composedPrompt: string;
  checkedModifierIds: string[];
  model?: LoopModel | undefined;
  findingsSummary?: LoopRunFindingsSummary | undefined;
  findingFingerprint?: string | undefined;
  repoId?: string | undefined;
  verifySuiteId?: string | undefined;
  cwd?: string | undefined;
}): Promise<LoopRunRecord> {
  const findingsSummary =
    req.findingsSummary ?? (req.loopId === 'guard' ? await guardSummaryProvider?.().catch(() => undefined) : undefined);
  return withLock(async () => {
    await ensureLoaded();
    const record: LoopRunRecord = {
      id: randomUUID(),
      loopId: req.loopId,
      sessionId: req.sessionId,
      startedAt: Date.now(),
      composedPrompt: req.composedPrompt,
      checkedModifierIds: req.checkedModifierIds,
      // Spread rather than `model: req.model`: the record is parsed by an
      // `.optional()` field, and an explicit `undefined` key would survive the
      // JSON round-trip as a present-but-empty property in the ledger file.
      ...(req.model === undefined ? {} : { model: req.model }),
      ...(findingsSummary === undefined ? {} : { findingsSummary }),
      ...(req.findingFingerprint === undefined ? {} : { findingFingerprint: req.findingFingerprint }),
      ...(req.repoId === undefined ? {} : { repoId: req.repoId }),
      // A suite with no repository to resolve it against is no Check at all.
      ...(req.verifySuiteId === undefined || req.repoId === undefined ? {} : { verifySuiteId: req.verifySuiteId }),
      ...(req.cwd === undefined ? {} : { cwd: req.cwd }),
      status: 'running',
    };
    /*
      Capped here, at write time — not left to `store.save`'s own trim, which
      only ever bounded the copy written to disk (Phase 45 Theme D: the
      identical bug `council-service.ts`'s `saveRun` had, same shape, same
      fix). Capping on every push stays correct even if the store's own
      trimming rule ever changes independently of this file.
    */
    const next = [...runs, record];
    runs = next.length > MAX_STORED_LOOP_RUNS ? next.slice(next.length - MAX_STORED_LOOP_RUNS) : next;
    await store.save(runs);
    emitChanged();
    return record;
  });
}

/** Finalise the session's running record — a no-op when none is running. */
export async function stopLoopRun(sessionId: string): Promise<void> {
  await finalize(sessionId, { status: 'stopped' });
}

/**
 * Wired to `pty-service.ts`'s `onSessionExit`: fires for EVERY session's pty
 * exit, so the sessionId filter here (no running record → nothing to do) is
 * what keeps ordinary terminals out of the ledger.
 */
export function noteSessionExit(sessionId: string, exitCode: number): void {
  void finalize(sessionId, { status: 'exited', exitCode });
}

async function finalize(
  sessionId: string,
  end: { status: 'stopped' | 'exited'; exitCode?: number },
): Promise<void> {
  const ended = await withLock(async () => {
    await ensureLoaded();
    const index = runs.findIndex((run) => run.sessionId === sessionId && run.status === 'running');
    if (index === -1) return null;
    const current = runs[index];
    if (!current) return null;
    const next: LoopRunRecord = {
      ...current,
      status: end.status,
      endedAt: Date.now(),
      ...(end.exitCode === undefined ? {} : { exitCode: end.exitCode }),
    };
    runs = [...runs.slice(0, index), next, ...runs.slice(index + 1)];
    await store.save(runs);
    emitChanged();
    return next;
  });
  // The iteration is over — Stop or exit alike — so its Check runs now, outside
  // the ledger's lock: a suite takes minutes, and the ledger must not wait on it.
  if (ended?.verifySuiteId && ended.repoId && verifier) {
    const req = { runId: ended.id, repoId: ended.repoId, suiteId: ended.verifySuiteId };
    void verifier(ended.cwd === undefined ? req : { ...req, cwd: ended.cwd }).catch(() => undefined);
  }
}
