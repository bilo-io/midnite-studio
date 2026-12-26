import { cleanup, screen, waitFor } from '@testing-library/react';
import type { RunListItem } from '@midnite/studio-shared';
import { afterEach, describe, expect, it } from 'vitest';

import { DEFAULT_AGENT_SKILLS } from '@midnite/studio-frame';
import { useUiStore } from '../../../store/ui-store';
import { fixtures } from '../../../../test-support/fixtures';
import { renderView } from '../../../../test-support/render';
import { AGENT_COMMANDS } from '../../agent/agent-commands';
import { AgentPage } from './agent-page';
import { formatSkillTally, summariseSkillRuns, unresolvedSlashCommands } from './skill-run-tally';

/** vitest/jsdom: pure tally + hint logic, and the rows as the agent page renders them. */

afterEach(cleanup);

const verdict = (outcome: 'pass' | 'fail' | 'unavailable'): NonNullable<RunListItem['verdict']> => ({ checkedAt: 1, suiteId: 's', outcome, passed: 0, failed: 0, skipped: 0, durationMs: 1, failures: [] });

const run = (id: string, skillId: RunListItem['skillId'], outcome?: 'pass' | 'fail' | 'unavailable'): RunListItem => ({
  id,
  kind: 'loop',
  repoId: 'r',
  cwd: '/r',
  label: id,
  startedAt: 1,
  status: 'exited',
  skillId,
  ...(outcome ? { verdict: verdict(outcome) } : {}),
});

describe('summariseSkillRuns / formatSkillTally', () => {
  it('a mixed skill reads as a count', () => {
    const runs = [
      ...Array.from({ length: 8 }, (_, i) => run(`p${i}`, 'prReview', 'pass')),
      run('f1', 'prReview', 'fail'),
      run('f2', 'prReview', 'fail'),
      run('u1', 'prReview'),
    ];
    const summary = summariseSkillRuns(runs).get('prReview');
    expect(formatSkillTally(summary)).toBe('11 runs · 8 green · 2 red · 1 unchecked');
  });

  it('an unchecked-only skill is not red and not green', () => {
    const summary = summariseSkillRuns([run('a', 'triage'), run('b', 'triage', 'unavailable')]).get('triage');
    expect(summary).toEqual({ runs: 2, green: 0, red: 0, unchecked: 2 });
    expect(formatSkillTally(summary)).toBe('2 runs · 2 unchecked');
  });

  it('a skill with no runs is an empty state, never a zero', () => {
    const map = summariseSkillRuns([run('a', 'triage')]);
    expect(map.has('prReview')).toBe(false);
    expect(formatSkillTally(map.get('prReview'))).toBe('No runs yet');
  });

  it('runs without a skill id are ignored; one run is singular', () => {
    const map = summariseSkillRuns([run('a', undefined, 'pass'), run('b', 'refine', 'pass')]);
    expect([...map.keys()]).toEqual(['refine']);
    expect(formatSkillTally(map.get('refine'))).toBe('1 run · 1 green');
  });
});

describe('unresolvedSlashCommands', () => {
  const known = [{ name: 'midnite-build' }, { name: 'Midnite-Plan' }];
  it('flags a slash command no known skill answers to, and only that', () => {
    expect(unresolvedSlashCommands('/loop /midnite-build', known)).toEqual(['/loop']);
    expect(unresolvedSlashCommands('/midnite-plan', known)).toEqual([]);
  });
  it('flags nothing before the known list has loaded, or for plain prose', () => {
    expect(unresolvedSlashCommands('/loop', [])).toEqual([]);
    expect(unresolvedSlashCommands('review the diff', known)).toEqual([]);
  });
});

describe('Skills rows on the agent page', () => {
  it('shows the tally by id, the empty state, and a hint on /loop only', async () => {
    renderView(<AgentPage />, {
      fixtures: {
        ...fixtures,
        knownSkills: [
          ...new Set(Object.values(DEFAULT_AGENT_SKILLS).flatMap((v) => v.split(/\s+/).filter((t) => t.startsWith('/') && t !== '/loop'))),
        ].map((t) => ({ name: t.slice(1), source: 'repo' as const })),
        runs: [run('a', 'execBacklog', 'pass'), run('b', 'execBacklog', 'fail'), run('c', 'execBacklog')],
      },
    });
    const tallies = await screen.findAllByTestId('skill-run-tally');
    const texts = tallies.map((el) => el.textContent);
    expect(texts).toContain('3 runs · 1 green · 1 red · 1 unchecked');
    expect(texts).toContain('No runs yet');
    await waitFor(() => expect(screen.getAllByTestId('skill-unresolved-hint').length).toBeGreaterThan(0));
    const hints = screen.getAllByTestId('skill-unresolved-hint');
    expect(hints.every((el) => el.textContent?.startsWith('/loop '))).toBe(true);
  });

  it('keeps a renamed command\'s tally on its own row: the count follows the id, the label does not move', async () => {
    useUiStore.getState().setAgentSkill('execBacklog', '/my-own-build');
    renderView(<AgentPage />, { fixtures: { ...fixtures, runs: [run('a', 'execBacklog', 'pass')] } });
    const field = await screen.findByDisplayValue('/my-own-build');
    const label = AGENT_COMMANDS.find((c) => c.id === 'execBacklog')!.label;
    expect(field.getAttribute('aria-label')).toBe(`Skill for ${label}`);
    await waitFor(() => expect(screen.getAllByTestId('skill-run-tally').map((el) => el.textContent)).toContain('1 run · 1 green'));
    useUiStore.getState().setAgentSkill('execBacklog', DEFAULT_AGENT_SKILLS.execBacklog);
  });
});
