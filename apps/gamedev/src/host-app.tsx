import { useState } from 'react';

import { createSuiteMonitorSegment } from '@midnite/studio-feature-monitor/renderer';
import { ReportIssueHost } from '@midnite/studio-feature-report/renderer';
import { FrameChromeProvider, ModuleViewRouter, SuiteAppShell, type ModulePane } from '@midnite/studio-frame';
import { CreatorPane } from '@midnite/studio-module-creator/renderer';
import { GAMEDEV_APP, GAMEDEV_CHROME, GameDevPane } from '@midnite/studio-module-gamedev/renderer';

import { GAMEDEV_HOST_NAV } from './host-nav';

/** The status bar's monitor segment: "Open Monitor" leaves for the launcher, which routes it to the host that carries Monitor. */
const MONITOR_SEGMENT = createSuiteMonitorSegment({ hosted: new Set(['gamedev']) });

/** Each mounted module's pane, by module id — the view router's table. */
export const GAMEDEV_PANES: Readonly<Record<string, ModulePane>> = {
  gamedev: GameDevPane,
  creator: CreatorPane,
};

/**
 * Midnite GameDev as a host (Phase 124 Theme E.3): the suite shell over a rail of two module groups, and the
 * view router handing the active view to its module's pane. GameDev's chrome wears the shell and the report
 * entry; each pane brings its own chrome, query client and host ports.
 */
export function GameDevHostApp() {
  const [view, setView] = useState<string>(GAMEDEV_HOST_NAV.views[0]?.id ?? 'game');
  return (
    <FrameChromeProvider chrome={GAMEDEV_CHROME}>
      <SuiteAppShell
        app="gamedev"
        name={GAMEDEV_APP.name}
        accent={GAMEDEV_APP.accent}
        nav={GAMEDEV_HOST_NAV}
        home={view}
        view={view}
        onViewChange={setView}
        statusPanels={{ monitor: MONITOR_SEGMENT }}
      >
        {(active) => <ModuleViewRouter nav={GAMEDEV_HOST_NAV} view={active} onView={setView} panes={GAMEDEV_PANES} />}
      </SuiteAppShell>
      <ReportIssueHost app="midnite-gamedev" />
    </FrameChromeProvider>
  );
}
