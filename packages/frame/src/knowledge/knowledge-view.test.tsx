// vitest/jsdom: DOM text assertions over a mocked bridge + react-query cache,
// with `KnowledgeCanvas` (real sigma/WebGL) mocked out — jsdom has no WebGL,
// and Theme E's own phase-doc bullet is "no canvas needed to test what a
// filter selects." None of this needs a real browser.
import type { MidniteStudioBridge } from '@midnite/studio-shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeTestHost, render, resetTestHost, TestKnowledgeProviders, testCorpus } from './test-host';
import { useKnowledgeFiltersStore } from './knowledge-filters-store';
import { KNOWLEDGE_SLOW_LOAD_MS, KnowledgeView } from './knowledge-view';

vi.mock('./knowledge-canvas', () => ({
  // Echoes the variant the view hands down, so the seam (view -> canvas) is assertable without WebGL.
  KnowledgeCanvas: ({ rendererVariant }: { rendererVariant: string }) => (
    <div data-testid="knowledge-canvas-stub" data-variant={rendererVariant} />
  ),
}));

vi.mock('./knowledge-node-panel', () => ({
  KnowledgeNodePanel: ({ nodeId }: { nodeId: string }) => (
    <div data-testid="knowledge-node-panel-stub">{nodeId}</div>
  ),
}));

vi.mock('./knowledge-community-panel', () => ({
  KnowledgeCommunityPanel: ({ communityName, members }: { communityName: string; members: unknown[] }) => (
    <div data-testid="knowledge-community-panel-stub">
      {communityName}:{members.length}
    </div>
  ),
}));

function installBridge(overrides: Partial<MidniteStudioBridge['knowledge']>) {
  (window as unknown as { midniteStudio: Partial<MidniteStudioBridge> }).midniteStudio = {
    knowledge: {
      getGraph: vi.fn(),
      getNodeDetail: vi.fn(),
      checkGraph: vi.fn(),
      onLayoutProgress: vi.fn(() => () => {}),
      ...overrides,
    } as unknown as MidniteStudioBridge['knowledge'],
  } as Partial<MidniteStudioBridge>;
}

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <KnowledgeView />
    </QueryClientProvider>,
  );
}

const READY_PAYLOAD = {
  nodes: [
    { id: 'a', label: 'useNow', community: 0, communityName: 'core', fileType: 'code' },
    { id: 'b', label: 'useNowTick', community: 1, communityName: 'edge', fileType: 'code' },
  ],
  links: [
    { source: 'a', target: 'b', relation: 'calls', weight: 1, confidence: 1 },
    { source: 'a', target: 'b', relation: 'imports', weight: 1, confidence: 0.85 },
  ],
  positions: { a: { x: 0, y: 0 }, b: { x: 1, y: 1 } },
  builtAtCommit: 'deadbeef',
  cached: true,
  commitsBehind: 0,
};

describe('KnowledgeView (Phase 87 Themes D, E, F)', () => {
  beforeEach(() => {
    useKnowledgeFiltersStore.setState({
      scopeKey: null,
      filters: {
        query: '',
        footprint: null,
        relations: new Set(['calls']),
        minWeight: 0,
        minConfidence: 0,
        hiddenCommunities: new Set(),
      },
      selectedNodeId: null,
      collapsedCommunities: new Set(),
      flyToNodeId: null,
      communityListMode: 'list',
    });
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
    resetTestHost();
  });

  it('shows a loading state while the graph is being fetched', () => {
    testCorpus.repoId = 'repo:1';
    installBridge({ getGraph: vi.fn().mockReturnValue(new Promise(() => {})) });

    renderView();

    expect(screen.getByText(/reading the knowledge graph/i)).toBeDefined();
  });

  it('renders instructions, not an error, for the un-graphified repo (absent)', async () => {
    testCorpus.repoId = 'repo:1';
    installBridge({ getGraph: vi.fn().mockResolvedValue({ ok: false, kind: 'absent' }) });

    renderView();

    await waitFor(() => expect(screen.getByText(/hasn.t been graphified yet/i)).toBeDefined());
    expect(screen.getByText('pip install graphifyy')).toBeDefined();
    expect(screen.getByText('graphify update .')).toBeDefined();
    expect(screen.queryByText(/error/i)).toBeNull();
  });

  it("shows the host's own empty state for absent when it supplies one, never the graphify instructions", async () => {
    testCorpus.repoId = 'repo:1';
    installBridge({ getGraph: vi.fn().mockResolvedValue({ ok: false, kind: 'absent' }) });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <TestKnowledgeProviders host={makeTestHost({ Absent: () => <p>Write a note first</p> })}>
        <QueryClientProvider client={client}>
          <KnowledgeView />
        </QueryClientProvider>
      </TestKnowledgeProviders>,
      // The default wrapper is replaced by the explicit provider above.
      { wrapper: ({ children }) => <>{children}</> },
    );

    await waitFor(() => expect(screen.getByText('Write a note first')).toBeDefined());
    expect(screen.queryByText(/graphified/i)).toBeNull();
  });

  it('renders malformed distinctly from absent', async () => {
    testCorpus.repoId = 'repo:1';
    installBridge({
      getGraph: vi
        .fn()
        .mockResolvedValue({ ok: false, kind: 'malformed', message: 'not shaped like a graph' }),
    });

    renderView();

    await waitFor(() => expect(screen.getByText(/isn.t a graph/i)).toBeDefined());
    expect(screen.getByText(/not shaped like a graph/)).toBeDefined();
    expect(screen.queryByText(/hasn.t been graphified yet/i)).toBeNull();
  });

  it('renders unreadable with its own message, distinct from absent and malformed', async () => {
    testCorpus.repoId = 'repo:1';
    installBridge({
      getGraph: vi.fn().mockResolvedValue({ ok: false, kind: 'unreadable', message: 'EACCES' }),
    });

    renderView();

    await waitFor(() => expect(screen.getByText(/Can.t read/i)).toBeDefined());
    expect(screen.getByText('EACCES')).toBeDefined();
  });

  it('shows a staleness banner with the real count when commitsBehind is positive', async () => {
    testCorpus.repoId = 'repo:1';
    installBridge({
      getGraph: vi.fn().mockResolvedValue({
        ok: true,
        value: { ...READY_PAYLOAD, nodes: [READY_PAYLOAD.nodes[0]!], links: [], commitsBehind: 5 },
      }),
    });

    renderView();

    await waitFor(() => expect(screen.getByText(/5 commits behind HEAD/)).toBeDefined());
  });

  it('shows no staleness banner when commitsBehind is 0', async () => {
    testCorpus.repoId = 'repo:1';
    installBridge({
      getGraph: vi.fn().mockResolvedValue({
        ok: true,
        value: { ...READY_PAYLOAD, nodes: [], links: [], positions: {}, commitsBehind: 0 },
      }),
    });

    renderView();

    await waitFor(() => expect(screen.getByTestId('knowledge-canvas-stub')).toBeDefined());
    expect(screen.queryByText(/commits behind/)).toBeNull();
  });

  it('shows no staleness banner when commitsBehind could not be determined (null)', async () => {
    testCorpus.repoId = 'repo:1';
    installBridge({
      getGraph: vi.fn().mockResolvedValue({
        ok: true,
        value: { ...READY_PAYLOAD, nodes: [], links: [], positions: {}, commitsBehind: null },
      }),
    });

    renderView();

    await waitFor(() => expect(screen.getByTestId('knowledge-canvas-stub')).toBeDefined());
    expect(screen.queryByText(/commits behind/)).toBeNull();
  });

  it('renders the canvas and filter panel once the graph loads', async () => {
    testCorpus.repoId = 'repo:1';
    installBridge({ getGraph: vi.fn().mockResolvedValue({ ok: true, value: READY_PAYLOAD }) });

    renderView();

    await waitFor(() => expect(screen.getByTestId('knowledge-canvas-stub')).toBeDefined());
    expect(screen.getByLabelText('Search knowledge graph nodes')).toBeDefined();
    // The relation checkbox list, from the fixture's two distinct relations.
    expect(screen.getByText('calls')).toBeDefined();
    expect(screen.getByText('imports')).toBeDefined();
    // Default filter (relations = {'calls'}) shows 1 of 2 fixture edges.
    expect(screen.getByText('1 / 2 edges')).toBeDefined();
  });

  it('opens the node panel once a node is selected in the filters store', async () => {
    testCorpus.repoId = 'repo:1';
    installBridge({ getGraph: vi.fn().mockResolvedValue({ ok: true, value: READY_PAYLOAD }) });

    renderView();
    await waitFor(() => expect(screen.getByTestId('knowledge-canvas-stub')).toBeDefined());

    useKnowledgeFiltersStore.getState().selectNode('a');
    await waitFor(() =>
      expect(screen.getByTestId('knowledge-node-panel-stub').textContent).toBe('a'),
    );
  });

  it('offers a Retry on the error state that re-asks main, so a one-off failure is not pinned for the session', async () => {
    testCorpus.repoId = 'repo:1';
    const getGraph = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, kind: 'error', message: 'worker crashed' })
      .mockResolvedValueOnce({ ok: true, value: READY_PAYLOAD });
    installBridge({ getGraph });

    renderView();

    await waitFor(() => expect(screen.getByText(/couldn.t load the graph/i)).toBeDefined());
    expect(screen.getByText('worker crashed')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(screen.getByTestId('knowledge-canvas-stub')).toBeDefined());
    expect(getGraph).toHaveBeenCalledTimes(2);
  });

  it('shows no Retry while a load is fresh, and offers one once it has run long', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      testCorpus.repoId = 'repo:1';
      installBridge({ getGraph: vi.fn().mockReturnValue(new Promise(() => {})) });

      renderView();

      expect(screen.getByText(/reading the knowledge graph/i)).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(KNOWLEDGE_SLOW_LOAD_MS + 1);
      });

      expect(screen.getByText(/taking longer than usual/i)).toBeDefined();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the community panel, not the node panel, when a community meta-node is selected', async () => {
    testCorpus.repoId = 'repo:1';
    installBridge({ getGraph: vi.fn().mockResolvedValue({ ok: true, value: READY_PAYLOAD }) });

    renderView();
    await waitFor(() => expect(screen.getByTestId('knowledge-canvas-stub')).toBeDefined());

    useKnowledgeFiltersStore.getState().selectNode('community:core');
    await waitFor(() =>
      expect(screen.getByTestId('knowledge-community-panel-stub').textContent).toBe('core:1'),
    );
    expect(screen.queryByTestId('knowledge-node-panel-stub')).toBeNull();
  });

  it('renders resize handle for filters when ready', async () => {
    testCorpus.repoId = 'repo:1';
    installBridge({ getGraph: vi.fn().mockResolvedValue({ ok: true, value: READY_PAYLOAD }) });

    renderView();
    await waitFor(() => expect(screen.getByTestId('knowledge-canvas-stub')).toBeDefined());

    expect(screen.getByLabelText('Resize knowledge graph filters')).toBeDefined();
    expect(screen.queryByLabelText('Resize knowledge graph detail')).toBeNull();
  });

  it('renders resize handle for detail panel when a node or community is selected', async () => {
    testCorpus.repoId = 'repo:1';
    installBridge({ getGraph: vi.fn().mockResolvedValue({ ok: true, value: READY_PAYLOAD }) });

    renderView();
    await waitFor(() => expect(screen.getByTestId('knowledge-canvas-stub')).toBeDefined());

    useKnowledgeFiltersStore.getState().selectNode('a');
    await waitFor(() =>
      expect(screen.getByLabelText('Resize knowledge graph detail')).toBeDefined(),
    );

    useKnowledgeFiltersStore.getState().selectNode(null);
    await waitFor(() =>
      expect(screen.queryByLabelText('Resize knowledge graph detail')).toBeNull(),
    );
  });

  describe('renderer variant seam (Phase 89 Theme K)', () => {
    async function mountReady(variant: string) {
      testCorpus.repoId = 'repo:1';
      useKnowledgeFiltersStore.setState({ rendererVariant: variant });
      installBridge({ getGraph: vi.fn().mockResolvedValue({ ok: true, value: READY_PAYLOAD }) });
      renderView();
      return waitFor(() => screen.getByTestId('knowledge-canvas-stub'));
    }

    it('hands the stored variant to the canvas, and offers the worker-layout row for it', async () => {
      const stub = await mountReady('constellation');
      expect(stub.getAttribute('data-variant')).toBe('constellation');
      expect(screen.getByRole('group', { name: 'Knowledge canvas layout' })).toBeDefined();
    });

    it('hides the layout row for a variant that computes its own layout (Decision 9)', async () => {
      const stub = await mountReady('d3-force');
      expect(stub.getAttribute('data-variant')).toBe('d3-force');
      expect(screen.queryByRole('group', { name: 'Knowledge canvas layout' })).toBeNull();
    });

    it('keeps a stale stored id as the preference and still shows the layout row (registry fallback is Atlas)', async () => {
      await mountReady('some-retired-library');
      expect(useKnowledgeFiltersStore.getState().rendererVariant).toBe('some-retired-library');
      expect(screen.getByRole('group', { name: 'Knowledge canvas layout' })).toBeDefined();
    });

    it('re-renders the canvas with a new variant when the preference changes', async () => {
      const stub = await mountReady('atlas');
      act(() => useKnowledgeFiltersStore.getState().setRendererVariant('orbit'));
      await waitFor(() => expect(stub.getAttribute('data-variant')).toBe('orbit'));
    });
  });
});
