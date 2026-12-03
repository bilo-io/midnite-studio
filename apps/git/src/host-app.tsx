import { useState } from 'react';

import { ForgeHostPane } from '@midnite/studio-feature-forge-host/renderer';
import { createSuiteMonitorSegment } from '@midnite/studio-feature-monitor/renderer';
import { ReportIssueHost } from '@midnite/studio-feature-report/renderer';
import { createFrameChrome, FrameChromeProvider, ModuleViewRouter, SuiteAppShell, type ModulePane } from '@midnite/studio-frame';

import { GitForgePane } from './git-forge';
import { GIT_APP } from './git-manifest';
import { GIT_HOST_NAV } from './host-nav';

const kit = createFrameChrome();

/** The status bar's monitor segment: "Open Monitor" leaves for the launcher, which routes it to the host that carries Monitor (Midnite Git hosts none). */
const MONITOR_SEGMENT = createSuiteMonitorSegment({ hosted: new Set() });

/** Each nav group's pane, by group id — the view router's table. */
export const GIT_PANES: Readonly<Record<string, ModulePane>> = {
  git: ForgeHostPane,
  forge: GitForgePane,
};

/**
 * Midnite Git (Phase 119 Theme C): the suite shell over forge-host's rail, the view router handing the active
 * view to its pane, and the frame chrome (with its dialog host) every view draws with.
 */
export function GitHostApp() {
  const [view, setView] = useState<string>(GIT_APP.home);
  return (
    <FrameChromeProvider chrome={kit.chrome}>
      <SuiteAppShell
        app="git"
        name={GIT_APP.name}
        accent={GIT_APP.accent}
        nav={GIT_HOST_NAV}
        home={GIT_APP.home}
        view={view}
        onViewChange={setView}
        statusPanels={{ monitor: MONITOR_SEGMENT }}
      >
        {(active) => <ModuleViewRouter nav={GIT_HOST_NAV} view={active} onView={setView} panes={GIT_PANES} />}
      </SuiteAppShell>
      <kit.DialogHost />
      <ReportIssueHost app="midnite-git" />
    </FrameChromeProvider>
  );
}
