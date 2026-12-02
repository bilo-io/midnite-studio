import { SETTINGS_MCP_COMPANION_OFF_MESSAGE, SETTINGS_MCP_CONFIRM_TIMEOUT_MS, SETTINGS_MCP_OFF_MESSAGE } from '@midnite/studio-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as uiBridge from '@midnite/studio-feature-companion/main/ui-bridge';
import { MCP_HANDLERS } from './dispatch';
import { McpToolError } from './errors';
import { settingsGet, settingsList, settingsReset, settingsSet } from './settings-tools';
import {
  resetMcpAllowUiStateForTests,
  setMcpAllowCompanionSettingsState,
  setMcpAllowSettingsState,
  setMcpAllowUiState,
} from './ui-gate';

/**
 * vitest: the `settings_*` MCP handlers (Phase 114 Theme E) — the `allowSettings` switch that gates
 * all four, reads included; the refusal of an `mcp.json` switch by name; the wait a confirm-tier change
 * gets; and the answers built from the renderer's reply. The renderer half (registry, tiers, guards,
 * the in-app prompt, reveal, undo) is `ui-requests-app-settings.test.ts`'s.
 */

vi.mock('@midnite/studio-feature-companion/main/ui-bridge', () => ({
  requestUiAction: vi.fn(),
  UI_BRIDGE_TIMEOUT_MESSAGE: 'the window did not answer',
}));

const requestUiAction = vi.mocked(uiBridge.requestUiAction);

beforeEach(() => setMcpAllowSettingsState(true));

afterEach(() => {
  resetMcpAllowUiStateForTests();
  requestUiAction.mockReset();
});

async function refusal(promise: Promise<unknown>): Promise<McpToolError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(McpToolError);
  return error as McpToolError;
}

const ROW = {
  key: 'terminalFontSize',
  label: 'Font size',
  page: 'terminal' as const,
  tier: 'direct' as const,
  allowed: { kind: 'number' as const, min: 8, max: 32, step: 1 },
  settable: true,
  value: 13,
  default: 13,
  help: 'The terminal font size.',
};

describe('the allowSettings switch', () => {
  it('refuses all four, reads included, naming the switch — before any IPC', async () => {
    setMcpAllowSettingsState(false);
    // The companion switch being on does not widen into app settings (Decision 6), nor does allowUi.
    setMcpAllowCompanionSettingsState(true);
    setMcpAllowUiState(true);
    for (const call of [
      () => settingsList({}),
      () => settingsGet({ key: 'terminalFontSize' }),
      () => settingsSet({ key: 'terminalFontSize', value: 14 }),
      () => settingsReset({ key: 'terminalFontSize' }),
    ]) {
      const error = await refusal(call());
      expect(error.kind).toBe('refused');
      expect(error.message).toBe(SETTINGS_MCP_OFF_MESSAGE);
    }
    expect(requestUiAction).not.toHaveBeenCalled();
  });

  it('is registered under each tool id', () => {
    expect(MCP_HANDLERS.settings_list).toBe(settingsList);
    expect(MCP_HANDLERS.settings_get).toBe(settingsGet);
    expect(MCP_HANDLERS.settings_set).toBe(settingsSet);
    expect(MCP_HANDLERS.settings_reset).toBe(settingsReset);
  });
});

describe('mcp.json switches are never a setting', () => {
  it.each(['allowSettings', 'allowCompanionSettings', 'allowUi', 'enabled'])('refuses %s without asking the window', async (key) => {
    expect(await settingsSet({ key, value: true })).toMatchObject({ status: 'refused', reason: 'never', key });
    expect(await settingsReset({ key })).toMatchObject({ status: 'refused', reason: 'never' });
    expect((await refusal(settingsGet({ key }))).kind).toBe('refused');
    expect(requestUiAction).not.toHaveBeenCalled();
  });
});

describe('companion keys need the companion switch too (Decision 6)', () => {
  it('refuses them with allowCompanionSettings off, without asking the window', async () => {
    for (const key of ['companionVolume', 'companionVoices.local']) {
      expect(await settingsSet({ key, value: 0.5 })).toMatchObject({ status: 'refused', reason: 'never', message: SETTINGS_MCP_COMPANION_OFF_MESSAGE });
      expect(await settingsReset({ key })).toMatchObject({ status: 'refused' });
      expect((await refusal(settingsGet({ key }))).message).toBe(SETTINGS_MCP_COMPANION_OFF_MESSAGE);
    }
    expect(requestUiAction).not.toHaveBeenCalled();
  });

  it('forwards them, flagged, with both switches on', async () => {
    setMcpAllowCompanionSettingsState(true);
    requestUiAction.mockResolvedValue({ ok: true, value: { did: 'settingApply', status: 'applied', key: 'companionVolume' } });
    await settingsSet({ key: 'companionVolume', value: 0.5 });
    expect(requestUiAction).toHaveBeenCalledWith({ kind: 'settingApply', key: 'companionVolume', value: 0.5, reveal: false, companion: true }, {});
  });
});

describe('settings_list / settings_get', () => {
  it('lists the rows without help, and passes the page filter', async () => {
    requestUiAction.mockResolvedValue({ ok: true, value: { did: 'settingsList', settings: [ROW], locked: false } });
    const listed = await settingsList({ page: 'terminal' });
    expect(requestUiAction).toHaveBeenCalledWith({ kind: 'settingsList', page: 'terminal', companion: false });
    expect(listed.settings[0]).not.toHaveProperty('help');
    expect(listed.settings[0]).toMatchObject({ key: 'terminalFontSize', value: 13 });
  });

  it('gets one row with its help, and refuses a key the registry does not have', async () => {
    requestUiAction.mockResolvedValueOnce({ ok: true, value: { did: 'settingsList', settings: [ROW], locked: true } });
    expect(await settingsGet({ key: 'terminalFontSize' })).toMatchObject({ help: 'The terminal font size.', locked: true });
    expect(requestUiAction).toHaveBeenCalledWith({ kind: 'settingsList', key: 'terminalFontSize', companion: false });

    requestUiAction.mockResolvedValueOnce({ ok: true, value: { did: 'settingsList', settings: [], locked: false } });
    expect((await refusal(settingsGet({ key: 'nope' }))).kind).toBe('refused');
  });
});

describe('settings_set / settings_reset', () => {
  it('sends the change with reveal from allowUi and returns the renderer answer', async () => {
    setMcpAllowUiState(true);
    requestUiAction.mockResolvedValue({
      ok: true,
      value: { did: 'settingApply', status: 'applied', key: 'terminalFontSize', previous: 13, next: 14 },
    });
    expect(await settingsSet({ key: 'terminalFontSize', value: 14 })).toEqual({
      status: 'applied',
      key: 'terminalFontSize',
      previous: 13,
      next: 14,
    });
    expect(requestUiAction).toHaveBeenCalledWith({ kind: 'settingApply', key: 'terminalFontSize', value: 14, reveal: true, companion: false }, {});
  });

  it('resets with reset: true, and reveal off without allowUi', async () => {
    requestUiAction.mockResolvedValue({ ok: true, value: { did: 'settingApply', status: 'applied', key: 'terminalFontSize' } });
    await settingsReset({ key: 'terminalFontSize' });
    expect(requestUiAction).toHaveBeenCalledWith(
      { kind: 'settingApply', key: 'terminalFontSize', value: undefined, reset: true, reveal: false, companion: false },
      {},
    );
  });

  it('waits the prompt plus grace for a confirm-tier key, and answers timeout when the backstop fires', async () => {
    requestUiAction.mockResolvedValue({ ok: false, kind: 'error', message: 'the window did not answer' });
    expect(await settingsSet({ key: 'updateChannel', value: 'beta' })).toEqual({ status: 'timeout', key: 'updateChannel' });
    expect(requestUiAction.mock.calls[0]?.[1]).toEqual({ timeoutMs: SETTINGS_MCP_CONFIRM_TIMEOUT_MS });
  });

  it('turns a direct key the window never answered into a refusal, not a timeout', async () => {
    requestUiAction.mockResolvedValue({ ok: false, kind: 'error', message: 'the window did not answer' });
    expect((await refusal(settingsSet({ key: 'terminalFontSize', value: 14 }))).kind).toBe('refused');
  });
});
