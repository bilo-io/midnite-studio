import {
  pageOnlyVocabularyRows,
  SETTING_SPECS,
  settingVocabularyRows,
  type SettingSpec,
  type SettingsPageId,
} from '@midnite/studio-shared';
import type { SettingEngineChange, SettingEvaluation } from '@midnite/studio-frame';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PendingAction, PendingChoiceAction } from './companion-store';
import { resetHandoffState, submitInput, type AppSettingsPort } from './handoff';
import { fakeHandoffDeps, fakeStore, vocabularyFixture } from './test-doubles';

/**
 * Phase 114 Theme D — `act()`'s registry-wide `setting`, `settingRead`, `settingsHere` and
 * `pageOnlySetting` arms against a fake app setter. The real setter's tiers are
 * `setting-apply.test.ts`'s in the app; this fake mirrors them (a `never` key is refused, a
 * `confirm` key needs `confirmed`), so the hand-off is seen never to route around them.
 */

afterEach(() => resetHandoffState());

const vocabulary = vocabularyFixture({
  settingsPages: [
    { id: 'terminal', label: 'Terminal' },
    { id: 'graph', label: 'Graph' },
    { id: 'gitSafety', label: 'Git Safety' },
    { id: 'sidebar', label: 'Sidebar' },
  ],
  settings: settingVocabularyRows(SETTING_SPECS),
  pageOnlySettings: pageOnlyVocabularyRows(SETTING_SPECS),
});

const byKey = new Map(SETTING_SPECS.map((spec) => [spec.key, spec]));

function fakeAppSettings(options: { page?: SettingsPageId | null; changedAt?: Record<string, number>; section?: string | null } = {}) {
  const values = new Map<string, unknown>(SETTING_SPECS.map((spec) => [spec.key, spec.default]));
  const applied: SettingEngineChange[] = [];
  const evaluate = (change: SettingEngineChange): SettingEvaluation => {
    const spec = byKey.get(change.key);
    if (spec === undefined) return { ok: false, key: change.key, reason: 'unknown', message: "That isn't a setting I know." };
    const tier = spec.directValues?.some((value) => Object.is(value, change.value)) ? 'direct' : spec.tier;
    if (tier === 'never') return { ok: false, key: change.key, reason: 'never', message: 'Page only.' };
    if (tier === 'confirm' && change.confirmed !== true) return { ok: false, key: change.key, reason: 'confirm', message: 'Needs a yes.' };
    return { ok: true, key: change.key, previous: values.get(change.key), next: change.value, tier };
  };
  const spoken: string[] = [];
  const port: AppSettingsPort = {
    spec: (key) => byKey.get(key),
    specs: () => SETTING_SPECS,
    read: (key) => values.get(key),
    preview: evaluate,
    applyAndAnnounce: async (change, speak) => {
      const result = evaluate(change);
      if (result.ok) {
        applied.push(change);
        values.set(change.key, change.value);
        if (JSON.stringify(result.previous) !== JSON.stringify(result.next)) {
          const line = byKey.get(change.key)!.readBack(change.value);
          spoken.push(line);
          await speak(line);
        }
      }
      return result;
    },
    pageOnScreen: () => options.page ?? null,
    changedAt: (key) => options.changedAt?.[key] ?? null,
    sectionOnScreen: () => options.section ?? null,
    sectionLabel: (_page, section) => (section === 'appearance' ? 'Appearance' : null),
  };
  return { port, values, applied, spoken };
}

function slot() {
  let current: PendingAction | null = null;
  return {
    pendingAction: () => current,
    setPendingAction: (next: PendingAction | null) => {
      current = next;
    },
  };
}

function setup(options: Parameters<typeof fakeAppSettings>[0] = {}) {
  const store = fakeStore();
  const app = fakeAppSettings(options);
  const pending = slot();
  const navigate = vi.fn(async () => ({ say: 'Here it is.' }));
  const deps = fakeHandoffDeps({ store, vocabulary: () => vocabulary, appSettings: app.port, navigate, ...pending });
  return { store, app, pending, navigate, deps };
}

const confirmSpec = SETTING_SPECS.find(
  (spec): spec is SettingSpec =>
    spec.tier === 'confirm' &&
    spec.value.kind === 'bool' &&
    spec.default === false &&
    !spec.key.startsWith('companion') &&
    !spec.key.startsWith('voice') &&
    !(spec.directValues ?? []).includes(true) &&
    spec.aliases.length > 0,
);

describe('changing any setting by voice', () => {
  it('a bool: "turn the minimap on"', async () => {
    const { app, store, deps } = setup();
    await submitInput('turn the minimap on', deps);
    expect(app.applied).toEqual([{ key: 'editorMinimap', value: true }]);
    expect(store.lines().at(-1)).toBe('companion: Minimap is on.');
  });

  it('an enum: "set the graph density to compact"', async () => {
    const { app, deps } = setup();
    await submitInput('set the graph density to compact', deps);
    expect(app.values.get('graphDensity')).toBe('compact');
  });

  it('a number step: "terminal font size up", stopping at the top', async () => {
    const { app, store, deps } = setup();
    await submitInput('terminal font size up', deps);
    expect(app.values.get('terminalFontSize')).toBe(13);
    app.values.set('terminalFontSize', 20);
    await submitInput('terminal font size up', deps);
    expect(store.lines().at(-1)).toBe('companion: Font size is as high as it goes.');
  });

  it('a sub-key: "hide Media from the rail", read back in its own sentence', async () => {
    const { app, store, deps } = setup();
    await submitInput('hide Media from the rail', deps);
    expect(app.values.get('navVisibility.media')).toBe(false);
    expect(store.lines().at(-1)).toBe('companion: Media is hidden from the rail.');
  });

  it('a toggle flips what is there', async () => {
    const { app, deps } = setup();
    await submitInput('toggle the minimap', deps);
    expect(app.values.get('editorMinimap')).toBe(true);
    await submitInput('toggle the minimap', deps);
    expect(app.values.get('editorMinimap')).toBe(false);
  });

  it('says so when nothing would change', async () => {
    const { store, deps } = setup();
    await submitInput('turn the minimap off', deps);
    expect(store.lines().at(-1)).toBe("companion: No change — it's already off.");
  });

  it('a confirm tier asks first, and the yes applies it', async () => {
    expect(confirmSpec).toBeDefined();
    const { app, store, pending, deps } = setup();
    await submitInput(`turn on ${confirmSpec!.aliases[0]}`, deps);
    expect(app.applied).toEqual([]);
    expect(pending.pendingAction()?.kind).toBe('setting');
    expect(store.lines().at(-1)).toMatch(/\? Say yes, press Return, or tap Run\.$/);
    await submitInput('yes', deps);
    expect(app.applied).toEqual([{ key: confirmSpec!.key, value: true, confirmed: true }]);
  });

  it('a never tier is refused as page-only and offers its page — nothing is written', async () => {
    const { app, store, pending, navigate, deps } = setup();
    await submitInput('allow force-push', deps);
    await submitInput('turn on force push', deps);
    expect(app.applied).toEqual([]);
    expect(store.lines().at(-1)).toBe("companion: That one's page-only — want me to open it?");
    expect(pending.pendingAction()).toMatchObject({ kind: 'openSettings', target: { kind: 'setting', page: 'gitSafety', key: 'allowForceWithLease' } });
    await submitInput('yes', deps);
    expect(navigate).toHaveBeenCalledWith({ kind: 'navigate', target: { kind: 'setting', page: 'gitSafety', section: expect.any(String), key: 'allowForceWithLease' } });
  });
});

describe('one phrase, several settings (Decision 9)', () => {
  it('the page on screen wins outright', async () => {
    const { app, pending, deps } = setup({ page: 'terminal' });
    await submitInput('set the font size to 14', deps);
    expect(app.applied).toEqual([{ key: 'terminalFontSize', value: 14 }]);
    expect(pending.pendingAction()).toBeNull();
  });

  it('elsewhere it posts a choice, most recently changed first, and a pick carries on', async () => {
    const { app, store, pending, deps } = setup({ page: 'graph', changedAt: { editorFontSize: 5 } });
    await submitInput('set the font size to 14', deps);
    expect(app.applied).toEqual([]);
    const choice = pending.pendingAction() as PendingChoiceAction;
    expect(choice.kind).toBe('choice');
    expect(choice.options.map((option) => option.title)).toEqual(['Editor font size', 'Font size']);
    expect(store.lines().at(-1)).toBe('companion: Two settings match — the first is Editor font size.');
    await submitInput('two', deps);
    expect(app.applied).toEqual([{ key: 'terminalFontSize', value: 14 }]);
  });

  it('a yes picks the first', async () => {
    const { app, deps } = setup();
    await submitInput('set the font size to 14', deps);
    await submitInput('yes', deps);
    expect(app.applied).toEqual([{ key: 'terminalFontSize', value: 14 }]);
  });
});

describe('reads', () => {
  it('"what\'s the terminal font size?" speaks the value through readBack', async () => {
    const { store, deps } = setup();
    await submitInput("what's the terminal font size?", deps);
    expect(store.lines().at(-1)).toBe('companion: Font size is 12 pixels.');
  });

  it('"what does auto fetch do?" speaks the help and offers to show it', async () => {
    const { store, pending, deps } = setup();
    await submitInput('what does auto fetch do?', deps);
    expect(store.lines().at(-1)).toMatch(/^companion: Runs in the background.*Want me to change it\? Say yes and I'll show it\.$/);
    expect(pending.pendingAction()).toMatchObject({ kind: 'openSettings', target: { key: 'autoFetchEnabled' } });
  });

  it('"what\'s in here?" reads the section on screen, each control and its value', async () => {
    const { store, deps } = setup({ page: 'terminal', section: 'appearance' });
    await submitInput("what's in here?", deps);
    const line = store.lines().at(-1) ?? '';
    expect(line).toMatch(/^companion: Appearance — /);
    expect(line).toContain('Font size: 12 pixels');
  });

  it('"what\'s in here?" off a settings page says to open one', async () => {
    const { store, deps } = setup();
    await submitInput("what's in here?", deps);
    expect(store.lines().at(-1)).toBe('companion: Open a settings page first, then ask me what is in it.');
  });
});
