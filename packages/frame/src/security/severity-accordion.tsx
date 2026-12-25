import { Collapse } from '@bilo-io/ui';
import type { SecurityFindingSeverity } from '@midnite/studio-shared';
import { useId, type ComponentType, type ReactNode } from 'react';
import { LuChevronRight } from 'react-icons/lu';

import { ControlTooltip, type SecurityTooltipProps } from './control-tooltip';
import { SEVERITY_STYLE } from './severity-style';

/**
 * Color-coded collapsible severity group shared by Guardian Findings and the Guard Loop Flyout.
 * Preserves `<section aria-label="${severity} findings">` so existing accessibility and region
 * queries continue to locate each severity group.
 */
export function SeverityAccordion({
  severity,
  count,
  newCount = 0,
  open,
  onToggle,
  tooltipLabel,
  TooltipComponent,
  children,
}: {
  severity: SecurityFindingSeverity;
  count: number;
  newCount?: number;
  open: boolean;
  onToggle: () => void;
  tooltipLabel?: string;
  TooltipComponent?: ComponentType<SecurityTooltipProps>;
  children: ReactNode;
}) {
  const bodyId = useId();
  const style = SEVERITY_STYLE[severity];
  const Icon = style.icon;
  const resolvedTooltip = tooltipLabel ?? `${open ? 'Collapse' : 'Expand'} ${style.label} findings (${count})`;

  return (
    <section
      aria-label={`${severity} findings`}
      data-severity={severity}
      className={`min-w-0 rounded-lg border ${style.border} bg-card/40`}
    >
      <ControlTooltip TooltipComponent={TooltipComponent} label={resolvedTooltip} side="top">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={bodyId}
          className={`flex w-full min-w-0 items-center gap-2 px-2.5 py-1.5 text-left transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${open ? 'rounded-t-lg' : 'rounded-lg'} ${style.headerBg}`}
        >
          <LuChevronRight
            aria-hidden
            className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-150 ease-in-out motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
          />
          <Icon aria-hidden className={`h-3.5 w-3.5 shrink-0 ${style.text}`} />
          <span className={`text-[11px] font-semibold uppercase tracking-wider ${style.text}`}>{style.label}</span>
          {newCount > 0 ? (
            <span className="shrink-0 rounded-full border border-primary/30 bg-primary/15 px-1.5 py-0.5 text-[9px] font-semibold text-primary">
              {newCount} new
            </span>
          ) : null}
          <span className="flex-1" />
          <span
            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${style.badge}`}
          >
            {count}
          </span>
        </button>
      </ControlTooltip>
      <Collapse open={open} id={bodyId} bleed className="grid-cols-1 [&>*]:min-w-0">
        <div className="min-w-0 border-t border-border/50 p-1.5">{children}</div>
      </Collapse>
    </section>
  );
}
