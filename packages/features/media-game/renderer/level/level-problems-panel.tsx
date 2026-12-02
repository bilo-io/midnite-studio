import type { LevelIssue, LevelIssueSeverity } from '@midnite/studio-shared';
import { useMemo, useState, type ReactNode } from 'react';
import { LuCircleAlert, LuInfo, LuTriangleAlert } from 'react-icons/lu';

import { BottomPanel, EmptyState } from '@midnite/studio-frame';

import type { EditLevel, ObjectRef } from './level-edit-model';
import { countBySeverity, filterIssues, issueRef, PROBLEM_SEVERITIES } from './level-problems-model';

export const PROBLEMS_PANEL_ID = 'level.problems';
export const PROBLEMS_PANEL_SIZE = { initial: 160, min: 100, max: 360, defaultCollapsed: true } as const;

const ICON = { error: LuCircleAlert, warning: LuTriangleAlert, info: LuInfo } as const;
const TONE = { error: 'text-red-500', warning: 'text-amber-500', info: 'text-muted-foreground' } as const;
const LABEL = { error: 'Errors', warning: 'Warnings', info: 'Info' } as const;

export type LevelProblemsPanelProps = {
  level: EditLevel;
  issues: readonly LevelIssue[];
  /** A row was clicked: select (and frame) its object. */
  onSelect: (ref: ObjectRef) => void;
  /** The canvas column the panel sits under. */
  children: ReactNode;
};

/** The level canvas column with the Problems panel docked under it (Phase 142 Theme G). Presentational. */
export function LevelProblemsPanel({ level, issues, onSelect, children }: LevelProblemsPanelProps) {
  const [shown, setShown] = useState<ReadonlySet<LevelIssueSeverity>>(() => new Set(PROBLEM_SEVERITIES));
  const counts = useMemo(() => countBySeverity(issues), [issues]);
  const rows = useMemo(() => filterIssues(issues, shown), [issues, shown]);
  const toggle = (s: LevelIssueSeverity) =>
    setShown((prev) => {
      const next = new Set(prev);
      if (!next.delete(s)) next.add(s);
      return next;
    });
  const worst: LevelIssueSeverity | null = counts.error > 0 ? 'error' : counts.warning > 0 ? 'warning' : counts.info > 0 ? 'info' : null;

  const title = (
    <span className="flex items-center gap-1.5">
      Problems
      {worst ? (
        <span data-testid="level-problems-badge" data-severity={worst} aria-label={`${issues.length} problems`} className={`rounded-full bg-muted px-1.5 text-[10px] font-semibold ${TONE[worst]}`}>
          {issues.length}
        </span>
      ) : null}
    </span>
  );
  const actions = (
    <div className="flex items-center gap-1" onKeyDown={(e) => e.stopPropagation()}>
      {PROBLEM_SEVERITIES.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={shown.has(s)}
          data-testid={`level-problems-chip-${s}`}
          onClick={() => toggle(s)}
          className={`rounded border px-1.5 text-[11px] ${shown.has(s) ? `border-primary ${TONE[s]}` : 'border-border text-muted-foreground opacity-60'}`}
        >
          {LABEL[s]} {counts[s]}
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="level-problems-column">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
      <BottomPanel id={PROBLEMS_PANEL_ID} title={title} actions={actions} ariaLabel="Problems" testId="level-problems" resize={PROBLEMS_PANEL_SIZE} bodyClassName="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {issues.length === 0 ? (
          <EmptyState title="No problems" body="The level passes every check." />
        ) : rows.length === 0 ? (
          <p className="p-2 text-xs text-muted-foreground">Every row is hidden by the filter.</p>
        ) : (
          <ul className="flex flex-col text-xs" data-testid="level-problems-list">
            {rows.map((issue, i) => {
              const ref = issueRef(level, issue);
              const Icon = ICON[issue.severity];
              return (
                <li key={`${issue.rule}:${issue.objectId ?? '-'}:${i}`}>
                  <button
                    type="button"
                    data-testid="level-problems-row"
                    data-severity={issue.severity}
                    disabled={!ref}
                    onClick={() => ref && onSelect(ref)}
                    className="flex w-full items-start gap-2 px-2 py-1 text-left enabled:hover:bg-accent/40"
                  >
                    <Icon aria-hidden className={`mt-0.5 h-3 w-3 shrink-0 ${TONE[issue.severity]}`} />
                    <span className="min-w-0 flex-1">{issue.message}</span>
                    <span className="shrink-0 text-muted-foreground">{issue.rule}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </BottomPanel>
    </div>
  );
}
