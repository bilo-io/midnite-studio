import { MediaShell } from '@midnite/studio-feature-media-core/renderer';

import { STUDIO_ASSET_TABS } from '../../compose/media-tabs';
import { StudioMediaTabHosts } from './media-view';

/**
 * GameDev ▸ Assets: Sprites, Modeling, Animation, Terrain and Maps — the tabs that used to sit in Media's strip,
 * the same tab components over the same hosts. Not detachable: the `media` window role opens the Media page.
 */
export function AssetsView() {
  return (
    <StudioMediaTabHosts>
      <MediaShell tabs={STUDIO_ASSET_TABS} title="Assets" detachable={false} />
    </StudioMediaTabHosts>
  );
}
