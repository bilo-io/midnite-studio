import { useEffect, useState, type ReactNode } from 'react';

import type { MetricSample, RepoDescriptor } from '@midnite/studio-shared';
import { useQuery } from '@tanstack/react-query';
import {
  LuActivity,
  LuBot,
  LuCircleDot,
  LuFolderGit2,
  LuGitBranch,
  LuGitPullRequest,
  LuNotebookPen,
  LuPlay,
  LuTerminal,
} from 'react-icons/lu';

import { bridge } from '../bridge';
import type { NavConfig } from '../shell/nav-config';
import { useSuiteRepoStore } from '../shell/titlebar/suite-repo-store';
import type { SuiteWidgetId } from './suite-widget-ids';

function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function SuiteClockWidget() {
  const now = useNow(1000);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1">
      <time dateTime={now.toISOString()} className="text-3xl font-semibold tabular-nums tracking-tight">
        {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
      </time>
      <span className="text-[11px] text-muted-foreground">{Intl.DateTimeFormat().resolvedOptions().timeZone}</span>
    </div>
  );
}

const isoWeek = (date: Date): number => {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
};

export function SuiteDateWidget() {
  const now = useNow(60_000);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
      <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {now.toLocaleDateString(undefined, { weekday: 'long' })}
      </div>
      <div className="text-2xl font-semibold tracking-tight">
        {now.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
      </div>
      <div className="text-[11px] text-muted-foreground">Week {isoWeek(now)}</div>
    </div>
  );
}

export function SuiteScratchpadWidget({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="Jot something down…"
      aria-label="Scratchpad"
      className="h-full w-full resize-none bg-transparent text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none"
    />
  );
}

function QuickNavWidget({ nav, onNavigate }: { nav: NavConfig; onNavigate: (view: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {nav.views.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => onNavigate(id)}
          className="flex items-center gap-2 rounded-md border border-border/60 bg-background/60 px-2.5 py-2 text-left text-xs font-medium transition-colors hover:bg-accent hover:text-foreground"
        >
          <Icon aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{label}</span>
        </button>
      ))}
    </div>
  );
}

function RepoOverviewWidget() {
  const selectedRepoId = useSuiteRepoStore((s) => s.selectedRepoId);
  const { data: repos = [], isLoading } = useQuery<RepoDescriptor[]>({
    queryKey: ['suite-repos'],
    queryFn: async () => {
      const b = bridge();
      if (b?.repos?.list) return b.repos.list();
      if (b?.suiteRepos?.list) return b.suiteRepos.list();
      return [];
    },
    staleTime: 30_000,
  });
  const repo = repos.find((r) => r.id === selectedRepoId) ?? repos[0] ?? null;

  if (isLoading) return <div className="text-xs text-muted-foreground">Loading repositories…</div>;
  if (!repo) return <div className="text-xs text-muted-foreground">No repository selected.</div>;

  return (
    <div className="flex flex-col gap-2 text-xs">
      <div className="flex items-center gap-2">
        <LuFolderGit2 aria-hidden className="h-4 w-4 shrink-0 text-primary" />
        <span className="truncate font-semibold text-foreground">{repo.name}</span>
      </div>
      {repo.headRef ? (
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <LuGitBranch aria-hidden className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="truncate font-medium text-foreground">{repo.headRef}</span>
        </div>
      ) : null}
      <div className="truncate rounded bg-muted/50 px-2 py-1 font-mono text-[11px] text-muted-foreground" title={repo.path}>
        {repo.path}
      </div>
    </div>
  );
}

function AgentRosterWidget() {
  const { data, isLoading } = useQuery({
    queryKey: ['suite-dashboard', 'agents'],
    queryFn: async () => (await bridge()?.agent?.list?.()) ?? { agents: [], status: [] },
    staleTime: 30_000,
  });
  const agents = data?.agents ?? [];
  const statusById = new Map((data?.status ?? []).map((s) => [s.id, s]));
  if (isLoading) return <div className="text-xs text-muted-foreground">Checking installed agents…</div>;
  if (agents.length === 0) return <div className="text-xs text-muted-foreground">No agents detected.</div>;

  return (
    <ul className="flex flex-col gap-1 text-xs">
      {agents.map((a) => {
        const installed = statusById.get(a.id)?.installed;
        return (
          <li key={a.id} className="flex items-center justify-between gap-2 rounded px-1.5 py-1 hover:bg-accent/50">
            <span className="flex min-w-0 items-center gap-2">
              <LuBot aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate font-medium">{a.label}</span>
            </span>
            {installed !== undefined ? (
              <span className={`shrink-0 text-[11px] ${installed ? 'text-emerald-500' : 'text-muted-foreground'}`}>
                {installed ? 'Installed' : 'Not installed'}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function RecentSessionsWidget() {
  const { data, isLoading } = useQuery({
    queryKey: ['suite-dashboard', 'terminals'],
    queryFn: async () => (await bridge()?.terminal?.list?.()) ?? { sessions: [] },
    staleTime: 10_000,
  });
  const sessions = data?.sessions ?? [];
  if (isLoading) return <div className="text-xs text-muted-foreground">Loading sessions…</div>;
  if (sessions.length === 0) return <div className="text-xs text-muted-foreground">No active sessions.</div>;

  return (
    <ul className="flex flex-col gap-1 text-xs">
      {sessions.slice(0, 8).map((entry) => (
        <li key={entry.session.id} className="flex items-center justify-between gap-2 rounded px-1.5 py-1 hover:bg-accent/50">
          <span className="flex min-w-0 items-center gap-2">
            <LuTerminal aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{entry.session.title || entry.session.id}</span>
          </span>
          <span className="shrink-0 text-[11px] text-muted-foreground">{entry.session.agentId ?? 'shell'}</span>
        </li>
      ))}
    </ul>
  );
}

function useSelectedRepoId(): string | null {
  const selectedRepoId = useSuiteRepoStore((s) => s.selectedRepoId);
  const { data: repos = [] } = useQuery<RepoDescriptor[]>({
    queryKey: ['suite-repos'],
    queryFn: async () => {
      const b = bridge();
      if (b?.repos?.list) return b.repos.list();
      if (b?.suiteRepos?.list) return b.suiteRepos.list();
      return [];
    },
    staleTime: 30_000,
  });
  return repos.find((r) => r.id === selectedRepoId)?.id ?? repos[0]?.id ?? null;
}

function ForgePullsWidget() {
  const repoId = useSelectedRepoId();
  const { data, isLoading } = useQuery({
    queryKey: ['suite-dashboard', 'pulls', repoId],
    enabled: Boolean(repoId && bridge()?.forge?.pulls),
    queryFn: async () => bridge()!.forge.pulls({ repoId: repoId! }),
    staleTime: 30_000,
  });
  if (!repoId) return <div className="text-xs text-muted-foreground">Select a repository to view pull requests.</div>;
  if (isLoading) return <div className="text-xs text-muted-foreground">Loading pull requests…</div>;
  const pulls = data?.pulls ?? [];
  if (pulls.length === 0) return <div className="text-xs text-muted-foreground">No open pull requests.</div>;

  return (
    <ul className="flex flex-col gap-1 text-xs">
      {pulls.slice(0, 8).map((pr) => (
        <li key={pr.number} className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-accent/50">
          <LuGitPullRequest aria-hidden className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          <span className="shrink-0 text-muted-foreground">#{pr.number}</span>
          <span className="truncate">{pr.title}</span>
        </li>
      ))}
    </ul>
  );
}

function ForgeIssuesWidget() {
  const repoId = useSelectedRepoId();
  const { data, isLoading } = useQuery({
    queryKey: ['suite-dashboard', 'issues', repoId],
    enabled: Boolean(repoId && bridge()?.forge?.issues),
    queryFn: async () => bridge()!.forge.issues({ repoId: repoId! }),
    staleTime: 30_000,
  });
  if (!repoId) return <div className="text-xs text-muted-foreground">Select a repository to view issues.</div>;
  if (isLoading) return <div className="text-xs text-muted-foreground">Loading issues…</div>;
  const issues = data?.issues ?? [];
  if (issues.length === 0) return <div className="text-xs text-muted-foreground">No open issues.</div>;

  return (
    <ul className="flex flex-col gap-1 text-xs">
      {issues.slice(0, 8).map((issue) => (
        <li key={issue.number} className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-accent/50">
          <LuCircleDot aria-hidden className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          <span className="shrink-0 text-muted-foreground">#{issue.number}</span>
          <span className="truncate">{issue.title}</span>
        </li>
      ))}
    </ul>
  );
}

function ForgeRunsWidget() {
  const repoId = useSelectedRepoId();
  const { data, isLoading } = useQuery({
    queryKey: ['suite-dashboard', 'runs', repoId],
    enabled: Boolean(repoId && bridge()?.forge?.runs),
    queryFn: async () => bridge()!.forge.runs({ repoId: repoId! }),
    staleTime: 30_000,
  });
  if (!repoId) return <div className="text-xs text-muted-foreground">Select a repository to view workflow runs.</div>;
  if (isLoading) return <div className="text-xs text-muted-foreground">Loading workflow runs…</div>;
  const runs = data?.runs ?? [];
  if (runs.length === 0) return <div className="text-xs text-muted-foreground">No recent workflow runs.</div>;

  return (
    <ul className="flex flex-col gap-1 text-xs">
      {runs.slice(0, 8).map((run) => (
        <li key={run.id} className="flex items-center justify-between gap-2 rounded px-1.5 py-1 hover:bg-accent/50">
          <span className="flex min-w-0 items-center gap-2">
            <LuPlay aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{run.name}</span>
          </span>
          <span className="shrink-0 text-[11px] text-muted-foreground">{run.conclusion ?? run.status}</span>
        </li>
      ))}
    </ul>
  );
}

function MonitorVitalsWidget() {
  const [sample, setSample] = useState<MetricSample | null>(null);
  useEffect(() => {
    const metrics = bridge()?.metrics;
    if (!metrics) return undefined;
    metrics.start({ intervalMs: 2000 });
    const off = metrics.onSample((s) => setSample(s));
    return () => {
      off();
      metrics.stop();
    };
  }, []);

  if (!sample) {
    return (
      <div className="flex h-full items-center gap-2 text-xs text-muted-foreground">
        <LuActivity aria-hidden className="h-4 w-4 shrink-0" />
        <span>Waiting for system metrics…</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 text-xs">
      {sample.cpu !== undefined ? (
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">CPU</span>
          <span className="font-mono font-semibold tabular-nums">{sample.cpu.toFixed(1)}%</span>
        </div>
      ) : null}
      {sample.memoryBytes !== undefined ? (
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">Memory</span>
          <span className="font-mono font-semibold tabular-nums">
            {(sample.memoryBytes.used / 1024 ** 3).toFixed(1)} / {(sample.memoryBytes.total / 1024 ** 3).toFixed(0)} GB
          </span>
        </div>
      ) : sample.memory !== undefined ? (
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">Memory</span>
          <span className="font-mono font-semibold tabular-nums">{sample.memory.toFixed(1)}%</span>
        </div>
      ) : null}
    </div>
  );
}

function NotesRecentWidget() {
  const { data, isLoading } = useQuery({
    queryKey: ['suite-dashboard', 'notes'],
    enabled: Boolean(bridge()?.notes?.list),
    queryFn: async () => bridge()!.notes.list({}),
    staleTime: 15_000,
  });
  if (isLoading) return <div className="text-xs text-muted-foreground">Loading notes…</div>;
  const notes = data?.notes ?? [];
  if (notes.length === 0) return <div className="text-xs text-muted-foreground">No notes yet.</div>;

  return (
    <ul className="flex flex-col gap-1 text-xs">
      {notes.slice(0, 8).map((n) => (
        <li key={n.id} className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-accent/50">
          <LuNotebookPen aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{n.body.split('\n')[0]?.trim() || 'Untitled note'}</span>
        </li>
      ))}
    </ul>
  );
}

export type ExtraWidgetRenderers = Partial<Record<SuiteWidgetId, () => ReactNode>>;

export function renderSuiteWidget(
  id: SuiteWidgetId,
  ctx: {
    nav: NavConfig;
    onNavigate: (view: string) => void;
    scratch: string;
    onScratchChange: (next: string) => void;
    extraWidgets?: ExtraWidgetRenderers;
  },
): ReactNode {
  const custom = ctx.extraWidgets?.[id];
  if (custom) return custom();

  switch (id) {
    case 'clock':
      return <SuiteClockWidget />;
    case 'date':
      return <SuiteDateWidget />;
    case 'scratchpad':
      return <SuiteScratchpadWidget value={ctx.scratch} onChange={ctx.onScratchChange} />;
    case 'quick-nav':
      return <QuickNavWidget nav={ctx.nav} onNavigate={ctx.onNavigate} />;
    case 'repo-overview':
      return <RepoOverviewWidget />;
    case 'agent-roster':
      return <AgentRosterWidget />;
    case 'recent-sessions':
      return <RecentSessionsWidget />;
    case 'forge-pulls':
      return <ForgePullsWidget />;
    case 'forge-issues':
      return <ForgeIssuesWidget />;
    case 'forge-runs':
      return <ForgeRunsWidget />;
    case 'monitor-vitals':
      return <MonitorVitalsWidget />;
    case 'notes-recent':
      return <NotesRecentWidget />;
    default:
      return <div className="text-xs text-muted-foreground">Widget unavailable in this app.</div>;
  }
}
