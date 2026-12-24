import { useState } from 'react';

import { LuSearch, LuX } from 'react-icons/lu';

import type { BoardWidgetSpec } from './board-layout';

export type WidgetPickerGroup<Id extends string> = { key: string; label: string; specs: readonly BoardWidgetSpec<Id>[] };

/** The add-widget drawer above a board: every widget it could hold, filterable, with those on it marked. */
export function WidgetPicker<Id extends string>({
  groups,
  onBoard,
  onAdd,
  onClose,
  placeholder = 'Filter widgets…',
}: {
  groups: readonly WidgetPickerGroup<Id>[];
  onBoard: ReadonlySet<Id>;
  onAdd: (id: Id) => void;
  onClose: () => void;
  placeholder?: string;
}) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const shown = groups
    .map((group) => ({
      ...group,
      specs: group.specs.filter((spec) => needle === '' || spec.title.toLowerCase().includes(needle) || spec.description.toLowerCase().includes(needle)),
    }))
    .filter((group) => group.specs.length > 0);
  return (
    <div className="shrink-0 border-b border-border bg-muted/30 px-4 py-3" data-testid="suite-widget-picker" role="group" aria-label="Add widget">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="relative max-w-xs flex-1">
          <LuSearch aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            aria-label="Filter widgets"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholder}
            className="w-full rounded-md border border-border bg-background py-1 pl-8 pr-2.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
        <button
          type="button"
          aria-label="Close widget picker"
          onClick={onClose}
          className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <LuX aria-hidden className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="flex max-h-64 flex-col gap-3 overflow-y-auto">
        {shown.length === 0 ? <p className="text-xs text-muted-foreground">No widget matches.</p> : null}
        {shown.map((group) => (
          <div key={group.key}>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{group.label}</div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {group.specs.map((spec) => {
                const added = onBoard.has(spec.id);
                return (
                  <button
                    key={spec.id}
                    type="button"
                    disabled={added}
                    onClick={() => onAdd(spec.id)}
                    className="flex flex-col gap-0.5 rounded-md border border-border/70 bg-background p-2 text-left transition-colors hover:bg-accent disabled:opacity-50"
                  >
                    <span className="flex items-center justify-between gap-2 text-xs font-medium">
                      <span>{spec.title}</span>
                      <span className="text-[11px] text-muted-foreground">{added ? 'Added' : '+ Add'}</span>
                    </span>
                    <span className="line-clamp-2 text-[11px] text-muted-foreground">{spec.description}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
