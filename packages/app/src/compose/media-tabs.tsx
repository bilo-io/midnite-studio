import { mediaAudioTab, mediaSfxTab } from '@midnite/studio-feature-media-audio/renderer';
import { mediaDocsTab } from '@midnite/studio-feature-media-docs/renderer';
import { mediaGameTab } from '@midnite/studio-feature-media-game/renderer';
import { mediaImagesTab } from '@midnite/studio-feature-media-images/renderer';
import { mediaLibraryTab } from '@midnite/studio-feature-media-library/renderer';
import { mediaMapTab } from '@midnite/studio-feature-media-map/renderer';
import { mediaAnimationTab, mediaModelTab } from '@midnite/studio-feature-media-model/renderer';
import { mediaSpriteTab } from '@midnite/studio-feature-media-sprite/renderer';
import { mediaTerrainTab } from '@midnite/studio-feature-media-terrain/renderer';
import { mediaVideoTab } from '@midnite/studio-feature-media-video/renderer';
import { ASSET_TABS, MEDIA_STRIP_TABS, type MediaTab } from '@midnite/studio-shared';
import type { MediaTabDescriptor } from '@midnite/studio-frame';

/**
 * Studio's media tab registry (Phase 113 Themes Q, S and R) — every tab, keyed by id; Media's strip is `MEDIA_STRIP_TABS`
 * always had, each from its feature package: Docs, Images, Video and Audio (Creator's), Maps, Terrain,
 * Sprites, Models, Animations and Games (GameDev's), and Library (Midnite Media's — appended last, so no other tab moves).
 * Imported only by the lazily loaded Media view, so the tabs stay out of the entry chunk as they always were.
 */
const FEATURE_TABS: Record<MediaTab, MediaTabDescriptor> = {
  doc: mediaDocsTab,
  image: mediaImagesTab,
  audio: mediaAudioTab,
  sfx: mediaSfxTab,
  video: mediaVideoTab,
  map: mediaMapTab,
  terrain: mediaTerrainTab,
  sprite: mediaSpriteTab,
  model: mediaModelTab,
  animation: mediaAnimationTab,
  game: mediaGameTab,
  library: mediaLibraryTab,
};

/** Media's own strip: everything except the tabs that moved to the GameDev rail group. */
export const STUDIO_MEDIA_TABS: readonly MediaTabDescriptor[] = MEDIA_STRIP_TABS.map((id) => FEATURE_TABS[id]);

/** The strip labels the Assets view gives the tabs it took from Media. */
const ASSET_LABELS: Record<(typeof ASSET_TABS)[number], string> = {
  sprite: 'Sprites',
  model: 'Modeling',
  animation: 'Animation',
  terrain: 'Terrain',
  map: 'Maps',
};

/** GameDev ▸ Assets: Sprites, Modeling, Animation, Terrain and Maps, the same tab components Media used to list. */
export const STUDIO_ASSET_TABS: readonly MediaTabDescriptor[] = ASSET_TABS.map((id) => ({
  ...FEATURE_TABS[id],
  label: ASSET_LABELS[id],
}));

/** GameDev ▸ Game Engine: one tab whose own strip is Levels, Editor and Preview. */
export const STUDIO_GAME_ENGINE_TABS: readonly MediaTabDescriptor[] = [{ ...FEATURE_TABS.game, label: 'Game Engine' }];
