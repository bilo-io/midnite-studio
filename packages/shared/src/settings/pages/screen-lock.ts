import { defineSetting, type SettingSpec } from '../setting-spec';

/**
 * Settings ▸ Screen Lock. Every screen-lock requirement is `never` (Decision 5,
 * Strict): a voice or agent that could loosen the lock could open it. The
 * passcode itself is not a preference — it lives in main as a scrypt hash.
 */
export const SCREEN_LOCK_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'inactivityTimeoutS',
    label: 'Inactivity timeout',
    aliases: ['screensaver timeout', 'idle timeout'],
    help: 'How long the app stays idle before starting the screensaver.',
    page: 'screenLock',
    section: 'screensaver',
    value: { kind: 'number', min: 60, max: 14_400, step: 60, spokenUnit: 'seconds' },
    default: 900,
    tier: 'never',
  }),
  defineSetting({
    key: 'cycleDurationS',
    label: 'Cycle duration',
    aliases: ['screensaver cycle', 'phrase duration'],
    help: 'How long each phrase stays visible before advancing to the next.',
    page: 'screenLock',
    section: 'screensaver',
    value: { kind: 'number', min: 3, max: 30, step: 1, spokenUnit: 'seconds' },
    default: 10,
    example: 'set the screensaver cycle to 15 seconds',
  }),
  defineSetting({
    key: 'requirePasscode',
    label: 'Require passcode to unlock',
    aliases: ['require passcode', 'lock passcode'],
    help: 'Prompt for a 4-digit passcode before leaving the screensaver.',
    page: 'screenLock',
    section: 'screen-lock',
    value: { kind: 'bool' },
    default: false,
    tier: 'never',
  }),
  defineSetting({
    key: 'passcodeOnlyWhenLocked',
    label: 'Only when manually locked',
    aliases: ['passcode only when locked'],
    help: 'Require passcode only when locked deliberately, not for idle screensaver.',
    page: 'screenLock',
    section: 'screen-lock',
    value: { kind: 'bool' },
    default: false,
    tier: 'never',
  }),
];
