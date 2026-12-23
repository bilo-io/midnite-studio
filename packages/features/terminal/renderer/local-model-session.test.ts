import { beforeEach, describe, expect, it } from 'vitest';

import { openLocalModelSession } from './local-model-session';
import { useTerminalStore } from './terminal-store';

beforeEach(() => useTerminalStore.setState({ sessions: [], pendingInput: {}, activeId: null }));

describe('openLocalModelSession', () => {
  it('types and runs the row command in a shell, since `ollama` is not in the agent roster', () => {
    openLocalModelSession(
      { id: 'ollama', label: 'qwen3:14b', command: 'ollama', args: ['launch', 'claude', '--model', 'qwen3:14b'], accent: '#fff' },
      { cwd: '/repo', repoId: 'r1' },
    );
    const { sessions, pendingInput } = useTerminalStore.getState();
    expect(sessions).toMatchObject([{ kind: 'shell', title: 'qwen3:14b', cwd: '/repo', repoId: 'r1' }]);
    expect(pendingInput[sessions[0]!.id]).toBe('ollama launch claude --model qwen3:14b\r');
  });
});
