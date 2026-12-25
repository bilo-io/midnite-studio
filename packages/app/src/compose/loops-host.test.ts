import { describe, expect, it } from 'vitest';

import { useTerminalStore } from '../features/terminal/terminal-store';
import { STUDIO_LOOPS_HOST } from './loops-host';

/** vitest/jsdom: what a driver-started iteration asks the terminal store for (Phase 94 Theme C). */
describe('STUDIO_LOOPS_HOST.startAgent', () => {
  it('opens an agent session carrying its agent id, which is what gets a pty its MSTUDIO_* fingerprint', async () => {
    const id = await STUDIO_LOOPS_HOST.startAgent({
      repoId: 'r',
      cwd: '/r',
      title: 'Build',
      prompt: '/midnite-build',
      agentId: 'claude',
      command: 'claude',
      extraArgs: [],
      loopId: 'automate',
      autoSend: true,
    });
    // `pty-env.ts` stamps exactly `kind: 'agent'` with an `agentId`; its own test covers the stamp.
    expect(useTerminalStore.getState().sessions.find((s) => s.id === id)).toMatchObject({
      kind: 'agent',
      agentId: 'claude',
      loopId: 'automate',
    });
  });
});
