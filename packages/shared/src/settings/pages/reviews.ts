import { defineSetting, type SettingSpec } from '../setting-spec';

/** Settings ▸ Reviews. Forge writes are `never` (Strict). */
export const REVIEWS_SETTING_SPECS: readonly SettingSpec[] = [
  defineSetting({
    key: 'forgeWritesEnabled',
    label: 'Allow Midnite Studio to act on pull requests and issues',
    aliases: ['forge writes', 'act on pull requests'],
    help: 'Whether the Reviews page may approve, request changes, comment, merge, request reviewers, take a pull request out of draft, or re-run checks — and whether Tasks may comment, close or reopen an issue, or add either to a board. Off until you turn it on. Every action runs through your own `gh` CLI, as you, and is shown before it is sent. Merging additionally asks for confirmation with the number of commits it would land.',
    page: 'reviews',
    value: { kind: 'bool' },
    default: false,
    tier: 'never',
  }),
];
