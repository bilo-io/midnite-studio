import { MediaShell } from '@midnite/studio-feature-media-core/renderer';

import { STUDIO_GAME_ENGINE_TABS } from '../../compose/media-tabs';
import { StudioMediaTabHosts } from './media-view';

/**
 * GameDev ▸ Game Engine: the games list and details with Levels, Editor and Preview over the selected game.
 * `bare`, because the game tab draws its own tab strip.
 */
export function GameEngineView() {
  return (
    <StudioMediaTabHosts>
      <MediaShell tabs={STUDIO_GAME_ENGINE_TABS} title="Game Engine" bare />
    </StudioMediaTabHosts>
  );
}
