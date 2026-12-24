import { vanguardManifest } from '@midnite/studio-feature-vanguard/renderer';
import { DASHBOARD_VIEW, navFromModules, type NavConfig, type NavGroup } from '@midnite/studio-frame';
import { LuNetwork, LuRadar, LuShieldAlert } from 'react-icons/lu';
import { APP_MODULES, type VanguardTab } from '@midnite/studio-shared';
import { PiShieldCheckFill } from 'react-icons/pi';
import { vanguardManifest as vanguardModuleManifest } from '../manifest';

/**
 * The page's Overview tab is the shell's pinned Dashboard row, so the rail names it once: it is not in the list
 * below, and the app mounts the shell with `ownDashboard`. Every other tab and its rail view share an id.
 */
export const viewForTab = (tab: VanguardTab): string => (tab === 'overview' ? DASHBOARD_VIEW : tab);
export const tabForView = (view: string): VanguardTab => (view === DASHBOARD_VIEW ? 'overview' : (view as VanguardTab));

/** The pinned Dashboard belongs to no module group; this is the module whose pane renders it. */
export const VANGUARD_PINNED_VIEWS: Readonly<Record<string, string>> = { [DASHBOARD_VIEW]: 'vanguard' };

/**
 * The shell's rail (Phase 123 Theme B): the app's views, in its existing tab order. Settings is never
 * listed — `AppShell` puts it at the rail's foot. `panels` is absent, so the app carries every panel
 * (decision 12).
 */
const VANGUARD_NAV: NavConfig = {
  views: [
    { id: 'findings', label: 'Findings', icon: LuShieldAlert },
    { id: 'sensors', label: 'Sensors', icon: LuRadar },
    { id: 'network', label: 'Network', icon: LuNetwork },
  ],
};

/**
 * The rail, derived from `APP_MODULES.vanguard` (Phase 124 Theme E.2): one titled group per module the host mounts,
 * this module's views beneath. Modules the host does not mount yet have no entry, so wiring one in (E.3) adds
 * its group here and nothing else.
 */
/** This module's nav group (Phase 124 Theme E.3): a host composes it beside the groups of the modules it mounts. */
export const VANGUARD_NAV_GROUP: NavGroup = {
  id: 'vanguard',
  label: vanguardModuleManifest.label,
  icon: PiShieldCheckFill,
  accent: vanguardModuleManifest.accent,
  views: VANGUARD_NAV.views,
};

const VANGUARD_HOST_NAV: NavConfig = navFromModules(APP_MODULES.vanguard, { vanguard: VANGUARD_NAV_GROUP });

/**
 * Vanguard's app manifest — pure data (Phase 120 Theme B).
 *
 * `accent` matches the launcher catalog's `vanguard` tile. `home` is the one view Vanguard opens on.
 */
export const VANGUARD_APP = {
  id: 'vanguard',
  name: 'Midnyte Guardian',
  tagline: 'Antivirus and agentic self-defense',
  accent: '#e11d48',
  home: 'vanguard',
  features: [vanguardManifest.feature],
  nav: VANGUARD_HOST_NAV,
} as const;

export type VanguardApp = typeof VANGUARD_APP;
