// vitest: Studio's Prompt Lab host — the chat and terminal hand-offs, with the terminal and navigation mocked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useChatsStore } from '@midnite/studio-feature-chats/renderer';
import { useToastStore } from '@midnite/studio-frame';

import { keys } from '../services/queries';
import { appQueryClient } from '../services/query-client';
import { comparisonTargets, STUDIO_PROMPTS_HOST } from './prompts-host';

const mocks = vi.hoisted(() => ({ start: vi.fn(), handoff: vi.fn() }));

vi.mock('../features/terminal/start-primary-agent', () => ({ startPrimaryAgent: mocks.start }));
vi.mock('../services/handoff', () => ({ requestHandoff: mocks.handoff }));

beforeEach(() => {
  appQueryClient.clear();
  useChatsStore.setState({ incoming: [] });
  useToastStore.setState({ toasts: [] });
});
afterEach(() => vi.clearAllMocks());

describe('STUDIO_PROMPTS_HOST', () => {
  it('offers the prompt to a new chat as a text attachment and hands off to Chats, sending nothing', () => {
    STUDIO_PROMPTS_HOST.openInChat?.({ title: 'Review', text: 'Assembled' });
    const [attachment] = useChatsStore.getState().incoming;
    expect(attachment).toMatchObject({ name: 'Prompt: Review', text: 'Assembled' });
    expect(mocks.handoff).toHaveBeenCalledWith({ app: 'agents', view: 'chats' });
  });

  it('opens the primary agent in the selected worktree with the prompt typed', () => {
    STUDIO_PROMPTS_HOST.sendToAgent?.({ title: 'Review', text: 'Assembled', repoId: 'r1', worktreePath: '/wt' });
    expect(mocks.start).toHaveBeenCalledWith({ repoId: 'r1', cwd: '/wt', title: 'Prompt: Review', prompt: 'Assembled' });
  });

  it("falls back to the repository's main checkout, and says so when it has none", () => {
    appQueryClient.setQueryData(keys.repos, [{ id: 'r1', path: '/repo', name: 'repo', headRef: 'main', worktrees: [] }]);
    STUDIO_PROMPTS_HOST.sendToAgent?.({ title: 'T', text: 'x', repoId: 'r1' });
    expect(mocks.start).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/repo' }));

    STUDIO_PROMPTS_HOST.sendToAgent?.({ title: 'T', text: 'x', repoId: 'unknown' });
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(useToastStore.getState().toasts[0]?.status).toBe('error');
  });

  it('counts inline before the worker chunk arrives', async () => {
    const client = STUDIO_PROMPTS_HOST.createTokenizer?.();
    expect(client).toBeDefined();
    const counts = await client!.count('hello world');
    expect(counts.cl100k).toBeGreaterThan(0);
    client!.dispose();
  });

  it('lists one comparison target per Ollama model and one per agent, marking hosted ones', () => {
    const icon = () => null;
    const targets = comparisonTargets([
      { id: 'claude', label: 'Claude', kind: 'agent', icon, available: true, models: [], defaultModelId: 'default' },
      { id: 'profile-x', label: 'Reviewer', kind: 'agent', icon, available: false, reason: 'not installed', profile: { id: 'profile-x', baseAgentId: 'claude' }, models: [], defaultModelId: 'default' },
      { id: 'ollama', label: 'Ollama (local)', kind: 'ollama', icon, available: true, models: [{ id: 'llama3' , label: 'llama3' }, { id: 'gpt-oss:120b-cloud', label: 'gpt-oss:120b-cloud' }], defaultModelId: 'llama3' },
    ]);
    expect(targets.map((t) => [t.id, t.engine, t.agentProfileId, t.model, t.hosted, t.available])).toEqual([
      ['claude', 'claude', null, null, true, true],
      ['profile:profile-x', 'claude', 'profile-x', null, true, false],
      ['ollama:llama3', 'ollama', null, 'llama3', false, true],
      ['ollama:gpt-oss:120b-cloud', 'ollama', null, 'gpt-oss:120b-cloud', true, true],
    ]);
  });

  it('marks every Ollama model hosted when the daemon is remote', () => {
    const icon = () => null;
    const [target] = comparisonTargets(
      [{ id: 'ollama', label: 'Ollama (local)', kind: 'ollama', icon, available: true, models: [{ id: 'llama3', label: 'llama3' }], defaultModelId: 'llama3' }],
      'http://gpu-box.lan:11434',
    );
    expect(target?.hosted).toBe(true);
  });

  it('runs nothing outside the app: the comparison lane reports an error without a bridge', async () => {
    const out = await STUDIO_PROMPTS_HOST.comparison!.runner(
      { id: 'a', label: 'a', engine: 'ollama', agentProfileId: null, model: 'a', kind: 'ollama', hosted: false, available: true },
      'p',
      { signal: new AbortController().signal, onEvent: () => undefined },
    );
    expect(out.status).toBe('error');
  });
});
