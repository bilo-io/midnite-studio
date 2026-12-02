import { companionSettingsVocabulary, SETTING_SPECS } from '@midnite/studio-shared';
import { afterEach, describe, expect, it } from 'vitest';

import { getCompanionHost, installCompanionHost } from './host';
import { lastRevealedSection, LAST_REVEALED_MEMORY_MS, resetLastRevealedForTest, revealSettingControl, settingsSectionOnScreen } from './settings-reveal';
import { createTestCompanionHost } from './testing';
import { buildVocabulary, settingsPageOnScreen, withSettingsPageOnScreen } from './vocabulary';

/** Phase 114 Theme D — the vocabulary's settings come from the registry, and the page on screen rides along. */

afterEach(() => resetLastRevealedForTest());

const settingsPort = {
  specs: () => SETTING_SPECS,
  read: () => undefined,
  preview: () => ({ ok: false as const, key: 'x', reason: 'unknown' as const, message: '' }),
  apply: () => ({ ok: false as const, key: 'x', reason: 'unknown' as const, message: '' }),
};

describe('CompanionVocabulary.settings', () => {
  it('is the companion rows alone on a host with no setter, exactly as before', () => {
    const vocabulary = buildVocabulary([]);
    expect(vocabulary.settings).toEqual(companionSettingsVocabulary());
    expect(vocabulary.pageOnlySettings).toBeUndefined();
  });

  it('is the whole registry over a host setter, never-tier rows only by name', () => {
    installCompanionHost(createTestCompanionHost({ settings: settingsPort }));
    const vocabulary = buildVocabulary([]);
    const keys = (vocabulary.settings ?? []).map((row) => row.key);
    expect(keys).toContain('terminalFontSize');
    expect(keys).toContain('navVisibility.media');
    expect(keys).not.toContain('allowForceWithLease');
    expect((vocabulary.pageOnlySettings ?? []).map((row) => row.key)).toContain('allowForceWithLease');
  });
});

describe('the settings page on screen', () => {
  it('is the settings page only while Settings is the active view', () => {
    const ui = getCompanionHost().ui;
    ui.setState({ activeView: 'graph', settingsPage: 'terminal' });
    expect(settingsPageOnScreen()).toBeNull();
    expect(withSettingsPageOnScreen(buildVocabulary([])).settingsPageOnScreen).toBeUndefined();
    ui.setState({ activeView: 'settings', settingsPage: 'terminal' });
    expect(settingsPageOnScreen()).toBe('terminal');
    expect(withSettingsPageOnScreen(buildVocabulary([])).settingsPageOnScreen).toBe('terminal');
  });
});

describe('the section on screen', () => {
  it('is the one the last reveal opened, while it is recent, else the top one laid out', async () => {
    const result = await revealSettingControl(
      'terminalFontSize',
      { source: 'voice' },
      {
        specFor: (key) => SETTING_SPECS.find((spec) => spec.key === key),
        reveal: async () => ({ ok: true, say: '' }) as never,
        onScreen: () => false,
        unsavedFile: () => false,
      },
    );
    expect(result).toBe('revealed');
    const at = lastRevealedSection()!.at;
    expect(settingsSectionOnScreen('terminal', at)).toBe('appearance');
    expect(settingsSectionOnScreen('graph', at)).toBeNull();
    expect(settingsSectionOnScreen('terminal', at + LAST_REVEALED_MEMORY_MS + 1)).toBeNull();
  });
});
