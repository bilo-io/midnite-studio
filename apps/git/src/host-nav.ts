import { navFromGroups } from '@midnite/studio-frame';
import { FORGE_HOST_NAV_GROUP } from '@midnite/studio-feature-forge-host/renderer';

import { GIT_FORGE_NAV_GROUP } from './git-forge';

/**
 * Midnite Git's rail (Phase 119 Theme C): forge-host's group (Host, Mirrors, Runs, Settings), then the forge
 * feature's (Pull requests, Checks, Issues) over the mirrors and their local forge copies.
 */
export const GIT_HOST_NAV = navFromGroups([FORGE_HOST_NAV_GROUP, GIT_FORGE_NAV_GROUP]);
