import {
  isCompanionSettingKey,
  McpSetRequest,
  SETTINGS_MCP_COMPANION_OFF_MESSAGE,
  SETTINGS_MCP_OFF_MESSAGE,
  settingApplyTimeoutMs,
  settingParentKey,
  type CompanionUiReplyResult,
  type McpToolInput,
  type McpToolOutput,
  type SettingsSetOutput,
} from '@midnite/studio-shared';

import { requestUiAction, UI_BRIDGE_TIMEOUT_MESSAGE } from '@midnite/studio-feature-companion/main/ui-bridge';
import { McpToolError } from './errors';
import { getMcpAllowCompanionSettings, getMcpAllowSettings, getMcpAllowUi } from './ui-gate';

/**
 * The `settings_*` tools on the `midnite` MCP server (Phase 114 Theme E).
 *
 * Every app setting is renderer-owned, so each handler is one `requestUiAction` round trip to the
 * main window's `ui-requests.ts`, which writes through the app's one setter (`applySetting`, source
 * `mcp`) — the path the voice takes. Nothing here checks a tier, a guard or a value: main cannot be
 * talked into a different table than the renderer enforces. What main owns is the gate and the wait:
 *
 * - **One switch, all four.** `allowSettings` refuses every tool here, reads included, before any IPC
 *   is sent. It is independent of `allowCompanionSettings`.
 * - **Neither switch widens the other.** The companion's own keys also need `allowCompanionSettings`:
 *   main refuses them here and tells the renderer to leave them out of a list.
 * - **Main-side switches are never a setting.** A key naming an `mcp.json` switch is refused here as
 *   well as being absent from the registry, so the surface cannot widen its own authority.
 * - **A change that may ask waits for a person** (35 s), and a backstop timeout comes back as the
 *   same `timeout` the renderer would have sent, since nothing applies after its deadline.
 */

function refuseIfFailed(result: CompanionUiReplyResult): asserts result is Extract<CompanionUiReplyResult, { ok: true }> {
  if (result.ok) return;
  throw new McpToolError('refused', result.kind === 'error' ? result.message : 'refused');
}

function requireSwitch(): void {
  if (!getMcpAllowSettings()) throw new McpToolError('refused', SETTINGS_MCP_OFF_MESSAGE);
}

const MCP_SWITCHES: ReadonlySet<string> = new Set(Object.keys(McpSetRequest.shape));

/** Defence in depth: the registry never holds an `mcp.json` switch, and this refuses one by name regardless. */
function isMainSideSwitch(key: string): boolean {
  return MCP_SWITCHES.has(settingParentKey(key));
}

export async function settingsList(input: McpToolInput<'settings_list'>): Promise<McpToolOutput<'settings_list'>> {
  requireSwitch();
  const result = await requestUiAction({
    kind: 'settingsList',
    ...(input.page === undefined ? {} : { page: input.page }),
    companion: getMcpAllowCompanionSettings(),
  });
  refuseIfFailed(result);
  if (result.value.did !== 'settingsList') throw new McpToolError('error', 'unexpected reply shape for settings_list');
  return {
    settings: result.value.settings.map(({ help: _help, ...entry }) => entry),
    locked: result.value.locked,
  };
}

export async function settingsGet(input: McpToolInput<'settings_get'>): Promise<McpToolOutput<'settings_get'>> {
  requireSwitch();
  if (isMainSideSwitch(input.key)) throw new McpToolError('refused', `${input.key} is not an app setting.`);
  if (isCompanionSettingKey(input.key) && !getMcpAllowCompanionSettings()) {
    throw new McpToolError('refused', SETTINGS_MCP_COMPANION_OFF_MESSAGE);
  }
  const result = await requestUiAction({ kind: 'settingsList', key: input.key, companion: getMcpAllowCompanionSettings() });
  refuseIfFailed(result);
  if (result.value.did !== 'settingsList') throw new McpToolError('error', 'unexpected reply shape for settings_get');
  const entry = result.value.settings.find((row) => row.key === input.key);
  if (entry === undefined) throw new McpToolError('refused', `${input.key} is not a setting — see settings_list.`);
  return { ...entry, locked: result.value.locked };
}

async function applyOverMcp(key: string, value: unknown, reset: boolean, tool: string): Promise<SettingsSetOutput> {
  requireSwitch();
  if (isMainSideSwitch(key)) {
    return { status: 'refused', key, reason: 'never', message: 'Only the user can change MCP switches, on Settings ▸ MCP.' };
  }
  const companion = getMcpAllowCompanionSettings();
  if (isCompanionSettingKey(key) && !companion) {
    return { status: 'refused', key, reason: 'never', message: SETTINGS_MCP_COMPANION_OFF_MESSAGE };
  }
  const timeoutMs = settingApplyTimeoutMs(key, value, reset);
  const result = await requestUiAction(
    // `reveal` follows `allowUi`: a change may only navigate the window when `ui.navigate` could.
    { kind: 'settingApply', key, value, ...(reset ? { reset: true } : {}), reveal: getMcpAllowUi(), companion },
    timeoutMs === undefined ? {} : { timeoutMs },
  );
  // The backstop fired: the renderer never answered even its own prompt's deadline, after which nothing applies.
  if (!result.ok && timeoutMs !== undefined && result.kind === 'error' && result.message === UI_BRIDGE_TIMEOUT_MESSAGE) {
    return { status: 'timeout', key };
  }
  refuseIfFailed(result);
  if (result.value.did !== 'settingApply') throw new McpToolError('error', `unexpected reply shape for ${tool}`);
  const { did: _did, ...answer } = result.value;
  return answer;
}

export function settingsSet(input: McpToolInput<'settings_set'>): Promise<McpToolOutput<'settings_set'>> {
  return applyOverMcp(input.key, input.value, false, 'settings_set');
}

export function settingsReset(input: McpToolInput<'settings_reset'>): Promise<McpToolOutput<'settings_reset'>> {
  return applyOverMcp(input.key, undefined, true, 'settings_reset');
}
