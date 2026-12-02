import type { PageOnlySetting } from '../setting-spec';

/** Settings ▸ Web Apps. Both keys are keyed by the web-app catalogue, so both are page-only. */
export const WEB_APPS_PAGE_ONLY: readonly PageOnlySetting[] = [
  {
    key: 'enabledWebApps',
    page: 'web-apps',
    section: 'third-party-apps',
    tier: 'direct',
    reason: 'The list of enabled third-party apps, keyed by the web-app catalogue.',
  },
  {
    key: 'webAppDiscardIdle',
    page: 'web-apps',
    section: 'third-party-apps',
    tier: 'direct',
    reason: "Per-app \"Discard when idle\" switches, keyed by the web-app catalogue.",
  },
];
