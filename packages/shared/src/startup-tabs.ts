/**
 * The Startup view's tabs in Studio: Studio mounts the Startup module as one rail row (`startup`) whose tabs
 * are the module's own views (`startup.<tab>` in its nav group), the way Vanguard's view carries its tabs.
 * The launcher's Startup tile lands on one each. Import-free, so the launcher can take it by source path.
 */
export const STARTUP_TABS = ['projections', 'overview', 'roadmap', 'runway', 'updates', 'invoices', 'vendors'] as const;
export type StartupTab = (typeof STARTUP_TABS)[number];

/** Where Studio's Startup view opens when nothing asked for a tab. */
export const STARTUP_DEFAULT_TAB: StartupTab = 'roadmap';

export function isStartupTab(value: unknown): value is StartupTab {
  return typeof value === 'string' && (STARTUP_TABS as readonly string[]).includes(value);
}

/** The module's view id for a tab (`startup.roadmap`): what the module's `StartupHome` switches on. */
export const startupModuleView = (tab: StartupTab): `startup.${StartupTab}` => `startup.${tab}`;
