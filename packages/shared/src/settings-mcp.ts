import { z } from 'zod';

import { COMPANION_MCP_CONFIRM_MS, COMPANION_MCP_REPLY_GRACE_MS, CompanionSettingAllowedSchema } from './companion-mcp';
import { COMPANION_SETTING_KEYS } from './companion';
import { SETTINGS_PAGE_IDS } from './domain/view';
import { SETTING_SPECS, settingParentKey } from './settings';
import type { SettingSpec } from './settings/setting-spec';

/**
 * The `settings_*` tools on the `midnite` MCP server (Phase 114 Theme E): `settings_list`,
 * `settings_get`, `settings_set` and `settings_reset`, so an agent can read and change any setting
 * in the app registry (`shared/src/settings/`), not only the companion's own.
 *
 * Main checks only the switch. The key, the tier, the guards and the value are checked in the
 * renderer by the one setter (`applySetting` with `source: 'mcp'`), the same path the voice takes,
 * so main cannot be talked into a different table than the renderer enforces.
 *
 * - **One switch, all four, reads included**: `Settings ▸ MCP ▸ Let agents change app settings`
 *   (`allowSettings`, `mcp.json` v11), off by default and independent of `allowCompanionSettings`
 *   (Decision 6), so an existing companion grant does not widen. Nor does this one widen that: the
 *   companion's own keys are listed and settable here only while `allowCompanionSettings` is on too.
 * - **A `confirm` key asks in the app** and the call waits up to {@link COMPANION_MCP_CONFIRM_MS},
 *   as `companion_settings_set` does; after that nothing applies. A `never` key is listed
 *   `settable: false` with a note, and its value is withheld (only `hasValue`).
 * - **Every change is visible**: it reveals its control when `allowUi` is on, takes the one undo
 *   slot, and gets "Your agent changed …" read-back plus an Undo toast.
 * - Secrets (API keys, forge tokens, the passcode) and every `mcp.json` switch are not in the
 *   registry at all, so no key here can name them.
 */

/** The refusal every `settings_*` tool answers with while `McpSettings.allowSettings` is off. */
export const SETTINGS_MCP_OFF_MESSAGE = 'App settings are off — Settings ▸ MCP ▸ Let agents change app settings';

/** Main's wait for a `settings_set`/`settings_reset` that may ask the user: the prompt plus its grace. */
export const SETTINGS_MCP_CONFIRM_TIMEOUT_MS = COMPANION_MCP_CONFIRM_MS + COMPANION_MCP_REPLY_GRACE_MS;

/**
 * Keys whose value an agent is told exists but never sees: every `never` spec, plus the companion's
 * "About me", which is personal (Phase 109 Decision 13). A write to About me still asks the user.
 * (The downloads folder, a home path, is page-only and so not listed at all.)
 */
export const SETTINGS_MCP_WITHHELD_KEYS: readonly string[] = ['companionAboutUser'];

/** The refusal for a companion key while `allowCompanionSettings` is off: `allowSettings` does not widen it (Decision 6). */
export const SETTINGS_MCP_COMPANION_OFF_MESSAGE =
  'That is a companion setting — Settings ▸ MCP ▸ Let agents change companion settings must be on too';

/** Whether a key (or sub-key) is one of the companion's own, which also needs `allowCompanionSettings`. */
export function isCompanionSettingKey(key: string): boolean {
  const keys = COMPANION_SETTING_KEYS as readonly string[];
  return keys.includes(key) || keys.includes(settingParentKey(key));
}

/** A registry key or dotted sub-key path. Checked against the registry with `Object.hasOwn` in the renderer. */
export const SettingKeyInputSchema = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*$/, 'not a setting key');

const SettingTierSchema = z.enum(['direct', 'confirm', 'never']);

export const SettingsMcpEntrySchema = z.object({
  key: z.string(),
  label: z.string(),
  /** The settings page it is on; `null` for a preference with no page control. */
  page: z.enum(SETTINGS_PAGE_IDS).nullable(),
  section: z.string().optional(),
  /** The strictest tier the key has; `directValues` lists the values that drop it to `direct`. */
  tier: SettingTierSchema,
  directValues: z.array(z.unknown()).optional(),
  /** The value kind (`bool`, `enum`, `number`, `text`, `list`) and its bounds. */
  allowed: CompanionSettingAllowedSchema,
  /** Whether `settings_set` can ever change it. Never `true` for a `never`-tier key. */
  settable: z.boolean(),
  /** Why `settable` is false, or why the value is withheld. */
  note: z.string().optional(),
  /** The current value — absent when withheld, in which case `hasValue` says whether one is set. */
  value: z.unknown().optional(),
  hasValue: z.boolean().optional(),
  /** What `settings_reset` puts back. Absent when the value is withheld. */
  default: z.unknown().optional(),
});
export type SettingsMcpEntry = z.infer<typeof SettingsMcpEntrySchema>;

export const SettingsListInputSchema = z.object({
  /** Only the settings on this page. */
  page: z.enum(SETTINGS_PAGE_IDS).optional(),
});

export const SettingsListOutputSchema = z.object({
  settings: z.array(SettingsMcpEntrySchema),
  /** While the screen is locked every `settings_set` is refused. */
  locked: z.boolean(),
});
export type SettingsListOutput = z.infer<typeof SettingsListOutputSchema>;

export const SettingsGetInputSchema = z.object({ key: SettingKeyInputSchema });

export const SettingsGetOutputSchema = SettingsMcpEntrySchema.extend({
  /** The page's own help text for the control. */
  help: z.string(),
  locked: z.boolean(),
});
export type SettingsGetOutput = z.infer<typeof SettingsGetOutputSchema>;

export const SettingsSetInputSchema = z.object({
  key: SettingKeyInputSchema,
  /** Checked against the key's own value kind in the renderer, never here. */
  value: z.unknown(),
});

export const SettingsResetInputSchema = z.object({ key: SettingKeyInputSchema });

export const SETTINGS_MCP_SET_STATUSES = ['applied', 'approved', 'declined', 'timeout', 'refused'] as const;

/** The setter's refusal reasons, plus `unknown` for a key not in the registry. */
export const SettingsMcpRefusalSchema = z.enum(['unknown', 'locked', 'never', 'confirm', 'guard', 'invalid']);

export const SettingsSetOutputSchema = z.object({
  /**
   * `applied`: a `direct` change, done. `approved`: a `confirm` change the user said yes to, done.
   * `declined`: they said no. `timeout`: no answer in time; nothing changed. `refused`: see `reason`.
   */
  status: z.enum(SETTINGS_MCP_SET_STATUSES),
  key: z.string(),
  reason: SettingsMcpRefusalSchema.optional(),
  message: z.string().optional(),
  /** Absent for a withheld key. */
  previous: z.unknown().optional(),
  next: z.unknown().optional(),
});
export type SettingsSetOutput = z.infer<typeof SettingsSetOutputSchema>;

const NEVER_NOTE = 'Only the user can change this, on its settings page.';
const WITHHELD_NOTE = 'The value is personal, so it is not shared; `hasValue` says whether one is set.';

/** Whether an agent may see a key's value. */
export function settingValueWithheld(spec: Pick<SettingSpec, 'key' | 'tier'>): boolean {
  return spec.tier === 'never' || SETTINGS_MCP_WITHHELD_KEYS.includes(spec.key);
}

const hasAValue = (value: unknown): boolean =>
  value !== null && value !== undefined && value !== '' && !(Array.isArray(value) && value.length === 0);

/** One registry row as an agent sees it, value withheld where {@link settingValueWithheld} says so. */
export function describeSettingForMcp(spec: SettingSpec, value: unknown): SettingsMcpEntry {
  const kind = spec.value;
  const allowed: SettingsMcpEntry['allowed'] =
    kind.kind === 'enum'
      ? { kind: 'enum', values: [...kind.values], nullable: kind.nullable === true }
      : kind.kind === 'number'
        ? { kind: 'number', min: kind.min, max: kind.max, step: kind.step }
        : kind.kind === 'text'
          ? { kind: 'text', max: kind.max, nullable: kind.nullable === true }
          : kind.kind === 'list'
            ? { kind: 'list', min: kind.min }
            : { kind: 'bool' };
  const withheld = settingValueWithheld(spec);
  const settable = spec.tier !== 'never';
  const note = !settable ? NEVER_NOTE : withheld ? WITHHELD_NOTE : undefined;
  return {
    key: spec.key,
    label: spec.label,
    page: spec.page,
    ...(spec.section === undefined ? {} : { section: spec.section }),
    tier: spec.tier,
    ...(spec.directValues === undefined ? {} : { directValues: [...spec.directValues] }),
    allowed,
    settable,
    ...(note === undefined ? {} : { note }),
    ...(withheld ? { hasValue: hasAValue(value) } : { value, default: spec.default }),
  };
}

/**
 * How long main's bridge waits for one `settings_set`/`settings_reset`: the prompt plus its grace
 * when the change may ask the user (a `confirm` key, or a key only a feature manifest describes, which
 * main cannot see), the bridge's own default (`undefined`) for a `direct` or `never` key, which the
 * renderer answers at once. A reset passes `undefined` for `value` and is timed by the tier alone.
 */
export function settingApplyTimeoutMs(key: string, value: unknown, reset = false): number | undefined {
  const spec = SETTING_SPECS.find((entry) => entry.key === key);
  if (spec === undefined) return SETTINGS_MCP_CONFIRM_TIMEOUT_MS;
  if (spec.tier !== 'confirm') return undefined;
  const next = reset ? spec.default : value;
  return spec.directValues?.some((direct) => Object.is(direct, next)) ? undefined : SETTINGS_MCP_CONFIRM_TIMEOUT_MS;
}
