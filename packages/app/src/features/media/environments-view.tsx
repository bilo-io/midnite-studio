import { LuMap, LuMountain } from 'react-icons/lu';

import { mediaMapTab } from '@midnite/studio-feature-media-map/renderer';
import { mediaTerrainTab } from '@midnite/studio-feature-media-terrain/renderer';

import { GameDevTabsShell } from './gamedev-tabs-shell';

/**
 * GameDev ▸ Environments: Terrains and Maps, with an Agents-style tab strip and a
 * 2D/3D toggle button in the top right.
 */
export function EnvironmentsView() {
  return (
    <GameDevTabsShell
      ariaLabel="Environments"
      tabs={[
        {
          id: 'terrains',
          label: 'Terrains',
          Icon: LuMountain,
          descriptor: mediaTerrainTab,
        },
        {
          id: 'maps',
          label: 'Maps',
          Icon: LuMap,
          descriptor: mediaMapTab,
        },
      ]}
    />
  );
}
