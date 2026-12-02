// vitest/node: pure schema and data checks — no browser capability needed.
import { describe, expect, it } from 'vitest';

import { CompanionUiActionSchema, McpSetRequest } from './ipc/schemas';
import { SETTING_SPECS } from './settings';
import {
  describeSettingForMcp,
  isCompanionSettingKey,
  SETTINGS_MCP_CONFIRM_TIMEOUT_MS,
  SettingKeyInputSchema,
  settingApplyTimeoutMs,
  SettingsGetOutputSchema,
  SettingsListOutputSchema,
} from './settings-mcp';

const spec = (key: string) => {
  const found = SETTING_SPECS.find((entry) => entry.key === key);
  if (!found) throw new Error(`no spec ${key}`);
  return found;
};

describe('settings_* schemas (Phase 114 Theme E)', () => {
  it('accepts registry-shaped keys and sub-keys, and nothing that could reach a prototype', () => {
    expect(SettingKeyInputSchema.safeParse('terminalFontSize').success).toBe(true);
    expect(SettingKeyInputSchema.safeParse('navVisibility.media').success).toBe(true);
    for (const bad of ['', '__proto__ x', 'a..b', '.a', 'a.', 'x'.repeat(121), 'a b', 'a/b']) {
      expect(SettingKeyInputSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it('carries two new ui arms, the key checked on the wire', () => {
    expect(CompanionUiActionSchema.safeParse({ kind: 'settingsList' }).success).toBe(true);
    expect(CompanionUiActionSchema.safeParse({ kind: 'settingsList', page: 'terminal' }).success).toBe(true);
    expect(CompanionUiActionSchema.safeParse({ kind: 'settingsList', page: 'nope' }).success).toBe(false);
    expect(CompanionUiActionSchema.safeParse({ kind: 'settingApply', key: 'minimap', value: false }).success).toBe(true);
    expect(CompanionUiActionSchema.safeParse({ kind: 'settingApply', key: 'minimap', value: undefined, reset: true }).success).toBe(true);
    expect(CompanionUiActionSchema.safeParse({ kind: 'settingApply', key: 'a b', value: 1 }).success).toBe(false);
  });

  it('adds allowSettings as its own mcp.json switch', () => {
    expect(McpSetRequest.safeParse({ allowSettings: true }).success).toBe(true);
    expect(Object.keys(McpSetRequest.shape)).toContain('allowSettings');
  });
});

describe('describeSettingForMcp', () => {
  it('lists a direct key with its value, default and bounds', () => {
    const entry = describeSettingForMcp(spec('terminalFontSize'), 14);
    expect(entry).toMatchObject({ key: 'terminalFontSize', tier: 'direct', settable: true, value: 14 });
    expect(entry.allowed.kind).toBe('number');
    expect(entry).toHaveProperty('default');
    expect(entry.hasValue).toBeUndefined();
  });

  it('withholds a never key and marks it unsettable with a note', () => {
    const entry = describeSettingForMcp(spec('requirePasscode'), true);
    expect(entry).toMatchObject({ settable: false, hasValue: true, tier: 'never' });
    expect(entry.note).toBeTruthy();
    expect(entry).not.toHaveProperty('value');
    expect(entry).not.toHaveProperty('default');
  });

  it('withholds About me but leaves it settable (it asks first)', () => {
    const entry = describeSettingForMcp(spec('companionAboutUser'), 'I like tea');
    expect(entry).toMatchObject({ settable: true, hasValue: true, tier: 'confirm' });
    expect(JSON.stringify(entry)).not.toContain('tea');
    expect(describeSettingForMcp(spec('companionAboutUser'), '').hasValue).toBe(false);
  });

  it('withholds every never-tier spec in the registry', () => {
    for (const row of SETTING_SPECS.filter((entry) => entry.tier === 'never')) {
      const entry = describeSettingForMcp(row, 'secret-ish');
      expect(JSON.stringify(entry), row.key).not.toContain('secret-ish');
      expect(entry.settable).toBe(false);
    }
  });

  it('fits the list and get output schemas', () => {
    const rows = SETTING_SPECS.map((row) => describeSettingForMcp(row, row.default));
    expect(SettingsListOutputSchema.safeParse({ settings: rows, locked: false }).success).toBe(true);
    expect(SettingsGetOutputSchema.safeParse({ ...rows[0], help: 'h', locked: true }).success).toBe(true);
  });
});

describe('isCompanionSettingKey', () => {
  it('knows the companion keys and their sub-keys, and nothing else', () => {
    expect(isCompanionSettingKey('companionVolume')).toBe(true);
    expect(isCompanionSettingKey('companionVoices.local')).toBe(true);
    expect(isCompanionSettingKey('terminalFontSize')).toBe(false);
  });
});

describe('settingApplyTimeoutMs', () => {
  it('waits for the prompt only when the change may ask', () => {
    expect(settingApplyTimeoutMs('terminalFontSize', 14)).toBeUndefined();
    expect(settingApplyTimeoutMs('requirePasscode', false)).toBeUndefined();
    expect(settingApplyTimeoutMs('updateChannel', 'beta')).toBe(SETTINGS_MCP_CONFIRM_TIMEOUT_MS);
    // A key only a feature manifest describes is not visible to main: wait as if it asks.
    expect(settingApplyTimeoutMs('notInShared', 1)).toBe(SETTINGS_MCP_CONFIRM_TIMEOUT_MS);
  });
});
