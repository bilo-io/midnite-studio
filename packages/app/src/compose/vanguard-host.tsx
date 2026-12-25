import {
  DEFAULT_LOOPS,
  guardFixPrompt,
  loopEffortArgs,
  loopModelArgs,
  type SecurityFinding,
} from '@midnite/studio-shared';
import type { VanguardFixHandle, VanguardHost } from '@midnite/studio-feature-vanguard/renderer';
import { useCallback, useMemo } from 'react';

import { Tooltip } from '../components/tooltip';
import { recordLoopStart, useLoopRuns } from '../features/loops/use-loop-runs';
import { useAgents } from '../features/terminal/use-agents';
import { useRepos } from '../services/queries';
import { useUiStore } from '../store/ui-store';
import { STUDIO_LOOPS_HOST } from './loops-host';
import { useStudioAgentProfilesForPicker } from './profile-pickers';

const GUARD_DEFAULT = DEFAULT_LOOPS.find((l) => l.id === 'guard') ?? DEFAULT_LOOPS[0]!;

/**
 * Resolve which repository a global Guardian finding targets:
 * 1. Explicit `finding.repoId` matching an open repo
 * 2. Longest open repo path prefix matching any `path` evidence item
 * 3. Active `selectedRepoId`
 */
type TargetRepo = { id: string; path: string };

function resolveTargetRepo(
  finding: SecurityFinding,
  repos: readonly TargetRepo[],
  selectedRepoId: string | null,
): TargetRepo | undefined {
  if (finding.repoId) {
    const direct = repos.find((r) => r.id === finding.repoId);
    if (direct) return direct;
  }
  const pathEvidences = finding.evidence
    .filter((item): item is Extract<SecurityFinding['evidence'][number], { kind: 'path' }> => item.kind === 'path')
    .map((item) => item.path);
  if (pathEvidences.length > 0) {
    let best: TargetRepo | undefined;
    let bestLen = -1;
    for (const repo of repos) {
      const normalized = repo.path.endsWith('/') ? repo.path.slice(0, -1) : repo.path;
      const matched = pathEvidences.some((p) => p === normalized || p.startsWith(`${normalized}/`));
      if (matched && normalized.length > bestLen) {
        best = repo;
        bestLen = normalized.length;
      }
    }
    if (best) return best;
  }
  if (selectedRepoId) {
    return repos.find((r) => r.id === selectedRepoId);
  }
  return undefined;
}

function useStudioFixFinding(finding: SecurityFinding): VanguardFixHandle {
  const repos = useRepos();
  const agents = useAgents();
  const profiles = useStudioAgentProfilesForPicker();
  const selectedRepoId = useUiStore((s) => s.selectedRepoId);
  const selectedWorktreePath = useUiStore((s) => s.selectedWorktreePath);
  const savedAgentId = useUiStore((s) => s.loopAgents.guard);
  const savedProfileId = useUiStore((s) => s.loopAgentProfiles?.guard);
  const model = useUiStore((s) => s.loopModels.guard ?? 'default');
  const effort = useUiStore((s) => s.loopRunOptions.guard?.effort ?? 'default');

  const target = useMemo(() => {
    const repo = resolveTargetRepo(finding, repos.data ?? [], selectedRepoId);
    if (!repo) return null;
    const cwd = repo.id === selectedRepoId && selectedWorktreePath ? selectedWorktreePath : repo.path;
    return { repoId: repo.id, cwd };
  }, [finding, repos.data, selectedRepoId, selectedWorktreePath]);

  const agentId =
    savedAgentId !== undefined && agents.agents.some((a) => a.id === savedAgentId)
      ? savedAgentId
      : GUARD_DEFAULT.agentId;
  const profile = savedProfileId ? profiles?.find((entry) => entry.id === savedProfileId) : undefined;
  const profileDeleted = savedProfileId !== undefined && profiles !== undefined && profile === undefined;
  const agentProfileId = profileDeleted ? undefined : savedProfileId;
  const runAgentId = profile?.baseAgentId ?? agentId;
  const command = agents.agents.find((a) => a.id === runAgentId)?.command ?? runAgentId;

  const fix = useCallback(async (): Promise<{ ok: boolean; message?: string }> => {
    if (!target) {
      return { ok: false, message: 'Select a repository first to fix this finding with an agent.' };
    }
    const composedPrompt = guardFixPrompt(finding);
    const modelArgs = agentProfileId ? [] : loopModelArgs(runAgentId, model);
    const effortArgs = agentProfileId ? [] : loopEffortArgs(runAgentId, effort);
    try {
      const sessionId = await STUDIO_LOOPS_HOST.startAgent({
        repoId: target.repoId,
        cwd: target.cwd,
        title: `${GUARD_DEFAULT.label}: fix`,
        prompt: composedPrompt,
        agentId: runAgentId,
        command,
        extraArgs: [...modelArgs, ...effortArgs],
        loopId: 'guard',
        ...(agentProfileId === undefined ? {} : { agentProfileId }),
        ...(modelArgs.length > 0 ? { loopModel: model } : {}),
        ...(effortArgs.length > 0 ? { loopEffort: effort } : {}),
        autoSend: true,
      });
      void recordLoopStart({
        loopId: 'guard',
        sessionId,
        composedPrompt,
        checkedModifierIds: [],
        findingFingerprint: finding.fingerprint,
        ...(modelArgs.length > 0 ? { model } : {}),
      });
      return {
        ok: true,
        message: 'Started an agent run scoped to this finding. It works on a branch and opens a PR; read it before merging.',
      };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : 'Could not start an agent run for this finding.',
      };
    }
  }, [target, finding, agentProfileId, runAgentId, model, effort, command]);

  if (!target) {
    return {
      canFix: false,
      reason: 'Select a repository first to fix this finding with an agent.',
      fix,
    };
  }
  return { canFix: true, fix };
}

function useStudioFixRuns() {
  return useLoopRuns().data;
}

/**
 * Studio's host adapter for Guardian (`@midnite/studio-feature-vanguard`): wires "Fix with agent"
 * into Studio's agent runner + shared Guard loop run ledger, and supplies Studio's portalled Tooltip.
 */
export const STUDIO_VANGUARD_HOST: VanguardHost = {
  useFixFinding: useStudioFixFinding,
  useFixRuns: useStudioFixRuns,
  Tooltip,
};
