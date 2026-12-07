import { MediaShell } from '@midnite/studio-feature-media-core/renderer';
import { SuiteAppShell } from '@midnite/studio-frame';
import { useState } from 'react';

import { GAMEDEV_APP, GAMEDEV_ASSET_TABS, GAMEDEV_ENGINE_TABS, gamedevViewFor, type GameDevViewId } from '../gamedev-manifest';

/** The body of one rail row: Assets (its own tab strip) or the Game Engine (the game tab, bare). */
export function GameDevBody({ view }: { view: GameDevViewId }) {
  return view === 'assets' ? (
    <main className="h-full min-h-0" aria-label="Assets">
      <MediaShell tabs={GAMEDEV_ASSET_TABS} title="Assets" detachable={false} />
    </main>
  ) : (
    <main className="h-full min-h-0" aria-label="Game Engine">
      <MediaShell tabs={GAMEDEV_ENGINE_TABS} title="Game Engine" bare />
    </main>
  );
}

/**
 * GameDev inside the suite shell (Phase 123 Theme H): two rail rows, Assets and Game Engine, the same two items
 * as Studio's GameDev group.
 */
export function GameDevHome() {
  const [view, setView] = useState<GameDevViewId>(gamedevViewFor(GAMEDEV_APP.home));
  return (
    <SuiteAppShell
      app="gamedev"
      name={GAMEDEV_APP.name}
      accent={GAMEDEV_APP.accent}
      nav={GAMEDEV_APP.nav}
      home={GAMEDEV_APP.home}
      view={view}
      onViewChange={(next) => setView(gamedevViewFor(next))}
    >
      {() => <GameDevBody view={view} />}
    </SuiteAppShell>
  );
}
