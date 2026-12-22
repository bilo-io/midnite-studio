/**
 * Vitest/jsdom — the Notes view rendered with no app around it, over the
 * frame kit's chrome and an in-memory host (Phase 113 Theme M). Studio's
 * richer view suite lives in `packages/app/src/compose/notes/`.
 */
import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NotesHostProvider } from './host';
import { useNotesStore } from './notes-store';
import { normalizeNoteDisplayMode, NotesView } from './notes-view';
import { createTestNotesHost } from './test-host';

function wrap(ui: ReactNode, options: Parameters<typeof createTestNotesHost>[0]) {
  const { chrome, DialogHost } = createFrameChrome();
  return (
    <FrameChromeProvider chrome={chrome}>
      <DialogHost />
      <NotesHostProvider host={createTestNotesHost(options)}>{ui}</NotesHostProvider>
    </FrameChromeProvider>
  );
}

describe('NotesView over a test host', () => {
  beforeEach(() => useNotesStore.setState({ notes: {}, hydrated: true, selectedNoteId: null }));
  afterEach(cleanup);

  it('shows the no-repository state when the host has none selected', () => {
    const { getByText } = render(wrap(<NotesView />, { selectedRepoId: null }));
    expect(getByText(/no repository open/i)).not.toBeNull();
  });

  it('shows the host\'s own empty hint for an empty notebook', () => {
    const host = { ...createTestNotesHost({ selectedRepoId: 'nb' }), emptyHint: 'Nothing here yet — by design.' };
    const { chrome, DialogHost } = createFrameChrome();
    const { getByText } = render(
      <FrameChromeProvider chrome={chrome}>
        <DialogHost />
        <NotesHostProvider host={host}>
          <NotesView />
        </NotesHostProvider>
      </FrameChromeProvider>,
    );
    expect(getByText('Nothing here yet — by design.')).not.toBeNull();
  });

  it('captures a note with Enter and opens it in the block editor by default, without agents', async () => {
    const { getByTestId, findByTestId, getAllByLabelText } = render(wrap(<NotesView />, { selectedRepoId: 'nb' }));
    const composer = getByTestId('notes-composer');
    fireEvent.change(composer, { target: { value: 'Remember this' } });
    fireEvent.keyDown(composer, { key: 'Enter' });
    const blocks = await findByTestId('note-block-editor');
    expect(blocks.querySelector('textarea')?.value).toBe('Remember this');
    // No handoff in this host: the agent actions are disabled.
    for (const button of getAllByLabelText('Draft plan')) expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(Object.values(useNotesStore.getState().notes)).toHaveLength(1);
  });

  it('defaults to Block editor, removes Preview, and switches to Markdown', async () => {
    const { getByTestId, getByLabelText, queryByLabelText, queryByTestId, findByTestId } = render(wrap(<NotesView />, { selectedRepoId: 'nb' }));
    const composer = getByTestId('notes-composer');
    fireEvent.change(composer, { target: { value: 'Mode note' } });
    fireEvent.keyDown(composer, { key: 'Enter' });

    const pressed = (label: string) => getByLabelText(label).getAttribute('aria-pressed');
    expect(pressed('Block editor')).toBe('true');
    expect(pressed('Markdown')).toBe('false');
    expect(queryByLabelText('Preview')).toBeNull();
    const blocks = await findByTestId('note-block-editor');
    expect(blocks.querySelector('textarea')?.value).toBe('Mode note');
    expect(queryByTestId('test-editor')).toBeNull();

    fireEvent.click(getByLabelText('Markdown'));
    expect(pressed('Markdown')).toBe('true');
    expect(pressed('Block editor')).toBe('false');
    expect((getByTestId('test-editor') as HTMLTextAreaElement).value).toBe('Mode note');
    expect(queryByTestId('note-block-editor')).toBeNull();

    fireEvent.click(getByLabelText('Block editor'));
    expect(queryByTestId('test-editor')).toBeNull();
    expect(await findByTestId('note-block-editor')).not.toBeNull();
  });

  it('normalizes removed preview mode values back to blocks', () => {
    expect(normalizeNoteDisplayMode('view')).toBe('blocks');
    expect(normalizeNoteDisplayMode('preview')).toBe('blocks');
    expect(normalizeNoteDisplayMode(undefined)).toBe('blocks');
    expect(normalizeNoteDisplayMode('blocks')).toBe('blocks');
    expect(normalizeNoteDisplayMode('code')).toBe('code');
  });

  it('writes block-editor edits back to the note as markdown', async () => {
    const { getByTestId, findByTestId } = render(wrap(<NotesView />, { selectedRepoId: 'nb' }));
    const composer = getByTestId('notes-composer');
    fireEvent.change(composer, { target: { value: 'Body' } });
    fireEvent.keyDown(composer, { key: 'Enter' });
    const textarea = (await findByTestId('note-block-editor')).querySelector('textarea')!;
    fireEvent.change(textarea, { target: { value: '# ' } });
    fireEvent.change(getByTestId('note-block-editor').querySelector('textarea')!, { target: { value: 'Body' } });
    expect(Object.values(useNotesStore.getState().notes)[0]!.body).toBe('# Body');
  });

  it('groups display modes and AI actions separately', () => {
    const { getByTestId, getByRole } = render(wrap(<NotesView />, { selectedRepoId: 'nb' }));
    const composer = getByTestId('notes-composer');
    fireEvent.change(composer, { target: { value: 'Grouped' } });
    fireEvent.keyDown(composer, { key: 'Enter' });
    const modes = getByRole('group', { name: 'Display mode' });
    const ai = getByRole('group', { name: 'AI actions' });
    expect(within(modes).queryByLabelText('Block editor')).not.toBeNull();
    expect(within(modes).queryByLabelText('Markdown')).not.toBeNull();
    expect(within(modes).queryByLabelText('Preview')).toBeNull();
    expect(within(ai).queryByLabelText('Draft plan')).not.toBeNull();
    expect(within(ai).queryByLabelText('Adhoc task')).not.toBeNull();
    expect(within(ai).queryByLabelText('Delete note')).toBeNull();
    expect(within(modes).queryByLabelText('Delete note')).toBeNull();
  });
});
