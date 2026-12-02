import {
  describeSettingValue,
  spokenSettingValue,
  type SettingSpec,
} from '@midnite/studio-shared';
import { useToastStore } from '@midnite/studio-frame';
import { inSettingOrder, revealSettingChange, revealSettingControl } from '@midnite/studio-feature-companion/renderer';
import { LuSlidersHorizontal, LuToggleRight } from 'react-icons/lu';

import { applySetting, previewSetting, readSetting, undoLastSetting } from '../../features/settings/setting-apply';
import { LIVE_SETTING_SPECS } from '../../features/settings/setting-registry';
import type { PaletteItem } from './source';

/**
 * Generated "Set …" / "Toggle …" palette rows (Phase 114 Theme F).
 *
 * One row per thing the palette can say for a registry setting: a switch gets "Toggle X", an enum gets
 * "Set X to <value>" per value, and a number gets "Set X to <n>" when the typed query carries the number
 * (the palette has no second input, so the value rides in the query). Text and list settings, which need
 * a keyboard or a list editor, get a "Change X…" row that only shows the control.
 *
 * Every write goes through `applySetting(…, 'palette')`, so the tiers, guards, lock and the one undo slot
 * are the setter's own: `never` specs get no row at all (and the setter would refuse one anyway); a
 * `confirm` spec's row asks first, in a toast; page-only names are not in the registry, so they have
 * no row. A row appears only once the query both asks to change something ("set …", "toggle …") and names a setting, so every other query is unchanged.
 */

/** Words that say how to change a setting, not which one. */
const FILLER = new Set(['set', 'toggle', 'to', 'the', 'my', 'turn', 'on', 'off', 'change', 'switch', 'enable', 'disable', 'use', 'a']);

/** A row appears only for a query that asks to change something, so a bare noun ("terminal") lists what it always did. */
const VERBS = new Set(['set', 'toggle', 'turn', 'change', 'switch', 'enable', 'disable']);

/** A number at the end of the query, with its unit when it has one: "14", "80%", "300 ms". */
const TRAILING_NUMBER = /(-?\d+(?:\.\d+)?\s*(?:%|percent|px|pixels?|ms|milliseconds?|seconds?|secs?|s|minutes?|mins?|days?|x|times)?)\s*$/i;

/** How many rows one query may add, so a broad word ("show") cannot bury every other result. */
const MAX_ROWS = 12;

const GROUP = 'Settings';

export type SettingRowDeps = {
  specs: readonly SettingSpec[];
  read: (key: string) => unknown;
  /** Reveal the control before a write; resolves when the ring has started or there is nothing to show. */
  reveal: (change: { key: string; value: unknown; confirmed?: boolean }) => Promise<unknown>;
  /** Show the control for a key without a change (a "Change X…" row); `revealSettingChange` shows nothing for an unchanged value. */
  show: (key: string) => Promise<unknown>;
};

export function liveSettingRowDeps(): SettingRowDeps {
  return {
    specs: LIVE_SETTING_SPECS,
    read: readSetting,
    reveal: (change) => revealSettingChange(change, 'palette', false, (c) => previewSetting(c, 'palette')),
    show: (key) => revealSettingControl(key, { source: 'palette' }),
  };
}

const specText = (spec: SettingSpec): string => `${spec.label} ${spec.aliases.join(' ')}`.toLowerCase();

const toast = (message: string, status: 'info' | 'success' | 'warning', action?: { label: string; onAction: () => void }): void =>
  useToastStore.getState().addToast({ message, status, ...(action ? { action } : {}) });

/** Reveal the control, write through the setter as `palette`, then say what happened and offer Undo. */
async function changeFromPalette(
  spec: SettingSpec,
  value: unknown | ((current: unknown) => unknown),
  deps: SettingRowDeps,
  confirmed = false,
): Promise<void> {
  const result = await inSettingOrder(async () => {
    const next = typeof value === 'function' ? (value as (current: unknown) => unknown)(deps.read(spec.key)) : value;
    const change = { key: spec.key, value: next, ...(confirmed ? { confirmed: true } : {}) };
    await deps.reveal(change);
    return { change, result: applySetting(change, 'palette') };
  });
  if (result.result.ok) {
    const applied = result.result;
    toast(spec.readBack(applied.next as never), 'success', {
      label: 'Undo',
      onAction: () => {
        const undone = undoLastSetting();
        toast(undone.ok ? `Undid ${spec.label.toLowerCase()}.` : 'Nothing to undo.', undone.ok ? 'info' : 'warning');
      },
    });
    return;
  }
  const refused = result.result;
  if (refused.reason === 'confirm') {
    // Ask first: the change is written only once the person says yes in the toast.
    toast(`${spec.label}: ${describeSettingValue(spec.value, result.change.value)}? ${refused.message}`, 'warning', {
      label: 'Yes, change it',
      onAction: () => void changeFromPalette(spec, result.change.value, deps, true),
    });
    return;
  }
  toast(refused.message, 'warning');
}

/** Show the control only; nothing is written. */
async function showControl(spec: SettingSpec, deps: SettingRowDeps): Promise<void> {
  await inSettingOrder(() => deps.show(spec.key));
}

export function settingRows(needle: string, onSelect: () => void, deps: SettingRowDeps = liveSettingRowDeps()): PaletteItem[] {
  const text = needle.trim().toLowerCase();
  if (text.length === 0) return [];
  if (!text.split(/\s+/).some((word) => VERBS.has(word))) return [];
  const numberMatch = TRAILING_NUMBER.exec(text);
  const said = numberMatch?.[1]?.trim() ?? null;
  const words = text
    .replace(TRAILING_NUMBER, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 2 && !FILLER.has(word));
  if (words.length === 0) return [];

  const rows: PaletteItem[] = [];
  const row = (spec: SettingSpec, id: string, label: string, keywords: string, icon: PaletteItem['icon'], detail: string | undefined, run: () => void): void => {
    rows.push({
      id: `setting:${id}`,
      label,
      group: GROUP,
      icon,
      keywords: `${specText(spec)} ${keywords}`,
      ...(detail === undefined ? {} : { detail }),
      run: () => {
        onSelect();
        run();
      },
    });
  };

  for (const spec of deps.specs) {
    // A `never` setting is changed on its page, never from here.
    if (spec.tier === 'never') continue;
    const haystack = specText(spec);
    if (!words.some((word) => haystack.includes(word))) continue;
    const kind = spec.value;
    const current = (): string => describeSettingValue(kind, deps.read(spec.key));
    switch (kind.kind) {
      case 'bool':
        row(spec, `toggle:${spec.key}`, `Toggle ${spec.label}`, 'toggle switch turn on off enable disable', LuToggleRight, `now ${current()}`, () => {
          void changeFromPalette(spec, (now: unknown) => now !== true, deps);
        });
        break;
      case 'enum':
        for (const option of kind.values) {
          const said = kind.spoken[option] ?? option;
          row(spec, `set:${spec.key}:${option}`, `Set ${spec.label} to ${said}`, `set use ${said}`, LuSlidersHorizontal, `now ${current()}`, () => {
            void changeFromPalette(spec, option, deps);
          });
        }
        break;
      case 'number': {
        if (said !== null) {
          const value = spokenSettingValue(kind, said);
          if (typeof value === 'number' && value >= kind.min && value <= kind.max) {
            row(spec, `set:${spec.key}:${value}`, `Set ${spec.label} to ${describeSettingValue(kind, value)}`, `set ${said}`, LuSlidersHorizontal, `now ${current()}`, () => {
              void changeFromPalette(spec, value, deps);
            });
            break;
          }
        }
        if (spec.page !== null) row(spec, `show:${spec.key}`, `Change ${spec.label}…`, 'set change', LuSlidersHorizontal, `now ${current()}`, () => void showControl(spec, deps));
        break;
      }
      case 'text':
      case 'list':
        if (spec.page !== null) row(spec, `show:${spec.key}`, `Change ${spec.label}…`, 'set change', LuSlidersHorizontal, undefined, () => void showControl(spec, deps));
        break;
    }
    if (rows.length >= MAX_ROWS) break;
  }
  return rows.slice(0, MAX_ROWS);
}
