import {
  COMPANION_MCP_CONFIRM_MS,
  COMPANION_MCP_DIRECT_REPLY_MS,
  COMPANION_SETTING_KEYS,
  describeSettingForMcp,
  isCompanionSettingKey,
  SETTINGS_MCP_COMPANION_OFF_MESSAGE,
  settingValueWithheld,
  type CompanionSettingKey,
  type CompanionUiAction,
  type CompanionUiResultValue,
  type SettingSpec,
  type SettingsSetOutput,
} from '@midnite/studio-shared';
import type { SettingEvaluation } from '@midnite/studio-frame';

import { useUiStore } from './ext';
import { getCompanionHost, type CompanionSettingsHostPort } from './host';
import { askToConfirmMcpRegistrySetting, type McpSettingAnswer } from './mcp-setting-confirm';
import { announceRegistrySettingChange } from './settings-announce';
import { inSettingOrder, revealSettingChange, type RevealPreview } from './settings-reveal';

/**
 * The main window's side of the `settings_*` MCP tools (Phase 114 Theme E).
 *
 * An agent's change goes through the app's one setter — the host's `settings` port, Theme B's
 * `applySetting` — with `source: 'mcp'`, exactly as a voice change does with `source: 'voice'`:
 * the setter refuses a locked screen, an unknown key, a `never` key, an unconfirmed `confirm` key, a
 * failing guard and a value its spec does not take. Around it this adds what an agent's change needs:
 *
 * - the key is looked up with `Object.hasOwn` in a null-prototype index of the live registry, so no
 *   inherited name (`constructor`, `__proto__`) is ever a key;
 * - the control is revealed first (Theme C) when main says `allowUi` is on;
 * - a `confirm` key asks the user in the app (Phase 109's chip or dialog) and applies only on a yes
 *   inside the deadline;
 * - every applied change takes the one undo slot and is announced as "Your agent changed …" with an
 *   Undo toast;
 * - the companion's own keys go through Phase 109's `companion_settings_set` path unchanged, so a mute
 *   or a rename still reads back before it applies — and only when main says `allowCompanionSettings`
 *   is on too, so neither switch widens the other;
 * - a withheld value (a `never` key, About me) never leaves this window.
 */

type ListAction = Extract<CompanionUiAction, { kind: 'settingsList' }>;
type ApplyAction = Extract<CompanionUiAction, { kind: 'settingApply' }>;
type CompanionSettingAction = Extract<CompanionUiAction, { kind: 'setting' }>;
type ListReply = Extract<CompanionUiResultValue, { did: 'settingsList' }>;
type ApplyReply = Extract<CompanionUiResultValue, { did: 'settingApply' }>;
type CompanionSettingReply = Extract<CompanionUiResultValue, { did: 'setting' }>;

const UNKNOWN_MESSAGE = "That isn't a setting — see settings_list.";
const NEVER_MESSAGE = 'Only the user can change this, on its settings page.';

/** Left out of the direct-tier deadline: the time the reply itself takes to reach main. */
const MCP_REPLY_MARGIN_MS = 500;

type Registry = { port: CompanionSettingsHostPort; byKey: Readonly<Record<string, SettingSpec>> };

function registry(): Registry | null {
  let port: CompanionSettingsHostPort | undefined;
  try {
    port = getCompanionHost().settings;
  } catch {
    return null;
  }
  if (port === undefined) return null;
  const byKey = Object.create(null) as Record<string, SettingSpec>;
  for (const spec of port.specs()) byKey[spec.key] = spec;
  return { port, byKey };
}

function specFor(reg: Registry, key: string): SettingSpec | undefined {
  return Object.hasOwn(reg.byKey, key) ? reg.byKey[key] : undefined;
}

/** The companion's own keys need main's `allowCompanionSettings` too (Decision 6); absent reads as off. */
const isCompanionSpec = (spec: SettingSpec): boolean => spec.storage === 'companion' || isCompanionSettingKey(spec.key);

/** `settings_list` (a page, or all) and `settings_get` (one `key`): each row with its help, values withheld where they must be. */
export function buildAppSettingsListReply(action: ListAction): ListReply {
  const locked = useUiStore.getState().screensaverLocked;
  const reg = registry();
  if (reg === null) return { did: 'settingsList', settings: [], locked };
  let specs: readonly SettingSpec[];
  if (action.key !== undefined) {
    const one = specFor(reg, action.key);
    specs = one === undefined ? [] : [one];
  } else {
    specs = reg.port.specs();
  }
  if (action.page !== undefined) specs = specs.filter((spec) => spec.page === action.page);
  if (action.companion !== true) specs = specs.filter((spec) => !isCompanionSpec(spec));
  return {
    did: 'settingsList',
    settings: specs.map((spec) => ({ ...describeSettingForMcp(spec, reg.port.read(spec.key)), help: spec.help })),
    locked,
  };
}

const refused = (key: string, reason: NonNullable<SettingsSetOutput['reason']>, message: string): ApplyReply => ({
  did: 'settingApply',
  status: 'refused',
  key,
  reason,
  message,
});

/** The reply for a setter result, with `previous`/`next` dropped for a withheld key. */
function answer(status: SettingsSetOutput['status'], result: SettingEvaluation, withheld: boolean): ApplyReply {
  if (!result.ok) return refused(result.key, result.reason, result.message);
  return {
    did: 'settingApply',
    status,
    key: result.key,
    ...(withheld ? {} : { previous: result.previous, next: result.next }),
  };
}

/** What a companion-key change answers, as a `settingApply` reply. */
function fromCompanionReply(reply: CompanionSettingReply, withheld: boolean): ApplyReply {
  const { did: _did, previous, next, ...rest } = reply;
  return {
    did: 'settingApply',
    ...rest,
    ...(withheld ? {} : { ...(previous === undefined ? {} : { previous }), ...(next === undefined ? {} : { next }) }),
  };
}

export type AppSettingApplyDeps = {
  /** Phase 109's `companion_settings_set` handler, for the companion's own keys. */
  companionSetting: (action: CompanionSettingAction) => Promise<CompanionSettingReply>;
  ask?: (question: Parameters<typeof askToConfirmMcpRegistrySetting>[0]) => Promise<McpSettingAnswer>;
  announce?: typeof announceRegistrySettingChange;
  now?: () => number;
};

/** `settings_set` (`value`) and `settings_reset` (`reset`, the spec's default). */
export async function resolveAppSettingApply(action: ApplyAction, deps: AppSettingApplyDeps): Promise<ApplyReply> {
  const reg = registry();
  if (reg === null) return refused(action.key, 'unknown', UNKNOWN_MESSAGE);
  const spec = specFor(reg, action.key);
  if (spec === undefined) return refused(action.key, 'unknown', UNKNOWN_MESSAGE);
  if (spec.tier === 'never') return refused(spec.key, 'never', NEVER_MESSAGE);
  if (isCompanionSpec(spec) && action.companion !== true) return refused(spec.key, 'never', SETTINGS_MCP_COMPANION_OFF_MESSAGE);
  const withheld = settingValueWithheld(spec);
  const value = action.reset === true ? spec.default : action.value;

  if (spec.storage === 'companion' && (COMPANION_SETTING_KEYS as readonly string[]).includes(spec.key)) {
    const reply = await deps.companionSetting({
      kind: 'setting',
      key: spec.key as CompanionSettingKey,
      value,
      ...(action.reveal === undefined ? {} : { reveal: action.reveal }),
    });
    return fromCompanionReply(reply, withheld);
  }

  const { port } = reg;
  const now = deps.now ?? Date.now;
  // Both deadlines count from the request's arrival, as main's wait counts from sending it.
  const started = now();
  const ask = deps.ask ?? askToConfirmMcpRegistrySetting;
  const announce = deps.announce ?? announceRegistrySettingChange;
  const preview = (change: { key: string; value: unknown; confirmed?: boolean }): RevealPreview => port.preview(change, 'mcp');
  const change = { key: spec.key, value };
  // Theme C: show the control only where `ui.navigate` could (main sends `allowUi` as `reveal`).
  const quietly = action.reveal !== true;
  // Main may stop waiting `COMPANION_MCP_DIRECT_REPLY_MS` after it sent the request; nothing is written past that.
  const replyBy = started + COMPANION_MCP_DIRECT_REPLY_MS - MCP_REPLY_MARGIN_MS;
  const first = await inSettingOrder(async () => {
    if (now() > replyBy) return null;
    await revealSettingChange(change, 'mcp', quietly, preview);
    return now() > replyBy ? null : port.apply(change, 'mcp');
  });
  if (first === null) return { did: 'settingApply', status: 'timeout', key: spec.key };
  if (first.ok) {
    // Not awaited: the agent's reply must not wait for a sentence to be spoken.
    void announce(first, spec, undefined, 'mcp');
    return answer('applied', first, withheld);
  }
  if (first.reason !== 'confirm') return answer('refused', first, withheld);

  // A confirm-tier change: previewed as if confirmed, so a change the guards or the value would refuse is
  // refused without asking anyone; then the user is asked, and only a yes inside the deadline writes it.
  const confirmed = port.preview({ ...change, confirmed: true }, 'mcp');
  if (!confirmed.ok) return answer('refused', confirmed, withheld);
  if (JSON.stringify(confirmed.previous) === JSON.stringify(confirmed.next)) return answer('applied', confirmed, withheld);

  const deadline = started + COMPANION_MCP_CONFIRM_MS;
  const said = await ask({ spec, previous: confirmed.previous, next: confirmed.next, deadline });
  if (said !== 'approved') return { did: 'settingApply', status: said, key: spec.key };

  // Checked again by the setter, not trusted from the preview: the screen may have locked, or the value
  // moved, while the question was open. Nothing applies past the deadline.
  const applied = await inSettingOrder(async () => {
    await revealSettingChange({ ...change, confirmed: true }, 'mcp', quietly, preview);
    return now() > deadline ? null : port.apply({ ...change, confirmed: true }, 'mcp');
  });
  if (applied === null) return { did: 'settingApply', status: 'timeout', key: spec.key };
  if (!applied.ok) return answer('refused', applied, withheld);
  void announce(applied, spec, undefined, 'mcp');
  return answer('approved', applied, withheld);
}
