// vitest/jsdom: the History and Pins tabs wired into the editor (Phase 145 Themes C and D): the commit list, the diff
// summary, the read-only view and its banner, copy-back as one step, and pins (add, resolve, hidden by default).
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';

import { LevelEditor } from './level-editor';
import { useLevelStore } from './level-store';
import { blankLevel, installBridge, newClient, removeBridge, stubCanvas, stubPointerEvents } from './test-helpers';

const get = vi.fn();
const list = vi.fn();
const history = vi.fn();
const at = vi.fn();
const notes = vi.fn();
const setNotes = vi.fn();

const object = (id: number, x: number, y: number) => ({ id, name: `o${id}`, type: 'enemy', x, y, width: 0, height: 0, rotation: 0, visible: true });
const withObjects = (objects: ReturnType<typeof object>[]) => {
  const level = blankLevel() as unknown as { layers: Array<Record<string, unknown>> };
  return { ...level, layers: [...level.layers, { id: 50, type: 'objectgroup', name: 'objects', objects, x: 0, y: 0, opacity: 1, visible: true, draworder: 'topdown' }] };
};
const commit = { sha: 'a'.repeat(40), author: 'bilo', email: 'b@x', date: '2026-12-01T10:00:00Z', subject: 'Edit level level' };
const pin = (id: string, over: Record<string, unknown> = {}) => ({ id, x: 5, y: 6, text: `note ${id}`, author: 'bilo', createdAt: '2026-12-01T10:00:00Z', ...over });

beforeEach(() => {
  stubCanvas();
  stubPointerEvents();
  for (const m of [get, list, history, at, notes, setNotes]) m.mockReset();
  list.mockResolvedValue({ ok: true, value: { scenes: [{ scene: 'level', bytes: 1, dimension: '2d', issue: null }], start: 'level', readsLevels: true } });
  get.mockResolvedValue({ ok: true, value: { level: withObjects([object(1, 10, 10), object(2, 40, 40)]), issues: [], images: [] } });
  history.mockResolvedValue({ ok: true, value: { commits: [commit], more: false } });
  at.mockResolvedValue({ ok: true, value: { sha: commit.sha, level: withObjects([object(1, 10, 10), object(2, 20, 20), object(3, 70, 70)]), issues: [] } });
  notes.mockResolvedValue({ ok: true, value: { notes: { version: 1, pins: [] } } });
  setNotes.mockResolvedValue({ ok: true, value: { sha: 'c0ffee' } });
  installBridge({ list, get, history, at, notes, setNotes });
  useLevelStore.setState({ byGame: {}, newSceneFor: null });
});
afterEach(() => {
  cleanup();
  removeBridge();
});

const renderEditor = () => render(<FrameChromeProvider chrome={createFrameChrome().chrome}><QueryClientProvider client={newClient()}><LevelEditor gameId="g1" /></QueryClientProvider></FrameChromeProvider>);

describe('History tab', () => {
  it('shows no panel and does not read history until it is opened', async () => {
    renderEditor();
    await screen.findByTestId('level-editor');
    expect(screen.queryByTestId('level-bottom-panel')).toBeNull();
    expect(history).not.toHaveBeenCalled();
  });

  it('C1 lists the commits, and picking one summarises its diff against the open level', async () => {
    renderEditor();
    await screen.findByTestId('level-editor');
    fireEvent.click(screen.getByTestId('level-history-toggle'));
    fireEvent.click(await screen.findByRole('button', { name: /Edit level level/ }));
    expect((await screen.findByTestId('level-history-summary')).textContent).toBe('1 removed, 1 moved');
    expect(at).toHaveBeenCalledWith({ gameId: 'g1', scene: 'level', sha: commit.sha });
  });

  it('C2 opens the version read-only: banner shown, every edit tool and Save off, and back again', async () => {
    renderEditor();
    await screen.findByTestId('level-editor');
    fireEvent.click(screen.getByTestId('level-history-toggle'));
    fireEvent.click(await screen.findByRole('button', { name: /Edit level level/ }));
    fireEvent.click(await screen.findByTestId('level-history-view'));
    expect(screen.getByTestId('level-banner-history').textContent).toContain('aaaaaaa');
    for (const name of ['Paint', 'Erase', 'Rectangle', 'Entity']) expect((screen.getByRole('radio', { name }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('level-history-view'));
    expect(screen.queryByTestId('level-banner-history')).toBeNull();
    expect((screen.getByRole('radio', { name: 'Paint' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('C3 copies the picked objects into the current level and leaves it unsaved (one undo step)', async () => {
    renderEditor();
    await screen.findByTestId('level-editor');
    fireEvent.click(screen.getByTestId('level-history-toggle'));
    fireEvent.click(await screen.findByRole('button', { name: /Edit level level/ }));
    await screen.findByTestId('level-history-summary');
    const copy = screen.getByTestId('level-history-copy') as HTMLButtonElement;
    expect(copy.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /o3/ }));
    fireEvent.click(copy);
    await waitFor(() => expect(useLevelStore.getState().byGame.g1!.edit.past.length).toBe(1));
    const objects = useLevelStore.getState().byGame.g1!.edit.level.layers.flatMap((l) => l.objects ?? []);
    expect(objects.map((o) => [o.x, o.y])).toContainEqual([70, 70]);
    expect(useLevelStore.getState().byGame.g1!.edit.dirty).toBe(true);
  });
});

describe('Pins tab', () => {
  it('D1 adds a pin through the notes write, with no author so main names it', async () => {
    renderEditor();
    await screen.findByTestId('level-editor');
    fireEvent.click(screen.getByTestId('level-pins-toggle'));
    fireEvent.change(await screen.findByLabelText('Pin text'), { target: { value: 'check this' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add pin' }));
    await waitFor(() => expect(setNotes).toHaveBeenCalledTimes(1));
    const req = setNotes.mock.calls[0]![0] as { notes: { pins: Array<{ text: string; author: string }> }; summary: string };
    expect(req.summary).toBe('Add pin');
    expect(req.notes.pins).toMatchObject([{ text: 'check this', author: '' }]);
  });

  it('D2 anchors a pin to the selected object', async () => {
    renderEditor();
    await screen.findByTestId('level-editor');
    useLevelStore.getState().update('g1', (s) => ({ ...s, selection: { layerId: 50, objectId: 2 }, selected: [{ layerId: 50, objectId: 2 }] }));
    fireEvent.click(screen.getByTestId('level-pins-toggle'));
    fireEvent.change(await screen.findByLabelText('Pin text'), { target: { value: 'tune it' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add pin' }));
    await waitFor(() => expect(setNotes).toHaveBeenCalled());
    expect((setNotes.mock.calls[0]![0] as { notes: { pins: Array<{ objectId?: number }> } }).notes.pins[0]!.objectId).toBe(2);
  });

  it('D3 hides resolved pins until asked', async () => {
    notes.mockResolvedValue({ ok: true, value: { notes: { version: 1, pins: [pin('a'), pin('b', { resolved: true })] } } });
    renderEditor();
    await screen.findByTestId('level-editor');
    fireEvent.click(screen.getByTestId('level-pins-toggle'));
    const panel = within(await screen.findByTestId('level-pins'));
    await panel.findByText('note a');
    expect(panel.queryByText('note b')).toBeNull();
    fireEvent.click(panel.getByLabelText(/Show resolved/));
    expect(panel.getByText('note b')).toBeTruthy();
  });

  it('D lists the visible pins in the outliner too', async () => {
    notes.mockResolvedValue({ ok: true, value: { notes: { version: 1, pins: [pin('a'), pin('b', { resolved: true })] } } });
    renderEditor();
    await screen.findByTestId('level-editor');
    const list = await screen.findByTestId('level-outliner-pins');
    expect(list.textContent).toContain('note a');
    expect(list.textContent).not.toContain('note b');
  });

  it('a level with no notes behaves as before: no pin rows, and a failing notes read is no pins', async () => {
    notes.mockRejectedValue(new Error('boom'));
    renderEditor();
    await screen.findByTestId('level-editor');
    fireEvent.click(screen.getByTestId('level-pins-toggle'));
    expect(await screen.findByText('No pins.')).toBeTruthy();
  });
});
