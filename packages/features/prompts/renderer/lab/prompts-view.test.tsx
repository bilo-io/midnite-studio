// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';
import type { PromptTemplate, PromptTemplateEntry } from '@midnite/studio-shared';

import { PromptsHostProvider, type PromptsHost } from './host';
import { useLabStore } from './lab-store';
import { PromptsView } from './prompts-view';

/**
 * The Prompt Lab end to end under jsdom (Phase 110 Theme D): the explorer over a fake `prompts.*` bridge, the
 * editor, the variables panel feeding the live preview, the context drawer and the hand-off actions. No real
 * browser capability is needed: layout is not asserted, only roles, text and calls.
 */

const REVIEW: PromptTemplate = {
  version: 1,
  id: 'review',
  title: 'Review',
  description: 'Review a change',
  tags: ['code'],
  targetModels: [],
  systemPrompt: 'You review code.',
  userTemplate: 'Focus on {{focus}}.',
  variables: [{ name: 'focus', kind: 'literal', required: true }],
};

let entries: PromptTemplateEntry[];
const save = vi.fn();
const remove = vi.fn();

function installBridge(): void {
  (window as unknown as { midniteStudio: unknown }).midniteStudio = {
    prompts: {
      list: vi.fn(async () => ({ templates: entries, problems: [] })),
      save: save.mockImplementation(async ({ scope, template }: { scope: 'user' | 'repo'; template: PromptTemplate }) => {
        const entry = { scope, file: `${template.id}.json`, template: { ...template, updatedAt: '2026-12-02T00:00:00.000Z' } };
        entries = [...entries.filter((e) => e.template.id !== template.id), entry];
        return { ok: true, value: entry };
      }),
      delete: remove.mockResolvedValue({ ok: true }),
      history: vi.fn(),
    },
  };
}

function renderLab(host: Partial<PromptsHost> = {}): { host: PromptsHost } {
  const { chrome, DialogHost } = createFrameChrome();
  const full: PromptsHost = { useActiveRepo: () => ({ repoId: null }), ...host };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui: ReactElement = (
    <QueryClientProvider client={client}>
      <FrameChromeProvider chrome={chrome}>
        <PromptsHostProvider host={full}>
          <PromptsView />
        </PromptsHostProvider>
        <DialogHost />
      </FrameChromeProvider>
    </QueryClientProvider>
  );
  render(ui);
  return { host: full };
}

beforeEach(() => {
  entries = [{ scope: 'user', file: 'review.json', template: REVIEW }];
  useLabStore.setState({ values: {}, sets: {} });
  installBridge();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
});

const userText = async (): Promise<string> => (await screen.findByTestId('prompt-lab-preview-user')).textContent ?? '';

describe('PromptsView', () => {
  it('opens the first library template and previews it with the missing variable named', async () => {
    renderLab();
    expect(await screen.findByDisplayValue('Review')).toBeTruthy();
    expect(within(screen.getByRole('navigation', { name: 'Prompt templates' })).getByText('review')).toBeTruthy();
    await waitFor(async () => expect(await userText()).toBe('Focus on {{focus}}.'));
    expect(screen.getByText(/Missing:/).textContent).toContain('focus');
  });

  it('fills the preview live from a test value, and keeps a saved variable set', async () => {
    renderLab();
    fireEvent.change(await screen.findByLabelText('Value of focus'), { target: { value: 'naming' } });
    await waitFor(async () => expect(await userText()).toBe('Focus on naming.'));

    fireEvent.change(screen.getByLabelText('New set name'), { target: { value: 'Naming pass' } });
    fireEvent.click(screen.getByRole('button', { name: /Save set/ }));
    const key = Object.keys(useLabStore.getState().sets)[0]!;
    expect(useLabStore.getState().sets[key]).toEqual([{ name: 'Naming pass', values: { focus: 'naming' } }]);
  });

  it('highlights an undeclared placeholder and declares it on request', async () => {
    renderLab();
    const editor = await screen.findByTestId('prompt-lab-user');
    fireEvent.change(editor, { target: { value: 'Focus on {{focus}} in {{area}}.' } });
    expect(document.querySelector('[data-segment="undeclared"]')?.textContent).toBe('{{area}}');
    fireEvent.click(screen.getByRole('button', { name: 'Declare it' }));
    expect(await screen.findByLabelText('Value of area')).toBeTruthy();
  });

  it('offers completions after {{ and inserts the chosen one', async () => {
    renderLab();
    const editor = (await screen.findByTestId('prompt-lab-user')) as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: 'See {{rep', selectionStart: 9, selectionEnd: 9 } });
    const list = await screen.findByRole('listbox', { name: 'Placeholder suggestions' });
    expect(within(list).getAllByRole('option')[0]?.textContent).toContain('{{repo.tree}}');
    fireEvent.mouseDown(within(list).getAllByRole('option')[0]!);
    expect(editor.value).toBe('See {{repo.tree}}');
  });

  it('saves an edited template through prompts.save and marks it saved', async () => {
    renderLab();
    const title = await screen.findByDisplayValue('Review');
    fireEvent.change(title, { target: { value: 'Review v2' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0]).toMatchObject({ scope: 'user', template: { id: 'review', title: 'Review v2' } });
    expect(await screen.findByRole('button', { name: /Saved/ })).toBeTruthy();
  });

  it('refuses to save an invalid id, naming the field', async () => {
    renderLab();
    fireEvent.change(await screen.findByLabelText('Template id'), { target: { value: 'bad id' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/^id:/);
    expect(save).not.toHaveBeenCalled();
  });

  it('hands the assembled prompt to chat and to a terminal agent, only where the host offers them', async () => {
    const openInChat = vi.fn();
    const sendToAgent = vi.fn();
    renderLab({ useActiveRepo: () => ({ repoId: 'repo-1', worktreePath: '/wt', name: 'demo' }), openInChat, sendToAgent });
    fireEvent.change(await screen.findByLabelText('Value of focus'), { target: { value: 'tests' } });
    await waitFor(async () => expect(await userText()).toBe('Focus on tests.'));
    const chat = screen.getByRole('button', { name: /Open in Chat/ });
    await waitFor(() => expect((chat as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(chat);
    expect(openInChat).toHaveBeenCalledWith({ title: 'Review', text: 'You review code.\n\nFocus on tests.' });
    fireEvent.click(screen.getByRole('button', { name: /Send to terminal agent/ }));
    expect(sendToAgent).toHaveBeenCalledWith({ title: 'Review', text: 'You review code.\n\nFocus on tests.', repoId: 'repo-1', worktreePath: '/wt' });
  });

  it('hides the chat and terminal actions without host ports', async () => {
    renderLab();
    await screen.findByDisplayValue('Review');
    expect(screen.queryByRole('button', { name: /Open in Chat/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Send to terminal agent/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Copy assembled prompt/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Export as Markdown/ })).toBeTruthy();
  });

  it('copies the assembled prompt to the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderLab();
    await waitFor(async () => expect(await userText()).toBe('Focus on {{focus}}.'));
    const copy = screen.getByRole('button', { name: /Copy assembled prompt/ });
    await waitFor(() => expect((copy as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(copy);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('You review code.\n\nFocus on {{focus}}.'));
  });

  it('shows what each context token resolved to in the drawer, and every model window', async () => {
    entries = [{ scope: 'user', file: 'review.json', template: { ...REVIEW, userTemplate: 'Tree: {{repo.tree}}', variables: [] } }];
    renderLab();
    await screen.findByDisplayValue('Review');
    fireEvent.click(screen.getByRole('button', { name: /Context/ }));
    const drawer = screen.getByRole('complementary', { name: 'Context inspector' });
    expect(within(drawer).getByText(/No repository selected/)).toBeTruthy();
    expect(await within(drawer).findByText('{{repo.tree}}')).toBeTruthy();
    expect(within(drawer).getByText('failed')).toBeTruthy();
    expect(within(drawer).getAllByRole('meter').length).toBeGreaterThan(2);
  });

  it('starts a new library template from the explorer', async () => {
    renderLab();
    await screen.findByDisplayValue('Review');
    fireEvent.click(screen.getByRole('button', { name: 'New template in my library' }));
    expect(await screen.findByDisplayValue('Untitled prompt')).toBeTruthy();
    expect((screen.getByLabelText('Template id') as HTMLInputElement).value).toBe('untitled-prompt');
    expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull();
  });

  it('confirms before deleting, then deletes through prompts.delete', async () => {
    renderLab();
    await screen.findByDisplayValue('Review');
    fireEvent.click(screen.getByRole('button', { name: /^Delete$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete template' }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith({ scope: 'user', id: 'review' }));
  });

  it('asks before a new template discards unsaved edits', async () => {
    renderLab();
    fireEvent.change(await screen.findByDisplayValue('Review'), { target: { value: 'Edited' } });
    fireEvent.click(screen.getByRole('button', { name: 'New template in my library' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(await screen.findByDisplayValue('Untitled prompt')).toBeTruthy();
  });

  it('reloads the tags field when another template with the same id opens', async () => {
    entries = [
      { scope: 'user', file: 'review.json', template: REVIEW },
      { scope: 'repo', file: 'review.json', template: { ...REVIEW, title: 'Repo review', tags: ['repo-tag'] } },
    ];
    renderLab({ useActiveRepo: () => ({ repoId: 'repo-1', name: 'demo' }) });
    const nav = await screen.findByRole('navigation', { name: 'Prompt templates' });
    fireEvent.click(await within(nav).findByText('Repo review'));
    expect(await screen.findByDisplayValue('repo-tag')).toBeTruthy();
    fireEvent.click(within(nav).getByText('Review'));
    expect(await screen.findByDisplayValue('code')).toBeTruthy();
  });
  it('compares models on the assembled prompt and saves a bookmarked output with the template', async () => {
    const runner = vi.fn(async (_t: unknown, _p: string, { onEvent }: { onEvent: (e: { kind: 'delta'; text: string }) => void }) => {
      onEvent({ kind: 'delta', text: 'Looks fine.' });
      return { status: 'done' as const };
    });
    renderLab({
      comparison: {
        useTargets: () => [{ id: 'ollama:llama3', label: 'llama3', engine: 'ollama', agentProfileId: null, model: 'llama3', kind: 'ollama', hosted: false, available: true }],
        runner,
      },
    });
    fireEvent.change(await screen.findByLabelText('Value of focus'), { target: { value: 'naming' } });
    await waitFor(async () => expect(await userText()).toBe('Focus on naming.'));
    fireEvent.click(screen.getByRole('button', { name: /Compare models/ }));
    fireEvent.click(screen.getByLabelText(/llama3/));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Run on 1 model' }) as HTMLButtonElement).disabled).toBe(false));
    expect(runner).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Run on 1 model' }));
    await waitFor(() => expect(screen.getByText('Done')).toBeTruthy());
    expect(runner.mock.calls[0]?.[1]).toBe('You review code.\n\nFocus on naming.');
    fireEvent.click(screen.getByRole('button', { name: 'Bookmark as preferred' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close comparison' }));
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0].template.history).toEqual([expect.objectContaining({ engine: 'ollama', model: 'llama3', output: 'Looks fine.' })]);
  });

  it('offers no Compare action when the host has no comparison lane', async () => {
    renderLab();
    await screen.findByDisplayValue('Review');
    expect(screen.queryByRole('button', { name: /Compare models/ })).toBeNull();
  });
});
