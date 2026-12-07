import { defineSetting, settingEnum, type PageOnlySetting, type SettingSpec } from '../setting-spec';

/**
 * Settings ▸ Accounts. Which account is active, and whether `gh auth switch`
 * follows it, decide whose identity every forge write uses — `never` (Strict).
 */
export const ACCOUNTS_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'forgeSwitcherPlacement',
    label: 'Account switcher',
    aliases: ['account switcher', 'account switcher placement'],
    help: "Where the account switcher sits. Hidden removes it from the window; the command palette's “Switch Forge Account…” then opens this page instead.",
    page: 'accounts',
    section: 'account-switching',
    value: settingEnum({
      'titlebar-right': 'Title bar — right, beside the theme toggle',
      'titlebar-left': 'Title bar — left, after back/forward and reload',
      'rail-top': 'Sidebar — top, under the logo',
      'rail-bottom': 'Sidebar — bottom, above the lock button',
      hidden: 'Hidden',
    }),
    default: 'titlebar-right',
    example: 'hide the account switcher',
  }),
  defineSetting({
    key: 'forgeScopeReposToActiveAccount',
    label: "Hide repos that don't belong to the active account",
    aliases: ['scope repos to account'],
    help: "When on, an open repo whose remote doesn't belong to the active account is hidden from the sidebar rather than closed — switch back and it reappears exactly as you left it.",
    page: 'accounts',
    section: 'account-switching',
    value: { kind: 'bool' },
    default: true,
    example: "show repos that don't belong to the active account",
  }),
  defineSetting({
    key: 'forgeSyncGhAuthSwitch',
    label: 'Run `gh auth switch` when the active GitHub account changes',
    aliases: ['gh auth switch'],
    help: "Switching to a GitHub account also runs `gh auth switch` in a shell beside the app, so every `gh` invocation on this machine — including in your own terminal — follows the same identity. Off leaves your terminal's `gh` session untouched.",
    page: 'accounts',
    section: 'account-switching',
    value: { kind: 'bool' },
    default: true,
    tier: 'never',
  }),
  defineSetting({
    key: 'forgeActiveAccountId',
    label: 'Active account',
    aliases: ['active account', 'forge account'],
    help: 'The forge account Midnyte acts as, chosen from the account switcher or the Accounts list.',
    page: 'accounts',
    section: 'accounts',
    value: { kind: 'text', max: 500, nullable: true },
    default: null,
    tier: 'never',
  }),
];

export const ACCOUNTS_PAGE_ONLY: readonly PageOnlySetting[] = [
  {
    key: 'forgeAccounts',
    page: 'accounts',
    section: 'accounts',
    tier: 'never',
    reason: "The renderer's mirror of the forge account vault (tokens stay in main) — credentials are never voice- or agent-writable.",
  },
];
