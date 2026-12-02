import type { SettingSource, SettingTier } from '@midnite/studio-shared';

/**
 * The setter's engine and its one undo slot (Phase 114 Theme B).
 *
 * It lives in the frame, not in the app, because two layers write settings: the
 * app's `applySetting` (every registry key) and the companion feature's Phase 109
 * `applyCompanionSetting`, which a feature cannot reach in the app. Both run
 * their changes through {@link commitSettingChanges} over one module instance, so
 * there is exactly one undo slot and "undo that" means the last change whatever
 * the key or whoever wrote it.
 *
 * The engine knows nothing about specs: each caller hands it a
 * {@link SettingEngineEnv} that resolves a key to a {@link SettingKeyHandler}
 * (value schema, tier, guards, how to read and patch the store).
 *
 * Plain functions over `getState()`, no hooks: a spoken turn outlives the render
 * that started it.
 */

/** How long "undo that" can reach back (Phase 109 Decision 9: one step, sixty seconds). */
export const SETTING_UNDO_WINDOW_MS = 60_000;

/** Page changes to the same keys this close together are one undo step (a slider drag, a sentence typed). */
export const SETTING_PAGE_COALESCE_MS = 5_000;

export type SettingRefusalReason = 'locked' | 'never' | 'confirm' | 'guard' | 'invalid' | 'unknown';

export type SettingEngineChange = {
  key: string;
  value: unknown;
  /** The user already said yes to this `confirm`-tier change. Ignored for `page`. */
  confirmed?: boolean;
};

export type SettingEvaluated = {
  ok: true;
  key: string;
  previous: unknown;
  next: unknown;
  /** The tier this change ran at — a `directValues` hit is `direct` even on a `confirm` key. */
  tier: SettingTier;
  /** Speak the read-back before writing (Phase 109's rename and mute). */
  effect?: 'readBackBeforeApply';
};

export type SettingRefused = { ok: false; key: string; reason: SettingRefusalReason; message: string };

export type SettingEvaluation = SettingEvaluated | SettingRefused;

export type SettingBatchResult<A extends SettingEvaluated = SettingEvaluated> =
  | { ok: true; results: A[] }
  | SettingRefused;

/** One key's rules and store access. `S` is the store's state. */
export type SettingKeyHandler<S> = {
  /** Every check bar the lock, no write; `draft` is the state the earlier changes of a batch leave. */
  evaluate(change: SettingEngineChange, source: SettingSource, draft: S): SettingEvaluation;
  read(state: S): unknown;
  /** The store patch writing `value` over `state`. A sub-key merges its leaf into its map. */
  patch(state: S, value: unknown): Partial<S>;
  /** A side effect the store does not carry (the companion's live master gain). */
  afterWrite?(value: unknown): void;
  /** One sentence for the value, for reading an undone change back. */
  readBack?(value: unknown): string;
};

export type SettingStoreHandle<S> = {
  getState(): S;
  setState(patch: Partial<S>): void;
};

export type SettingEngineEnv<S> = {
  store: SettingStoreHandle<S>;
  isLocked(state: S): boolean;
  /** The handler for a key, or the refusal for a key this caller does not know. */
  resolve(change: SettingEngineChange): SettingKeyHandler<S> | SettingRefused;
};

/** The one-step undo slot. One change may touch several keys. */
export type SettingLastChange = {
  keys: string[];
  previous: Record<string, unknown>;
  at: number;
  source: SettingSource;
};

export type SettingUndoResult =
  | { ok: true; keys: string[]; restored: Record<string, unknown>; source: SettingSource }
  | { ok: false; reason: 'nothing' | 'expired' | 'locked' };

export const SETTING_LOCKED_MESSAGE = 'The screen is locked — unlock it first.';

type Recorded = {
  change: SettingLastChange;
  /** Fields a handler's patch wrote besides its own key (a store action's side effect), as they were before. */
  sideBefore: Record<string, unknown>;
  store: SettingStoreHandle<unknown>;
  isLocked: (state: unknown) => boolean;
  handlers: Map<string, SettingKeyHandler<unknown>>;
};

let slot: Recorded | null = null;
/** The handlers of the change undone last, so its restored values can still be read back. */
let undone: Map<string, SettingKeyHandler<unknown>> | null = null;
/** When each key last changed, from any source (Phase 114 Theme D: a choice lists the most recent first). */
const changedAt = new Map<string, number>();

const sameValue = (a: unknown, b: unknown): boolean =>
  Object.is(a, b) || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));

function evaluateWith<S>(
  change: SettingEngineChange,
  source: SettingSource,
  env: SettingEngineEnv<S>,
  draft: S,
): { handler: SettingKeyHandler<S>; result: SettingEvaluated } | SettingRefused {
  const handler = env.resolve(change);
  if ('ok' in handler) return handler;
  if (env.isLocked(draft)) return { ok: false, key: change.key, reason: 'locked', message: SETTING_LOCKED_MESSAGE };
  const result = handler.evaluate(change, source, draft);
  return result.ok ? { handler, result } : result;
}

/** What {@link commitSettingChanges} would do for one change, without doing it. */
export function previewSettingChange<S>(
  change: SettingEngineChange,
  source: SettingSource,
  env: SettingEngineEnv<S>,
): SettingEvaluation {
  const out = evaluateWith(change, source, env, env.store.getState());
  return 'handler' in out ? out.result : out;
}

/**
 * Apply several changes as **one**: all are checked first, each against the
 * state the earlier ones leave, and nothing is written unless every one
 * passes. A batch that changes something takes the undo slot as one step.
 */
export function commitSettingChanges<S>(
  changes: readonly SettingEngineChange[],
  source: SettingSource,
  env: SettingEngineEnv<S>,
): SettingBatchResult {
  const before = env.store.getState();
  let draft = before;
  let patch: Partial<S> = {};
  const results: SettingEvaluated[] = [];
  const handlers = new Map<string, SettingKeyHandler<S>>();

  for (const change of changes) {
    const out = evaluateWith(change, source, env, draft);
    if (!('handler' in out)) return out;
    const step = out.handler.patch(draft, out.result.next);
    draft = { ...draft, ...step };
    patch = { ...patch, ...step };
    results.push(out.result);
    handlers.set(out.result.key, out.handler);
  }

  const changed = results.filter((result) => !sameValue(result.previous, result.next));
  if (changed.length === 0) return { ok: true, results };

  env.store.setState(patch);
  for (const result of results) handlers.get(result.key)?.afterWrite?.(result.next);
  record(changed, source, env, handlers, before);
  return { ok: true, results };
}

function record<S>(
  results: readonly SettingEvaluated[],
  source: SettingSource,
  env: SettingEngineEnv<S>,
  handlers: Map<string, SettingKeyHandler<S>>,
  before: S,
): void {
  const now = Date.now();
  const keys = results.map((result) => result.key);
  for (const key of keys) changedAt.set(key, now);
  const last = slot?.change ?? null;
  const coalesce =
    source === 'page' &&
    last !== null &&
    last.source === 'page' &&
    now - last.at < SETTING_PAGE_COALESCE_MS &&
    last.keys.length === keys.length &&
    last.keys.every((key) => keys.includes(key));
  if (coalesce && slot !== null && last !== null) {
    slot = { ...slot, change: { ...last, at: now } };
    return;
  }
  const sideBefore: Record<string, unknown> = {};
  for (const result of results) {
    const root = result.key.split('.')[0];
    const fields = Object.keys(handlers.get(result.key)?.patch(before, result.next) ?? {});
    for (const field of fields) {
      if (field !== root) sideBefore[field] = (before as Record<string, unknown>)[field];
    }
  }
  slot = {
    sideBefore,
    change: {
      keys,
      previous: Object.fromEntries(results.map((result) => [result.key, result.previous])),
      at: now,
      source,
    },
    store: env.store as SettingStoreHandle<unknown>,
    isLocked: env.isLocked as (state: unknown) => boolean,
    handlers: handlers as unknown as Map<string, SettingKeyHandler<unknown>>,
  };
}

/** When `key` last changed through the setter this session, or `null` (Phase 114 Theme D). */
export function settingChangedAt(key: string): number | null {
  return changedAt.get(key) ?? null;
}

/** The undo slot as it stands — an Undo toast reads it to know what it would restore. */
export function lastSettingChange(): Readonly<SettingLastChange> | null {
  return slot?.change ?? null;
}

/** The read-back for a key of the change in the slot (or the one just undone), for saying what an undo restored. */
export function lastSettingReadBack(key: string, value: unknown): string | null {
  const handler = slot?.handlers.get(key) ?? undone?.get(key);
  return handler?.readBack?.(value) ?? null;
}

/**
 * Put the last change back: one step, from any source and any key, within
 * {@link SETTING_UNDO_WINDOW_MS}. The previous values were valid when they were
 * current, so they are written straight back; the slot empties, so a second
 * undo has nothing to undo rather than redoing.
 */
export function undoLastSettingChange(): SettingUndoResult {
  if (slot === null) return { ok: false, reason: 'nothing' };
  const { change, store, isLocked, handlers, sideBefore } = slot;
  let draft = store.getState();
  if (isLocked(draft)) return { ok: false, reason: 'locked' };
  if (Date.now() - change.at > SETTING_UNDO_WINDOW_MS) return { ok: false, reason: 'expired' };

  let patch: Record<string, unknown> = {};
  for (const key of change.keys) {
    const step = handlers.get(key)?.patch(draft, change.previous[key]) ?? {};
    draft = { ...(draft as object), ...step };
    patch = { ...patch, ...step };
  }
  // A store action's side effect (the profile pick a new primary agent drops) comes back too.
  patch = { ...patch, ...sideBefore };
  store.setState(patch);
  for (const key of change.keys) handlers.get(key)?.afterWrite?.(change.previous[key]);
  undone = handlers;
  slot = null;
  return { ok: true, keys: change.keys, restored: change.previous, source: change.source };
}

/** Empty the undo slot. Tests only. */
export function resetSettingUndoForTest(): void {
  slot = null;
  undone = null;
  changedAt.clear();
}
