import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { LuChevronDown, LuChevronRight, LuPlay, LuSquare } from 'react-icons/lu';

import { bridge } from '@midnite/studio-frame';
import type { ActJob, ActLogEvent } from '@midnite/studio-shared';

/**
 * "Run this workflow here" (Phase 119 Theme D): the repo's own `.github/workflows` and a Run button per
 * job, executed on this machine by `act` in a container. It needs no forge, so it sits under the Actions
 * view's run list and under its "no GitHub" notices alike. Jobs `act` cannot run (macOS, Windows,
 * self-hosted) are listed with the reason and no button.
 */

const SKIP_LABEL: Record<NonNullable<ActJob['skip']>, string> = {
  macos: 'macOS: not runnable here',
  windows: 'Windows: not runnable here',
  'self-hosted': 'self-hosted: not runnable here',
};

const MAX_LOG_LINES = 2000;

export function LocalWorkflows({ repoId }: { repoId: string | null }) {
  const [open, setOpen] = useState(false);
  const status = useQuery({
    queryKey: ['act', 'status'],
    queryFn: async () => (await bridge()?.act?.status()) ?? null,
    enabled: open,
    staleTime: 30_000,
  });
  const workflows = useQuery({
    queryKey: ['act', 'workflows', repoId],
    queryFn: async () => (await bridge()?.act?.workflows({ repoId: repoId ?? '' })) ?? null,
    enabled: open && repoId !== null,
    staleTime: 30_000,
  });

  const [runId, setRunId] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [outcome, setOutcome] = useState<string | null>(null);
  const runRef = useRef<string | null>(null);

  useEffect(() => {
    const off = bridge()?.act?.onLog((e: ActLogEvent) => {
      if (e.runId !== runRef.current) return;
      setLog((prev) => [...prev, e.line].slice(-MAX_LOG_LINES));
    });
    return () => off?.();
  }, []);

  const start = async (workflow: string, job: string, matrix?: Record<string, string>) => {
    const api = bridge()?.act;
    if (!api || !repoId) return;
    const id = crypto.randomUUID();
    runRef.current = id;
    setRunId(id);
    setLog([]);
    setOutcome(null);
    const result = await api.run({ repoId, workflow, job, runId: id, ...(matrix ? { matrix } : {}) });
    runRef.current = null;
    setRunId(null);
    if (!result.ok) setOutcome(result.kind === 'error' ? result.message : 'Failed.');
    else if (result.value.skipped) setOutcome(`Skipped (${result.value.skipped}).`);
    else if (result.value.cancelled) setOutcome('Cancelled.');
    else {
      const verdict = result.value.exitCode === 0 ? 'Passed.' : `Failed (exit ${result.value.exitCode ?? '?'}).`;
      // A step that failed here while GitHub ran it green is the local environment's doing, not the code's.
      const finding = result.value.findings?.[0];
      setOutcome(finding ? `${verdict} ${finding.message}` : verdict);
    }
  };

  const st = status.data && status.data.ok ? status.data.value : null;
  const wfs = workflows.data && workflows.data.ok ? workflows.data.value.workflows : null;

  return (
    <div className="shrink-0 border-t border-border text-xs" data-testid="local-workflows">
      <button
        type="button"
        className="flex w-full items-center gap-1.5 px-2 py-1.5 text-left font-semibold uppercase tracking-wide text-[11px] text-muted-foreground hover:text-foreground"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <LuChevronDown /> : <LuChevronRight />}
        Run workflows here
      </button>
      {open && (
        <div className="max-h-64 overflow-y-auto px-2 pb-2">
          {repoId === null ? (
            <p className="text-muted-foreground">Select a repository.</p>
          ) : (
            <>
              {st && (!st.act.found || !st.runtime.running) && (
                <p className="mb-1 text-muted-foreground" role="status">
                  {!st.act.found
                    ? '`act` is not installed (brew install act).'
                    : !st.runtime.found
                      ? 'No container runtime found: install Docker, Podman or Colima.'
                      : 'The container runtime is not running.'}
                </p>
              )}
              {wfs && wfs.length === 0 && <p className="text-muted-foreground">No .github/workflows in this repository.</p>}
              {wfs?.map((wf) => (
                <div key={wf.file} className="mb-1.5">
                  <div className="font-medium" title={wf.file}>
                    {wf.name}
                  </div>
                  {wf.jobs.map((job) => (
                    <div key={`${job.id}:${Object.values(job.matrix ?? {}).join('/')}`} className="flex items-center gap-2 py-0.5 pl-3">
                      <span className="min-w-0 flex-1 truncate" title={job.runsOn.join(', ')}>
                        {job.name}
                      </span>
                      {job.skip ? (
                        <span className="shrink-0 text-muted-foreground">{SKIP_LABEL[job.skip]}</span>
                      ) : (
                        <button
                          type="button"
                          className="inline-flex shrink-0 items-center gap-1 rounded border border-border px-1.5 py-0.5 hover:bg-accent disabled:opacity-50"
                          disabled={runId !== null || !st?.act.found || !st.runtime.running}
                          onClick={() => void start(wf.file, job.id, job.matrix)}
                          aria-label={`Run ${job.name} here`}
                        >
                          <LuPlay /> Run
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ))}
              {runId !== null && (
                <button
                  type="button"
                  className="mb-1 inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 hover:bg-accent"
                  onClick={() => void bridge()?.act?.cancel({ runId })}
                >
                  <LuSquare /> Cancel
                </button>
              )}
              {outcome && <p className="mb-1 font-medium">{outcome}</p>}
              {log.length > 0 && (
                <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-muted/40 p-1.5 font-mono text-[11px]" aria-label="act output">
                  {log.join('\n')}
                </pre>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
