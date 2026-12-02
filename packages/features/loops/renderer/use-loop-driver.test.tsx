import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { LoopDriverIterationEvent, LoopDriverState } from '@midnite/studio-shared';

import { createDefaultLoopsHost } from './default-host';
import { setActiveLoopsHost } from './host';
import { loopDriverSummary } from './loop-driver-controls';
import { useLoopDriverHost } from './use-loop-driver';

/**
 * Phase 94 Theme C, the renderer half: the session host starts each iteration
 * main asks for as a fresh `startAgent` session and records it in the ledger.
 */
let onIteration: ((event: LoopDriverIterationEvent) => void) | null = null;
const loopRunsStart = vi.fn(async () => ({ ok: true }));

vi.mock('@midnite/studio-frame', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@midnite/studio-frame')>()),
  bridge: () => ({
    loopDriver: {
      onIteration: (handler: (event: LoopDriverIterationEvent) => void) => {
        onIteration = handler;
        return () => {
          onIteration = null;
        };
      },
    },
    loopRuns: { start: loopRunsStart },
  }),
}));

afterEach(() => {
  setActiveLoopsHost(null);
  vi.clearAllMocks();
});

const event: LoopDriverIterationEvent = {
  loopId: 'automate',
  repoId: 'repo-1',
  cwd: '/repo',
  title: 'Automate',
  prompt: '/midnite-build\n\nThe last iteration’s check failed',
  checkedModifierIds: ['routine'],
  agentId: 'claude',
  command: 'claude',
  extraArgs: ['--model', 'opus'],
  model: 'opus-5',
  verifySuiteId: 'app::test',
};

describe('useLoopDriverHost', () => {
  it('starts each iteration as a fresh session and records it with its Check', async () => {
    const startAgent = vi.fn(async () => 'session-2');
    setActiveLoopsHost(createDefaultLoopsHost('studio', { startAgent }));
    const { unmount } = renderHook(() => useLoopDriverHost());
    onIteration?.(event);
    await waitFor(() => expect(loopRunsStart).toHaveBeenCalled());
    expect(startAgent).toHaveBeenCalledWith(
      expect.objectContaining({ loopId: 'automate', prompt: event.prompt, extraArgs: ['--model', 'opus'], autoSend: true }),
    );
    expect(loopRunsStart).toHaveBeenCalledWith({
      loopId: 'automate',
      sessionId: 'session-2',
      composedPrompt: event.prompt,
      checkedModifierIds: ['routine'],
      model: 'opus-5',
      repoId: 'repo-1',
      verifySuiteId: 'app::test',
    });
    unmount();
    expect(onIteration).toBeNull();
  });

  it('records nothing when the host refuses the session', async () => {
    const startAgent = vi.fn(async () => {
      throw new Error('no terminal');
    });
    setActiveLoopsHost(createDefaultLoopsHost('studio', { startAgent }));
    renderHook(() => useLoopDriverHost());
    onIteration?.(event);
    await waitFor(() => expect(startAgent).toHaveBeenCalled());
    expect(loopRunsStart).not.toHaveBeenCalled();
  });
});

describe('loopDriverSummary', () => {
  const state = (over: Partial<LoopDriverState>): LoopDriverState => ({
    loopId: 'automate',
    status: 'armed',
    armedAt: 1,
    iterations: 2,
    maxIterations: 5,
    stopOn: 'pass',
    ...over,
  });

  it('reads unarmed, armed and stopped states', () => {
    expect(loopDriverSummary(undefined)).toContain('Not armed');
    expect(loopDriverSummary(state({ reason: 'checking' }))).toBe('Armed · 2/5 iterations. Waiting for the Check.');
    expect(loopDriverSummary(state({ status: 'stopped', reason: 'passed', maxIterations: 0, iterations: 1 }))).toBe(
      '1 iteration. Stopped: the Check passed.',
    );
  });
});
