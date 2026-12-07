import { mediaCoreManifest } from '@midnite/studio-feature-media-core/renderer';
import { mediaGameManifest, mediaGameTab } from '@midnite/studio-feature-media-game/renderer';
import { mediaMapManifest, mediaMapTab } from '@midnite/studio-feature-media-map/renderer';
import { mediaAnimationTab, mediaModelManifest, mediaModelTab } from '@midnite/studio-feature-media-model/renderer';
import { mediaSpriteManifest, mediaSpriteTab } from '@midnite/studio-feature-media-sprite/renderer';
import { mediaTerrainManifest, mediaTerrainTab } from '@midnite/studio-feature-media-terrain/renderer';
import { navFromModules, type MediaTabDescriptor, type NavConfig, type NavGroup } from '@midnite/studio-frame';
import { APP_MODULES } from '@midnite/studio-shared';
import { PiGameControllerFill } from 'react-icons/pi';
import { gamedevManifest } from '../manifest';

/** The tabs GameDev registers with its `MediaShell`, in strip order (`MEDIA_TABS`'s: the Models tab sits before Sprites). */
export const GAMEDEV_TABS: readonly MediaTabDescriptor[] = [mediaGameTab, mediaMapTab, mediaTerrainTab, mediaModelTab, mediaSpriteTab, mediaAnimationTab];

/**
 * The shell's rail (Phase 123 Theme B): one row per media tab, from the same descriptors the
 * `MediaShell` strip reads, so the two cannot drift. Settings is never listed — `AppShell` puts it at
 * the rail's foot. `panels` is absent, so the app carries every panel (decision 12).
 */
const GAMEDEV_NAV: NavConfig = { views: GAMEDEV_TABS.map(({ id, label, icon }) => ({ id, label, icon })) };

/**
 * The rail, derived from `APP_MODULES.gamedev` (Phase 124 Theme E.2): one titled group per module the host mounts,
 * this module's views beneath. Modules the host does not mount yet have no entry, so wiring one in (E.3) adds
 * its group here and nothing else.
 */
/** This module's nav group (Phase 124 Theme E.3): a host composes it beside the groups of the modules it mounts. */
export const GAMEDEV_NAV_GROUP: NavGroup = {
  id: 'gamedev',
  label: gamedevManifest.label,
  icon: PiGameControllerFill,
  accent: gamedevManifest.accent,
  views: GAMEDEV_NAV.views,
};

const GAMEDEV_HOST_NAV: NavConfig = navFromModules(APP_MODULES.gamedev, { gamedev: GAMEDEV_NAV_GROUP });

/**
 * GameDev's app manifest — pure data (Phase 113 Theme S).
 *
 * `accent` matches the launcher catalog's `gamedev` tile; the glyph is the catalog's too
 * (`PiGameControllerFill`, rendered by the home view and baked into `resources/icon.icns` by
 * the launcher's `scripts/app-icons.cjs`). GameDev opens on the Games tab, with Maps, Terrain, Models and Sprites beside it.
 * The play-test loop follows in a later slice.
 */
export const GAMEDEV_APP = {
  id: 'gamedev',
  name: 'Midnite GameDev',
  tagline: 'Maps, terrains, models, sprites and games',
  accent: '#10b981',
  home: 'media',
  features: [
    mediaCoreManifest.feature,
    mediaGameManifest.feature,
    mediaMapManifest.feature,
    mediaTerrainManifest.feature,
    mediaModelManifest.feature,
    mediaSpriteManifest.feature,
  ],
  nav: GAMEDEV_HOST_NAV,
} as const;

export type GameDevApp = typeof GAMEDEV_APP;
