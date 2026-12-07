import { describe, expect, it } from 'vitest';

import {
  ASSET_TABS,
  gameDevTargetForMediaTab,
  MEDIA_STRIP_TABS,
  FFMPEG_EXPORT_FORMATS,
  MEDIA_EXPORT_FORMAT_INFO,
  MEDIA_TAB_EXPORT_FORMATS,
  MEDIA_TABS,
} from './media';

describe('media contract', () => {
  it('declares a non-empty export menu for every tab that makes something', () => {
    // The Library (Phase 113 Theme R) plays the user's own files and Animations (Phase 125) keeps clips as
    // imported; neither has anything to export.
    for (const tab of MEDIA_TABS) {
      if (tab === 'library' || tab === 'animation') expect(MEDIA_TAB_EXPORT_FORMATS[tab]).toEqual([]);
      else expect(MEDIA_TAB_EXPORT_FORMATS[tab].length).toBeGreaterThan(0);
    }
  });

  it('keeps the 3D exports on main\'s own writers, never ffmpeg', () => {
    expect(MEDIA_TAB_EXPORT_FORMATS.model).toEqual(['obj', 'fbx', 'glb', 'fbx-ascii']);
    expect(MEDIA_TAB_EXPORT_FORMATS.model.every((f) => !MEDIA_EXPORT_FORMAT_INFO[f].needsFfmpeg)).toBe(true);
  });

  it('keeps docs off ffmpeg and every other tab on it', () => {
    expect(MEDIA_TAB_EXPORT_FORMATS.doc.every((f) => !MEDIA_EXPORT_FORMAT_INFO[f].needsFfmpeg)).toBe(true);
    for (const tab of ['image', 'video', 'audio'] as const) {
      expect(MEDIA_TAB_EXPORT_FORMATS[tab].every((f) => FFMPEG_EXPORT_FORMATS.includes(f))).toBe(true);
    }
  });
});

describe('the GameDev tabs that left Media', () => {
  it('keeps them as media tabs for storage but off Media strip', () => {
    for (const tab of ASSET_TABS) expect(MEDIA_TABS).toContain(tab);
    expect(MEDIA_STRIP_TABS).toEqual(['doc', 'image', 'video', 'audio', 'sfx', 'library']);
  });

  it('redirects an old media tab to the Assets or Game Engine view', () => {
    expect(gameDevTargetForMediaTab('sprite')).toEqual({ view: 'assets', tab: 'sprite' });
    expect(gameDevTargetForMediaTab('map')).toEqual({ view: 'assets', tab: 'map' });
    expect(gameDevTargetForMediaTab('game')).toEqual({ view: 'game-engine', tab: 'editor' });
    expect(gameDevTargetForMediaTab('doc')).toBeNull();
    expect(gameDevTargetForMediaTab(null)).toBeNull();
  });
});
