import { FrameChromeProvider } from '@midnite/studio-frame';

import type { EmbedScenarioPayload, ExportRunPayload, NotebookActionResult } from './components/scenario-panel';
import { SIMULATOR_CHROME, SimulatorDialogHost } from './compose/simulator-chrome';
import { AgentsView } from './views/agents-view';
import { AutomataView } from './views/automata-view';
import { WorldsView } from './views/worlds-view';

export type SimulatorPaneProps = {
  view: string;
  onView: (view: string) => void;
  onEmbedInNotebook?: (payload: EmbedScenarioPayload) => Promise<NotebookActionResult>;
  onExportRunToTable?: (payload: ExportRunPayload) => Promise<NotebookActionResult>;
};

/**
 * Simulator as a pane inside a host's shell (Phase 127 Theme A.2): its own chrome, no `ReportIssueHost` —
 * the host owns the one entry. `onView` is part of the pane contract; the sandboxes do not navigate yet.
 */
export function SimulatorPane({ view, onEmbedInNotebook, onExportRunToTable }: SimulatorPaneProps) {
  return (
    <FrameChromeProvider chrome={SIMULATOR_CHROME}>
      {view === 'sim-worlds' ? (
        <WorldsView onEmbedInNotebook={onEmbedInNotebook} onExportRunToTable={onExportRunToTable} />
      ) : view === 'sim-agents' ? (
        <AgentsView onEmbedInNotebook={onEmbedInNotebook} onExportRunToTable={onExportRunToTable} />
      ) : (
        <AutomataView onEmbedInNotebook={onEmbedInNotebook} onExportRunToTable={onExportRunToTable} />
      )}
      <SimulatorDialogHost />
    </FrameChromeProvider>
  );
}
