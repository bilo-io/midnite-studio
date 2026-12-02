import { useState } from 'react';

import { createFrameChrome, FrameChromeProvider, type GitMultiSelectProps, type GitTooltipProps } from '@midnite/studio-frame';
import { BUILTIN_AGENTS, type MidniteStudioBridge, type RunDetail, type RunListItem, type RunsListResult } from '@midnite/studio-shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SessionsHostProvider, type SessionsHost, type SessionsRunsPort } from './host';
import { SessionsView } from './sessions-view';

/**
 * Runs tab (Phase 94 Theme D) — jsdom: the tab sits beside Sessions and Audit, lists the merged ledgers,
 * sends the filters as the query, tells its two empty states apart, opens each row's origin and shows a
 * run's prompt, verdict and commits.
 */

const Tooltip = ({ children }: GitTooltipProps) => <span>{children}</span>;
const MultiSelectMenu = ({ label }: GitMultiSelectProps) => <button type="button">{label}</button>;

const run = (over: Partial<RunListItem> & Pick<RunListItem, 'id' | 'kind'>): RunListItem => ({
  repoId: 'repo:/dev/app',
  cwd: '/dev/app',
  label: over.id,
  startedAt: Date.now() - 60_000,
  endedAt: Date.now() - 30_000,
  status: 'exited',
  exitCode: 0,
  ...over,
});

const ROWS: RunListItem[] = [
  run({
    id: 'loop-1',
    kind: 'loop',
    label: 'Guard',
    skillId: 'loopGuard',
    sourceId: 'guard',
    sessionId: 'sess-loop',
    verdict: {
      checkedAt: 1,
      suiteId: 'vitest:app',
      outcome: 'fail',
      passed: 3,
      failed: 1,
      skipped: 0,
      durationMs: 10,
      failures: [{ name: 'adds numbers', file: 'src/a.test.ts', message: 'expected 2' }],
    },
  }),
  run({ id: 'council-1', kind: 'council', label: 'Should we ship?', sourceId: 'c1', repoId: null, cwd: null }),
  run({ id: 'sess-1', kind: 'session', label: 'claude', sessionId: 'sess-1' }),
];

function mockBridge(list: (req: unknown) => RunsListResult, detail?: RunDetail) {
  const listFn = vi.fn(async (req: unknown) => ({ ok: true as const, value: list(req) }));
  const getFn = vi.fn(async () =>
    detail ? { ok: true as const, value: detail } : { ok: false as const, kind: 'error' as const, message: 'gone' },
  );
  (window as unknown as { midniteStudio?: Partial<MidniteStudioBridge> }).midniteStudio = {
    runs: { list: listFn, get: getFn, onChanged: () => () => undefined },
  } as unknown as MidniteStudioBridge;
  return { listFn, getFn };
}

function renderView(port: Partial<SessionsRunsPort> = {}, withRuns = true) {
  const runsPort: SessionsRunsPort = {
    useActiveRepoId: () => 'repo:/dev/app',
    useRepoNames: () => new Map([['repo:/dev/app', 'app']]),
    openLoop: vi.fn(),
    openCouncil: vi.fn(),
    ...port,
  };
  let closedId: string | null = null;
  function Wrapper() {
    const [selectedClosed, setSelectedClosed] = useState<string | null>(null);
    const host: SessionsHost = {
      useLiveSessions: () => [],
      useLiveStatus: () => ({ connectionState: 'open', activity: undefined, agentId: undefined }),
      useAgents: () => [...BUILTIN_AGENTS],
      useSelection: () => ({
        closedId: selectedClosed,
        selectClosed: (id) => {
          closedId = id;
          setSelectedClosed(id);
        },
        liveId: null,
        selectLive: () => undefined,
      }),
      useListWidth: () => ({ size: 280, setSize: () => {}, initial: 280, min: 200, max: 480 }),
      LivePane: () => <div />,
      useCascadeReveal: () => ({ active: false, styleFor: () => ({}) }),
      useRevealCount: () => 0,
      resolveAgentIcon: () => () => <span />,
      Tooltip,
      MultiSelectMenu,
      AuditPane: () => <div data-testid="fake-audit" />,
      ...(withRuns ? { runs: runsPort } : {}),
    };
    const kit = createFrameChrome();
    const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    return (
      <QueryClientProvider client={client}>
        <FrameChromeProvider chrome={kit.chrome}>
          <SessionsHostProvider host={host}>
            <SessionsView />
          </SessionsHostProvider>
        </FrameChromeProvider>
      </QueryClientProvider>
    );
  }
  render(<Wrapper />);
  return { runsPort, closedId: () => closedId };
}

afterEach(() => {
  cleanup();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
});

describe('Runs tab (Phase 94 Theme D)', () => {
  it('sits between Sessions and Audit, and Sessions stays the default tab', () => {
    mockBridge(() => ({ runs: ROWS, total: 3 }));
    renderView();
    const tabs = within(screen.getByRole('navigation', { name: 'Sessions views' })).getAllByRole('button');
    expect(tabs.map((t) => t.textContent)).toEqual(['Sessions', 'Runs', 'Audit']);
    expect(screen.getByTestId('sessions-tab-sessions').getAttribute('aria-current')).toBe('page');
    expect(screen.queryByTestId('runs-tab')).toBeNull();
  });

  it('is absent for an app with no runs port — the tab strip is exactly as before', () => {
    mockBridge(() => ({ runs: [], total: 0 }));
    renderView({}, false);
    const tabs = within(screen.getByRole('navigation', { name: 'Sessions views' })).getAllByRole('button');
    expect(tabs.map((t) => t.textContent)).toEqual(['Sessions', 'Audit']);
  });

  it('lists every ledger scoped to the active repo, and sends the filters as the query', async () => {
    const { listFn } = mockBridge(() => ({ runs: ROWS, total: 3 }));
    renderView();
    fireEvent.click(screen.getByTestId('sessions-tab-runs'));
    await waitFor(() => expect(screen.getAllByTestId('runs-row')).toHaveLength(3));
    expect(listFn).toHaveBeenLastCalledWith({ repoId: 'repo:/dev/app', verdict: 'all' });
    expect(screen.getByText('Unknown repo')).toBeTruthy();
    expect(screen.getAllByText('app').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByTestId('runs-verdict-filter'), { target: { value: 'red' } });
    fireEvent.change(screen.getByTestId('runs-skill-filter'), { target: { value: 'loopGuard' } });
    fireEvent.click(screen.getByTestId('runs-all-repos'));
    await waitFor(() => expect(listFn).toHaveBeenLastCalledWith({ repoId: undefined, verdict: 'red', skillId: 'loopGuard' }));
  });

  it('says "no runs yet" when every ledger is empty', async () => {
    mockBridge(() => ({ runs: [], total: 0 }));
    renderView();
    fireEvent.click(screen.getByTestId('sessions-tab-runs'));
    expect(await screen.findByTestId('runs-empty-none')).toBeTruthy();
    expect(screen.queryByTestId('runs-empty-filtered')).toBeNull();
  });

  it('says "no runs match" when runs exist but the filters hide them, and clears back to every run', async () => {
    const { listFn } = mockBridge(() => ({ runs: [], total: 5 }));
    renderView();
    fireEvent.click(screen.getByTestId('sessions-tab-runs'));
    expect(await screen.findByTestId('runs-empty-filtered')).toBeTruthy();
    fireEvent.click(screen.getByTestId('runs-clear-filters'));
    await waitFor(() => expect(listFn).toHaveBeenLastCalledWith({ repoId: undefined, verdict: 'all' }));
  });

  it('links each row back to its origin', async () => {
    mockBridge(() => ({ runs: ROWS, total: 3 }));
    const { runsPort, closedId } = renderView();
    fireEvent.click(screen.getByTestId('sessions-tab-runs'));
    const rows = await screen.findAllByTestId('runs-row');
    fireEvent.click(within(rows[0]!).getByTestId('runs-row-origin'));
    expect(runsPort.openLoop).toHaveBeenCalledWith('guard');
    fireEvent.click(within(rows[1]!).getByTestId('runs-row-origin'));
    expect(runsPort.openCouncil).toHaveBeenCalledWith({ councilId: 'c1', runId: 'council-1' });
    fireEvent.click(within(rows[2]!).getByTestId('runs-row-origin'));
    expect(closedId()).toBe('sess-1');
    expect(screen.getByTestId('sessions-tab-sessions').getAttribute('aria-current')).toBe('page');
  });

  it('a key on the origin button does not select the row', async () => {
    mockBridge(() => ({ runs: ROWS, total: 3 }));
    renderView();
    fireEvent.click(screen.getByTestId('sessions-tab-runs'));
    const rows = await screen.findAllByTestId('runs-row');
    fireEvent.keyDown(within(rows[0]!).getByTestId('runs-row-origin'), { key: 'Enter' });
    expect(rows[0]!.getAttribute('aria-pressed')).toBe('false');
    fireEvent.keyDown(rows[0]!, { key: 'Enter' });
    expect(rows[0]!.getAttribute('aria-pressed')).toBe('true');
  });

  it('opens a run’s detail: prompt, verdict with failures, and a purged session said plainly', async () => {
    const { getFn } = mockBridge(() => ({ runs: ROWS, total: 3 }), {
      run: ROWS[0]!,
      prompt: '/midnite-guard sweep the repo',
      commits: { state: 'purged' },
    });
    renderView();
    fireEvent.click(screen.getByTestId('sessions-tab-runs'));
    fireEvent.click((await screen.findAllByTestId('runs-row'))[0]!);
    expect(await screen.findByTestId('runs-detail-prompt')).toHaveProperty('textContent', '/midnite-guard sweep the repo');
    expect(getFn).toHaveBeenCalledWith({ kind: 'loop', id: 'loop-1' });
    expect(within(screen.getByTestId('runs-detail-failures')).getByText('adds numbers')).toBeTruthy();
    const note = screen.getByTestId('runs-detail-commits-note');
    expect(note.getAttribute('data-state')).toBe('purged');
    expect(note.textContent).toContain('Session transcript purged');
  });

  it('lists the commits a run produced', async () => {
    mockBridge(() => ({ runs: ROWS, total: 3 }), {
      run: ROWS[2]!,
      commits: {
        state: 'found',
        commits: [
          {
            sha: 'abcdef1234567',
            parents: [],
            authorName: 'a',
            authorEmail: 'a@b',
            authorDate: 1,
            committerDate: 1,
            subject: 'fix: the thing',
            refs: [],
            coAuthors: [],
            sessionTrailers: [],
          },
        ],
      },
    });
    renderView();
    fireEvent.click(screen.getByTestId('sessions-tab-runs'));
    fireEvent.click((await screen.findAllByTestId('runs-row'))[2]!);
    const commits = await screen.findByTestId('runs-detail-commits');
    expect(commits.textContent).toContain('abcdef1');
    expect(commits.textContent).toContain('fix: the thing');
  });

  describe('run footprint on the knowledge graph (Phase 94 Theme G)', () => {
    const COMMIT = {
      sha: 'abcdef1234567',
      parents: [],
      authorName: 'a',
      authorEmail: 'a@b',
      authorDate: 1,
      committerDate: 1,
      subject: 'fix: the thing',
      refs: [],
      coAuthors: [],
      sessionTrailers: [],
    };
    const FOOTPRINT = {
      repoId: 'repo:/dev/app',
      builtAtCommit: 'b'.repeat(40),
      commitCount: 1,
      commitsSkipped: 0,
      nodeIds: ['n1'],
      nodeIdsTruncated: false,
      matchedPathCount: 1,
      unmatchedPathCount: 1,
      unmatchedPaths: ['src/new.ts'],
    };

    function withFootprint(answer: { ok: true; value: typeof FOOTPRINT } | { ok: false; kind: 'error'; message: string }) {
      mockBridge(() => ({ runs: ROWS, total: 3 }), { run: ROWS[2]!, commits: { state: 'found', commits: [COMMIT] } });
      const footprint = vi.fn(async () => answer);
      (window as unknown as { midniteStudio: { runs: Record<string, unknown> } }).midniteStudio.runs['footprint'] = footprint;
      return footprint;
    }

    it('hands the footprint to the app for the canvas', async () => {
      const footprintFn = withFootprint({ ok: true, value: FOOTPRINT });
      const showFootprint = vi.fn();
      renderView({ showFootprint });
      fireEvent.click(screen.getByTestId('sessions-tab-runs'));
      fireEvent.click((await screen.findAllByTestId('runs-row'))[2]!);
      fireEvent.click(await screen.findByTestId('runs-detail-footprint'));
      await waitFor(() => expect(showFootprint).toHaveBeenCalledWith(ROWS[2], FOOTPRINT));
      expect(footprintFn).toHaveBeenCalledWith({ kind: 'session', id: 'sess-1' });
    });

    it('says why when there is no graph, and offers nothing without the port', async () => {
      withFootprint({ ok: false, kind: 'error', message: 'run `graphify update .`' });
      renderView({ showFootprint: vi.fn() });
      fireEvent.click(screen.getByTestId('sessions-tab-runs'));
      fireEvent.click((await screen.findAllByTestId('runs-row'))[2]!);
      fireEvent.click(await screen.findByTestId('runs-detail-footprint'));
      expect((await screen.findByTestId('runs-detail-footprint-error')).textContent).toContain('graphify update .');
      cleanup();

      withFootprint({ ok: true, value: FOOTPRINT });
      renderView();
      fireEvent.click(screen.getByTestId('sessions-tab-runs'));
      fireEvent.click((await screen.findAllByTestId('runs-row'))[2]!);
      await screen.findByTestId('runs-detail-commits');
      expect(screen.queryByTestId('runs-detail-footprint')).toBeNull();
    });
  });
});
