import { describe, expect, it } from 'vitest';
import { APP_MODULES, FEATURE_PLACEMENT, FEATURE_VIEWS, MODULE_IDS } from '@midnite/studio-shared';

import { gamedevManifest } from './manifest';

describe('gamedev manifest', () => {
  it('names a real module id', () => {
    expect(MODULE_IDS).toContain(gamedevManifest.module);
  });

  it('is listed by its host', () => {
    expect(APP_MODULES.gamedev).toContain(gamedevManifest.module);
  });

  it('composes placed features and contributes exactly their registered views', () => {
    for (const feature of gamedevManifest.features) expect(Object.keys(FEATURE_PLACEMENT)).toContain(feature);
    const registered = gamedevManifest.features.flatMap((f) => [...(FEATURE_VIEWS as Record<string, readonly string[]>)[f] ?? []]);
    expect((gamedevManifest.views as readonly { id: string }[]).map((v) => v.id).sort()).toEqual(registered.sort());
  });
});
