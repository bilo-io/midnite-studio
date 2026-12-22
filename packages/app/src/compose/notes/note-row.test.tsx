import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { RepoDescriptor } from '@midnite/studio-shared';
import { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogHost } from '../../components/dialog-host';
import { StudioProviders } from '../studio-providers';
import { NoteRow, useNotesStore } from '@midnite/studio-feature-notes/renderer/testing';
import type { Note } from '@midnite/studio-feature-notes/renderer';
import { useTerminalStore } from '../../features/terminal/terminal-store';
import { DEFAULT_AGENT_SKILLS, useUiStore } from '../../store/ui-store';

const MOCK_REPO: RepoDescriptor = {
  id: 'repo-1',
  name: 'Studio',
  path: '/tmp/studio',
  headRef: 'main',
  worktrees: [
    {
      id: 'repo-1:/tmp/studio/main',
      repoId: 'repo-1',
      path: '/tmp/studio/main',
      branch: 'main',
      headSha: 'abc',
      locked: false,
      isMain: true,
      prunable: false,
    },
  ],
};

function withProviders(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return (
    <QueryClientProvider client={queryClient}>
      <DialogHost>
        <StudioProviders>{ui}</StudioProviders>
      </DialogHost>
    </QueryClientProvider>
  );
}

describe('NoteRow', () => {
  beforeEach(() => {
    useNotesStore.setState({ notes: {} });
    useTerminalStore.setState({ sessions: [], activeId: null, pendingInput: {} });
    useUiStore.setState({ agentSkills: { ...DEFAULT_AGENT_SKILLS }, primaryAgent: 'claude' });
  });

  afterEach(cleanup);

  const baseNote: Note = {
    id: 'note-1',
    repoId: 'repo-1',
    body: 'Initial note content',
    status: 'captured',
    done: false,
    createdAt: 1000,
    updatedAt: 1000,
    order: 0,
  };

  it('toggles done on checkbox click', () => {
    useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });

    const { getByRole } = render(withProviders(<NoteRow note={baseNote} repo={MOCK_REPO} />));
    const checkbox = getByRole('checkbox', { name: /mark note completed/i });

    expect(checkbox).not.toBeNull();
    fireEvent.click(checkbox);
    expect(useNotesStore.getState().notes[baseNote.id]?.done).toBe(true);
  });

  it('supports in-place editing with Enter committing', () => {
    useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });

    const { getByTestId } = render(withProviders(<NoteRow note={baseNote} repo={MOCK_REPO} />));
    const bodyEl = getByTestId('note-body');
    fireEvent.doubleClick(bodyEl);

    const textarea = getByTestId('note-edit-input') as HTMLTextAreaElement;
    expect(textarea).not.toBeNull();

    fireEvent.change(textarea, { target: { value: 'Edited text' } });
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false });

    expect(useNotesStore.getState().notes[baseNote.id]?.body).toBe('Edited text');
  });

  it('allows Shift+Enter to newline without committing edit', () => {
    useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });

    const { getByTestId } = render(withProviders(<NoteRow note={baseNote} repo={MOCK_REPO} />));
    fireEvent.doubleClick(getByTestId('note-body'));

    const textarea = getByTestId('note-edit-input') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Line 1\nLine 2' } });
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true });

    // Still editing
    expect(getByTestId('note-edit-input')).not.toBeNull();
    expect(useNotesStore.getState().notes[baseNote.id]?.body).toBe('Initial note content');
  });

  it('cancels editing on Escape without deleting', () => {
    useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });

    const onParentKeyDown = vi.fn();
    const { getByTestId, queryByTestId } = render(
      withProviders(
        <div onKeyDown={onParentKeyDown}>
          <NoteRow note={baseNote} repo={MOCK_REPO} />
        </div>,
      ),
    );
    fireEvent.doubleClick(getByTestId('note-body'));

    const textarea = getByTestId('note-edit-input') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Changed text' } });

    fireEvent.keyDown(textarea, { key: 'Escape' });

    expect(onParentKeyDown).not.toHaveBeenCalled();
    expect(queryByTestId('note-edit-input')).toBeNull();
    expect(useNotesStore.getState().notes[baseNote.id]?.body).toBe('Initial note content');
  });

  it('cancels edit on empty input rather than deleting note', () => {
    useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });

    const { getByTestId } = render(withProviders(<NoteRow note={baseNote} repo={MOCK_REPO} />));
    fireEvent.doubleClick(getByTestId('note-body'));

    const textarea = getByTestId('note-edit-input') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: '   ' } });
    fireEvent.blur(textarea);

    expect(useNotesStore.getState().notes[baseNote.id]?.body).toBe('Initial note content');
  });

  it('cycles status when status badge is clicked', () => {
    useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });

    const { getByTestId } = render(withProviders(<NoteRow note={baseNote} repo={MOCK_REPO} />));
    const badge = getByTestId('note-status-badge');

    expect(badge.textContent).toBe('captured');
    fireEvent.click(badge);
    expect(useNotesStore.getState().notes[baseNote.id]?.status).toBe('planned');

    fireEvent.click(badge);
    expect(useNotesStore.getState().notes[baseNote.id]?.status).toBe('implemented');

    fireEvent.click(badge);
    expect(useNotesStore.getState().notes[baseNote.id]?.status).toBe('captured');
  });

  it('triggers brainstorm handoff on Draft plan click and sets status to planned', () => {
    useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });
    const onHandoff = vi.fn();

    const { getByRole } = render(
      withProviders(<NoteRow note={baseNote} repo={MOCK_REPO} onHandoff={onHandoff} />),
    );
    const draftBtn = getByRole('button', { name: /draft plan/i });
    fireEvent.click(draftBtn);

    expect(onHandoff).toHaveBeenCalledTimes(1);
    expect(useNotesStore.getState().notes[baseNote.id]?.status).toBe('planned');
    const sessions = useTerminalStore.getState().sessions;
    expect(sessions).toHaveLength(1);
    // vitest-twin (notes.spec.ts): the command is typed at the prompt and never sent.
    const command = useTerminalStore.getState().pendingInput[sessions[0]!.id];
    expect(command).toBe("claude '/midnite-plan Initial note content'");
    expect(command).not.toMatch(/[\r\n]/);
    expect(useNotesStore.getState().notes[baseNote.id]?.body).toBe('Initial note content');
    expect(useNotesStore.getState().notes[baseNote.id]?.done).toBe(false);
  });

  it('hands off to an adhoc task through the other skill', () => {
    useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });
    const { getByRole } = render(withProviders(<NoteRow note={baseNote} repo={MOCK_REPO} />));
    fireEvent.click(getByRole('button', { name: /adhoc task/i }));
    const id = useTerminalStore.getState().sessions[0]!.id;
    expect(useTerminalStore.getState().pendingInput[id]).toBe("claude '/midnite-build-adhoc Initial note content'");
  });

  it('deletes only after the confirm dialog', async () => {
    useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });
    const { getByRole, findByRole } = render(withProviders(<NoteRow note={baseNote} repo={MOCK_REPO} />));
    fireEvent.click(getByRole('button', { name: 'Delete note' }));
    expect(useNotesStore.getState().notes[baseNote.id]).toBeDefined();
    const dialog = await findByRole('dialog', { name: 'Delete note' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(useNotesStore.getState().notes[baseNote.id]).toBeUndefined());
  });

  it('disables handoff buttons when repo is missing', () => {
    useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });

    const { getByRole } = render(withProviders(<NoteRow note={baseNote} repo={undefined} />));
    const draftBtn = getByRole('button', { name: /draft plan/i });
    const adhocBtn = getByRole('button', { name: /adhoc task/i });

    expect(draftBtn.getAttribute('aria-disabled')).toBe('true');
    expect(adhocBtn.getAttribute('aria-disabled')).toBe('true');
  });

  it('opens the editor only on a double-click, so a single click can select text', () => {
    useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });

    const { getByTestId, queryByTestId } = render(
      withProviders(<NoteRow note={baseNote} repo={MOCK_REPO} />),
    );

    fireEvent.click(getByTestId('note-body'));
    expect(queryByTestId('note-edit-input')).toBeNull();

    fireEvent.doubleClick(getByTestId('note-body'));
    expect(queryByTestId('note-edit-input')).not.toBeNull();
  });

  it('renders the whole body rather than clamping it', () => {
    const longNote: Note = { ...baseNote, body: 'one\ntwo\nthree\nfour\nfive' };
    useNotesStore.setState({ notes: { [longNote.id]: longNote } });

    const { getByTestId } = render(withProviders(<NoteRow note={longNote} repo={MOCK_REPO} />));
    const body = getByTestId('note-body');

    expect(body.textContent).toBe('one\ntwo\nthree\nfour\nfive');
    expect(body.className).not.toContain('line-clamp');
  });

  it('exposes a drag handle for reordering', () => {
    useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });

    const { getByTestId } = render(withProviders(<NoteRow note={baseNote} repo={MOCK_REPO} />));

    expect(getByTestId('note-drag-handle').getAttribute('aria-label')).toBe('Reorder note');
  });

  describe('variant="card"', () => {
    it('does not open in-place editor on double-click', () => {
      useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });

      const { getByTestId, queryByTestId } = render(
        withProviders(<NoteRow note={baseNote} repo={MOCK_REPO} variant="card" />),
      );

      fireEvent.doubleClick(getByTestId('note-body'));
      expect(queryByTestId('note-edit-input')).toBeNull();
    });

    it('calls onSelect when clicked', () => {
      useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });
      const onSelect = vi.fn();

      const { getByTestId } = render(
        withProviders(
          <NoteRow note={baseNote} repo={MOCK_REPO} variant="card" onSelect={onSelect} />,
        ),
      );

      fireEvent.click(getByTestId(`note-row-${baseNote.id}`));
      expect(onSelect).toHaveBeenCalledTimes(1);
    });

    it('renders selected shimmer styling without card borders or padding when selected is true', () => {
      useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });

      const { getByTestId } = render(
        withProviders(<NoteRow note={baseNote} repo={MOCK_REPO} variant="card" selected={true} />),
      );

      const row = getByTestId(`note-row-${baseNote.id}`);
      expect(row.className).toContain('note-row-shimmer');
      expect(row.className).toContain('bg-accent/50');
      expect(row.className).not.toContain('rounded-lg');
      expect(row.className).not.toContain('ring-1');
    });

    it('has flush full-slot layout with no margin or padding', () => {
      useNotesStore.setState({ notes: { [baseNote.id]: baseNote } });

      const { getByTestId } = render(
        withProviders(<NoteRow note={baseNote} repo={MOCK_REPO} variant="card" />),
      );
      const row = getByTestId(`note-row-${baseNote.id}`);

      expect(row.className).toContain('h-[96px]');
      expect(row.className).toContain('w-full');
      expect(row.className).toContain('m-0');
      expect(row.className).toContain('p-0');
      expect(row.className).toContain('flex-col');
      expect(row.className).toContain('justify-between');
      expect(row.className).not.toContain('rounded-lg');
      expect(row.className).not.toContain('border-border/60');
      expect(row.className).not.toContain('note-row-shimmer');
    });

    it('clamps the note body preview to 3 lines with ellipsis', () => {
      const longNote: Note = { ...baseNote, body: 'one\ntwo\nthree\nfour\nfive' };
      useNotesStore.setState({ notes: { [longNote.id]: longNote } });

      const { getByTestId } = render(
        withProviders(<NoteRow note={longNote} repo={MOCK_REPO} variant="card" />),
      );
      const body = getByTestId('note-body');

      expect(body.textContent).toBe('one\ntwo\nthree\nfour\nfive');
      expect(body.className).toContain('line-clamp-3');
    });
  });
});
