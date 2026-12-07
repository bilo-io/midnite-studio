import { MediaHostProvider } from '@midnite/studio-feature-media-core/renderer';
import { GameHostProvider } from '@midnite/studio-feature-media-game/renderer';
import { MapHostProvider } from '@midnite/studio-feature-media-map/renderer';
import { ModelHostProvider } from '@midnite/studio-feature-media-model/renderer';
import { SpriteHostProvider } from '@midnite/studio-feature-media-sprite/renderer';
import { SpriteRenderHost } from '@midnite/studio-feature-media-sprite/events';
import { TerrainHostProvider } from '@midnite/studio-feature-media-terrain/renderer';
import { ReportIssueHost } from '@midnite/studio-feature-report/renderer';
import { FrameChromeProvider } from '@midnite/studio-frame';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';

import { GAMEDEV_CHROME, GameDevDialogHost } from './compose/gamedev-chrome';
import {
  GAMEDEV_GAME_HOST,
  GAMEDEV_MAP_HOST,
  GAMEDEV_MEDIA_HOST,
  GAMEDEV_MODEL_HOST,
  GAMEDEV_SPRITE_HOST,
  GAMEDEV_TERRAIN_HOST,
  loadSpriteRenderJob,
} from './compose/gamedev-host';
import { GameDevHome } from './views/gamedev-home';

/**
 * Midnite GameDev — media-core's shell with the Games, Maps, Terrain, Models and Sprites tab features,
 * composed over the frame as its own app: the frame chrome, a query client for the media store's cache, and
 * the host ports GameDev implements (`compose/gamedev-host.tsx`), nested. Everything is mounted inside these
 * providers; the Games popout window is not offered, so nothing renders outside them. The one thing
 * mounted at the root, not under a tab, is the sprite render host: a "render from 3D" job is asked of the
 * window whichever tab is open, and it loads the three.js render job on the first request.
 */
export function GameDevApp() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return (
    <QueryClientProvider client={client}>
      <FrameChromeProvider chrome={GAMEDEV_CHROME}>
        <MediaHostProvider host={GAMEDEV_MEDIA_HOST}>
          <GameHostProvider host={GAMEDEV_GAME_HOST}>
            <MapHostProvider host={GAMEDEV_MAP_HOST}>
              <TerrainHostProvider host={GAMEDEV_TERRAIN_HOST}>
                <SpriteHostProvider host={GAMEDEV_SPRITE_HOST}>
                  <ModelHostProvider host={GAMEDEV_MODEL_HOST}>
                    <SpriteRenderHost loadRenderJob={loadSpriteRenderJob} />
                    <GameDevHome />
                  </ModelHostProvider>
                </SpriteHostProvider>
              </TerrainHostProvider>
            </MapHostProvider>
          </GameHostProvider>
        </MediaHostProvider>
        <GameDevDialogHost />
        <ReportIssueHost app="midnite-gamedev" />
      </FrameChromeProvider>
    </QueryClientProvider>
  );
}
