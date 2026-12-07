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
import { MEDIA_TABS, type MediaTab } from '@midnite/studio-shared';
import type { MediaTabDescriptor } from '@midnite/studio-frame';

/**
 * Studio's media tab registry (Phase 113 Themes Q, S and R) — every tab, in the strip order `MEDIA_TABS` has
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

export const STUDIO_MEDIA_TABS: readonly MediaTabDescriptor[] = MEDIA_TABS.map((id) => FEATURE_TABS[id]);
