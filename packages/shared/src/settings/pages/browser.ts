import { defineSetting, settingEnum, type PageOnlySetting, type SettingSpec } from '../setting-spec';

const PRIVACY_SWITCHES = [
  ['blockTrackers', 'Block known trackers', 'Cancels third-party requests that match the EasyPrivacy list.', 'block trackers'],
  ['blockThirdPartyCookies', 'Block third-party cookies', 'Strips cookies sent to, and set by, other sites. Turn off if a login or payment frame breaks.', 'third-party cookies'],
  ['trimReferrer', 'Trim the referrer', "Other sites see only your site's origin, never the full address.", 'referrer'],
  ['reduceUserAgent', 'Reduce the user agent', 'Reports only the Chromium major version, with no app or Electron version.', 'user agent'],
] as const;

/** Settings ▸ Browser. Site safety and Clipboard are plain `<h3>`s the section list does not name, so those rows carry no `section`. */
export const BROWSER_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'linkTarget',
    label: 'Fall back to',
    aliases: ['link handling', 'open links in', 'link target'],
    help: 'What a plain click on a link Midnyte has no page for opens.',
    page: 'browser',
    section: 'link-handling',
    value: settingEnum({ 'in-app': 'Midnyte browser', system: 'System browser' }),
    default: 'in-app',
    example: 'open links in the system browser',
  }),
  defineSetting({
    key: 'browserDiscardMs',
    label: 'Discard hidden tabs after',
    aliases: ['discard hidden tabs', 'tab discard'],
    help: 'A tab hidden this long — its own window minimized counts too — loses its process until reactivated. Cookies and logins survive; unsaved form text does not. 0 never discards. Per-tab "Keep awake" (tab context menu) opts a tab out entirely.',
    page: 'browser',
    section: 'memory',
    value: { kind: 'number', min: 0, max: 10_800_000, step: 60_000, spokenUnit: 'ms' },
    default: 600_000,
    example: 'discard hidden tabs after 30 minutes',
  }),
  defineSetting({
    key: 'browserSpellcheck',
    label: 'Check spelling while typing',
    aliases: ['spellcheck', 'spell check'],
    help: "Chromium's spellchecker sends typed text to the OS spellchecking service. Off by default.",
    page: 'browser',
    section: 'spellcheck',
    value: { kind: 'bool' },
    default: false,
    example: 'turn browser spellcheck on',
  }),
  defineSetting({
    key: 'browserAllowSiteProceed',
    label: 'Allow proceeding past a site warning',
    aliases: ['proceed past site warnings'],
    help: 'Adds “Proceed for this session” to the certificate and dangerous-site warnings. Each proceed covers one host until the app quits. Off by default, so a warning has no way past it. Reputation feeds live under Settings ▸ Privacy.',
    page: 'browser',
    value: { kind: 'bool' },
    default: false,
    // A security override the page alone grants, like `allowForceWithLease`.
    tier: 'never',
    example: null,
  }),
  defineSetting({
    key: 'browserClipboardWatch',
    label: 'Warn when a page copies a command',
    aliases: ['clipboard watch', 'clipboard warning'],
    help: 'While a browser window is focused, Midnyte checks the clipboard once a second for a shell command a page just put there (a “paste this into Terminal” lure) and offers to clear it. Only a hash is kept. On by default.',
    page: 'browser',
    value: { kind: 'bool' },
    default: true,
    // Switching the lure check off needs a yes; switching it on does not.
    tier: 'confirm',
    directValues: [true],
    example: null,
  }),
  defineSetting({
    key: 'browserDownloads.enabled',
    label: 'Allow downloads',
    aliases: ['browser downloads', 'downloads'],
    help: "Off by default: every download is cancelled. When on, files are saved to a quarantine folder with macOS's quarantine flag set, hashed (SHA-256) and logged. Installers, disk images, scripts and archives ask first; nothing is ever opened for you.",
    page: 'browser',
    section: 'downloads',
    value: { kind: 'bool' },
    default: false,
    // Letting files in needs a yes; blocking them again does not.
    tier: 'confirm',
    directValues: [false],
    example: null,
  }),
  defineSetting({
    key: 'browserVisitedOrigins',
    label: 'Remember visited sites for Guard',
    aliases: ['visited sites', 'browser history for guard', 'site history'],
    help: "Keeps the origin (scheme, host and port — never the path, query or title) of each site the browser opens, plus the server software it announces, on this Mac only, for Guard's sites check: the last 30 days, at most 1,000 sites. Off by default; turning it off deletes what was kept.",
    page: 'browser',
    section: 'privacy',
    value: { kind: 'bool' },
    default: false,
    // Starting to keep history needs a yes; stopping does not.
    tier: 'confirm',
    directValues: [false],
    example: null,
  }),
  ...PRIVACY_SWITCHES.map(([leaf, label, help, alias]) =>
    defineSetting({
      key: `browserPrivacy.${leaf}`,
      label,
      aliases: [alias],
      help,
      page: 'browser',
      section: 'privacy',
      value: { kind: 'bool' },
      default: true,
      // Dropping a protection needs a yes; restoring it does not.
      tier: 'confirm',
      directValues: [true],
      example: null,
    }),
  ),
];

export const BROWSER_PAGE_ONLY: readonly PageOnlySetting[] = [
  {
    key: 'browserDownloads.folder',
    page: 'browser',
    section: 'downloads',
    // Where downloads land is part of the downloads policy, so it shares `enabled`'s tier.
    tier: 'confirm',
    reason: 'A filesystem path typed into the page — not something to dictate.',
  },
];
