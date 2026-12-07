import { MediaShell, useActiveMediaTab } from '@midnite/studio-feature-media-core/renderer';
import { SuiteAppShell } from '@midnite/studio-frame';

import { GAMEDEV_APP, GAMEDEV_TABS } from '../gamedev-manifest';

/**
 * GameDev inside the suite shell (Phase 123 Theme H): the rail's rows are the media tabs, selected through
 * the same host value the shell's own strip used, which `bare` drops.
 */
export function GameDevHome() {
  const [tab, setTab] = useActiveMediaTab(GAMEDEV_TABS);
  return (
    <SuiteAppShell
      app="gamedev"
      name={GAMEDEV_APP.name}
      accent={GAMEDEV_APP.accent}
      nav={GAMEDEV_APP.nav}
      home={GAMEDEV_APP.home}
      view={tab}
      onViewChange={setTab}
    >
      {() => (
        <main className="h-full min-h-0" aria-label="Media">
          <MediaShell tabs={GAMEDEV_TABS} bare />
        </main>
      )}
    </SuiteAppShell>
  );
}
