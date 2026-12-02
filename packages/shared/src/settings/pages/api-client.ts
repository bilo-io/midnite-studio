import { defineSetting, type SettingSpec } from '../setting-spec';

/** Settings ▸ API Client. */
export const API_CLIENT_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'apiClientRequestTimeoutS',
    label: 'Request timeout',
    aliases: ['api request timeout', 'api client timeout'],
    help: 'How long to wait before aborting a request. A slow staging API and a hung one are indistinguishable at any fixed value, so this is yours to set.',
    page: 'apiClient',
    section: 'requests',
    value: { kind: 'number', min: 1, max: 600, step: 1, spokenUnit: 'seconds' },
    default: 30,
    example: 'set the API request timeout to 60 seconds',
  }),
];
