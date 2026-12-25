import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';

import { FrameChromeProvider } from '@midnite/studio-frame';
import type { ScienceSimulationCell } from '@midnite/studio-shared';

import { SCIENCE_CHROME, ScienceDialogHost } from './compose/science-chrome';
import { NotebooksView } from './views/notebooks-view';
import { ReferenceView } from './views/reference-view';
import type { RenderSimulationCell } from './views/simulation-cell';
import { TemplatesView } from './views/templates-view';

export type SciencePaneProps = {
  view: string;
  onView: (view: string) => void;
  renderSimulationCell?: RenderSimulationCell;
  onOpenSimulation?: (cell: ScienceSimulationCell) => void;
};

/**
 * Science as a pane inside a host's shell (Phase 126 Theme A.2): its own chrome and query client, no
 * `ReportIssueHost` — the host owns the one entry.
 */
export function SciencePane({ view, onView, renderSimulationCell, onOpenSimulation }: SciencePaneProps) {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <FrameChromeProvider chrome={SCIENCE_CHROME}>
        {view === 'templates' ? (
          <TemplatesView onView={onView} />
        ) : view === 'reference' ? (
          <ReferenceView onView={onView} />
        ) : (
          <NotebooksView
            onView={onView}
            renderSimulationCell={renderSimulationCell}
            onOpenSimulation={onOpenSimulation}
          />
        )}
        <ScienceDialogHost />
      </FrameChromeProvider>
    </QueryClientProvider>
  );
}
