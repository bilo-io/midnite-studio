import {
  checkCompanionGuard,
  isNavItemShown,
  isNavViewShown,
  setNavItemShown,
  setNavViewShown,
  type CompanionSettingKey,
  type CompanionSettingSource,
  type NavVisibility,
  type SettingSource,
  type SettingSpec,
  type ViewId,
} from '@midnite/studio-shared';
import { companionSettingHandler } from '@midnite/studio-feature-companion/renderer';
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

import { bridge } from '../../services/bridge';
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
 * handled by the companion feature's own adapter (`companionSettingHandler`), so
 * Phase 109's rules (profile-only keys, tuned text, the live volume) and its
 * `broadcast-sync.ts` mirroring stay exactly as they are.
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

const refuse = (key: string, reason: SettingRefused['reason'], message: string): SettingRefused => ({
  ok: false,
  key,
  reason,
  message,
});

/** On the spec's step grid from its min, within float noise (a 0.1 line-height step). */
const onStep = (value: number, min: number, step: number): boolean => {
  if (step <= 0) return true;
  const steps = (value - min) / step;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
};

/** Parse a value against the spec's kind. */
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
      return typeof value === 'number' && Number.isFinite(value) && value >= kind.min && value <= kind.max && onStep(value, kind.min, kind.step)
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
/**
 * `navVisibility` leaves are not plain map entries: a row (`media/image`) also answers to its view's key, and a
 * view (`media`) is shown while any of its rows is. These are the store's own rules, so voice, MCP and the
 * page cannot disagree.
 */
const navTarget = (leaf: string): [ViewId, string | undefined] => {
  const [view, tab] = leaf.split('/');
  return [view as ViewId, tab];
};

const readNav = (map: NavVisibility, leaf: string): boolean => {
  const [view, tab] = navTarget(leaf);
  return tab === undefined ? isNavViewShown(map, view) : isNavItemShown(map, view, tab);
};

const writeNav = (map: NavVisibility, leaf: string, shown: boolean): NavVisibility => {
  const [view, tab] = navTarget(leaf);
  return tab === undefined ? setNavViewShown(map, view, shown) : setNavItemShown(map, view, tab, shown);
};

/**
 * What a ui-store action does beyond writing its own field, so a write through
 * the setter does exactly what the page's action does. Audited against every
 * `ui`-storage spec's setter in `ui-store.ts`; every other setter is a plain
 * `set({ key })`, and the bridge pushes for downloads, privacy, clipboard watch
 * and the discard timer run off store subscriptions (`use-settings-sync.ts`,
 * `use-browser-tabs.ts`), which a `setState` already triggers.
 */
const UI_ACTION_EFFECTS: Readonly<
  Record<string, { patch?: (value: unknown) => Partial<State>; afterWrite?: (value: unknown) => void }>
> = {
  // `setPrimaryAgent` / `setPrimaryAgentAndModel` drop the profile pick with the agent.
  primaryAgent: { patch: () => ({ primaryAgentProfileId: null }) },
  // `setBrowserSpellcheck` tells main's sessions.
  browserSpellcheck: {
    afterWrite: (value) => bridge()?.browser.setSpellcheck({ enabled: value === true }),
  },
  // `setBrowserAllowSiteProceed` re-sends the site-safety policy with the current feeds.
  browserAllowSiteProceed: {
    afterWrite: (value) =>
      bridge()?.browser.setSiteSafety({
        allowProceed: value === true,
        feeds: useUiStore.getState().browserReputationFeeds,
      }),
  },
};

/** The `ui` storage adapter for one spec. */
export function uiSettingHandler(spec: SettingSpec): SettingKeyHandler<State> {
  const [root, leaf] = splitKey(spec.key);
  const effects = UI_ACTION_EFFECTS[spec.key];
  const read = (state: State): unknown => {
    const value = (state as unknown as Record<string, unknown>)[root];
    if (leaf === null) return value;
    if (root === 'navVisibility') return readNav(state.navVisibility, leaf);
    const map = (value ?? {}) as Record<string, unknown>;
    return leaf in map ? map[leaf] : spec.default;
  };
  return {
    read,
    patch: (state, value) => {
      const side = effects?.patch?.(value) ?? {};
      if (leaf === null) return { ...side, [root]: value } as Partial<State>;
      if (root === 'navVisibility') {
        return { ...side, navVisibility: writeNav(state.navVisibility, leaf, value === true) };
      }
      const map = ((state as unknown as Record<string, unknown>)[root] ?? {}) as Record<string, unknown>;
      return { ...side, [root]: { ...map, [leaf]: value } } as Partial<State>;
    },
    ...(effects?.afterWrite ? { afterWrite: effects.afterWrite } : {}),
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
      return companionSettingHandler<State>(change.key as CompanionSettingKey);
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

/** The current value of a registry key or sub-key, through its storage adapter; `undefined` when unknown (Phase 114 Theme D's reads). */
export function readSetting(key: string): unknown {
  const spec = settingSpecFor(key);
  if (spec === undefined) return undefined;
  const handler =
    spec.storage === 'companion' ? companionSettingHandler<State>(key as CompanionSettingKey) : uiSettingHandler(spec);
  return handler.read(useUiStore.getState());
}

/** "Undo that": the last change, whatever the key or source, within 60 s. */
export function undoLastSetting(): SettingUndoResult {
  return undoLastSettingChange();
}

export { lastSettingChange };
