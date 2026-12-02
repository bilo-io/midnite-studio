import { useEffect } from 'react';

import {
  RUNS_LIST_MAX_LIMIT,
  skillOutcomeTally,
  type AgentCommandId,
  type KnownSkill,
  type RunListItem,
} from '@midnite/studio-shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { bridge } from '../../../services/bridge';

/**
 * Per-skill run tally for the agent settings page's Skills section (Phase 94 Theme F).
 *
 * A count, never a score: "11 runs · 8 green · 2 red · 1 unchecked". Two runs of a skill is not a
 * measurement, and a percentage over two runs would read as one. `unchecked` is every run that did not
 * come back green or red — never checked, or checked with no suite to run (`unavailable`).
 */
export interface SkillRunSummary {
  runs: number;
  green: number;
  red: number;
  unchecked: number;
}

/** One summary per skill that has at least one run. A skill with none is absent, not zero. */
export function summariseSkillRuns(
  runs: readonly Pick<RunListItem, 'skillId' | 'verdict'>[],
): Map<AgentCommandId, SkillRunSummary> {
  const counts = new Map<AgentCommandId, number>();
  for (const run of runs) {
    if (run.skillId) counts.set(run.skillId, (counts.get(run.skillId) ?? 0) + 1);
  }
  const tally = skillOutcomeTally(runs);
  const out = new Map<AgentCommandId, SkillRunSummary>();
  for (const [id, total] of counts) {
    const { pass, fail } = tally.get(id) ?? { pass: 0, fail: 0 };
    out.set(id, { runs: total, green: pass, red: fail, unchecked: total - pass - fail });
  }
  return out;
}

/** "11 runs · 8 green · 2 red · 1 unchecked"; zero parts are left out. Undefined summary: no runs yet. */
export function formatSkillTally(summary: SkillRunSummary | undefined): string {
  if (!summary || summary.runs === 0) return 'No runs yet';
  const parts = [`${summary.runs} ${summary.runs === 1 ? 'run' : 'runs'}`];
  if (summary.green > 0) parts.push(`${summary.green} green`);
  if (summary.red > 0) parts.push(`${summary.red} red`);
  if (summary.unchecked > 0) parts.push(`${summary.unchecked} unchecked`);
  return parts.join(' · ');
}

/**
 * The slash commands a skill field names that no skill file the app can see answers to — a repo,
 * bundled or `~/.claude` skill. A hint, never a validation error: a built-in command (`/loop`) or a
 * skill outside those folders is a legitimate configuration the app cannot tell from a typo. Empty
 * until the known-skill list has loaded, so a slow read never flags everything.
 */
export function unresolvedSlashCommands(value: string, known: readonly Pick<KnownSkill, 'name'>[]): string[] {
  if (known.length === 0) return [];
  const names = new Set(known.map((skill) => skill.name.toLowerCase()));
  const out: string[] = [];
  for (const token of value.trim().split(/\s+/)) {
    if (!token.startsWith('/') || token.length < 2) continue;
    if (!names.has(token.slice(1).toLowerCase()) && !out.includes(token)) out.push(token);
  }
  return out;
}

const RUNS_KEY = ['runs', 'skill-tally'] as const;

/** Every run the ledgers hold (newest first, up to the list cap), refreshed when main says one changed. */
export function useSkillRunSummaries(): { summaries: Map<AgentCommandId, SkillRunSummary>; ready: boolean } {
  const client = useQueryClient();
  useEffect(() => {
    const api = bridge();
    if (!api?.runs) return;
    return api.runs.onChanged(() => {
      void client.invalidateQueries({ queryKey: RUNS_KEY });
    });
  }, [client]);
  const { data } = useQuery({
    queryKey: RUNS_KEY,
    queryFn: async () => {
      const result = await bridge()?.runs?.list({ limit: RUNS_LIST_MAX_LIMIT });
      return result?.ok ? summariseSkillRuns(result.value.runs) : null;
    },
    staleTime: 0,
  });
  return { summaries: data ?? new Map(), ready: data !== undefined && data !== null };
}

/** The tally line under a skill field; the empty state is its own wording, never "0 runs". */
export function SkillRunTally({ summary, ready }: { summary: SkillRunSummary | undefined; ready: boolean }) {
  if (!ready) return null;
  return (
    <p
      data-testid="skill-run-tally"
      className={`text-[11px] ${summary ? 'text-foreground' : 'italic text-muted-foreground'}`}
    >
      {formatSkillTally(summary)}
    </p>
  );
}
