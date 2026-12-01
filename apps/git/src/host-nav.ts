import { navFromGroups } from '@midnite/studio-frame';
import { FORGE_HOST_NAV_GROUP } from '@midnite/studio-feature-forge-host/renderer';

/**
 * Midnite Git's rail (Phase 119 Theme C): forge-host's group (Host, Mirrors). The forge feature's PR, issue
 * and checks views join once Theme F points them at the local forge.
 */
export const GIT_HOST_NAV = navFromGroups([FORGE_HOST_NAV_GROUP]);
