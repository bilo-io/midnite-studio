import { defineSetting, settingEnum, type SettingSpec } from '../setting-spec';

/** Settings ▸ Appearance. Most of the page lives in the appearance store, not `ui-store`; only this row is a preference key. */
export const APPEARANCE_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'aiThinkingStyle',
    label: 'AI loading indicator',
    aliases: ['thinking indicator', 'loading indicator', 'thinking style'],
    help: 'How the Thinking… line looks in the Companion, Docs and Media chat threads.',
    page: 'appearance',
    section: 'theme',
    value: settingEnum({ spinner: 'Spinner', ellipsis: 'Ellipsis', claude: 'Claude' }),
    default: 'spinner',
    example: 'use the ellipsis loading indicator',
  }),
];
