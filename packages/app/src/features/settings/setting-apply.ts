import { checkCompanionGuard, type CompanionSettingSource, type SettingSource, type SettingSpec } from '@midnite/studio-shared';
import {
  commitSettingChanges,
  lastSettingChange,
  previewSettingChange,
  undoLastSettingChange,
  type SettingBatchResult,
  type SettingEngineChange,
  type SettingEngineEnv,
  type SettingEvaluated,
  type SettingEvaluation,
  type SettingKeyHandler,
  type SettingLastChange,
  type SettingRefused,
  type SettingUndoResult,
} from '@midnite/studio-frame';

import { useUiStore, type UiState } from '../../store/ui-store';
import { settingSpecFor } from './setting-registry';

/**
 * The one setter for every setting in the app (Phase 114 Theme B).
 *
 * Voice, MCP, the palette and the guarded page controls all write through
 * here. It resolves a key against the live registry and hands the change to
 * the frame's engine (`setting-engine.ts`), which owns the one 60 s undo slot
 * Phase 109's `undoLastCompanionSetting` reads too.
 *
 * Refusals: `locked` (every source, while the screen is locked), `unknown` (not
 * in the registry), `never` / `confirm` (tiers bind `voice`, `mcp` and
 * `palette`; the page's click is its own consent), `guard` (guards bind every
 * source) and `invalid` (the value does not fit the spec).
 *
 * Storage adapters: a `ui` spec writes `useUiStore` here, a sub-key
 * (`navVisibility.media`) merging its leaf into the map; a `companion` spec is
 * handled by the adapter the companion feature installs with
 * {@link installCompanionSettingAdapter}, so Phase 109's rules (profile-only
 * keys, tuned text, the live volume) stay where they are.
 */

export type SettingChange = SettingEngineChange;
export type SettingResult = SettingEvaluation;
export type SettingsBatchResult = SettingBatchResult;
export type { SettingLastChange, SettingUndoResult };

type State = UiState;

const UNKNOWN_MESSAGE = "That isn't a setting I know.";
const NEVER_MESSAGE = "That one's in Settings — I can't change it myself.";
const CONFIRM_MESSAGE = 'That one needs a yes first.';
const INVALID_MESSAGE = "I can't set it to that.";

/** The companion storage's adapter — the companion feature's Phase 109 rules, injected. */
export type CompanionSettingAdapter = (key: string) => SettingKeyHandler<State> | null;

let companionAdapter: CompanionSettingAdapter | null = null;

/** Wire the `companion` storage (the app's composition does it once; tests may too). */
export function installCompanionSettingAdapter(adapter: CompanionSettingAdapter | null): void {
  companionAdapter = adapter;
}

const refuse = (key: string, reason: SettingRefused['reason'], message: string): SettingRefused => ({
  ok: false,
  key,
  reason,
  message,
});

/** Parse a value against the spec's kind; `undefined` means it does not fit. */
function parseValue(spec: SettingSpec, value: unknown): { ok: true; value: unknown } | { ok: false } {
  const kind = spec.value;
  if (value === null) {
    return kind.kind !== 'bool' && kind.kind !== 'list' && kind.nullable ? { ok: true, value: null } : { ok: false };
  }
  switch (kind.kind) {
    case 'bool':
      return typeof value === 'boolean' ? { ok: true, value } : { ok: false };
    case 'enum':
      return typeof value === 'string' && kind.values.includes(value) ? { ok: true, value } : { ok: false };
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) && value >= kind.min && value <= kind.max
        ? { ok: true, value }
        : { ok: false };
    case 'text':
      return typeof value === 'string' && value.length <= kind.max ? { ok: true, value } : { ok: false };
    case 'list':
      return Array.isArray(value) && value.length >= kind.min ? { ok: true, value } : { ok: false };
  }
}

const splitKey = (key: string): [string, string | null] => {
  const dot = key.indexOf('.');
  return dot === -1 ? [key, null] : [key.slice(0, dot), key.slice(dot + 1)];
};

/** The `ui` storage adapter for one spec. */
export function uiSettingHandler(spec: SettingSpec): SettingKeyHandler<State> {
  const [root, leaf] = splitKey(spec.key);
  const read = (state: State): unknown => {
    const value = (state as unknown as Record<string, unknown>)[root];
    if (leaf === null) return value;
    const map = (value ?? {}) as Record<string, unknown>;
    // A sparse map (navVisibility) leaves an absent leaf at its default.
    return leaf in map ? map[leaf] : spec.default;
  };
  return {
    read,
    patch: (state, value) => {
      if (leaf === null) return { [root]: value } as Partial<State>;
      const map = ((state as unknown as Record<string, unknown>)[root] ?? {}) as Record<string, unknown>;
      return { [root]: { ...map, [leaf]: value } } as Partial<State>;
    },
    readBack: (value) => spec.readBack(value),
    evaluate: (change, source, draft) => {
      const parsed = parseValue(spec, change.value);
      const next = parsed.ok ? parsed.value : change.value;
      const tier = spec.directValues?.some((v) => Object.is(v, next)) ? 'direct' : spec.tier;
      if (source !== 'page') {
        if (tier === 'never') return refuse(spec.key, 'never', NEVER_MESSAGE);
        if (tier === 'confirm' && change.confirmed !== true) return refuse(spec.key, 'confirm', CONFIRM_MESSAGE);
      }
      const previous = read(draft);
      if (spec.guards?.length) {
        // `palette` is a non-page source to Phase 109's guards, exactly like voice.
        const guardSource: CompanionSettingSource = source === 'palette' ? 'voice' : source;
        const guard = checkCompanionGuard(
          { guards: spec.guards as Parameters<typeof checkCompanionGuard>[0]['guards'] },
          previous,
          next,
          { source: guardSource },
        );
        if (!guard.ok) return refuse(spec.key, 'guard', guard.reason);
        if (!parsed.ok) return refuse(spec.key, 'invalid', INVALID_MESSAGE);
        return { ok: true, key: spec.key, previous, next, tier, ...(guard.effect ? { effect: guard.effect } : {}) };
      }
      if (!parsed.ok) return refuse(spec.key, 'invalid', INVALID_MESSAGE);
      return { ok: true, key: spec.key, previous, next, tier };
    },
  };
}

const ENV: SettingEngineEnv<State> = {
  store: {
    getState: () => useUiStore.getState(),
    setState: (patch) => useUiStore.setState(patch),
  },
  isLocked: (state) => state.screensaverLocked,
  resolve: (change) => {
    const spec = settingSpecFor(change.key);
    if (spec === undefined) return refuse(change.key, 'unknown', UNKNOWN_MESSAGE);
    if (spec.storage === 'companion') {
      return companionAdapter?.(change.key) ?? refuse(change.key, 'unknown', UNKNOWN_MESSAGE);
    }
    return uiSettingHandler(spec);
  },
};

/** Apply one change: resolve, refuse while locked, tiers for voice/MCP/palette, guards for all, write, take the undo slot. */
export function applySetting(change: SettingChange, source: SettingSource): SettingResult {
  const result = commitSettingChanges([change], source, ENV);
  return result.ok ? (result.results[0] as SettingEvaluated) : result;
}

/** Apply several changes as one: all checked first, nothing written unless all pass, one undo step. */
export function applySettings(changes: readonly SettingChange[], source: SettingSource): SettingsBatchResult {
  return commitSettingChanges(changes, source, ENV);
}

/** What {@link applySetting} would do, without doing it. */
export function previewSetting(change: SettingChange, source: SettingSource): SettingResult {
  return previewSettingChange(change, source, ENV);
}

/** "Undo that": the last change, whatever the key or source, within 60 s. */
export function undoLastSetting(): SettingUndoResult {
  return undoLastSettingChange();
}

export { lastSettingChange };
