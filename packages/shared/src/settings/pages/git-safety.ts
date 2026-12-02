import { defineSetting, type SettingSpec } from '../setting-spec';

/** Settings ▸ Git Safety. Force-push is `never` (Strict): the voice/MCP surface cannot widen its own authority. */
export const GIT_SAFETY_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'allowForceWithLease',
    label: 'Allow force-push (with lease)',
    aliases: ['force push', 'force-push'],
    help: 'Offers a force-push option on the ref badge menu, but only once a plain push has already been rejected as non-fast-forward, and only ever as --force-with-lease against the exact remote sha you were shown.',
    page: 'gitSafety',
    section: 'force-push',
    value: { kind: 'bool' },
    default: false,
    tier: 'never',
  }),
];
