// vitest: Studio's Prompt Lab host — the chat and terminal hand-offs, with the terminal and navigation mocked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useChatsStore } from '@midnite/studio-feature-chats/renderer';
import { useToastStore } from '@midnite/studio-frame';

import { keys } from '../services/queries';
import { appQueryClient } from '../services/query-client';
import { STUDIO_PROMPTS_HOST } from './prompts-host';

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
});
