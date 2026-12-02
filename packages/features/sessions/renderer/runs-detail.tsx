import { EmptyState } from '@midnite/studio-frame';
import type { RunCommits, RunListItem, RunRef } from '@midnite/studio-shared';
import { LuExternalLink, LuX } from 'react-icons/lu';

import { RunVerdictPill } from './run-verdict';
import { formatDuration, relativeAge } from './session-order';
import { useRunDetail } from './use-runs';

/** Why a run has no commit list, said plainly — never an empty list that reads as "it changed nothing". */
const COMMITS_NOTE: Record<Exclude<RunCommits['state'], 'found'>, string> = {
  purged: 'Session transcript purged — the commits this run made can no longer be traced to it.',
  running: 'Its session is still open — the commits are listed once it closes.',
  untracked: 'This kind of run has no session of its own, so its commits are not traced.',
  unavailable: 'Commits could not be read.',
};

export function RunsDetail({
  runRef,
  skillLabel,
  repoLabel,
  onOpenOrigin,
  onClose,
}: {
  runRef: RunRef;
  skillLabel: (run: RunListItem) => string | undefined;
  repoLabel: (run: RunListItem) => string;
  onOpenOrigin: ((run: RunListItem) => void) | undefined;
  onClose: () => void;
}) {
  const detail = useRunDetail(runRef);

  if (detail.isPending) {
    return <div className="p-4 text-xs text-muted-foreground">Loading run…</div>;
  }
  if (detail.isError) {
    return <EmptyState title="This run could not be read" body={String((detail.error as Error)?.message ?? detail.error)} />;
  }

  const { run, prompt, commits } = detail.data;
  const skill = skillLabel(run);
  const duration = run.endedAt !== undefined ? formatDuration(run.endedAt - run.startedAt) : 'running';

  return (
    <div data-testid="runs-detail" className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-start gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-foreground">{run.label}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {[run.kind, skill, repoLabel(run), relativeAge(run.startedAt, Date.now()), duration, run.status]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {onOpenOrigin && (
          <button
            type="button"
            data-testid="runs-detail-origin"
            onClick={() => onOpenOrigin(run)}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <LuExternalLink className="h-3.5 w-3.5" aria-hidden /> Open {run.kind}
          </button>
        )}
        <button
          type="button"
          aria-label="Close run detail"
          onClick={onClose}
          className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <LuX className="h-4 w-4" aria-hidden />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3 text-xs">
        <section aria-label="Prompt">
          <h3 className="mb-1 font-medium text-foreground">Prompt</h3>
          {prompt ? (
            <pre data-testid="runs-detail-prompt" className="whitespace-pre-wrap break-words rounded-md border border-border bg-muted/40 p-2 font-mono text-[11px] text-foreground">
              {prompt}
            </pre>
          ) : (
            <p className="text-muted-foreground">This ledger keeps no prompt for a {run.kind} run.</p>
          )}
        </section>

        <section aria-label="Verdict">
          <h3 className="mb-1 font-medium text-foreground">Verdict</h3>
          {run.verdict ? (
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <RunVerdictPill verdict={run.verdict} />
                <span className="text-muted-foreground">
                  {run.verdict.suiteId} · {run.verdict.passed} passed · {run.verdict.failed} failed · {run.verdict.skipped} skipped
                </span>
              </div>
              {run.verdict.failures.length > 0 && (
                <ul data-testid="runs-detail-failures" className="space-y-1">
                  {run.verdict.failures.map((failure, i) => (
                    <li key={`${failure.name}-${i}`} className="rounded-md border border-red-500/30 bg-red-500/5 p-2">
                      <div className="font-medium text-foreground">{failure.name}</div>
                      {failure.file && <div className="font-mono text-[11px] text-muted-foreground">{failure.file}</div>}
                      {failure.message && <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-[11px] text-muted-foreground">{failure.message}</pre>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <p className="text-muted-foreground">Unchecked — no test suite ran after this run.</p>
          )}
        </section>

        <section aria-label="Commits">
          <h3 className="mb-1 font-medium text-foreground">Commits</h3>
          {commits.state === 'found' ? (
            commits.commits.length > 0 ? (
              <ul data-testid="runs-detail-commits" className="space-y-0.5">
                {commits.commits.map((c) => (
                  <li key={c.sha} className="flex gap-2">
                    <span className="shrink-0 font-mono text-muted-foreground">{c.sha.slice(0, 7)}</span>
                    <span className="truncate text-foreground">{c.subject}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">No commits in this run’s window.</p>
            )
          ) : (
            <p data-testid="runs-detail-commits-note" data-state={commits.state} className="text-muted-foreground">
              {COMMITS_NOTE[commits.state]}
              {commits.state === 'unavailable' ? ` ${commits.reason}` : ''}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
