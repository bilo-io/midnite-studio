import type { ActivityStatus, LoopRunRecord } from '@midnite/studio-shared';
import { useState } from 'react';
import { LuChevronDown, LuChevronRight } from 'react-icons/lu';

import { activityStatusVar } from '@midnite/studio-frame';

import { VerdictPill } from './verdict-pill';

/**
 * One loop's past runs, collapsed by default.
 *
 * Collapsed, because the terminal below it is the point of the tab and a
 * narrow docked panel has no height to spare — but the summary count is
 * always on screen, so the history is discoverable without costing a row per
 * run. Expanding a row shows the exact composed prompt: the record of which
 * toggles that run actually carried, which is the whole reason the ledger
 * stores the composed line rather than the modifier ids alone.
 *
 * The expanded list renders in full — no cap, no scrollbar of its own. It
 * shares the single outer scrollbar `loop-tab.tsx` wraps around this
 * component and `LoopComposer` together, rather than carrying a second,
 * nested one of its own.
 */
export function LoopHistory({ runs }: { runs: LoopRunRecord[] }) {
  const [open, setOpen] = useState(false);
  // Newest first — the ledger appends, and the interesting run is the last one.
  const ordered = [...runs].sort((a, b) => b.startedAt - a.startedAt);

  return (
    <div className="shrink-0 border-b border-border" data-testid="loop-history">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-1 px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
      >
        {open ? (
          <LuChevronDown aria-hidden className="h-3 w-3" />
        ) : (
          <LuChevronRight aria-hidden className="h-3 w-3" />
        )}
        History ({ordered.length})
        {/* The current (newest) run's Check, on screen even while the list is shut. */}
        {ordered[0] ? (
          <span className="ml-auto">
            <VerdictPill run={ordered[0]} />
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="px-2 pb-2">
          {ordered.length === 0 ? (
            <p className="py-1 text-[11px] text-muted-foreground">No runs yet.</p>
          ) : (
            ordered.map((run) => <HistoryRow key={run.id} run={run} />)
          )}
        </div>
      ) : null}
    </div>
  );
}

function HistoryRow({ run }: { run: LoopRunRecord }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-border/50 py-1 first:border-t-0">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 text-left text-[11px] text-muted-foreground transition-colors hover:text-foreground"
      >
        <span className="shrink-0" style={{ color: activityStatusVar(STATUS_TO_ACTIVITY[run.status]) }}>
          ●
        </span>
        <span className="shrink-0 font-mono">{clock(run.startedAt)}</span>
        <span className="shrink-0">{duration(run)}</span>
        <span className="min-w-0 flex-1 truncate text-right">{outcome(run)}</span>
        <VerdictPill run={run} />
      </button>
      {open ? (
        <>
          <p className="mt-1 break-words rounded bg-muted/50 p-1.5 font-mono text-[10px] text-muted-foreground">
            {run.composedPrompt}
          </p>
          {run.verdict && run.verdict.failures.length > 0 ? (
            <ul className="mt-1 space-y-0.5 text-[10px] text-red-600 dark:text-red-400" data-testid="loop-verdict-failures">
              {run.verdict.failures.map((failure, index) => (
                <li key={`${failure.file ?? ''}:${failure.name}:${index}`} className="break-words font-mono">
                  {failure.name}
                  {failure.file ? <span className="text-muted-foreground"> · {failure.file}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/**
 * A run's own three-state lifecycle, mapped onto the shared
 * {@link ActivityStatus} vocabulary (Phase 95 Theme A) — `stopped` stays
 * `queued` rather than `idle`: `idle`'s colour is `transparent` (a ring's
 * "nothing to show" rule), which would render this dot invisible, and
 * `queued`'s muted grey is the literal colour `stopped` already wore
 * (`text-muted-foreground`). `running`/`exited` swap from this file's own
 * ad hoc green/blue to the shared `running` (primary)/`done` (success)
 * tokens — a deliberate colour change: "a run finished" reading as the same
 * success green every other `done` pill uses is the whole point of this
 * migration, even though `exited` here doesn't distinguish an exit code
 * (unchanged from before — `outcome()` below already reports the code in
 * text for that).
 */
const STATUS_TO_ACTIVITY: Record<LoopRunRecord['status'], ActivityStatus> = {
  running: 'running',
  stopped: 'queued',
  exited: 'done',
};

function clock(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Elapsed for a finished run; a live one has no duration to state yet. */
function duration(run: LoopRunRecord): string {
  if (run.endedAt === undefined) return '';
  const seconds = Math.max(0, Math.round((run.endedAt - run.startedAt) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes}m` : `${Math.round(minutes / 60)}h`;
}

function outcome(run: LoopRunRecord): string {
  if (run.status === 'running') return 'running';
  if (run.status === 'stopped') return 'stopped';
  return run.exitCode === undefined ? 'exited' : `exit ${run.exitCode}`;
}
