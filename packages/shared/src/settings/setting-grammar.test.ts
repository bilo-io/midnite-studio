import { describe, expect, it } from 'vitest';

import { CompanionIntentSchema, parseIntent, type CompanionVocabulary } from '../companion';
import { SETTING_INTENT_KEYS, SETTING_SPECS } from './index';
import { spokenNumber, spokenSettingValue } from './setting-grammar';
import { pageOnlyVocabularyRows, SETTING_PAGE_ONLY_NAMES, settingVocabularyRows } from './setting-vocabulary';

/** Phase 114 Theme D — the registry-wide voice grammar, read through `parseIntent` as the companion does. */

const vocabulary: CompanionVocabulary = {
  views: [{ id: 'graph', label: 'Commit Graph', keywords: 'git history commits branches log' }],
  settingsPages: [{ id: 'terminal', label: 'Terminal' }],
  commands: [],
  skills: [],
  repos: [],
  settings: settingVocabularyRows(SETTING_SPECS),
  pageOnlySettings: pageOnlyVocabularyRows(SETTING_SPECS),
};

const parse = (text: string) => parseIntent(text, vocabulary);

describe('the registry rows', () => {
  it('lists every non-never, non-list spec once, the companion rows first', () => {
    const rows = vocabulary.settings ?? [];
    expect(new Set(rows.map((row) => row.key)).size).toBe(rows.length);
    expect(rows[0]?.key.startsWith('companion') || rows[0]?.key.startsWith('voice')).toBe(true);
    for (const row of rows) expect(SETTING_SPECS.find((spec) => spec.key === row.key)?.tier).not.toBe('never');
  });

  it('keeps every never spec out of settings and in pageOnlySettings', () => {
    const never = SETTING_SPECS.filter((spec) => spec.tier === 'never').map((spec) => spec.key);
    expect(never.length).toBeGreaterThan(0);
    expect((vocabulary.settings ?? []).some((row) => never.includes(row.key))).toBe(false);
    expect((vocabulary.pageOnlySettings ?? []).map((row) => row.key).sort()).toEqual(
      [...never, ...SETTING_PAGE_ONLY_NAMES.map((row) => row.key)].sort(),
    );
    for (const key of never) expect(SETTING_INTENT_KEYS).not.toContain(key);
  });
});

describe('parseIntent — any registry setting (Theme D)', () => {
  it.each([
    // bool
    ['turn the minimap off', { kind: 'setting', key: 'editorMinimap', value: false }],
    ['turn on auto fetch', { kind: 'setting', key: 'autoFetchEnabled', value: true }],
    ['disable auto fetch', { kind: 'setting', key: 'autoFetchEnabled', value: false }],
    ['toggle the minimap', { kind: 'setting', key: 'editorMinimap', value: null, op: 'toggle' }],
    // enum
    ['set the graph density to compact', { kind: 'setting', key: 'graphDensity', value: 'compact', said: 'compact' }],
    ['use compact graph density', { kind: 'setting', key: 'graphDensity', value: 'compact', said: 'compact graph density' }],
    // number, set and stepped
    [
      'set the terminal font size to 14',
      { kind: 'setting', key: 'terminalFontSize', value: 14, said: '14' },
    ],
    ['set the terminal font size to fourteen', { kind: 'setting', key: 'terminalFontSize', value: 14, said: 'fourteen' }],
    ['terminal font size up', { kind: 'setting', key: 'terminalFontSize', value: 1, op: 'step' }],
    ['decrease the terminal font size', { kind: 'setting', key: 'terminalFontSize', value: -1, op: 'step' }],
    // sub-key
    ['hide Media from the rail', { kind: 'setting', key: 'navVisibility.media', value: false }],
    ['show media in the sidenav', { kind: 'setting', key: 'navVisibility.media', value: true }],
    ['hide the CI column', { kind: 'setting', key: 'graphShowCi', value: false }],
  ])('%s', (text, intent) => {
    expect(parse(text)).toEqual(intent);
    expect(CompanionIntentSchema.safeParse(parse(text)).success).toBe(true);
  });

  it('names every spec a phrase matches, so the hand-off can ask', () => {
    expect(parse('set the font size to 14')).toEqual({
      kind: 'setting',
      key: 'terminalFontSize',
      alternatives: ['editorFontSize'],
      value: 14,
      said: '14',
    });
  });

  it('refuses a never-tier setting by name as page-only, offering its page', () => {
    expect(parse('turn on force push')).toEqual({ kind: 'pageOnlySetting', key: 'allowForceWithLease', page: 'gitSafety' });
    expect(parse('enable require passcode')).toEqual({ kind: 'pageOnlySetting', key: 'requirePasscode', page: 'screenLock' });
    expect(CompanionIntentSchema.safeParse(parse('turn on force push')).success).toBe(true);
  });

  it.each([
    ['allow force-push', 'allowForceWithLease', 'gitSafety'],
    ['set my passcode', 'screenLock.passcode', 'screenLock'],
    ['turn on agent UI control', 'mcp.allowUi', 'mcp'],
    ['change the API key', 'agent.apiKeys', 'agent'],
  ])('refuses "%s" as page-only — secrets and main-side switches too', (text, key, page) => {
    expect(parse(text)).toEqual({ kind: 'pageOnlySetting', key, page });
    expect(CompanionIntentSchema.safeParse(parse(text)).success).toBe(true);
  });

  it('cannot express a never-tier change, from the grammar or a router', () => {
    expect(JSON.stringify(parse('turn on force push'))).not.toContain('"kind":"setting"');
    expect(CompanionIntentSchema.safeParse({ kind: 'setting', key: 'allowForceWithLease', value: true }).success).toBe(false);
    expect(CompanionIntentSchema.safeParse({ kind: 'settingRead', key: 'requirePasscode', ask: 'value' }).success).toBe(false);
  });

  it('refuses a router value that does not fit the spec', () => {
    expect(CompanionIntentSchema.safeParse({ kind: 'setting', key: 'terminalFontSize', value: 99 }).success).toBe(false);
    expect(CompanionIntentSchema.safeParse({ kind: 'setting', key: 'terminalFontSize', value: 14 }).success).toBe(true);
    expect(CompanionIntentSchema.safeParse({ kind: 'setting', key: 'graphDensity', value: 'huge' }).success).toBe(false);
    expect(CompanionIntentSchema.safeParse({ kind: 'setting', key: 'terminalFontSize', value: null, op: 'toggle' }).success).toBe(false);
  });

  it.each([
    ["what's the terminal font size set to?", { kind: 'settingRead', key: 'terminalFontSize', ask: 'value' }],
    ['what is the terminal font size', { kind: 'settingRead', key: 'terminalFontSize', ask: 'value' }],
    ['what does auto fetch do?', { kind: 'settingRead', key: 'autoFetchEnabled', ask: 'help' }],
    ["what's in here?", { kind: 'settingsHere' }],
    ['what can I change here', { kind: 'settingsHere' }],
  ])('reads: %s', (text, intent) => {
    expect(parse(text)).toEqual(intent);
  });

  it('leaves a question about a person alone — a read takes no possessive', () => {
    for (const text of ["what's my name?", "what's your name?", 'what does my name do']) {
      expect(parse(text).kind).toBe('freeform');
    }
  });

  it('does not refuse a loose MCP question as page-only', () => {
    expect(parse('set up mcp').kind).not.toBe('pageOnlySetting');
    expect(parse('update mcp').kind).not.toBe('pageOnlySetting');
  });

  it('leaves a line no row names alone', () => {
    expect(parse('turn the flux capacitor off').kind).toBe('freeform');
    expect(parse('set the mood to jazz').kind).toBe('freeform');
  });

  it('says nothing new without a vocabulary', () => {
    expect(parseIntent('turn the minimap off').kind).toBe('freeform');
  });
});

describe('spoken values', () => {
  it('reads numbers as words or digits', () => {
    expect(spokenNumber('14')).toBe(14);
    expect(spokenNumber('twenty five')).toBe(25);
    expect(spokenNumber('a hundred')).toBe(100);
    expect(spokenNumber('lots')).toBeNull();
  });

  it('reads a unit against the stored one', () => {
    const ms = { kind: 'number', min: 0, max: 7_200_000, step: 60_000, spokenUnit: 'ms' } as const;
    expect(spokenSettingValue(ms, 'ten minutes')).toBe(600_000);
    expect(spokenSettingValue(ms, '90 seconds')).toBe(90_000);
    expect(spokenSettingValue(ms, '5')).toBe(300_000);
    const percent = { kind: 'number', min: 0, max: 1, step: 0.05, spokenUnit: 'percent' } as const;
    expect(spokenSettingValue(percent, '50 percent')).toBe(0.5);
  });
});
