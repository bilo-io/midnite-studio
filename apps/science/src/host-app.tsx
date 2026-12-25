import { useCallback, useMemo, useState } from 'react';

import { createSuiteMonitorSegment } from '@midnite/studio-feature-monitor/renderer';
import { ReportIssueHost } from '@midnite/studio-feature-report/renderer';
import { FrameChromeProvider, ModuleViewRouter, SuiteAppShell, type ModulePane } from '@midnite/studio-frame';
import {
  appendToNotebook,
  SCIENCE_APP,
  SCIENCE_CHROME,
  SciencePane,
  type RenderSimulationCell,
} from '@midnite/studio-module-science/renderer';
import {
  EmbeddedSimCard,
  requestScenario,
  SimulatorPane,
  type EmbedScenarioPayload,
  type ExportRunPayload,
} from '@midnite/studio-module-simulator/renderer';
import { simViewForKind, type ScienceSimulationCell } from '@midnite/studio-shared';

import { SCIENCE_HOST_NAV } from './host-nav';

/** The status bar's monitor segment: "Open Monitor" leaves for the launcher, which routes it to the host that carries Monitor. */
const MONITOR_SEGMENT = createSuiteMonitorSegment({ hosted: new Set(['science']) });

/** Each mounted module's pane, by module id — the view router's table. */
export const SCIENCE_PANES: Readonly<Record<string, ModulePane>> = {
  science: SciencePane,
  simulator: SimulatorPane,
};

// The scenario panel shows each outcome beside its button; the suite shell has no toasts to add to it.
const embedInNotebook = (payload: EmbedScenarioPayload) => appendToNotebook({ kind: 'simulation', ...payload });

const exportRunToTable = ({ title, columns, rows }: ExportRunPayload) =>
  appendToNotebook({ kind: 'table', name: title, columns, rows });

/**
 * Midnite Science as a host (Phase 126 Theme A.4): the suite shell over a rail of module groups and the view
 * router handing the active view to its module's pane. The shell wears the report entry; each pane brings its
 * own chrome.
 */
export function ScienceHostApp() {
  const [view, setView] = useState<string>(SCIENCE_APP.home);

  const openSimulation = useCallback((cell: ScienceSimulationCell) => {
    requestScenario({ id: cell.scenarioId, kind: cell.simKind });
    setView(simViewForKind(cell.simKind));
  }, []);

  const renderSimulationCell = useCallback<RenderSimulationCell>(
    ({ cell, active, onActivate, onDeactivate, onOpenInSimulator, onSyncParams }) => (
      <EmbeddedSimCard
        scenarioId={cell.scenarioId}
        simKind={cell.simKind}
        title={cell.title}
        seed={cell.seed}
        paramsSnapshot={cell.paramsSnapshot}
        notes={cell.notes}
        active={active}
        onActivate={onActivate}
        onDeactivate={onDeactivate}
        onOpenInSimulator={onOpenInSimulator}
        onSyncParams={onSyncParams}
      />
    ),
    [],
  );

  const panes = useMemo<Readonly<Record<string, ModulePane>>>(
    () => ({
      science: (props) => (
        <SciencePane
          {...props}
          renderSimulationCell={renderSimulationCell}
          onOpenSimulation={openSimulation}
        />
      ),
      simulator: (props) => (
        <SimulatorPane
          {...props}
          onEmbedInNotebook={embedInNotebook}
          onExportRunToTable={exportRunToTable}
        />
      ),
    }),
    [renderSimulationCell, openSimulation],
  );

  return (
    <FrameChromeProvider chrome={SCIENCE_CHROME}>
      <SuiteAppShell
        app="science"
        name={SCIENCE_APP.name}
        accent={SCIENCE_APP.accent}
        nav={SCIENCE_HOST_NAV}
        home={SCIENCE_APP.home}
        view={view}
        onViewChange={setView}
        statusPanels={{ monitor: MONITOR_SEGMENT }}
      >
        {(active) => <ModuleViewRouter nav={SCIENCE_HOST_NAV} view={active} onView={setView} panes={panes} />}
      </SuiteAppShell>
      <ReportIssueHost app="midnite-science" />
    </FrameChromeProvider>
  );
}
