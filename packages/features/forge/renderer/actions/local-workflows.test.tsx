import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ActLogEvent, MidniteStudioBridge } from '@midnite/studio-shared';

import { LocalWorkflows } from './local-workflows';

// vitest/jsdom: DOM text and roles only; no real browser capability is needed.

const WORKFLOWS = [
  {
    file: '.github/workflows/ci.yml',
    name: 'CI',
    jobs: [
      { id: 'build', name: 'Build', runsOn: ['ubuntu-latest'], needs: [] },
      { id: 'e2e', name: 'E2E', runsOn: ['macos-14'], needs: [], skip: 'macos' as const },
    ],
  },
];

function install(over: { act?: boolean; running?: boolean } = {}) {
  let onLog: (e: ActLogEvent) => void = () => undefined;
  let finish: (v: unknown) => void = () => undefined;
  const act = {
    status: vi.fn(async () => ({
      ok: true,
      value: { act: { found: over.act ?? true }, runtime: { found: true, running: over.running ?? true } },
    })),
    workflows: vi.fn(async () => ({ ok: true, value: { workflows: WORKFLOWS } })),
    run: vi.fn((req: { runId?: string }) => new Promise((r) => (finish = r)).then((v) => ({ ...(v as object), runId: req.runId }))),
    cancel: vi.fn(async () => ({ ok: true })),
    onLog: vi.fn((h: (e: ActLogEvent) => void) => {
      onLog = h;
      return () => undefined;
    }),
  };
  (window as unknown as { midniteStudio: Partial<MidniteStudioBridge> }).midniteStudio = { act } as unknown as Partial<MidniteStudioBridge>;
  return { act, log: (e: ActLogEvent) => onLog(e), finish: (v: unknown) => finish(v) };
}

const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LocalWorkflows repoId="r1" />
    </QueryClientProvider>,
  );

describe('LocalWorkflows', () => {
  beforeEach(() => vi.stubGlobal('crypto', { randomUUID: () => 'run-1' }));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
  });

  it('is collapsed and asks nothing until opened', () => {
    const { act } = install();
    mount();
    expect(act.status).not.toHaveBeenCalled();
    expect(screen.queryByText('CI')).toBeNull();
  });

  it('lists jobs, marks the macOS job and offers Run only on the runnable one', async () => {
    install();
    mount();
    fireEvent.click(screen.getByText('Run workflows here'));
    await screen.findByText('Build');
    expect(screen.getByText('macOS: not runnable here')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Run (Build|E2E) here$/ })).toHaveLength(1);
  });

  it('streams a run: output lines, then the final outcome', async () => {
    const { act, log, finish } = install();
    mount();
    fireEvent.click(screen.getByText('Run workflows here'));
    const run = await screen.findByRole('button', { name: 'Run Build here' });
    await waitFor(() => expect(run.hasAttribute('disabled')).toBe(false));
    fireEvent.click(run);
    await waitFor(() => expect(act.run).toHaveBeenCalledWith({ repoId: 'r1', workflow: '.github/workflows/ci.yml', job: 'build', runId: 'run-1' }));
    log({ runId: 'run-1', stream: 'stdout', line: 'step one' });
    await screen.findByText('step one');
    finish({ ok: true, value: { exitCode: 0, cancelled: false, durationMs: 5 } });
    await screen.findByText('Passed.');
  });

  it('says what is missing and disables Run when act is absent', async () => {
    install({ act: false });
    mount();
    fireEvent.click(screen.getByText('Run workflows here'));
    await screen.findByText(/not installed/);
    expect(screen.getByRole('button', { name: 'Run Build here' }).hasAttribute('disabled')).toBe(true);
  });
});
