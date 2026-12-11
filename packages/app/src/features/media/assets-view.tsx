import { LuBox, LuClapperboard, LuSparkles } from 'react-icons/lu';

import { mediaAnimationTab, mediaModelTab } from '@midnite/studio-feature-media-model/renderer';
import { mediaSpriteTab } from '@midnite/studio-feature-media-sprite/renderer';

import { useGameDevModeStore } from './gamedev-mode-store';
import { GameDevTabsShell } from './gamedev-tabs-shell';

/**
 * GameDev ▸ Assets: Subjects (2D Sprites / 3D Modeling) and Animations, with an Agents-style
 * tab strip and a 2D/3D toggle button in the top right.
 */
export function AssetsView() {
  const dimension = useGameDevModeStore((s) => s.dimension);
  const subjectsTab = dimension === '2d' ? mediaSpriteTab : mediaModelTab;

  return (
    <GameDevTabsShell
      ariaLabel="Assets"
      tabs={[
        {
          id: 'subjects',
          label: 'Subjects',
          Icon: dimension === '2d' ? LuSparkles : LuBox,
          descriptor: subjectsTab,
        },
        {
          id: 'animations',
          label: 'Animations',
          Icon: LuClapperboard,
          descriptor: mediaAnimationTab,
        },
      ]}
    />
  );
}
