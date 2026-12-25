import { useCallback, useMemo, useState } from 'react';

import { createSuiteMonitorSegment } from '@midnite/studio-feature-monitor/renderer';
import { ReportIssueHost } from '@midnite/studio-feature-report/renderer';
import { bridge, FrameChromeProvider, ModuleViewRouter, SuiteAppShell, type ModulePane } from '@midnite/studio-frame';
import {
  SCIENCE_APP,
  SCIENCE_CHROME,
  SciencePane,
  type RenderSimulationCell,
} from '@midnite/studio-module-science/renderer';
import {
  EmbeddedSimCard,
  SimulatorPane,
  type EmbedScenarioPayload,
  type ExportRunPayload,
} from '@midnite/studio-module-simulator/renderer';
import { simViewForKind, type ScienceCell, type ScienceSimulationCell } from '@midnite/studio-shared';

import { SCIENCE_HOST_NAV } from './host-nav';

/** The status bar's monitor segment: "Open Monitor" leaves for the launcher, which routes it to the host that carries Monitor. */
const MONITOR_SEGMENT = createSuiteMonitorSegment({ hosted: new Set(['science']) });

/** Each mounted module's pane, by module id — the view router's table. */
export const SCIENCE_PANES: Readonly<Record<string, ModulePane>> = {
  science: SciencePane,
  simulator: SimulatorPane,
};

function makeCellId(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = 'c-';
  for (let i = 0; i < 8; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

async function appendCellToActiveNotebook(cell: ScienceCell): Promise<void> {
  const api = bridge()?.science;
  if (!api) return;
  const listRes = await api.list();
  if (!listRes.ok) return;
  const first = listRes.value.notebooks[0];
  if (!first) {
    await api.create({ title: 'Simulator notes', discipline: 'physics', cells: [cell] });
    return;
  }
  const readRes = await api.read({ id: first.id });
  if (!readRes.ok) return;
  const nb = readRes.value.notebook;
  await api.write({ notebook: { ...nb, cells: [...nb.cells, cell] } });
}

/**
 * Midnite Science as a host (Phase 126 Theme A.4): the suite shell over a rail of module groups and the view
 * router handing the active view to its module's pane. The shell wears the report entry; each pane brings its
 * own chrome.
 */
export function ScienceHostApp() {
  const [view, setView] = useState<string>(SCIENCE_APP.home);

  const openSimulation = useCallback((cell: ScienceSimulationCell) => {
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

  const handleEmbedInNotebook = useCallback(async (payload: EmbedScenarioPayload) => {
    await appendCellToActiveNotebook({
      kind: 'simulation',
      id: makeCellId(),
      scenarioId: payload.scenarioId,
      simKind: payload.simKind,
      title: payload.title,
      seed: payload.seed,
      paramsSnapshot: payload.paramsSnapshot,
    });
  }, []);

  const handleExportRunToTable = useCallback(async (payload: ExportRunPayload) => {
    if (payload.columns.length === 0) return;
    await appendCellToActiveNotebook({
      kind: 'table',
      id: makeCellId(),
      name: payload.title,
      columns: payload.columns,
      rows: payload.rows,
    });
  }, []);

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
          onEmbedInNotebook={handleEmbedInNotebook}
          onExportRunToTable={handleExportRunToTable}
        />
      ),
    }),
    [renderSimulationCell, openSimulation, handleEmbedInNotebook, handleExportRunToTable],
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
