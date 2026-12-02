import {
  COMPANION_SETTING_KEYS,
  checkCompanionGuard,
  companionSettingSpec,
  companionSettingTier,
  parseCompanionSettingValue,
  type CompanionAccess,
  type CompanionSettingKey,
  type CompanionSettings,
  type CompanionSettingSource,
} from '@midnite/studio-shared';

import {
  SETTING_PAGE_COALESCE_MS,
  SETTING_UNDO_WINDOW_MS,
  commitSettingChanges,
  lastSettingChange,
  previewSettingChange,
  resetSettingUndoForTest,
  undoLastSettingChange,
  type SettingEngineEnv,
  type SettingKeyHandler,
} from '@midnite/studio-frame';

import { useUiStore, type UiState } from './ext';
import { setCompanionVolume as applyLiveVolume } from './audio/context';

/**
 * The one way a companion setting changes (Phase 109 Theme B).
 *
 * Three callers, one path: the companion's own voice (Theme C's `setting`
 * intent), an agent over the `midnite` MCP server (Theme D's
 * `companion_settings_set`), and the Settings ▸ Companion page. Each goes
 * through the spec table in `shared/src/companion.ts` — value schema, tier,
 * guards — so the voice and the agent cannot drift from each other, and a page
 * change lands in the same undo slot "undo that" reads.
 *
 * **Plain functions over `useUiStore.getState()`, no hooks**, for the rule
 * `runtime.ts` already keeps: a spoken turn outlives the render that started
 * it, so nothing here may depend on a component being mounted.
 *
 * - **Lock:** every source is refused while the screen is locked — the same
 *   check `ui-requests.ts` makes for the `ui.*` tools.
 * - **Tiers bind `voice` and `mcp` only.** A `never` key is refused from
 *   either; a `confirm` key is refused unless the change says the user already
 *   said yes (`confirmed`), which Theme C's `pendingAction` and Theme D's
 *   in-app prompt set. The page's click is its own consent, so it skips tiers.
 * - **Guards bind everyone**, the page included — but `tunedText` lets the
 *   page through, since typing in the Personality box is exactly the
 *   non-dictation path that guard exists to keep open.
 *
 * {@link previewCompanionSetting} runs the same checks without writing, for
 * Theme E's `readBackBeforeApply`: the mute and the rename are read back
 * *before* the write, so the caller previews, speaks, then applies.
 */

/** How long "undo that" can reach back (Decision 9: one step, sixty seconds). */
export const COMPANION_UNDO_WINDOW_MS = SETTING_UNDO_WINDOW_MS;

/**
 * Page changes to the same key this close together are one undo step: a
 * slider drag or a sentence typed into Personality is a single change to the
 * person making it, not one per `onChange`.
 */
export const COMPANION_PAGE_COALESCE_MS = SETTING_PAGE_COALESCE_MS;

export type CompanionSettingChange = {
  key: CompanionSettingKey;
  value: unknown;
  /** The user already said yes to this `confirm`-tier change. Ignored for `page`. */
  confirmed?: boolean;
  /** Came out of Theme H's `tune`/`tweak` flow — the only voice path to personality and About me. */
  tuned?: boolean;
  /**
   * Part of a whole-profile switch (Theme G, `profiles.ts`) — the only way
   * `companionActiveProfile` is written. Setting the id alone would mark a
   * profile active without applying its voice, personality and honorifics.
   */
  profile?: boolean;
};

export type CompanionSettingRefusal = 'locked' | 'never' | 'confirm' | 'guard' | 'invalid';

export type CompanionSettingApplied = {
  ok: true;
  key: CompanionSettingKey;
  previous: unknown;
  next: unknown;
  /** The tier this change ran at — `companionSpeakAloud → true` is `direct` even though the key is `confirm`. */
  tier: CompanionAccess;
  /** Speak the read-back before writing (a rename, a mute) — Theme E's. */
  effect?: 'readBackBeforeApply';
};

export type CompanionSettingResult =
  | CompanionSettingApplied
  | {
      ok: false;
      key: CompanionSettingKey;
      reason: CompanionSettingRefusal;
      /** A sentence the companion can say as it stands. */
      message: string;
    };

export type CompanionSettingRefused = Extract<CompanionSettingResult, { ok: false }>;

export type CompanionSettingsBatchResult =
  | { ok: true; results: CompanionSettingApplied[] }
  | CompanionSettingRefused;

/** The one-step undo slot. One change may touch several keys (the page's conversation mode, Theme G's profile switch). */
export type CompanionLastChange = {
  keys: CompanionSettingKey[];
  previous: Partial<Record<CompanionSettingKey, unknown>>;
  at: number;
  source: CompanionSettingSource;
};

export type CompanionUndoResult =
  | {
      ok: true;
      keys: CompanionSettingKey[];
      /** The values written back, keyed like the change that set them. */
      restored: Partial<Record<CompanionSettingKey, unknown>>;
      source: CompanionSettingSource;
    }
  | { ok: false; reason: 'nothing' | 'expired' | 'locked' };

/*
  The store's persisted companion keys and the shared slice schema must name the same settings — that
  assertion lives with the store, in Studio's adapter (`packages/app/src/compose/companion-host.tsx`), now
  that the store is the host's to supply.
*/
type CompanionSettingsState = Pick<UiState, keyof CompanionSettings>;
type CompanionDraft = CompanionSettingsState & Pick<UiState, 'screensaverLocked'>;

const PROFILE_ONLY_MESSAGE = 'Profiles switch as a whole — say “switch to” and the profile’s name.';

const isSettingKey = (key: unknown): key is CompanionSettingKey =>
  typeof key === 'string' && (COMPANION_SETTING_KEYS as readonly string[]).includes(key);

/** The current value of one setting, voice selection read per engine. */
export function readCompanionSetting(state: CompanionSettingsState, key: CompanionSettingKey): unknown {
  if (key === 'companionVoices.local') return state.companionVoices.local;
  if (key === 'companionVoices.system') return state.companionVoices.system;
  return state[key];
}

/** The store patch that writes one setting over `state`. */
function patchFor(
  state: CompanionSettingsState,
  key: CompanionSettingKey,
  value: unknown,
): Partial<CompanionSettingsState> {
  if (key === 'companionVoices.local' || key === 'companionVoices.system') {
    const engine = key === 'companionVoices.local' ? 'local' : 'system';
    return { companionVoices: { ...state.companionVoices, [engine]: value as string | null } };
  }
  return { [key]: value } as Partial<CompanionSettingsState>;
}

function refuse(key: CompanionSettingKey, reason: CompanionSettingRefusal, message: string): CompanionSettingRefused {
  return { ok: false, key, reason, message };
}

/** Every check bar the lock (the engine makes that one), no write. */
function evaluate(
  change: CompanionSettingChange,
  source: CompanionSettingSource,
  state: CompanionSettingsState,
): CompanionSettingResult {
  const { key } = change;
  if (key === 'companionActiveProfile' && change.profile !== true) {
    return refuse(key, 'invalid', PROFILE_ONLY_MESSAGE);
  }

  const spec = companionSettingSpec(key);
  const parsed = parseCompanionSettingValue(key, change.value);
  /*
    The page writes free text on every keystroke, so it keeps what was typed:
    trimming each keystroke would swallow the space between two words before
    the second one arrives. The schema has still checked it (the 4000-character
    cap); `ask.ts` trims it on the way into a prompt, as it always has.

    A value the schema refuses still goes through the tier and the guards
    first, so a never-tier key is refused as `never` whatever it was set to,
    and an emptied names list gets `lastName`'s sentence rather than a bare
    "invalid".
  */
  const next = !parsed.ok || (source === 'page' && spec.value.kind === 'text') ? change.value : parsed.value;

  const tier = companionSettingTier(key, next);
  if (source !== 'page') {
    if (tier === 'never') {
      return refuse(key, 'never', "That one's in Settings, Companion — I can't change it myself.");
    }
    if (tier === 'confirm' && change.confirmed !== true) {
      return refuse(key, 'confirm', 'That one needs a yes first.');
    }
  }

  const previous = readCompanionSetting(state, key);
  const guard = checkCompanionGuard(spec, previous, next, { source, tuned: change.tuned });
  if (!guard.ok) return refuse(key, 'guard', guard.reason);
  if (!parsed.ok) return refuse(key, 'invalid', "I can't set it to that.");

  return { ok: true, key, previous, next, tier, ...(guard.effect ? { effect: guard.effect } : {}) };
}

/**
 * The `companion` storage adapter (Phase 114 Theme B): Phase 109's rules for one
 * key, handed to the frame's engine — by this file's wrappers, and by the app's
 * `applySetting` for every `companion`-storage spec. `palette` reaches the
 * guards as a non-page source, exactly like voice.
 */
export function companionSettingHandler<S extends CompanionSettingsState>(key: CompanionSettingKey): SettingKeyHandler<S> {
  return {
    evaluate: (change, source, draft) =>
      evaluate(change as CompanionSettingChange, source === 'palette' ? 'voice' : source, draft),
    read: (state) => readCompanionSetting(state, key),
    patch: (state, value) => patchFor(state, key, value) as Partial<S>,
    readBack: (value) => companionSettingSpec(key).readBack(value as never),
    ...(key === 'companionVolume'
      ? {
          // The live master gain is not a store subscriber; the page used to be the
          // only thing that told it, which a spoken "volume 50" would bypass.
          afterWrite: (value: unknown) => {
            if (typeof value === 'number') applyLiveVolume(value);
          },
        }
      : {}),
  };
}

const ENV: SettingEngineEnv<CompanionDraft> = {
  store: {
    getState: () => useUiStore.getState(),
    setState: (patch) => useUiStore.setState(patch),
  },
  isLocked: (state) => state.screensaverLocked,
  resolve: (change) =>
    isSettingKey(change.key)
      ? companionSettingHandler<CompanionDraft>(change.key)
      : refuse(change.key as CompanionSettingKey, 'invalid', "That isn't a setting I know."),
};

/** What {@link applyCompanionSetting} would do, without doing it. */
export function previewCompanionSetting(
  change: CompanionSettingChange,
  source: CompanionSettingSource,
): CompanionSettingResult {
  return previewSettingChange(change, source, ENV) as CompanionSettingResult;
}

/**
 * Apply several changes as **one** change: all are checked first, against the
 * state each earlier one leaves, and nothing is written unless every one
 * passes. They share one undo slot, so "undo that" restores them together.
 *
 * A wrapper over the frame's setter engine since Phase 114 Theme B — the same
 * engine and undo slot the app's `applySetting` writes through.
 */
export function applyCompanionSettings(
  changes: readonly CompanionSettingChange[],
  source: CompanionSettingSource,
): CompanionSettingsBatchResult {
  return commitSettingChanges(changes, source, ENV) as CompanionSettingsBatchResult;
}

/**
 * Apply one change (Phase 109 Theme B) — validate against the spec and value
 * schema, refuse while locked, enforce the tier for `voice`/`mcp`, run the
 * guards, write, and take the undo slot.
 */
export function applyCompanionSetting(
  change: CompanionSettingChange,
  source: CompanionSettingSource,
): CompanionSettingResult {
  const result = applyCompanionSettings([change], source);
  return result.ok ? (result.results[0] as CompanionSettingApplied) : result;
}

/**
 * The undo slot as it stands — Theme E's toast reads it to know what "Undo" would restore.
 * Since Phase 114 Theme B it is the app's one slot, so it may hold a non-companion key.
 */
export function lastCompanionSettingChange(): Readonly<CompanionLastChange> | null {
  return lastSettingChange() as Readonly<CompanionLastChange> | null;
}

/**
 * Put the last change back (Decision 9): one step, from any source, within
 * {@link COMPANION_UNDO_WINDOW_MS} — whatever the key, since the slot is shared
 * with every other setting (Phase 114 Theme B). Empties the slot, so a second
 * "undo that" has nothing to undo rather than redoing.
 */
export function undoLastCompanionSetting(): CompanionUndoResult {
  return undoLastSettingChange() as CompanionUndoResult;
}

/** Empty the undo slot. Tests only. */
export function resetCompanionSettingUndoForTest(): void {
  resetSettingUndoForTest();
}
