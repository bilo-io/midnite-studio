import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FrameChromeProvider, type FrameMenuEntry } from '@midnite/studio-frame';
import type { ScienceNotebook } from '@midnite/studio-shared';

import { SCIENCE_CHROME } from '../compose/science-chrome';
import { NotebookEditor } from './notebook-editor';

const notebook: ScienceNotebook = {
  version: 2,
  id: 'nb-aaaaaaaaaaaa',
  title: 'Kinematics',
  discipline: 'physics',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  cells: [{ kind: 'markdown', id: 'c-aaaaaaaa', source: '' }],
};

const write = vi.fn();

function mount(nb: ScienceNotebook = notebook, onView?: (view: string) => void) {
  return render(
    <FrameChromeProvider chrome={SCIENCE_CHROME}>
      <NotebookEditor notebook={nb} onSaved={() => undefined} onView={onView} />
    </FrameChromeProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  write.mockReset().mockResolvedValue({ ok: true, value: { updatedAt: '2026-01-02T00:00:00.000Z' } });
  window.midniteStudio = {
    science: { write, rename: vi.fn().mockResolvedValue({ ok: true }) },
  } as unknown as typeof window.midniteStudio;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.midniteStudio = undefined;
});

describe('NotebookEditor', () => {
  it('renders $x^2$ with KaTeX after Shift+Enter', () => {
    mount();
    const area = screen.getByLabelText('Text cell');
    fireEvent.change(area, { target: { value: 'Area is $x^2$' } });
    fireEvent.keyDown(area, { key: 'Enter', shiftKey: true });
    expect(document.querySelector('.katex')).not.toBeNull();
  });

  it('commits markdown with Cmd/Ctrl+Enter', () => {
    mount({
      ...notebook,
      cells: [
        { kind: 'markdown', id: 'c-1', source: '' },
        { kind: 'compute', id: 'c-2', source: '1 + 1' },
      ],
    });
    const area = screen.getByLabelText('Text cell');
    fireEvent.change(area, { target: { value: 'Heading' } });
    fireEvent.keyDown(area, { key: 'Enter', metaKey: true });
    expect(screen.getByTestId('markdown-rendered')).toBeTruthy();
  });

  it('renders an unclosed formula without throwing', () => {
    mount({ ...notebook, cells: [{ kind: 'markdown', id: 'c-aaaaaaaa', source: '$\\frac{' }] });
    expect(screen.getByTestId('markdown-rendered')).toBeTruthy();
  });

  it('adds a compute cell and reorders it with move up', () => {
    mount();
    fireEvent.click(screen.getByText('Add cell'));
    fireEvent.click(screen.getByText('Compute'));
    const kinds = () => [...document.querySelectorAll('[data-cell-kind]')].map((e) => e.getAttribute('data-cell-kind'));
    expect(kinds()).toEqual(['markdown', 'compute']);
    fireEvent.click(screen.getAllByLabelText('Move cell up')[1]!);
    expect(kinds()).toEqual(['compute', 'markdown']);
  });

  it('supports Alt+ArrowDown/Up, Cmd+Shift+D, and Cmd+1..3 shortcuts', () => {
    const onView = vi.fn();
    mount(
      {
        ...notebook,
        cells: [
          { kind: 'markdown', id: 'c-1', source: 'first' },
          { kind: 'compute', id: 'c-2', source: '2 + 2' },
        ],
      },
      onView,
    );
    const kinds = () => [...document.querySelectorAll('[data-cell-kind]')].map((e) => e.getAttribute('data-cell-kind'));
    const editor = screen.getByTestId('notebook-editor');
    const compute = screen.getByLabelText('Compute cell');
    fireEvent.focus(compute);

    fireEvent.keyDown(compute, { key: 'ArrowUp', altKey: true });
    expect(kinds()).toEqual(['compute', 'markdown']);

    fireEvent.keyDown(compute, { key: 'ArrowDown', altKey: true });
    expect(kinds()).toEqual(['markdown', 'compute']);

    fireEvent.keyDown(compute, { key: 'D', metaKey: true, shiftKey: true });
    expect(kinds()).toEqual(['markdown', 'compute', 'compute']);

    fireEvent.keyDown(editor, { key: '3', metaKey: true });
    expect(onView).toHaveBeenCalledWith('reference');
  });

  it('writes once, 600 ms after an edit', async () => {
    mount();
    fireEvent.change(screen.getByLabelText('Text cell'), { target: { value: 'hello' } });
    expect(write).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(650);
    });
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]![0].notebook.cells[0].source).toBe('hello');
  });

  it('shows "Not saved" when a write fails', async () => {
    write.mockResolvedValue({ ok: false, kind: 'error', message: 'nope' });
    mount();
    fireEvent.change(screen.getByLabelText('Text cell'), { target: { value: 'x' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(650);
    });
    expect(screen.getByRole('alert').textContent).toContain('Not saved');
  });

  it('toggles the Variables inspector drawer', () => {
    mount();
    expect(screen.queryByTestId('variables-inspector')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Toggle variables inspector' }));
    expect(screen.getByTestId('variables-inspector')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close variables inspector' }));
    expect(screen.queryByTestId('variables-inspector')).toBeNull();
  });
});

describe('Export', () => {
  const exportNotebook = vi.fn();
  const openMenu = vi.fn<(point: { clientX: number; clientY: number }, items: FrameMenuEntry[]) => void>();

  async function choose(label: string) {
    vi.useRealTimers();
    Object.assign(window.midniteStudio!.science!, { exportNotebook });
    render(
      <FrameChromeProvider chrome={{ ...SCIENCE_CHROME, useDialogs: () => ({ ...SCIENCE_CHROME.useDialogs(), openMenu }) }}>
        <NotebookEditor notebook={notebook} onSaved={() => undefined} />
      </FrameChromeProvider>,
    );
    fireEvent.change(screen.getByLabelText('Text cell'), { target: { value: 'Not saved yet' } });
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const item = openMenu.mock.calls.at(-1)![1].find((i) => 'label' in i && i.label === label);
    act(() => (item as { onSelect: () => void }).onSelect());
  }

  it('writes what is on screen, unsaved edits included, and names the file', async () => {
    exportNotebook.mockResolvedValue({ ok: true, value: { name: 'Kinematics.md' } });
    await choose('Markdown (.md)');
    expect((await screen.findByRole('status')).textContent).toBe('Exported to Kinematics.md');
    expect(exportNotebook).toHaveBeenCalledWith({ format: 'md', content: '# Kinematics\n\nNot saved yet\n', suggestedName: 'Kinematics' });
  });

  it('says why an export failed', async () => {
    exportNotebook.mockResolvedValue({ ok: false, kind: 'error', message: 'disk full' });
    await choose('Web page (.html)');
    expect((await screen.findByRole('alert')).textContent).toBe('Not exported — disk full');
  });
});
