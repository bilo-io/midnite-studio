import { z } from 'zod';

import {
  COMPANION_LOCAL_VOICES,
  COMPANION_PROFILE_NAME_MAX,
  COMPANION_PROFILES_MAX,
  COMPANION_SETTING_KEYS,
  CompanionLocalVoiceIdSchema,
  CompanionProfileSchema,
  companionSettingSpec,
  companionSettingTier,
  type CompanionProfile,
  type CompanionSettingKey,
} from './companion';
import { isCompanionProfileModified, type CompanionProfileSource } from './companion-profiles';

/**
 * The `companion_*` tools on the `midnite` MCP server (Phase 109 Theme D):
 * `companion_settings_get`, `companion_settings_set` and
 * `companion_voices_list`, so an agent in a terminal can change the
 * companion for the user.
 *
 * They read and write through the same spec table (`companion.ts`'s
 * `COMPANION_SETTING_SPECS`) and the same renderer setter
 * (`app/features/companion/settings-apply.ts`) the companion's own voice uses,
 * so the two ways in cannot drift. Companion settings stay renderer-owned:
 * main reaches them only through `requestUiAction`
 * (`desktop/src/main/companion/ui-bridge.ts`).
 *
 * **One switch gates the whole family, reads included** (Decision 13):
 * `Settings ▸ MCP ▸ Let agents change companion settings` (`allowCompanionSettings`),
 * off by default. About me is personal, the same reasoning that puts the
 * read-only `ui.state` behind `allowUi`'s page.
 *
 * **Consent is switch + tier + an in-app confirm the call waits for**
 * (Decision 3). A `direct` key applies at once. A `confirm` key asks the user
 * in the app — aloud with the Run/Cancel chip when the companion is on, a
 * plain dialog when it is off — and the call waits up to
 * {@link COMPANION_MCP_CONFIRM_MS} for the answer. After that it returns
 * `timeout` and nothing applies, however late a "yes" arrives. A `never` key
 * is refused.
 */

/** The refusal every `companion_*` tool answers with while `McpSettings.allowCompanionSettings` is off. */
export const COMPANION_SETTINGS_OFF_MESSAGE =
  'Companion settings are off — Settings ▸ MCP ▸ Let agents change companion settings';

/** How long a confirm-tier `companion_settings_set` waits for the user's answer in the app. */
export const COMPANION_MCP_CONFIRM_MS = 30_000;

/**
 * Main's own wait runs this much longer than the renderer's prompt, so the
 * renderer's `timeout` reply is what an agent normally sees. Main's timer is
 * the backstop for a window that stopped answering altogether.
 */
export const COMPANION_MCP_REPLY_GRACE_MS = 5_000;

/** What the companion says to a "yes" that arrives after the agent stopped waiting. */
export const COMPANION_MCP_TOO_LATE = 'Too late — ask your agent again.';

/**
 * How long main's bridge waits for the renderer's answer to an ordinary action, `companion_settings_set`
 * of a direct-tier change included (`main/ui-bridge.ts` reads this as its default). After it the agent
 * has been told the call failed, so the renderer writes nothing that would land past it.
 */
export const COMPANION_MCP_DIRECT_REPLY_MS = 5_000;

/**
 * How long main's `requestUiAction` waits for one `companion_settings_set`:
 * the prompt plus its grace for a `confirm`-tier change, the bridge's own
 * default (`undefined`) for everything else, which the renderer answers at
 * once.
 */
export function companionSettingSetTimeoutMs(key: CompanionSettingKey, value: unknown): number | undefined {
  return companionSettingTier(key, value) === 'confirm'
    ? COMPANION_MCP_CONFIRM_MS + COMPANION_MCP_REPLY_GRACE_MS
    : undefined;
}

export const CompanionSettingKeySchema = z.enum(COMPANION_SETTING_KEYS);
const CompanionAccessSchema = z.enum(['direct', 'confirm', 'never']);

/** The values one setting takes, for an agent — the spec's value kind without the spoken words. */
export const CompanionSettingAllowedSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('bool') }),
  z.object({ kind: z.literal('enum'), values: z.array(z.string()), nullable: z.boolean() }),
  z.object({ kind: z.literal('number'), min: z.number(), max: z.number(), step: z.number() }),
  z.object({ kind: z.literal('text'), max: z.number().int(), nullable: z.boolean() }),
  z.object({ kind: z.literal('list'), min: z.number().int() }),
]);
export type CompanionSettingAllowed = z.infer<typeof CompanionSettingAllowedSchema>;

export const CompanionSettingEntrySchema = z.object({
  key: CompanionSettingKeySchema,
  label: z.string(),
  value: z.unknown(),
  /** The strictest tier the key has; `directValues` lists the values that drop it to `direct`. */
  tier: CompanionAccessSchema,
  directValues: z.array(z.unknown()).optional(),
  /** Whether `companion_settings_set` can ever change it. Never `true` for a `never`-tier key. */
  settable: z.boolean(),
  /** Why `settable` is false. */
  note: z.string().optional(),
  allowed: CompanionSettingAllowedSchema,
});
export type CompanionSettingEntry = z.infer<typeof CompanionSettingEntrySchema>;

export const CompanionSettingsGetOutputSchema = z.object({
  settings: z.array(CompanionSettingEntrySchema),
  /** While the screen is locked every `companion_settings_set` is refused. */
  locked: z.boolean(),
});
export type CompanionSettingsGetOutput = z.infer<typeof CompanionSettingsGetOutputSchema>;

export const CompanionSettingsSetInputSchema = z.object({
  key: CompanionSettingKeySchema,
  /** Checked against the key's own value schema in the renderer, never here, so main cannot be talked into a different one. */
  value: z.unknown(),
});

export const COMPANION_SETTING_SET_STATUSES = ['applied', 'approved', 'declined', 'timeout', 'refused'] as const;
export type CompanionSettingSetStatus = (typeof COMPANION_SETTING_SET_STATUSES)[number];

/** `settings-apply.ts`'s refusal reasons — `confirm` never reaches an agent, since the app asks instead. */
export const CompanionSettingRefusalSchema = z.enum(['locked', 'never', 'confirm', 'guard', 'invalid']);

export const CompanionSettingsSetOutputSchema = z.object({
  /**
   * `applied`: a `direct` change, done. `approved`: a `confirm` change the user
   * said yes to, done. `declined`: they said no. `timeout`: no answer within
   * {@link COMPANION_MCP_CONFIRM_MS}; nothing changed. `refused`: see `reason`.
   */
  status: z.enum(COMPANION_SETTING_SET_STATUSES),
  key: CompanionSettingKeySchema,
  reason: CompanionSettingRefusalSchema.optional(),
  /** A sentence that says why, for `refused`. */
  message: z.string().optional(),
  previous: z.unknown().optional(),
  next: z.unknown().optional(),
});
export type CompanionSettingsSetOutput = z.infer<typeof CompanionSettingsSetOutputSchema>;

/** One `speechSynthesis` voice, as the renderer lists it — the only place that list exists. */
export const CompanionSystemVoiceSchema = z.object({
  voiceURI: z.string(),
  name: z.string(),
  lang: z.string(),
  default: z.boolean(),
});
export type CompanionSystemVoice = z.infer<typeof CompanionSystemVoiceSchema>;

export const CompanionVoicesListOutputSchema = z.object({
  /** The Kokoro voices; set one with `companionVoices.local` and its `id`. */
  local: z.array(
    z.object({
      id: CompanionLocalVoiceIdSchema,
      name: z.string(),
      language: z.enum(['en-us', 'en-gb']),
      gender: z.enum(['Female', 'Male']),
      grade: z.string(),
      spoken: z.array(z.string()),
      /** The local voice model is on disk, so this voice speaks without a download first. */
      downloaded: z.boolean(),
    }),
  ),
  /** The OS voices; set one with `companionVoices.system` and its `voiceURI`. */
  system: z.array(CompanionSystemVoiceSchema),
  selected: z.object({
    local: CompanionLocalVoiceIdSchema.nullable(),
    system: z.string().nullable(),
  }),
});
export type CompanionVoicesListOutput = z.infer<typeof CompanionVoicesListOutputSchema>;

const NEVER_NOTE = 'Only from Settings ▸ Companion.';
const TUNED_NOTE = "Only from Settings ▸ Companion or the companion's own tune-me interview.";
const PROFILE_NOTE = 'Switch profiles with `companion_profile_switch`, which applies the whole bundle.';

function allowedFor(key: CompanionSettingKey): CompanionSettingAllowed {
  const value = companionSettingSpec(key).value;
  switch (value.kind) {
    case 'bool':
      return { kind: 'bool' };
    case 'enum':
      return { kind: 'enum', values: [...value.values], nullable: value.nullable === true };
    case 'number':
      return { kind: 'number', min: value.min, max: value.max, step: value.step };
    case 'text':
      return { kind: 'text', max: value.max, nullable: value.nullable === true };
    case 'list':
      return { kind: 'list', min: value.min };
  }
}

/**
 * `companion_settings_get`'s answer, built from the renderer's raw values and
 * the shared spec table — so the tier, the allowed values and whether an
 * agent can set a key all come from the one list the setter enforces.
 *
 * A `never`-tier key is listed with its value and `settable: false`. So are
 * personality and About me, whose `tunedText` guard refuses anything an agent
 * sends: listing them as settable would only invite a refusal.
 */
export function describeCompanionSettings(
  values: Partial<Record<CompanionSettingKey, unknown>>,
  locked: boolean,
): CompanionSettingsGetOutput {
  const settings = COMPANION_SETTING_KEYS.map((key): CompanionSettingEntry => {
    const spec = companionSettingSpec(key);
    const tunedOnly = spec.guards?.includes('tunedText') === true;
    // Setting the active profile's id alone would mark a profile active
    // without applying it (Theme G); `companion_profile_switch` does both.
    const profileOnly = key === 'companionActiveProfile';
    const settable = spec.tier !== 'never' && !tunedOnly && !profileOnly;
    return {
      key,
      label: spec.label,
      value: values[key] ?? null,
      tier: spec.tier,
      ...(spec.directValues ? { directValues: [...spec.directValues] } : {}),
      settable,
      ...(settable
        ? {}
        : { note: spec.tier === 'never' ? NEVER_NOTE : profileOnly ? PROFILE_NOTE : TUNED_NOTE }),
      allowed: allowedFor(key),
    };
  });
  return { settings, locked };
}

/** `companion_voices_list`'s Kokoro half — the catalog, with whether the model is on disk. */
export function describeCompanionLocalVoices(downloaded: boolean): CompanionVoicesListOutput['local'] {
  return COMPANION_LOCAL_VOICES.map((voice) => ({
    id: voice.id,
    name: voice.name,
    language: voice.language,
    gender: voice.gender,
    grade: voice.grade,
    spoken: [...voice.spoken],
    downloaded,
  }));
}

// --- companion_profile_* (Phase 109 Theme G) ----------------------------------

/**
 * How long main waits for one `companion_profile_save` or `_delete`. Both can
 * be `confirm`-tier — a delete always, a save when the name is taken, which
 * only the renderer knows — so main gives each the prompt and its grace; the
 * renderer answers a plain save at once. `_switch` and `_list` use the
 * bridge's default.
 */
export const COMPANION_PROFILE_CONFIRM_TIMEOUT_MS = COMPANION_MCP_CONFIRM_MS + COMPANION_MCP_REPLY_GRACE_MS;

/** One saved profile, as an agent sees it — the profile plus whether it is active and whether the companion has moved off it. */
export const CompanionProfileSummarySchema = CompanionProfileSchema.extend({
  active: z.boolean(),
  /** Active, and a bundled field has changed since it was switched to or saved. Never `true` for an inactive profile. */
  modified: z.boolean(),
});
export type CompanionProfileSummary = z.infer<typeof CompanionProfileSummarySchema>;

export const CompanionProfileListOutputSchema = z.object({
  profiles: z.array(CompanionProfileSummarySchema),
  /** The active profile's id, or `null` when none is. */
  active: z.string().nullable(),
  /** How many the app keeps; `companion_profile_save` refuses a new one past it. */
  max: z.number().int(),
  /** While the screen is locked every profile write is refused. */
  locked: z.boolean(),
});
export type CompanionProfileListOutput = z.infer<typeof CompanionProfileListOutputSchema>;

/** `_save`, `_switch` and `_delete` all take one name — a profile's id works too, for one listed first. */
export const CompanionProfileNameInputSchema = z.object({
  name: z.string().trim().min(1).max(COMPANION_PROFILE_NAME_MAX),
});
export type CompanionProfileNameInput = z.infer<typeof CompanionProfileNameInputSchema>;

/** Why a profile write was refused. `notFound`: no profile by that name; `full`: {@link COMPANION_PROFILES_MAX} already. */
export const COMPANION_PROFILE_REFUSALS = ['locked', 'notFound', 'full', 'invalid', 'guard'] as const;
export type CompanionProfileRefusal = (typeof COMPANION_PROFILE_REFUSALS)[number];

export const CompanionProfileOpOutputSchema = z.object({
  /**
   * `applied`: done without asking (a new save, a switch). `approved`: the
   * user said yes to an overwrite or a delete, and it is done. `declined`,
   * `timeout`: nothing changed. `refused`: see `reason`.
   */
  status: z.enum(COMPANION_SETTING_SET_STATUSES),
  /** The name as asked, or the profile's own spelling once found. */
  name: z.string(),
  reason: z.enum(COMPANION_PROFILE_REFUSALS).optional(),
  message: z.string().optional(),
  /** A save that replaced an existing profile of that name. */
  overwritten: z.boolean().optional(),
  /** The profile as it now stands (save, switch) or as it was (delete). */
  profile: CompanionProfileSummarySchema.optional(),
});
export type CompanionProfileOpOutput = z.infer<typeof CompanionProfileOpOutputSchema>;

/** One profile as an agent sees it, against the store's current values. */
export function summarizeCompanionProfile(
  profile: CompanionProfile,
  activeId: string | null,
  current: CompanionProfileSource,
): CompanionProfileSummary {
  const active = profile.id === activeId;
  return { ...profile, active, modified: active && isCompanionProfileModified(profile, current) };
}

/** `companion_profile_list`'s answer, from the renderer's store. */
export function describeCompanionProfiles(
  profiles: readonly CompanionProfile[],
  activeId: string | null,
  current: CompanionProfileSource,
  locked: boolean,
): CompanionProfileListOutput {
  return {
    profiles: profiles.map((profile) => summarizeCompanionProfile(profile, activeId, current)),
    active: profiles.some((profile) => profile.id === activeId) ? activeId : null,
    max: COMPANION_PROFILES_MAX,
    locked,
  };
}

// --- companion_agent_* and companion_models_list (Phase 111 Theme E) -----------

/** Why `companion_agent_set` refused. `notInstalled`: the agent's CLI is not on PATH; `ollamaDown`: Ollama's daemon is not reachable. */
export const COMPANION_AGENT_REFUSALS = ['locked', 'unknownAgent', 'unknownModel', 'notInstalled', 'ollamaDown'] as const;
export type CompanionAgentRefusal = (typeof COMPANION_AGENT_REFUSALS)[number];

export const CompanionAgentSummarySchema = z.object({
  id: z.string(),
  label: z.string(),
  /** `false` when the startup probe found no CLI for it; `null` when nothing is known. */
  installed: z.boolean().nullable(),
  /** The model chosen for this agent, or `null` for its own default. */
  model: z.string().nullable(),
});
export type CompanionAgentSummary = z.infer<typeof CompanionAgentSummarySchema>;

/** A saved custom agent (Phase 154 Theme H) as `companion_agent_get` lists it. */
export const CompanionCustomAgentSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  baseAgentId: z.string(),
  /** Whether its base CLI is installed; `null` when nothing is known. */
  installed: z.boolean().nullable(),
});
export type CompanionCustomAgentSummary = z.infer<typeof CompanionCustomAgentSummarySchema>;

export const CompanionAgentGetOutputSchema = z.object({
  primaryAgent: z.string(),
  /** The model chosen for the primary agent, or `null` for its default. */
  model: z.string().nullable(),
  agents: z.array(CompanionAgentSummarySchema),
  /** Phase 154 Theme H: the custom agent the companion thinks through, or `null` for `primaryAgent` itself. */
  agentProfileId: z.string().nullable().optional(),
  customAgents: z.array(CompanionCustomAgentSummarySchema).optional(),
  locked: z.boolean(),
});
export type CompanionAgentGetOutput = z.infer<typeof CompanionAgentGetOutputSchema>;

export const CompanionAgentSetInputSchema = z.object({
  /** An agent id or a spoken name — `claude`, `codex`, `antigravity`… — or a custom agent's id or name. */
  agent: z.string().trim().min(1).max(100),
  /** A model id or name from `companion_models_list`; omitted keeps the agent's current choice. */
  model: z.string().trim().min(1).max(200).optional(),
});
export type CompanionAgentSetInput = z.infer<typeof CompanionAgentSetInputSchema>;

const CompanionAgentChoiceSchema = z.object({
  agentId: z.string(),
  modelId: z.string().nullable(),
  /** Phase 154 Theme H: the custom agent in use, or `null`. */
  agentProfileId: z.string().nullable().optional(),
});

export const CompanionAgentSetOutputSchema = z.object({
  status: z.enum(['applied', 'refused']),
  reason: z.enum(COMPANION_AGENT_REFUSALS).optional(),
  message: z.string().optional(),
  previous: CompanionAgentChoiceSchema.optional(),
  next: CompanionAgentChoiceSchema.optional(),
});
export type CompanionAgentSetOutput = z.infer<typeof CompanionAgentSetOutputSchema>;

export const CompanionModelsListInputSchema = z.object({
  /** An agent id or name; omitted means the primary agent. */
  agent: z.string().trim().min(1).max(100).optional(),
});
export type CompanionModelsListInput = z.infer<typeof CompanionModelsListInputSchema>;

export const CompanionModelsListOutputSchema = z.object({
  agentId: z.string().nullable(),
  models: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      tier: z.enum(['fast', 'cheap', 'default']).optional(),
    }),
  ),
  /** The model currently chosen for this agent, or `null` for its default. */
  selected: z.string().nullable(),
  /** Only for Ollama: whether the daemon answered when the models were probed. */
  ollamaRunning: z.boolean().optional(),
  /** Set instead of a list when the agent could not be resolved. */
  message: z.string().optional(),
});
export type CompanionModelsListOutput = z.infer<typeof CompanionModelsListOutputSchema>;
