import { LuCopy, LuLayoutDashboard, LuSettings } from 'react-icons/lu';
import { SiGit } from 'react-icons/si';

import type { NavGroup } from '@midnite/studio-frame';

/** forge-host's view ids in a host's rail. Plain nav ids for now: Studio's rail registration is a later slice. */
export const FORGE_HOST_VIEWS = { host: 'git-host', mirrors: 'git-mirrors', settings: 'git-settings' } as const;
export type ForgeHostViewId = (typeof FORGE_HOST_VIEWS)[keyof typeof FORGE_HOST_VIEWS];

/** Midnite Git's accent — the launcher tile's, once Theme H lists the app. */
export const FORGE_HOST_ACCENT = '#f05033';

/** forge-host's nav group: the dashboard, the mirrors, then the settings. Runners join with Theme D. */
export const FORGE_HOST_NAV_GROUP: NavGroup = {
  id: 'git',
  label: 'Git',
  icon: SiGit,
  accent: FORGE_HOST_ACCENT,
  views: [
    { id: FORGE_HOST_VIEWS.host, label: 'Host', icon: LuLayoutDashboard },
    { id: FORGE_HOST_VIEWS.mirrors, label: 'Mirrors', icon: LuCopy },
    // Settings ▸ Midnite Git (Phase 119 Theme B): the forge's start mode; later themes add fields.
    { id: FORGE_HOST_VIEWS.settings, label: 'Settings', icon: LuSettings },
  ],
};
