import { resetSettingUndoForTest } from '@midnite/studio-frame';
import { McpSetRequest } from '@midnite/studio-shared';
import { beforeEach, describe, expect, it } from 'vitest';

import { installCompanionHost, resolveUiAction } from '@midnite/studio-feature-companion/renderer';

import { useUiStore } from '../../store/ui-store';
import { lastSettingChange, undoLastSetting } from '../../features/settings/setting-apply';
import { STUDIO_COMPANION_HOST } from '../companion-host';

/**
 * Phase 114 Theme E — the `settings_*` arms against Studio's real setter (`applySetting` through the
 * host's `settings` port): an agent's change takes the one undo slot, the real Strict tiers refuse,
 * a feature-owned spec is reachable, and no `mcp.json` switch is a key. Vitest/jsdom; no browser needed.
 */
beforeEach(() => {
  installCompanionHost(STUDIO_COMPANION_HOST);
  useUiStore.setState({ screensaverLocked: false, editorFontSize: 13, allowForceWithLease: false, companionEnabled: false });
  resetSettingUndoForTest();
});

const apply = async (key: string, value: unknown, reset = false) => {
  const result = await resolveUiAction({ kind: 'settingApply', key, value, ...(reset ? { reset: true } : {}) });
  if (!result.ok || result.value.did !== 'settingApply') throw new Error('wrong arm');
  return result.value;
};

describe('settings_* through the real setter', () => {
  it('applies a direct key as mcp and takes the undo slot', async () => {
    expect(await apply('editorFontSize', 16)).toMatchObject({ status: 'applied', previous: 13, next: 16 });
    expect(useUiStore.getState().editorFontSize).toBe(16);
    expect(lastSettingChange()?.keys).toEqual(['editorFontSize']);
    expect(undoLastSetting()).toMatchObject({ ok: true });
    expect(useUiStore.getState().editorFontSize).toBe(13);
  });

  it('refuses a never-tier permission and leaves it alone', async () => {
    expect(await apply('allowForceWithLease', true)).toMatchObject({ status: 'refused', reason: 'never' });
    expect(useUiStore.getState().allowForceWithLease).toBe(false);
    expect(lastSettingChange()).toBeNull();
  });

  it('refuses every mcp.json switch as unknown — none is in the registry', async () => {
    for (const key of Object.keys(McpSetRequest.shape)) {
      expect(await apply(key, true), key).toMatchObject({ status: 'refused', reason: 'unknown' });
    }
  });

  it('refuses a value the spec does not take, and a locked screen', async () => {
    expect(await apply('editorFontSize', 'huge')).toMatchObject({ status: 'refused', reason: 'invalid' });
    useUiStore.setState({ screensaverLocked: true });
    expect(await apply('editorFontSize', 14)).toMatchObject({ status: 'refused', reason: 'locked' });
    expect(useUiStore.getState().editorFontSize).toBe(13);
  });

  it('lists the live registry, feature-owned specs included, without the passcode or any API key', async () => {
    const result = await resolveUiAction({ kind: 'settingsList' });
    if (!result.ok || result.value.did !== 'settingsList') throw new Error('wrong arm');
    const keys = result.value.settings.map((row) => row.key);
    expect(keys).toContain('editorFontSize');
    expect(keys).toContain('optimizerEnabled');
    expect(keys.some((key) => /passcode$|apiKey|agentApiKeys|forgeAccounts/i.test(key) && key !== 'requirePasscode' && key !== 'passcodeOnlyWhenLocked')).toBe(false);
    for (const row of result.value.settings.filter((entry) => entry.tier === 'never')) {
      expect(row, row.key).not.toHaveProperty('value');
      expect(row.settable).toBe(false);
    }
  });
});
