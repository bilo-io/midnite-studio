import { useMemo, useState } from 'react';

import { AGENT_COMMANDS, EmptyState } from '@midnite/studio-frame';
import type { AgentCommandId, RunListItem, RunRef, RunVerdictFilter } from '@midnite/studio-shared';
import { LuExternalLink, LuHistory, LuListFilter } from 'react-icons/lu';

import type { SessionsRunsPort, SessionsWorkflowPort } from './host';
import { RunVerdictPill } from './run-verdict';
import { RunsDetail } from './runs-detail';
import { formatDuration, relativeAge } from './session-order';
import { useRuns, useRunsChanged } from './use-runs';

const VERDICT_OPTIONS: readonly { id: RunVerdictFilter; label: string }[] = [
  { id: 'all', label: 'All verdicts' },
  { id: 'green', label: 'Green' },
  { id: 'red', label: 'Red' },
  { id: 'unchecked', label: 'Unchecked' },
];

const KIND_LABEL: Record<RunListItem['kind'], string> = {
  loop: 'Loop',
  council: 'Council',
  workflow: 'Workflow',
  session: 'Session',
};

const SKILL_LABEL: ReadonlyMap<string, string> = new Map(AGENT_COMMANDS.map((c) => [c.id, c.label]));

const GRID = 'grid grid-cols-[5.5rem_4.5rem_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_4rem_2.5rem_5rem_1.75rem] items-center gap-2';

const selectClass =
  'h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring';

/**
 * Runs (Phase 94 Theme D): the loop, council, workflow and agent-session ledgers as one list, newest
 * first, with the verdict each run's Check left. An index over things that already have homes — every
 * row links back to its origin rather than replacing it.
 */
export function RunsTab({
  port,
  workflows,
  onOpenSession,
}: {
  port: SessionsRunsPort;
  workflows: SessionsWorkflowPort | undefined;
  onOpenSession: (sessionId: string) => void;
}) {
  useRunsChanged();
  const activeRepoId = port.useActiveRepoId();
  const repoNames = port.useRepoNames();
  const [allRepos, setAllRepos] = useState(false);
  const [verdict, setVerdict] = useState<RunVerdictFilter>('all');
  const [skillId, setSkillId] = useState<AgentCommandId | ''>('');
  const [selected, setSelected] = useState<RunRef | null>(null);

  const scopeRepoId = allRepos || activeRepoId === null ? undefined : activeRepoId;
  const query = useMemo(
    () => ({ repoId: scopeRepoId, verdict, ...(skillId ? { skillId } : {}) }),
    [scopeRepoId, verdict, skillId],
  );
  const runs = useRuns(query);

  const repoLabel = (run: RunListItem) =>
    run.repoId === null ? 'Unknown repo' : (repoNames.get(run.repoId) ?? run.repoId.replace(/^repo:/, '').split('/').pop() ?? run.repoId);
  const skillLabel = (run: RunListItem) => (run.skillId ? (SKILL_LABEL.get(run.skillId) ?? run.skillId) : undefined);

  const openOrigin = (run: RunListItem) => {
    switch (run.kind) {
      case 'loop':
        if (run.sourceId) port.openLoop(run.sourceId);
        return;
      case 'council':
        if (run.sourceId) port.openCouncil({ councilId: run.sourceId, runId: run.id });
        return;
      case 'workflow':
        if (run.sourceId) workflows?.revealRun({ workflowId: run.sourceId, runId: run.id });
        return;
      case 'session':
        onOpenSession(run.sessionId ?? run.id);
        return;
    }
  };
  const canOpen = (run: RunListItem) =>
    run.kind === 'session' || (run.sourceId !== undefined && (run.kind !== 'workflow' || workflows !== undefined));

  const clearFilters = () => {
    setAllRepos(true);
    setVerdict('all');
    setSkillId('');
  };

  return (
    <div data-testid="runs-tab" className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-xs">
          <LuListFilter className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
          <label
            className="inline-flex items-center gap-1.5 text-muted-foreground"
            title="Council and workflow runs carry no repository: they are listed only under All repositories."
          >
            <input
              type="checkbox"
              data-testid="runs-all-repos"
              checked={allRepos || activeRepoId === null}
              disabled={activeRepoId === null}
              onChange={(e) => setAllRepos(e.target.checked)}
            />
            All repositories
          </label>
          <select
            aria-label="Verdict"
            data-testid="runs-verdict-filter"
            className={selectClass}
            value={verdict}
            onChange={(e) => setVerdict(e.target.value as RunVerdictFilter)}
          >
            {VERDICT_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Skill"
            data-testid="runs-skill-filter"
            className={selectClass}
            value={skillId}
            onChange={(e) => setSkillId(e.target.value as AgentCommandId | '')}
          >
            <option value="">All skills</option>
            {AGENT_COMMANDS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          {runs.data && (
            <span className="ml-auto text-muted-foreground">
              {runs.data.runs.length} of {runs.data.total}
            </span>
          )}
        </div>

        <div className={`${GRID} shrink-0 border-b border-border px-3 py-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground`}>
          <span>When</span>
          <span>Kind</span>
          <span>Run</span>
          <span>Skill</span>
          <span>Repo</span>
          <span>Duration</span>
          <span>Exit</span>
          <span>Verdict</span>
          <span className="sr-only">Origin</span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {runs.isPending ? (
            <div className="p-4 text-xs text-muted-foreground">Loading runs…</div>
          ) : runs.isError ? (
            <EmptyState icon={LuHistory} title="Runs could not be read" body={String((runs.error as Error)?.message ?? runs.error)} />
          ) : runs.data.total === 0 ? (
            <div data-testid="runs-empty-none">
              <EmptyState
                icon={LuHistory}
                title="No runs yet"
                body="Loop, council, workflow and agent-session runs are listed here once one has run."
              />
            </div>
          ) : runs.data.runs.length === 0 ? (
            <div data-testid="runs-empty-filtered">
              <EmptyState
                icon={LuListFilter}
                title="No runs match these filters"
                body={
                  scopeRepoId !== undefined
                    ? `${runs.data.total} run${runs.data.total === 1 ? '' : 's'} recorded — none in this repository with this verdict and skill. Council and workflow runs carry no repository, so they show under All repositories.`
                    : `${runs.data.total} run${runs.data.total === 1 ? '' : 's'} recorded — none with this verdict and skill.`
                }
                action={
                  <button
                    type="button"
                    data-testid="runs-clear-filters"
                    onClick={clearFilters}
                    className="rounded-md border border-border px-2 py-1 text-xs text-foreground hover:bg-accent"
                  >
                    Show every run
                  </button>
                }
              />
            </div>
          ) : (
            <ul aria-label="Runs">
              {runs.data.runs.map((run) => {
                const isSelected = selected?.kind === run.kind && selected.id === run.id;
                return (
                  <li key={`${run.kind}:${run.id}`}>
                    <div
                      role="button"
                      tabIndex={0}
                      data-testid="runs-row"
                      data-kind={run.kind}
                      aria-pressed={isSelected}
                      onClick={() => setSelected({ kind: run.kind, id: run.id })}
                      onKeyDown={(e) => {
                        // A key on the origin button inside the row is that button's, not the row's.
                        if (e.target !== e.currentTarget) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelected({ kind: run.kind, id: run.id });
                        }
                      }}
                      className={`${GRID} cursor-pointer border-b border-border/50 px-3 py-1.5 text-xs ${
                        isSelected ? 'bg-accent text-foreground' : 'hover:bg-accent/50'
                      }`}
                    >
                      <span className="truncate text-muted-foreground">{relativeAge(run.startedAt, Date.now())}</span>
                      <span className="truncate">{KIND_LABEL[run.kind]}</span>
                      <span className="truncate text-foreground" title={run.label}>
                        {run.label}
                      </span>
                      <span className="truncate text-muted-foreground">{skillLabel(run) ?? '—'}</span>
                      <span className={`truncate ${run.repoId === null ? 'italic text-muted-foreground/70' : 'text-muted-foreground'}`}>
                        {repoLabel(run)}
                      </span>
                      <span className="truncate text-muted-foreground">
                        {run.endedAt !== undefined ? formatDuration(run.endedAt - run.startedAt) : run.status === 'running' ? 'running' : '—'}
                      </span>
                      <span className="truncate font-mono text-muted-foreground">{run.exitCode ?? '—'}</span>
                      <span>
                        <RunVerdictPill verdict={run.verdict} />
                      </span>
                      <span>
                        {canOpen(run) && (
                          <button
                            type="button"
                            data-testid="runs-row-origin"
                            aria-label={`Open this ${KIND_LABEL[run.kind].toLowerCase()}`}
                            title={`Open this ${KIND_LABEL[run.kind].toLowerCase()}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              openOrigin(run);
                            }}
                            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                          >
                            <LuExternalLink className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        )}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {selected && (
        <aside aria-label="Run detail" className="flex w-[26rem] max-w-[50%] shrink-0 flex-col border-l border-border">
          <RunsDetail
            key={`${selected.kind}:${selected.id}`}
            runRef={selected}
            skillLabel={skillLabel}
            repoLabel={repoLabel}
            onOpenOrigin={openOrigin}
            onShowFootprint={port.showFootprint}
            onClose={() => setSelected(null)}
          />
        </aside>
      )}
    </div>
  );
}
