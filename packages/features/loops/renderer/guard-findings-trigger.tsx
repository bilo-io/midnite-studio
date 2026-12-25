import { ControlTooltip, SEVERITY_ORDER, SEVERITY_STYLE } from '@midnite/studio-frame';
import { useMemo, type RefObject } from 'react';
import { LuShieldAlert } from 'react-icons/lu';

import { DEFAULT_GUARD_FILTER, filterGuardFindings } from './guard-findings-model';
import { useLoopsHost } from './host';
import { countBySeverity, useGuardFindings, worstSeverity } from './use-guard-findings';

export type GuardFindingsTriggerProps = {
  open: boolean;
  onToggle: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
};

/**
 * Top-right Findings pill inside the Guard tab's Loop row.
 *
 * Resting (and while Flyout is open): sleek 24px single-line capsule with shield-alert
 * icon + total open count on the active theme's background canvas, anchored cleanly inside
 * `fab-panel-loop-row` (`top-[5px] right-2`). On hover/focus-visible (when closed), expands
 * smoothly leftward across both grid axes (`0fr -> 1fr`) to show "Findings" next to the
 * shield icon plus all 5 severity chips (colored dot, normal-text count, severity-colored
 * label) without shifting the Loop switch or clipping on narrow panes.
 */
export function GuardFindingsTrigger({ open, onToggle, triggerRef }: GuardFindingsTriggerProps) {
  const { findings } = useGuardFindings();
  const Tooltip = useLoopsHost().Tooltip;
  const openFindings = useMemo(() => filterGuardFindings(findings, DEFAULT_GUARD_FILTER), [findings]);
  const counts = useMemo(() => countBySeverity(openFindings), [openFindings]);
  const worst = worstSeverity(counts);
  const total = openFindings.length;

  return (
    <ControlTooltip TooltipComponent={Tooltip} label={open ? 'Close Guard findings (Esc)' : ''} side="top">
      <button
        ref={triggerRef}
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={open ? 'Close Guard findings' : `Open Guard findings (${total} open)`}
        data-testid="guard-findings-trigger"
        className={`group/findings absolute top-[5px] right-2 z-30 inline-flex min-h-6 max-w-[calc(100%-1rem)] items-center border bg-background px-2.5 py-0.5 text-foreground shadow-sm transition-shadow duration-150 ease-out motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          open
            ? 'h-6 rounded-full border-primary/60 ring-1 ring-primary/40'
            : 'rounded-full border-border/80 hover:rounded-xl hover:border-border hover:shadow-md focus-within:rounded-xl focus-visible:rounded-xl'
        }`}
      >
        <LuShieldAlert
          aria-hidden
          className={`h-3.5 w-3.5 shrink-0 ${worst ? SEVERITY_STYLE[worst].text : 'text-muted-foreground'}`}
        />
        <span
          data-testid="guard-findings-breakdown"
          className={`grid min-w-0 transition-[grid-template-columns,grid-template-rows,opacity] duration-150 ease-out motion-reduce:transition-none ${
            open
              ? 'grid-cols-[0fr] grid-rows-[0fr] opacity-0'
              : 'grid-cols-[0fr] grid-rows-[0fr] opacity-0 group-hover/findings:grid-cols-[1fr] group-hover/findings:grid-rows-[1fr] group-hover/findings:opacity-100 group-focus-visible/findings:grid-cols-[1fr] group-focus-visible/findings:grid-rows-[1fr] group-focus-visible/findings:opacity-100'
          }`}
        >
          <span className="min-h-0 min-w-0 overflow-hidden">
            <span className="flex w-max max-w-full flex-wrap items-center justify-start gap-x-2 gap-y-1 pl-1.5 pr-1 text-[10px]">
              <span className="text-[11px] font-medium text-foreground">Findings</span>
              <span aria-hidden className="h-3 w-px shrink-0 bg-border/80" />
              {SEVERITY_ORDER.map((severity) => {
                const style = SEVERITY_STYLE[severity];
                const count = counts[severity];
                return (
                  <span
                    key={severity}
                    data-severity-chip={severity}
                    className={`inline-flex items-center gap-1 whitespace-nowrap ${count === 0 ? 'opacity-55' : ''}`}
                  >
                    <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${style.fill}`} />
                    <span className="font-semibold tabular-nums text-foreground">{count}</span>
                    <span className={`font-medium ${style.text}`}>{style.label}</span>
                  </span>
                );
              })}
            </span>
          </span>
        </span>
        <span
          data-testid="guard-findings-total"
          className="ml-1 shrink-0 text-[11px] font-semibold tabular-nums text-foreground"
        >
          {total}
        </span>
      </button>
    </ControlTooltip>
  );
}
