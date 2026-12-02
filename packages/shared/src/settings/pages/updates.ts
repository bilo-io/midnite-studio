import { defineSetting, settingEnum, type SettingSpec } from '../setting-spec';

/** Settings ▸ Updates. Both rows are `confirm` (Strict): they change what the app installs. */
export const UPDATES_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'updatesAutoCheck',
    label: 'Check for updates automatically',
    aliases: ['automatic updates', 'update check'],
    help: 'Periodically check for app updates in the background.',
    page: 'updates',
    section: 'app-updates',
    value: { kind: 'bool' },
    default: true,
    tier: 'confirm',
    example: 'stop checking for updates automatically',
  }),
  defineSetting({
    key: 'updateChannel',
    label: 'Update Channel',
    aliases: ['update channel', 'beta builds', 'release channel'],
    help: 'Choose between stable releases and preview beta builds.',
    page: 'updates',
    section: 'app-updates',
    value: settingEnum({ stable: 'Stable', beta: 'Beta / Prerelease' }),
    default: 'stable',
    tier: 'confirm',
    example: 'switch to the beta update channel',
  }),
];
