// Vitest/jsdom: store transitions only, no browser capability needed.
import { useKnowledgeFiltersStore } from '@midnite/studio-frame';
import type { RunListItem } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import { appQueryClient } from '../services/query-client';
import { keys } from '../services/queries';
import { useUiStore } from '../store/ui-store';
import { STUDIO_SESSIONS_HOST } from './sessions-host';

/** Phase 94 Theme G: "Show on knowledge graph" lands on the run's repo with its footprint lit. */
describe('STUDIO_SESSIONS_HOST.runs.showFootprint', () => {
  it('selects the run’s repo, sets the canvas footprint and opens Knowledge', () => {
    appQueryClient.setQueryData(keys.repos, [{ id: 'repo:/dev/app', path: '/dev/app', name: 'app', headRef: 'main', worktrees: [] }]);
    useUiStore.getState().selectRepo(null);
    const run = { id: 's1', kind: 'session', label: 'claude: fix login' } as RunListItem;

    STUDIO_SESSIONS_HOST.runs.showFootprint(run, {
      repoId: 'repo:/dev/app',
      builtAtCommit: 'b'.repeat(40),
      commitCount: 2,
      commitsSkipped: 0,
      nodeIds: ['n1', 'n2'],
      nodeIdsTruncated: false,
      matchedPathCount: 1,
      unmatchedPathCount: 1,
      unmatchedPaths: ['src/new.ts'],
    });

    expect(useUiStore.getState().selectedRepoId).toBe('repo:/dev/app');
    expect(useUiStore.getState().activeView).toBe('knowledge');
    const { scopeKey, filters } = useKnowledgeFiltersStore.getState();
    expect(scopeKey).toBe('repo:/dev/app');
    expect(filters.footprint).toMatchObject({ label: 'claude: fix login', unmatchedPathCount: 1 });
    expect([...filters.footprint!.nodeIds]).toEqual(['n1', 'n2']);
  });
});
