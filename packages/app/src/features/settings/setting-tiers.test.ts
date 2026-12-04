// vitest/node: pure data checks against the registry — no browser capability needed.
import { describe, expect, it } from 'vitest';

import {
  COMPANION_SETTING_TIERS,
  McpSetRequest,
  SETTING_PAGE_ONLY,
  settingParentKey,
  type SettingTier,
} from '@midnite/studio-shared';

import { LIVE_SETTING_SPECS } from './setting-registry';

/**
 * Phase 114 Decision 5 — the Strict tier table, written out by hand so a spec
 * cannot quietly loosen itself: anything that holds a secret, records a
 * consent, or gates the voice/MCP surface's own authority is `never`; the
 * listed few that change what the app installs, reads or reaches are
 * `confirm`; everything else is `direct`.
 *
 * A key listed `never` may also be absent from the registry entirely (the
 * passcode, the LLM API keys) — unrepresentable is stricter than `never`.
 */
const NEVER = [
  // Secrets and identities.
  'agentApiKeys',
  'passcode',
  'forgeAccounts',
  'forgeActiveAccountId',
  'forgeSyncGhAuthSwitch',
  // The screen lock.
  'requirePasscode',
  'passcodeOnlyWhenLocked',
  'inactivityTimeoutS',
  // Destructive permissions and their consents.
  'allowTrashEmpty',
  'trashEmptyConsentGiven',
  'allowSystemCacheClean',
  'systemCacheConsentGiven',
  'allowForceWithLease',
  'forgeWritesEnabled',
  'launchAndRunEnabled',
  // Security overrides only the page grants (Phase 114 Theme B review).
  'browserAllowSiteProceed',
  'automateEnabledByProject',
  'automateCapByProject',
  // Phase 109's own never keys.
  'companionEnabled',
  'companionSttEngine',
  'companionSttProvider',
  'companionHandsFree',
] as const;

const CONFIRM = [
  'updateChannel',
  'updatesAutoCheck',
  'locateByIpEnabled',
  'skillExecutionMode',
  'agentBackends',
  'optimizerEnabled',
  'disabledEcosystems',
  // Security and privacy switches: loosening one needs a yes, tightening is direct (Phase 114 Theme B review).
  'browserPrivacy',
  'browserDownloads',
  'browserClipboardWatch',
  'browserVisitedOrigins',
  'readAgentHistory',
  'egressAllAutomaticOff',
  'confineNewSessions',
  // Phase 109's own confirm keys.
  'companionSpeakAloud',
  'companionNames',
  'companionMicMode',
  'voiceConversation',
  'voiceConversationTrigger',
  'companionPersonality',
  'companionAboutUser',
] as const;

/** Every registry row — spec or page-only — with its tier, keyed by its full key. */
const ROWS: ReadonlyMap<string, SettingTier> = new Map([
  ...LIVE_SETTING_SPECS.map((spec) => [spec.key, spec.tier] as const),
  ...SETTING_PAGE_ONLY.map((row) => [row.key, row.tier] as const),
]);

/** The tiers of every row whose top-level key is `key` (the key itself and its sub-key paths). */
const tiersUnder = (key: string): SettingTier[] =>
  [...ROWS].filter(([rowKey]) => settingParentKey(rowKey) === key).map(([, tier]) => tier);

describe('the Strict tier table', () => {
  it.each(NEVER)('%s is never-tier, or not in the registry at all', (key) => {
    for (const tier of tiersUnder(key)) expect(tier).toBe('never');
  });

  it.each(CONFIRM)('%s is confirm-tier', (key) => {
    const tiers = tiersUnder(key);
    expect(tiers.length).toBeGreaterThan(0);
    for (const tier of tiers) expect(tier).toBe('confirm');
  });

  it('makes every other row direct', () => {
    const listed = new Set<string>([...NEVER, ...CONFIRM]);
    const others = [...ROWS].filter(([key]) => !listed.has(settingParentKey(key)));
    expect(others.filter(([, tier]) => tier !== 'direct')).toEqual([]);
  });

  it('has no mcp.json switch in the registry — main-side settings stay human-only', () => {
    const mcpSwitches = Object.keys(McpSetRequest.shape);
    expect(mcpSwitches).toContain('allowCompanionSettings');
    expect([...ROWS.keys()].filter((key) => mcpSwitches.includes(settingParentKey(key)))).toEqual([]);
  });

  it('keeps every Phase 109 tier as COMPANION_SETTING_TIERS has it', () => {
    for (const [key, tier] of Object.entries(COMPANION_SETTING_TIERS)) expect(ROWS.get(key), key).toBe(tier);
  });
});
