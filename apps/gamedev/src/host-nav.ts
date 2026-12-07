import { navFromModules } from '@midnite/studio-frame';
import { APP_MODULES } from '@midnite/studio-shared';
import { CREATOR_NAV_GROUP } from '@midnite/studio-module-creator/renderer';
import { GAMEDEV_NAV_GROUP } from '@midnite/studio-module-gamedev/renderer';

/**
 * The GameDev host's rail (Phase 124 Theme E.3): one titled group per module in `APP_MODULES.gamedev` — GameDev and
 * Creator — each module's views beneath its label.
 */
export const GAMEDEV_HOST_NAV = navFromModules(APP_MODULES.gamedev, {
  gamedev: GAMEDEV_NAV_GROUP,
  creator: CREATOR_NAV_GROUP,
});
