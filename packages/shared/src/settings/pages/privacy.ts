import { defineSetting, type PageOnlySetting, type SettingSpec } from '../setting-spec';

/** Settings ▸ Privacy. Only the Location accordion is a listed section, so the other rows carry no `section`. */
export const PRIVACY_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'locateByIpEnabled',
    label: 'Locate me by IP',
    aliases: ['ip location', 'locate by ip'],
    help: 'When off, title-bar weather never calls ipwho.is. Set a city manually or enable this switch to allow IP geolocation as a fallback after browser geolocation is denied.',
    page: 'privacy',
    section: 'location',
    value: { kind: 'bool' },
    default: false,
    tier: 'confirm',
    example: 'turn on locate me by IP',
  }),
  defineSetting({
    key: 'readAgentHistory',
    label: 'Read Claude and Codex history',
    aliases: ['agent history', 'read agent history'],
    help: "When off, Claude's settings and plugin list and the transcripts under ~/.claude/projects and ~/.codex/sessions are not read. Token usage shows a prompt to turn this back on.",
    page: 'privacy',
    value: { kind: 'bool' },
    default: true,
    // Reading local transcripts again needs a yes; stopping does not.
    tier: 'confirm',
    directValues: [false],
    example: 'stop reading Claude and Codex history',
  }),
  defineSetting({
    key: 'egressAllAutomaticOff',
    label: 'Turn off all automatic network',
    aliases: ['automatic network', 'all network calls'],
    help: 'Stops every call below, plus IP location and the reputation feeds, without changing their own settings.',
    page: 'privacy',
    value: { kind: 'bool' },
    default: false,
    // Letting automatic network back on needs a yes; cutting it off does not.
    tier: 'confirm',
    directValues: [true],
    example: 'turn off all automatic network',
  }),
  defineSetting({
    key: 'historyRetentionDays',
    label: 'Keep local history',
    aliases: ['history retention', 'local history'],
    help: 'Terminal scrollback and archived session transcripts older than this are deleted when the app starts and once a day. Sessions that are still open, and chats, are never deleted.',
    page: 'privacy',
    // The page offers Forever (null), 90, 30 and 7 days.
    value: { kind: 'number', min: 7, max: 90, step: 1, spokenUnit: 'days', nullable: true },
    default: null,
    example: 'keep local history for 30 days',
  }),
];

export const PRIVACY_PAGE_ONLY: readonly PageOnlySetting[] = [
  {
    key: 'egressSwitches',
    page: 'privacy',
    tier: 'direct',
    reason: 'One switch per automatic egress registry entry — keyed by data, not a fixed set of names.',
  },
  {
    key: 'browserReputationFeeds',
    page: 'privacy',
    tier: 'direct',
    reason: 'Two feed switches (URLhaus, OpenPhish) edited together in the Reputation feeds accordion.',
  },
];
