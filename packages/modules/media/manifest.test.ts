import { describe, expect, it } from 'vitest';
import { APP_MODULES, FEATURE_PLACEMENT, FEATURE_VIEWS, MODULE_IDS } from '@midnite/studio-shared';

import { mediaManifest } from './manifest';

describe('media manifest', () => {
  it('names a real module id', () => {
    expect(MODULE_IDS).toContain(mediaManifest.module);
  });

  it('is listed by its host', () => {
    expect(APP_MODULES.media).toContain(mediaManifest.module);
  });

  /**
   * The media feature also registers GameDev's two rail views (`assets`, `game-engine`): their tabs are
   * the media feature's game tools, moved out of Media's strip into GameDev's own rail group. The Media
   * app is the library, so it contributes every registered view of its features except those two.
   */
  const GAMEDEV_VIEWS: readonly string[] = ['assets', 'environments', 'game-engine'];

  it("composes placed features and contributes their registered views, leaving GameDev's to GameDev", () => {
    for (const feature of mediaManifest.features) expect(Object.keys(FEATURE_PLACEMENT)).toContain(feature);
    const registered = mediaManifest.features.flatMap((f) => [...((FEATURE_VIEWS as Record<string, readonly string[]>)[f] ?? [])]);
    for (const id of GAMEDEV_VIEWS) expect(registered).toContain(id);
    const ids = mediaManifest.views.map((v) => v.id);
    expect(ids.sort()).toEqual(registered.filter((id) => !GAMEDEV_VIEWS.includes(id)).sort());
  });
});
