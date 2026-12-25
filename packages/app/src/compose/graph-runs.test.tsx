import type { MidniteStudioBridge, Workflow } from '@midnite/studio-shared';
import { WorkflowsView } from '@midnite/studio-feature-workflows/renderer/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogHost } from '../components/dialog-host';
import { useUiStore } from '../store/ui-store';
import { useRunningGraphRuns } from './graph-runs';
import { render } from './workflows/render-with-studio';

const graph: Workflow = {
  id: 'w1',
  name: 'Fetch and log',
  nodes: [{ id: 'n1', kind: 'delay', label: 'Wait', x: 0, y: 0, config: { ms: 0 } }],
  edges: [],
  createdAt: 1,
  updatedAt: 1,
} as Workflow;

const run = vi.fn();

function Queries({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {children}
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  run.mockReset().mockResolvedValue({ ok: false, kind: 'error', message: 'stub' });
  const runs = [{ id: 'r1', status: 'running' }, { id: 'r2', status: 'completed' }];
  (window as unknown as { midniteStudio: unknown }).midniteStudio = {
    workflow: {
      list: vi.fn().mockResolvedValue({ workflows: [graph] }),
      save: vi.fn().mockResolvedValue({ ok: true, value: graph }),
      run,
      runs: { list: vi.fn().mockResolvedValue({ runs }), get: vi.fn(async () => ({ run: null })) },
      onRunChanged: vi.fn(() => () => {}),
    } as unknown as MidniteStudioBridge['workflow'],
  };
});

afterEach(() => {
  cleanup();
  useUiStore.setState({ selectedRepoId: null, selectedWorktreePath: null });
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
  vi.unstubAllGlobals();
});

describe('graph runs in Studio', () => {
  it('Run works in the repository and worktree selected in the app', async () => {
    useUiStore.setState({ selectedRepoId: 'repo-1', selectedWorktreePath: '/repos/one-wt' });
    render(
      <Queries>
        <DialogHost>
          <WorkflowsView />
        </DialogHost>
      </Queries>,
    );
    fireEvent.click(await screen.findByText('Fetch and log'));
    fireEvent.click(await screen.findByRole('button', { name: 'Run' }));
    await waitFor(() =>
      expect(run).toHaveBeenCalledWith({ workflowId: 'w1', repoId: 'repo-1', worktreePath: '/repos/one-wt' }),
    );
  }, 15_000);

  it('reports only the runs still going', async () => {
    const { result } = renderHook(() => useRunningGraphRuns([{ workflowId: 'w1' }, { workflowId: 'w1' }]), {
      wrapper: Queries,
    });
    await waitFor(() => expect([...result.current]).toEqual(['r1']));
  });
});
