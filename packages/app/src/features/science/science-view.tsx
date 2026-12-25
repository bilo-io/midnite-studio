import { useCallback } from 'react';

import { bridge } from '@midnite/studio-frame';
import {
  SCIENCE_NAV_GROUP,
  scienceManifest,
  SciencePane,
  type RenderSimulationCell,
} from '@midnite/studio-module-science/renderer';
import {
  EmbeddedSimCard,
  SIMULATOR_NAV_GROUP,
  simulatorManifest,
  SimulatorPane,
  type EmbedScenarioPayload,
  type ExportRunPayload,
} from '@midnite/studio-module-simulator/renderer';
import { simViewForKind, type ScienceCell, type ScienceSimulationCell } from '@midnite/studio-shared';

import {
  useScienceUi,
  type ScienceSection,
  type ScienceTab,
  type SimulatorTab,
} from './science-ui-store';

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

const SCIENCE_VIEW_IDS = new Set<string>(['notebooks', 'templates', 'reference']);
const SIM_VIEW_IDS = new Set<string>(['sim-automata', 'sim-worlds', 'sim-agents']);

const SECTIONS: { id: ScienceSection; label: string; accent: string; Icon: typeof SCIENCE_NAV_GROUP.icon }[] = [
  { id: 'science', label: scienceManifest.label, accent: scienceManifest.accent, Icon: SCIENCE_NAV_GROUP.icon },
  { id: 'simulator', label: simulatorManifest.label, accent: simulatorManifest.accent, Icon: SIMULATOR_NAV_GROUP.icon },
];

export function ScienceView() {
  const section = useScienceUi((s) => s.section);
  const scienceView = useScienceUi((s) => s.scienceView);
  const simView = useScienceUi((s) => s.simView);
  const setSection = useScienceUi((s) => s.setSection);
  const setScienceView = useScienceUi((s) => s.setScienceView);
  const setSimView = useScienceUi((s) => s.setSimView);

  const activeNavViews = section === 'science' ? SCIENCE_NAV_GROUP.views : SIMULATOR_NAV_GROUP.views;
  const activeViewId = section === 'science' ? scienceView : simView;
  const activeViewLabel = activeNavViews.find((v) => v.id === activeViewId)?.label ?? activeViewId;

  const openSimulation = useCallback(
    (cell: ScienceSimulationCell) => {
      setSection('simulator');
      setSimView(simViewForKind(cell.simKind));
    },
    [setSection, setSimView],
  );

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

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-background px-3 py-2">
        <div
          role="group"
          aria-label="Science section"
          className="inline-flex items-center gap-0.5 rounded-md border border-border bg-muted/40 p-0.5"
        >
          {SECTIONS.map(({ id, label, accent, Icon }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => setSection(id)}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5" style={active ? { color: accent } : undefined} aria-hidden />
                {label}
              </button>
            );
          })}
        </div>
        <div role="tablist" aria-label={section === 'science' ? 'Science views' : 'Simulator views'} className="flex items-center gap-1">
          {activeNavViews.map((v) => {
            const selected = v.id === activeViewId;
            const Icon = v.icon;
            return (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  if (section === 'science' && SCIENCE_VIEW_IDS.has(v.id)) {
                    setScienceView(v.id as ScienceTab);
                  } else if (section === 'simulator' && SIM_VIEW_IDS.has(v.id)) {
                    setSimView(v.id as SimulatorTab);
                  }
                }}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors ${
                  selected
                    ? 'border-border bg-muted font-medium text-foreground'
                    : 'border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden />
                {v.label}
              </button>
            );
          })}
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div
          role="tabpanel"
          aria-label={section === 'science' ? activeViewLabel : 'Science'}
          hidden={section !== 'science'}
          className={section === 'science' ? 'h-full min-h-0' : 'hidden'}
        >
          <SciencePane
            view={scienceView}
            onView={(next) => {
              if (SCIENCE_VIEW_IDS.has(next)) {
                setSection('science');
                setScienceView(next as ScienceTab);
              }
            }}
            renderSimulationCell={renderSimulationCell}
            onOpenSimulation={openSimulation}
          />
        </div>
        <div
          role="tabpanel"
          aria-label={section === 'simulator' ? activeViewLabel : 'Simulator'}
          hidden={section !== 'simulator'}
          className={section === 'simulator' ? 'h-full min-h-0' : 'hidden'}
        >
          <SimulatorPane
            view={simView}
            onView={(next) => {
              if (SIM_VIEW_IDS.has(next)) {
                setSection('simulator');
                setSimView(next as SimulatorTab);
              }
            }}
            onEmbedInNotebook={handleEmbedInNotebook}
            onExportRunToTable={handleExportRunToTable}
          />
        </div>
      </div>
    </div>
  );
}

export default ScienceView;
