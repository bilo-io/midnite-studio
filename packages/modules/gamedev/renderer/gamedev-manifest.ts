import { mediaCoreManifest } from '@midnite/studio-feature-media-core/renderer';
import { mediaGameManifest, mediaGameTab } from '@midnite/studio-feature-media-game/renderer';
import { mediaMapManifest, mediaMapTab } from '@midnite/studio-feature-media-map/renderer';
import { mediaAnimationTab, mediaModelManifest, mediaModelTab } from '@midnite/studio-feature-media-model/renderer';
import { mediaSpriteManifest, mediaSpriteTab } from '@midnite/studio-feature-media-sprite/renderer';
import { mediaTerrainManifest, mediaTerrainTab } from '@midnite/studio-feature-media-terrain/renderer';
import { navFromModules, type MediaTabDescriptor, type NavConfig, type NavGroup } from '@midnite/studio-frame';
import { ASSET_TAB_LABELS, APP_MODULES } from '@midnite/studio-shared';
import { LuBoxes, LuGamepad2 } from 'react-icons/lu';
import { PiGameControllerFill } from 'react-icons/pi';
import { gamedevManifest } from '../manifest';

/** The Assets view's tabs, in strip order: Sprites, Modeling, Animation, Terrain and Maps (the Studio rail group's own). */
export const GAMEDEV_ASSET_TABS: readonly MediaTabDescriptor[] = [mediaSpriteTab, mediaModelTab, mediaAnimationTab, mediaTerrainTab, mediaMapTab].map(
  (tab) => ({ ...tab, label: ASSET_TAB_LABELS[tab.id as keyof typeof ASSET_TAB_LABELS] }),
);

/** The Game Engine view's tab: the game tab, which draws its own Levels, Editor and Preview strip. */
export const GAMEDEV_ENGINE_TABS: readonly MediaTabDescriptor[] = [{ ...mediaGameTab, label: 'Game Engine' }];

/** Every tab GameDev registers, for the registry assertion and the open-request lookup. */
export const GAMEDEV_TABS: readonly MediaTabDescriptor[] = [...GAMEDEV_ENGINE_TABS, ...GAMEDEV_ASSET_TABS];

/** The rail's two rows (the same two items as Studio's GameDev group): Assets and Game Engine. */
export const GAMEDEV_VIEW_IDS = ['assets', 'game-engine'] as const;
export type GameDevViewId = (typeof GAMEDEV_VIEW_IDS)[number];

/** A host's view string as one of the two rows; anything else (an old tab id, say) is the Game Engine. */
export const gamedevViewFor = (view: string): GameDevViewId => (view === 'assets' ? 'assets' : 'game-engine');

/**
 * The shell's rail (Phase 123 Theme B): Assets and Game Engine. Settings is never listed — `AppShell` puts it at
 * the rail's foot. `panels` is absent, so the app carries every panel (decision 12).
 */
const GAMEDEV_NAV: NavConfig = {
  views: [
    { id: 'game-engine', label: 'Game Engine', icon: LuGamepad2 },
    { id: 'assets', label: 'Assets', icon: LuBoxes },
  ],
};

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
 * the launcher's `scripts/app-icons.cjs`). GameDev opens on the Game Engine, with Assets (Sprites, Modeling, Animation, Terrain, Maps) beside it.
 * The play-test loop follows in a later slice.
 */
export const GAMEDEV_APP = {
  id: 'gamedev',
  name: 'Midnite GameDev',
  tagline: 'Maps, terrains, models, sprites and games',
  accent: '#10b981',
  home: 'game-engine',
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
