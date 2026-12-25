import { LuPanelRightClose, LuVariable } from 'react-icons/lu';

import type { VariableEntry, VariableKind } from '../compute/evaluate';

const KIND_BADGE: Record<VariableKind, string> = {
  number: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
  unit: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  matrix: 'bg-purple-500/15 text-purple-400 border-purple-500/30',
  function: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  array: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
  other: 'bg-muted text-foreground/70 border-border',
};

type Props = {
  variables: readonly VariableEntry[];
  onInsert: (symbol: string) => void;
  onClose: () => void;
};

/**
 * Collapsible right-hand Variables & Units Inspector (Phase 158 Theme B).
 * Displays every user-defined symbol in the final notebook scope with its type badge,
 * formatted preview / dimensions, and click-to-insert into the active compute cell.
 */
export function VariablesInspector({ variables, onInsert, onClose }: Props) {
  return (
    <aside
      aria-label="Variables inspector"
      data-testid="variables-inspector"
      className="flex w-[260px] shrink-0 flex-col border-l border-border bg-background"
    >
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider opacity-80">
          <LuVariable className="h-3.5 w-3.5 text-[#06b6d4]" aria-hidden />
          <span>Variables</span>
          <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium opacity-80">{variables.length}</span>
        </div>
        <button
          type="button"
          aria-label="Close variables inspector"
          onClick={onClose}
          className="rounded p-1 opacity-60 transition-opacity hover:bg-muted hover:opacity-100"
        >
          <LuPanelRightClose className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-2">
        {variables.length === 0 ? (
          <p className="p-2 text-xs opacity-60">Define variables in a compute cell to inspect them here.</p>
        ) : (
          <ul className="space-y-1.5">
            {variables.map((entry) => (
              <li key={entry.name}>
                <button
                  type="button"
                  onClick={() => onInsert(entry.name)}
                  title={`Click to insert ${entry.name}${entry.definedInCellId ? ` (defined in ${entry.definedInCellId})` : ''}`}
                  className="flex w-full flex-col items-start gap-1 rounded-md border border-border/60 bg-muted/20 px-2.5 py-2 text-left transition-colors hover:border-[#06b6d4]/60 hover:bg-muted/50"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-semibold">{entry.name}</span>
                    <span className={`shrink-0 rounded border px-1.5 py-0 text-[10px] font-medium capitalize ${KIND_BADGE[entry.kind]}`}>
                      {entry.kind}
                    </span>
                  </div>
                  <div className="flex w-full items-baseline justify-between gap-2">
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] opacity-75">{entry.preview}</span>
                    {entry.unit ? <span className="shrink-0 font-mono text-[10px] text-emerald-400">{entry.unit}</span> : null}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
