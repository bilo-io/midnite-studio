import { MediaHostProvider, MediaShell, useMediaHost } from '@midnite/studio-feature-media-core/renderer';
import { GameHostProvider } from '@midnite/studio-feature-media-game/renderer';
import { MapHostProvider } from '@midnite/studio-feature-media-map/renderer';
import { ModelHostProvider } from '@midnite/studio-feature-media-model/renderer';
import { SpriteHostProvider } from '@midnite/studio-feature-media-sprite/renderer';
import { SpriteRenderHost } from '@midnite/studio-feature-media-sprite/events';
import { TerrainHostProvider } from '@midnite/studio-feature-media-terrain/renderer';
import { FrameChromeProvider, useSyncedView } from '@midnite/studio-frame';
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
import { GAMEDEV_TABS } from './gamedev-manifest';

/** The rail's row is the media tab, which lives in the media host's store — the two stay one value. */
function GameDevTabSync({ view, onView }: { view: string; onView: (view: string) => void }) {
  const [tab, setTab] = useMediaHost().useActiveTab();
  useSyncedView(view, onView, tab, (next) => setTab(next as typeof tab));
  return null;
}

/**
 * GameDev as a pane inside a host's shell (Phase 124 Theme E.3): the same host ports as `GameDevApp`, the media
 * shell bare, and no `ReportIssueHost` — the host owns the one menu entry.
 */
export function GameDevPane({ view, onView }: { view: string; onView: (view: string) => void }) {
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
                    <GameDevTabSync view={view} onView={onView} />
                    <main className="h-full min-h-0" aria-label="Media">
                      <MediaShell tabs={GAMEDEV_TABS} bare />
                    </main>
                  </ModelHostProvider>
                </SpriteHostProvider>
              </TerrainHostProvider>
            </MapHostProvider>
          </GameHostProvider>
        </MediaHostProvider>
        <GameDevDialogHost />
      </FrameChromeProvider>
    </QueryClientProvider>
  );
}
