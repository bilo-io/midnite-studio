// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createRecordingContext } from '@midnite/studio-runtime';
import { CHANNELS, PromptTemplateSchema } from '@midnite/studio-shared';

import { promptsManifest } from '../manifest';
import { promptsMain } from './index';
import type { PromptStore } from './prompt-store';

const template = PromptTemplateSchema.parse({ id: 't1', title: 'T1', userTemplate: '{{x}}' });
const entry = { scope: 'user' as const, file: 't1.json', template };

function fakeStore(): PromptStore {
  return {
    list: vi.fn(async () => ({ templates: [entry], problems: [] })),
    save: vi.fn(async () => ({ ok: true as const, value: entry })),
    delete: vi.fn(async () => ({ ok: true as const })),
  };
}

describe('prompts main', () => {
  it('registers exactly the manifest channels', () => {
    const ctx = createRecordingContext();
    promptsMain.register(ctx, { store: fakeStore });
    expect([...ctx.channels].sort()).toEqual([...promptsManifest.ipc].sort());
  });

  it('lists through the store, tolerating a missing or malformed payload', async () => {
    const ctx = createRecordingContext();
    const store = fakeStore();
    promptsMain.register(ctx, { store: () => store });
    expect(await ctx.invoke(CHANNELS.promptsList, undefined)).toEqual({ templates: [entry], problems: [] });
    expect(store.list).toHaveBeenLastCalledWith(undefined);
    await ctx.invoke(CHANNELS.promptsList, { repoId: 'r1' });
    expect(store.list).toHaveBeenLastCalledWith('r1');
    await ctx.invoke(CHANNELS.promptsList, { repoId: 42 });
    expect(store.list).toHaveBeenLastCalledWith(undefined);
  });

  it('saves and deletes through the store', async () => {
    const ctx = createRecordingContext();
    const store = fakeStore();
    promptsMain.register(ctx, { store: () => store });
    expect(await ctx.invoke(CHANNELS.promptsSave, { scope: 'repo', repoId: 'r1', template })).toEqual({ ok: true, value: entry });
    expect(store.save).toHaveBeenCalledWith('repo', 'r1', template);
    expect(await ctx.invoke(CHANNELS.promptsDelete, { scope: 'user', id: 't1' })).toEqual({ ok: true });
    expect(store.delete).toHaveBeenCalledWith('user', undefined, 't1');
  });

  it('answers a bad payload with the error envelope instead of throwing', async () => {
    const ctx = createRecordingContext();
    const store = fakeStore();
    const warn = vi.fn();
    promptsMain.register(ctx, { store: () => store, warn });
    expect(await ctx.invoke(CHANNELS.promptsSave, { scope: 'repo', template })).toMatchObject({ ok: false, kind: 'error' });
    expect(await ctx.invoke(CHANNELS.promptsDelete, { scope: 'user', id: '../etc' })).toMatchObject({ ok: false, kind: 'error' });
    expect(store.save).not.toHaveBeenCalled();
    expect(store.delete).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('answers history through the injected reader, and fails cleanly without one or for an unknown repo', async () => {
    const commit = { sha: 'a'.repeat(40), parents: [], authorName: 'A', authorEmail: 'a@x', authorDate: 1, committerDate: 1, subject: 's', refs: [], coAuthors: [], sessionTrailers: [] };
    const history = vi.fn(async (repoId: string) => (repoId === 'r1' ? [commit] : null));
    const ctx = createRecordingContext();
    promptsMain.register(ctx, { store: fakeStore, history });
    expect(await ctx.invoke(CHANNELS.promptsHistory, { repoId: 'r1', worktreePath: '/wt', limit: 5 })).toEqual({ ok: true, value: { commits: [commit] } });
    expect(history).toHaveBeenCalledWith('r1', '/wt', 5);
    expect(await ctx.invoke(CHANNELS.promptsHistory, { repoId: 'nope' })).toMatchObject({ ok: false, message: 'unknown repository' });
    expect(history).toHaveBeenLastCalledWith('nope', undefined, 20);
    expect(await ctx.invoke(CHANNELS.promptsHistory, { limit: 0 })).toMatchObject({ ok: false });
    const bare = createRecordingContext();
    promptsMain.register(bare, { store: fakeStore });
    expect(await bare.invoke(CHANNELS.promptsHistory, { repoId: 'r1' })).toMatchObject({ ok: false, message: 'history is not available' });
  });
});
