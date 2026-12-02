// vitest/jsdom: which row is current and what a click stores — no browser capability needed.
import type { ForgeRun } from '@midnite/studio-shared';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useActionsStore } from '../stores/actions-store';
import { renderWithForgeHost } from '../test-host';
import { RunList } from './run-list';

afterEach(cleanup);
beforeEach(() => useActionsStore.setState({ selectedRun: {}, selectedRunHost: {}, selectedJob: {} }));

const run = (title: string, host: string, kind: 'github' | 'forgejo'): ForgeRun =>
  ({
    id: '42',
    name: 'CI',
    status: 'completed',
    conclusion: 'success',
    headBranch: 'main',
    headSha: 'a'.repeat(40),
    createdAt: '2026-12-01T10:00:00Z',
    url: `https://${host}/r/42`,
    event: 'push',
    workflowId: '1',
    workflowName: 'CI',
    startedAt: null,
    updatedAt: null,
    displayTitle: title,
    number: 1,
    attempt: 1,
    forge: { kind, host },
  }) as ForgeRun;

const RUNS = [run('on github', 'github.com', 'github'), run('on the local forge', '127.0.0.1:3000', 'forgejo')];

describe('RunList with two forges (Phase 119 F)', () => {
  it('marks only the run on the selected forge as current, and stores the forge on click', () => {
    renderWithForgeHost(<RunList repoId="repo-1" runs={RUNS} selectedRunId="42" selectedRunHost="127.0.0.1:3000" now={Date.parse('2026-12-01T11:00:00Z')} />);
    const current = document.querySelectorAll('[aria-current="true"]');
    expect(current).toHaveLength(1);
    expect(current[0]!.textContent).toMatch(/on the local forge/);

    fireEvent.click(screen.getByText('on github'));
    expect(useActionsStore.getState().selectedRun['repo-1']).toBe('42');
    expect(useActionsStore.getState().selectedRunHost['repo-1']).toBe('github.com');
  });

  it('a selection with no forge clears the stored one', () => {
    useActionsStore.getState().selectRun('repo-1', '42', '127.0.0.1:3000');
    useActionsStore.getState().selectRun('repo-1', '7');
    expect(useActionsStore.getState().selectedRunHost['repo-1']).toBeUndefined();
  });
});
