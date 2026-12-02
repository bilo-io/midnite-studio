// vitest: the chats-lane runner over a fake `chats` bridge — read-only throwaway chats, streaming, cancel, cleanup.
import type { ChatEvent } from '@midnite/studio-shared';
import { describe, expect, it, vi } from 'vitest';

import { createChatsLaneRunner } from './chats-lane';
import type { ComparisonTarget, TargetRunEvent } from './run';

const TARGET: ComparisonTarget = {
  id: 'ollama:llama3',
  label: 'llama3',
  engine: 'ollama',
  agentProfileId: null,
  model: 'llama3',
  kind: 'ollama',
  hosted: false,
  available: true,
};

function fakeChats() {
  let handler: ((e: ChatEvent) => void) | null = null;
  const chats = {
    create: vi.fn(async () => ({ ok: true as const, value: { chat: { id: 'c1' } } })),
    send: vi.fn(async () => ({ ok: true as const, value: { messageId: 'm2' } })),
    cancel: vi.fn(async () => ({ ok: true as const })),
    delete: vi.fn(async () => ({ ok: true as const })),
    onEvent: vi.fn((h: (e: ChatEvent) => void) => {
      handler = h;
      return () => {
        handler = null;
      };
    }),
  };
  const emit = (e: ChatEvent) => handler?.(e);
  const assistant = (status: 'streaming' | 'done' | 'error' | 'cancelled', error?: string): ChatEvent => ({
    kind: 'message',
    chatId: 'c1',
    message: { id: 'm2', role: 'assistant', text: '', createdAt: 1, status, ...(error ? { error } : {}) },
  });
  return { chats, emit, assistant, subscribed: () => handler !== null };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('createChatsLaneRunner', () => {
  it('runs in a read-only chat with no repository, streams text and usage, then deletes the chat', async () => {
    const f = fakeChats();
    const events: TargetRunEvent[] = [];
    const out = createChatsLaneRunner(f.chats as never)(TARGET, 'PROMPT', { signal: new AbortController().signal, onEvent: (e) => events.push(e) });
    await tick();
    expect(f.chats.create).toHaveBeenCalledWith({ engine: 'ollama', agentProfileId: null, model: 'llama3', mode: 'ask', repoId: null, ephemeral: true });
    expect(f.chats.send).toHaveBeenCalledWith({ chatId: 'c1', text: 'PROMPT' });
    f.emit({ kind: 'delta', chatId: 'other', messageId: 'x', text: 'not mine' });
    f.emit({ kind: 'delta', chatId: 'c1', messageId: 'm2', text: 'Hi' });
    f.emit({ kind: 'usage', chatId: 'c1', messageId: 'm2', usage: { outputTokens: 3 } });
    f.emit(f.assistant('done'));
    await expect(out).resolves.toEqual({ status: 'done' });
    expect(events).toEqual([{ kind: 'delta', text: 'Hi' }, { kind: 'usage', outputTokens: 3 }]);
    expect(f.chats.delete).toHaveBeenCalledWith({ ids: ['c1'] });
    expect(f.subscribed()).toBe(false);
  });

  it('reports a turn error', async () => {
    const f = fakeChats();
    const out = createChatsLaneRunner(f.chats as never)(TARGET, 'P', { signal: new AbortController().signal, onEvent: () => undefined });
    await tick();
    f.emit(f.assistant('error', 'model not found'));
    await expect(out).resolves.toEqual({ status: 'error', error: 'model not found' });
  });

  it('cancels the turn on abort and still cleans up when it never settles', async () => {
    const f = fakeChats();
    const ac = new AbortController();
    const out = createChatsLaneRunner(f.chats as never, { cancelGraceMs: 5 })(TARGET, 'P', { signal: ac.signal, onEvent: () => undefined });
    await tick();
    ac.abort();
    await expect(out).resolves.toEqual({ status: 'cancelled' });
    expect(f.chats.cancel).toHaveBeenCalledWith({ chatId: 'c1' });
    expect(f.chats.delete).toHaveBeenCalled();
  });

  it('turns a refused create or a thrown invoke into an error, never a rejection', async () => {
    const f = fakeChats();
    f.chats.create.mockResolvedValueOnce({ ok: false, kind: 'error', message: 'Claude is not installed' } as never);
    const runner = createChatsLaneRunner(f.chats as never);
    await expect(runner(TARGET, 'P', { signal: new AbortController().signal, onEvent: () => undefined })).resolves.toEqual({ status: 'error', error: 'Claude is not installed' });
    expect(f.chats.send).not.toHaveBeenCalled();
    f.chats.send.mockRejectedValueOnce(new Error('ipc down'));
    await expect(runner(TARGET, 'P', { signal: new AbortController().signal, onEvent: () => undefined })).resolves.toEqual({ status: 'error', error: 'ipc down' });
    expect(f.chats.delete).toHaveBeenCalledWith({ ids: ['c1'] });
  });

  it('sends nothing when already aborted', async () => {
    const f = fakeChats();
    const ac = new AbortController();
    ac.abort();
    await expect(createChatsLaneRunner(f.chats as never)(TARGET, 'P', { signal: ac.signal, onEvent: () => undefined })).resolves.toEqual({ status: 'cancelled' });
    expect(f.chats.create).not.toHaveBeenCalled();
  });

  it('cancels a turn whose send was still in flight when the run was aborted', async () => {
    const f = fakeChats();
    const ac = new AbortController();
    let release: () => void = () => undefined;
    f.chats.send.mockImplementationOnce(() => new Promise((r) => (release = () => r({ ok: true, value: { messageId: 'm2' } }))));
    const out = createChatsLaneRunner(f.chats as never, { cancelGraceMs: 5 })(TARGET, 'P', { signal: ac.signal, onEvent: () => undefined });
    await tick();
    ac.abort();
    const before = f.chats.cancel.mock.calls.length;
    release();
    await expect(out).resolves.toEqual({ status: 'cancelled' });
    // Once on abort, once more after the send returned (main had no turn to cancel the first time), then cleanup.
    expect(f.chats.cancel.mock.calls.length).toBeGreaterThanOrEqual(before + 2);
  });
});

