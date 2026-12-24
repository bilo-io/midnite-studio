/**
 * Vitest/jsdom — Notes unit C wiring in the view: the code editor's file
 * drop/paste and the bridge port, over a stubbed `window.midniteStudio`.
 */
import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NotesHostProvider } from './host';
import { appendMediaLines, mediaLine, noteMediaPort } from './note-media';
import { useNotesStore } from './notes-store';
import { NotesView } from './notes-view';
import { createTestNotesHost } from './test-host';

const REF = 'mstudio-file://notes/n1/0123456789abcdef0123456789abcdef';
const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'shot.png', { type: 'image/png' });

function stubBridge(saveAsset: ReturnType<typeof vi.fn>) {
  (window as unknown as { midniteStudio: unknown }).midniteStudio = {
    notes: { save: vi.fn(), delete: vi.fn(), reorder: vi.fn(), list: vi.fn(async () => ({ notes: [] })), saveAsset },
  };
}

function renderView() {
  const { chrome, DialogHost } = createFrameChrome();
  const utils = render(
    <FrameChromeProvider chrome={chrome}>
      <DialogHost />
      <NotesHostProvider host={createTestNotesHost({ selectedRepoId: 'nb' })}>
        <NotesView />
      </NotesHostProvider>
    </FrameChromeProvider>,
  );
  const composer = utils.getByTestId('notes-composer');
  fireEvent.change(composer, { target: { value: 'Body' } });
  fireEvent.keyDown(composer, { key: 'Enter' });
  fireEvent.click(utils.getByLabelText('Markdown'));
  return utils;
}

describe('Notes view media (unit C)', () => {
  beforeEach(() => useNotesStore.setState({ notes: {}, hydrated: true, selectedNoteId: null }));
  afterEach(() => {
    cleanup();
    delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
  });

  it('saves a file dropped on the code editor and appends its markdown line', async () => {
    const saveAsset = vi.fn(async () => ({ ok: true, ref: `${REF}.png`, media: 'image' }));
    stubBridge(saveAsset);
    const { getByTestId } = renderView();
    fireEvent.drop(getByTestId('notes-code-drop'), { dataTransfer: { files: [png()], types: ['Files'] } });
    await waitFor(() => expect((getByTestId('test-editor') as HTMLTextAreaElement).value).toBe(`Body\n\n![](${REF}.png)\n`));
    const [req] = saveAsset.mock.calls[0] as unknown as [{ noteId: string; name: string; bytes: Uint8Array }];
    expect(req.noteId).toBe(Object.keys(useNotesStore.getState().notes)[0]);
    expect(req.name).toBe('shot.png');
    expect(req.bytes).toBeInstanceOf(Uint8Array);
  });

  it('shows main’s message when a pasted file is refused', async () => {
    stubBridge(vi.fn(async () => ({ ok: false, kind: 'unsupported', message: 'Nope' })));
    const { getByTestId, findByRole } = renderView();
    fireEvent.paste(getByTestId('test-editor'), { clipboardData: { files: [png()], getData: () => '' } });
    expect((await findByRole('alert')).textContent).toBe('Nope');
    expect((getByTestId('test-editor') as HTMLTextAreaElement).value).toBe('Body');
  });

  it('has no port without the bridge call', () => {
    expect(noteMediaPort('n1')).toBeUndefined();
  });
});

describe('note-media helpers', () => {
  it('appends lines as their own paragraphs', () => {
    expect(appendMediaLines('', ['a'])).toBe('a\n');
    expect(appendMediaLines('Body', ['a', 'b'])).toBe('Body\n\na\n\nb\n');
    expect(appendMediaLines('Body\n\n\n', ['a'])).toBe('Body\n\na\n');
    expect(appendMediaLines('Body', [])).toBe('Body');
    expect(mediaLine(`${REF}.png`, 'a [b]')).toBe(`![a b](${REF}.png)`);
  });
});
