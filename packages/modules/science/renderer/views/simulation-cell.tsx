import type { ReactNode } from 'react';
import { LuExternalLink, LuPlay } from 'react-icons/lu';

import type { ScienceSimulationCell } from '@midnite/studio-shared';

/** Props passed to a host-injected simulation cell renderer (cross-module slot). */
export type SimulationCellSlotProps = {
  cell: ScienceSimulationCell;
  active: boolean;
  onActivate: () => void;
  onDeactivate: () => void;
  onOpenInSimulator: () => void;
  onSyncParams: (next: Partial<ScienceSimulationCell>) => void;
};

export type RenderSimulationCell = (props: SimulationCellSlotProps) => ReactNode;

const KIND_LABELS: Record<ScienceSimulationCell['simKind'], string> = {
  life: 'Game of Life',
  elementary: 'Elementary CA',
  nbody: 'N-body Gravity',
  boids: 'Boids Flocking',
  predprey: 'Predator–Prey',
};

function formatParamValue(value: unknown): string {
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toPrecision(3);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return value.length > 24 ? `${value.slice(0, 21)}…` : value;
  if (Array.isArray(value)) return `[${value.length}]`;
  return '…';
}

type Props = {
  cell: ScienceSimulationCell;
  active: boolean;
  onActivate: () => void;
  onDeactivate: () => void;
  onOpenInSimulator: () => void;
  onChange: (next: ScienceSimulationCell) => void;
  renderSimulationCell?: RenderSimulationCell;
};

/**
 * A notebook cell referencing a Simulator scenario. Delegates rendering to the host-injected
 * `renderSimulationCell` slot when present (keeping `modules/science` decoupled from `modules/simulator`),
 * and otherwise renders a graceful static summary card.
 */
export function SimulationCellView({
  cell,
  active,
  onActivate,
  onDeactivate,
  onOpenInSimulator,
  onChange,
  renderSimulationCell,
}: Props) {
  if (renderSimulationCell) {
    return (
      <div data-testid="simulation-cell" data-active={active ? 'true' : 'false'}>
        {renderSimulationCell({
          cell,
          active,
          onActivate,
          onDeactivate,
          onOpenInSimulator,
          onSyncParams: (patch) => onChange({ ...cell, ...patch, id: cell.id, kind: 'simulation' }),
        })}
      </div>
    );
  }

  const paramEntries = cell.paramsSnapshot
    ? Object.entries(cell.paramsSnapshot)
        .filter(([, v]) => v !== undefined && v !== null && typeof v !== 'object')
        .slice(0, 6)
    : [];

  return (
    <div
      data-testid="simulation-cell-fallback"
      className="flex flex-col gap-2 rounded-md border border-border bg-muted/20 p-3 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium">
            <LuPlay className="h-3 w-3 opacity-70" aria-hidden />
            {KIND_LABELS[cell.simKind]}
          </span>
          <h3 className="truncate font-medium">{cell.title}</h3>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded bg-background px-1.5 py-0.5 font-mono text-[11px] opacity-80">
            seed {cell.seed}
          </span>
          <button
            type="button"
            onClick={onOpenInSimulator}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs hover:bg-muted"
          >
            <LuExternalLink className="h-3 w-3" aria-hidden />
            Open in Simulator
          </button>
        </div>
      </div>
      {paramEntries.length > 0 ? (
        <div className="flex flex-wrap gap-1.5" aria-label="Parameter summary">
          {paramEntries.map(([key, value]) => (
            <span
              key={key}
              className="rounded border border-border/70 bg-background/70 px-1.5 py-0.5 font-mono text-[11px] opacity-80"
            >
              {key}: {formatParamValue(value)}
            </span>
          ))}
        </div>
      ) : null}
      {cell.notes ? <p className="text-xs opacity-75">{cell.notes}</p> : null}
      <p className="text-[11px] opacity-55">
        Scenario <span className="font-mono">{cell.scenarioId}</span> · Simulator preview unavailable in this host.
      </p>
    </div>
  );
}
