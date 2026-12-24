import { beforeEach, describe, expect, it } from 'vitest';

import { openLocalModelSession, type LocalAgentDefinition } from './local-model-session';
import { useTerminalStore } from './terminal-store';

beforeEach(() => useTerminalStore.setState({ sessions: [], pendingInput: {}, activeId: null }));

const agent: LocalAgentDefinition = {
  id: 'ollama',
  label: 'qwen3:14b',
  command: 'ollama',
  args: ['launch', 'claude', '--model', 'qwen3:14b'],
  accent: '#fff',
  local: { model: 'qwen3:14b', cli: 'claude' },
};

describe('openLocalModelSession', () => {
  it('types and runs the row command in a shell, since `ollama` is not in the agent roster', () => {
    openLocalModelSession(agent, { cwd: '/repo', repoId: 'r1' }, (_target, open) => open());
    const { sessions, pendingInput } = useTerminalStore.getState();
    expect(sessions).toMatchObject([{ kind: 'shell', title: 'qwen3:14b', cwd: '/repo', repoId: 'r1' }]);
    expect(pendingInput[sessions[0]!.id]).toBe('ollama launch claude --model qwen3:14b\r');
  });

  it('opens nothing until the guard says so', () => {
    let proceed = () => {};
    openLocalModelSession(agent, { cwd: '/repo', repoId: 'r1' }, (target, open) => {
      expect(target).toEqual({ model: 'qwen3:14b', cli: 'claude' });
      proceed = open;
    });
    expect(useTerminalStore.getState().sessions).toHaveLength(0);
    proceed();
    expect(useTerminalStore.getState().sessions).toHaveLength(1);
  });
});
