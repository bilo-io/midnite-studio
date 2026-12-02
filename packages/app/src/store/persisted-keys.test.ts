import { describe, expect, it } from 'vitest';

import { SETTING_EXEMPT, SETTING_PAGE_ONLY, settingParentKey } from '@midnite/studio-shared';

import { LIVE_SETTING_SPECS } from '../features/settings/setting-registry';
import { KNOWN_ORPHANS, PREFERENCE_KEYS, SESSION_STATE_KEYS } from './persisted-keys';
import { useUiStore } from './ui-store';

/**
 * Every non-test `.ts`/`.tsx` source file under `features/settings/`, as text —
 * plus the settings pages feature packages contribute (Phase 113 Theme C:
 * Settings ▸ Workspace Optimizer and Trash Safety moved to
 * `packages/features/optimizer/renderer/settings/`).
 *
 * `import.meta.glob` (Vite, not `node:fs`) — the same instrument
 * `icon-names.test.ts` uses, and for the same reason: the renderer's own
 * eslint boundary forbids node builtins under `src/`, `.test.ts` files
 * included.
 */
const SETTINGS_SOURCES = import.meta.glob(['../features/settings/**/*.{ts,tsx}', '../../../features/*/renderer/settings/**/*.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const SETTINGS_SOURCE_TEXT = Object.entries(SETTINGS_SOURCES)
  .filter(([path]) => !path.endsWith('.test.ts') && !path.endsWith('.test.tsx'))
  .map(([, source]) => source);

/**
 * Every persisted key, read from the store's own `partialize` rather than
 * re-typed here — the same `persist.getOptions()` instrument
 * `ui-store.test.ts` already uses. This is the runtime source of truth
 * `keyof PersistedUi` cannot give a test, since types are erased at runtime.
 */
function actualPersistedKeys(): string[] {
  const partialize = useUiStore.persist.getOptions().partialize;
  if (!partialize) throw new Error('useUiStore has no partialize configured');
  return Object.keys(partialize(useUiStore.getState()));
}

/** A crude but honest check: does *some* file under `features/settings/` name this identifier? */
function isNamedInSettings(key: string): boolean {
  const pattern = new RegExp(`\\b${key}\\b`);
  return SETTINGS_SOURCE_TEXT.some((source) => pattern.test(source));
}

describe('persisted-keys partition', () => {
  it('finds settings sources via the glob (a guard on the guard)', () => {
    expect(SETTINGS_SOURCE_TEXT.length).toBeGreaterThan(10);
  });

  it('has no duplicate entries within PREFERENCE_KEYS', () => {
    expect(new Set(PREFERENCE_KEYS).size).toBe(PREFERENCE_KEYS.length);
  });

  it('has no duplicate entries within SESSION_STATE_KEYS', () => {
    expect(new Set(SESSION_STATE_KEYS).size).toBe(SESSION_STATE_KEYS.length);
  });

  it('has no key in both PREFERENCE_KEYS and SESSION_STATE_KEYS', () => {
    const preferenceSet = new Set<string>(PREFERENCE_KEYS);
    const overlap = SESSION_STATE_KEYS.filter((key) => preferenceSet.has(key));
    expect(overlap).toEqual([]);
  });

  it('covers every key useUiStore actually persists, with no gap and no extra', () => {
    const actual = new Set(actualPersistedKeys());
    const listed = new Set<string>([...PREFERENCE_KEYS, ...SESSION_STATE_KEYS]);

    const missing = [...actual].filter((key) => !listed.has(key));
    const stale = [...listed].filter((key) => !actual.has(key));

    expect(missing).toEqual([]);
    expect(stale).toEqual([]);
  });

  it('has KNOWN_ORPHANS as exactly the recorded, undocumented preferences', () => {
    expect([...KNOWN_ORPHANS].sort()).toEqual(
      [
        // Phase 63's own find (Decision 6).
        'browserLayout',
        'loopAgents',
        'loopChoices',
        'loopModels',
        'loopSchedules',
        'loopEnabled',
        'loopModifierSkills',
        'loopRunOptions',
        // Phase 64's `editor*` preferences, orphaned by a sibling PR (#164)
        // that landed mid-flight — not this phase's scope to build.
        'editorFontFamily',
        'editorFontSize',
        'editorMinimap',
        'editorTabSize',
        'editorWordWrap',
        // Phase 79 Theme A's five `companion*` preferences sat here for
        // exactly one phase slice and are gone: Theme H built
        // `companion-page.tsx`, which is what leaving this list is supposed to
        // look like. Phase 83 Theme A's `enabledWebApps` sat here the same way,
        // for exactly one phase slice, and is gone the same way: Theme E
        // built `web-apps-page.tsx`.
        // Phase 89 Theme E's own: the layout pill row.
        'layoutId',
        // The Knowledge canvas's detail budget, same reasoning: the detail pill row.
        'knowledgeDetailId',
      ].sort(),
    );
  });

  it.each(PREFERENCE_KEYS.filter((key) => !(KNOWN_ORPHANS as readonly string[]).includes(key)))(
    'names preference key %s in some file under features/settings/',
    (key) => {
      expect(isNamedInSettings(key)).toBe(true);
    },
  );

  it('fails on a key deliberately unmentioned in settings source (proves the check bites)', () => {
    expect(isNamedInSettings('thisKeyDoesNotExistAnywhereInSettings')).toBe(false);
  });
});

/**
 * Phase 114 Theme A — the settings registry covers every preference. A key is
 * covered when it has a spec, a page-only row, a named exemption, or sub-key
 * rows under it (`navVisibility.media`). A preference added without one fails
 * here, the same way a key added without a partition entry fails to typecheck.
 */
const REGISTRY_ROWS = [...LIVE_SETTING_SPECS, ...SETTING_PAGE_ONLY, ...SETTING_EXEMPT];

function isDescribed(key: string, rows: readonly { key: string }[] = REGISTRY_ROWS): boolean {
  return rows.some((row) => row.key === key || settingParentKey(row.key) === key);
}

describe('settings registry coverage', () => {
  it.each(PREFERENCE_KEYS)('%s has a spec, a page-only row or a named exemption', (key) => {
    expect(isDescribed(key)).toBe(true);
  });

  it('describes nothing that is not a preference', () => {
    const preferences = new Set<string>(PREFERENCE_KEYS);
    expect(REGISTRY_ROWS.map((row) => settingParentKey(row.key)).filter((key) => !preferences.has(key))).toEqual([]);
  });

  it('exempts only KNOWN_ORPHANS, and spec-less orphans only', () => {
    const orphans = new Set<string>(KNOWN_ORPHANS);
    expect(SETTING_EXEMPT.filter((row) => !orphans.has(row.key))).toEqual([]);
  });

  it('fails on a preference the registry does not describe (proves the check bites)', () => {
    expect(isDescribed('graphShowCi', REGISTRY_ROWS.filter((row) => row.key !== 'graphShowCi'))).toBe(false);
  });
});
