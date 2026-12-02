// vitest/jsdom: reads the live ui-store's initial state — no browser capability needed.
import { describe, expect, it } from 'vitest';

import { NAV_VISIBILITY_SETTING_VIEWS, settingSpecProblems, type SettingSpec } from '@midnite/studio-shared';
import { SETTINGS_SECTIONS } from '@midnite/studio-frame';
import {
  TERMINAL_FONT_SIZE_MAX,
  TERMINAL_FONT_SIZE_MIN,
  TERMINAL_LINE_HEIGHT_MAX,
  TERMINAL_LINE_HEIGHT_MIN,
} from '@midnite/studio-feature-terminal/renderer';

import { RAIL_VIEW_IDS } from '../../components/nav-visibility';
import { useUiStore } from '../../store/ui-store';
import { LIVE_SETTING_SPECS, settingSpecFor } from './setting-registry';
import {
  WORKFLOW_RUN_HISTORY_CAP_MAX,
  WORKFLOW_RUN_HISTORY_CAP_MIN,
  WORKFLOW_TIMEOUT_MAX_S,
  WORKFLOW_TIMEOUT_MIN_S,
} from './settings-pages/workflows-page';

/**
 * Phase 114 Theme A is a description layer: a spec must say exactly what the
 * store already does. Each spec's `default` is held to `useUiStore`'s own
 * initial value, so a spec cannot drift from (or quietly redefine) a default.
 */

/** Sparse maps, where an absent leaf means the spec's default (`navVisibility`: absent = shown). */
const SPARSE_PARENTS = new Set(['navVisibility']);

function initialValue(spec: SettingSpec): unknown {
  const state = useUiStore.getState() as unknown as Record<string, unknown>;
  const [parent, ...rest] = spec.key.split('.');
  let value: unknown = state[parent!];
  for (const part of rest) value = (value as Record<string, unknown> | undefined)?.[part];
  if (value === undefined && SPARSE_PARENTS.has(parent!)) return spec.default;
  return value;
}

describe('the live settings registry', () => {
  it("merges shared's page specs and the feature manifests' with no key twice", () => {
    const keys = LIVE_SETTING_SPECS.map((spec) => spec.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('optimizerEnabled');
  });

  it.each(LIVE_SETTING_SPECS.map((spec) => [spec.key, spec] as const))(
    "%s's default is the store's initial value",
    (_key, spec) => {
      expect(spec.default).toEqual(initialValue(spec));
    },
  );

  it("pins each page's defaults", () => {
    const byPage: Record<string, Record<string, unknown>> = {};
    for (const spec of LIVE_SETTING_SPECS) (byPage[spec.page ?? 'noControl'] ??= {})[spec.key] = spec.default;
    expect(byPage).toMatchSnapshot();
  });

  it("names only sections the frame's SETTINGS_SECTIONS lists, and is otherwise sound", () => {
    expect(LIVE_SETTING_SPECS.flatMap((spec) => settingSpecProblems(spec, SETTINGS_SECTIONS))).toEqual([]);
  });

  it('has one navVisibility sub-key per rail view, named as the rail names it', () => {
    expect(NAV_VISIBILITY_SETTING_VIEWS.map(([view]) => view)).toEqual([...RAIL_VIEW_IDS]);
  });

  it("keeps number ranges in step with the pages' own bounds", () => {
    expect(settingSpecFor('terminalFontSize')?.value).toMatchObject({ min: TERMINAL_FONT_SIZE_MIN, max: TERMINAL_FONT_SIZE_MAX });
    expect(settingSpecFor('terminalLineHeight')?.value).toMatchObject({
      min: TERMINAL_LINE_HEIGHT_MIN,
      max: TERMINAL_LINE_HEIGHT_MAX,
    });
    expect(settingSpecFor('workflowDefaultTimeoutS')?.value).toMatchObject({
      min: WORKFLOW_TIMEOUT_MIN_S,
      max: WORKFLOW_TIMEOUT_MAX_S,
    });
    expect(settingSpecFor('workflowRunHistoryCap')?.value).toMatchObject({
      min: WORKFLOW_RUN_HISTORY_CAP_MIN,
      max: WORKFLOW_RUN_HISTORY_CAP_MAX,
    });
  });

  it('marks exactly the companion page as companion storage', () => {
    for (const spec of LIVE_SETTING_SPECS) expect(spec.storage, spec.key).toBe(spec.page === 'companion' ? 'companion' : 'ui');
  });
});
