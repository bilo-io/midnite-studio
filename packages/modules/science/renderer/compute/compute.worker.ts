import type { ScienceCell } from '@midnite/studio-shared';

import type { PlotSamples } from '../plot/sample';
import { runNotebook, type CellResult, type VariableEntry } from './evaluate';

export type ComputeRequest = { runId: number; cells: ScienceCell[] };
export type ComputeResponse = {
  runId: number;
  results: Record<string, CellResult>;
  samples: Record<string, PlotSamples>;
  variables: VariableEntry[];
};

/** The compute worker (Phase 126 Theme D.2, Phase 158 Theme B): answers each run with cell results, plot samples, and scope variables. */
self.onmessage = (event: MessageEvent<ComputeRequest>) => {
  const { runId, cells } = event.data;
  const response: ComputeResponse = { runId, ...runNotebook(cells) };
  (self as unknown as Worker).postMessage(response);
};
