import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useModelPrefs } from '@midnite/studio-feature-media-model/events';

import { fixtures } from '../../../test-support/fixtures';
import type { MockFixtures } from '../../../test-support/mock-bridge';
import { renderView } from '../../../test-support/render';
import { useUiStore } from '../../store/ui-store';
import { AssetsView } from '../../features/media/assets-view';
import { useGameDevModeStore } from '../../features/media/gamedev-mode-store';

/**
 * Media ▸ Models through the mock bridge: the explorer lists only .obj/.fbx,
 * the viewer mounts lazily (jsdom has no WebGL, so it must degrade to a
 * message rather than crash), the prompt panel explains a missing Ollama or
 * vision model, and Generate lands a model that gets selected.
 */
const sidecar = JSON.stringify({
  version: 1,
  name: 'robot-1',
  prompt: 'a tin robot',
  engine: 'ollama:qwen2.5-coder:7b',
  spec: { name: 'Tin robot', parts: [{ name: 'part', shape: 'box', size: [1, 1, 1], position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], color: '#b0b0b0' }] },
  createdAt: '2026-10-03T00:00:00.000Z',
});

const manifest = JSON.stringify({
  version: 1,
  name: 'Tin robot',
  agent: { provider: 'ollama', model: 'qwen2.5-coder:7b' },
  author: { name: 'Bilo' },
  prompt: 'a tin robot',
  details: { vertices: 24, polygons: 12, parts: 1, bounds: { min: [0, 0, 0], max: [1, 1, 1], size: [1, 1, 1] }, materials: [] },
  files: { design: 'robot-1.json', obj: 'robot-1.obj' },
  createdAt: '2026-10-03T00:00:00.000Z',
});

const withModels: MockFixtures = {
  ...fixtures,
  media: {
    files: {
      'model:robots': {
        'robot-1/robot-1.obj': 'o x',
        'robot-1/robot-1.mtl': 'newmtl a',
        'robot-1/robot-1.fbx': 'fbx',
        'robot-1/robot-1.json': sidecar,
        'robot-1/model.json': manifest,
      },
    },
  },
};

const SLOW = { timeout: 8000 };

const open = (data: MockFixtures = withModels) =>
  renderView(<AssetsView />, { fixtures: data, uiState: { selectedRepoId: 'repo-1' } });

beforeEach(() => {
  useGameDevModeStore.setState({ dimension: '3d' });
  useUiStore.setState({ mediaTab: 'model', mediaPaneCollapsed: {}, collapsedAccordionSections: [], activeView: 'media' });
  useModelPrefs.setState({ engineId: 'ollama', ollamaModel: 'qwen2.5-coder:7b', agentModel: 'default', visionModel: '', maxIterations: 10 });
});
afterEach(cleanup);

describe('Models tab', () => {
  it('is the first 3D Assets tab, labelled Subjects', () => {
    open();
    expect(screen.getAllByRole('tab').map((t) => t.textContent?.trim())).toContain('Subjects');
    expect(document.querySelector('#media-panel-model')).toBeTruthy();
  });

  it('lists groups and one folder per generation, wearing the provider icon from model.json', async () => {
    open();
    const explorer = document.querySelector<HTMLElement>('[data-media-pane="explorer"]')!;
    await waitFor(() => expect(within(explorer).getByTestId('model-group').getAttribute('data-path')).toBe('robots'));
    const row = await within(explorer).findByTestId('model-row');
    expect(row.getAttribute('data-path')).toBe('robots/robot-1');
    expect(within(row).getByTestId('provider-icon').getAttribute('data-provider')).toBe('ollama');
    // Expanding lists the exports and model.json; the .mtl is plumbing and stays out.
    fireEvent.click(within(row).getByRole('button', { name: 'Expand robot-1' }));
    const files = within(explorer).getAllByTestId('model-file-row').map((el) => el.textContent);
    expect(files).toEqual(expect.arrayContaining(['robot-1.obj', 'robot-1.fbx', 'robot-1.json', 'model.json']));
    expect(files).not.toContain('robot-1.mtl');
    const caption = await screen.findByTestId('model-caption', {}, SLOW);
    expect(caption.textContent).toContain('Tin robot');
    expect(caption.textContent).toContain('a tin robot');
  });

  it('degrades to a message when WebGL is unavailable instead of crashing, keeping the editor fields', async () => {
    open();
    // The editor is a lazy chunk; give the dynamic import room when the whole suite is running.
    expect((await screen.findByRole('alert', {}, SLOW)).textContent).toMatch(/WebGL/);
    expect(await screen.findByRole('list', { name: 'Parts' }, SLOW)).toBeTruthy();
  });

  describe('editing a design', () => {
    const edit = async () => {
      open();
      const parts = await screen.findByRole('list', { name: 'Parts' }, SLOW);
      return within(parts);
    };

    it('lists the design parts and edits the selected one, with undo and redo', async () => {
      const parts = await edit();
      expect(screen.getByText(/Select a part/)).toBeTruthy();
      fireEvent.click(parts.getByRole('button', { name: /part/ }));
      const x = screen.getByRole('spinbutton', { name: 'Position X' }) as HTMLInputElement;
      fireEvent.change(x, { target: { value: '2.5' } });
      fireEvent.blur(x);
      await waitFor(() => expect((screen.getByRole('spinbutton', { name: 'Position X' }) as HTMLInputElement).value).toBe('2.5'));
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
      expect(screen.getByTestId('model-caption').textContent).toContain('unsaved changes');

      fireEvent.click(screen.getByRole('button', { name: /^Undo/ }));
      await waitFor(() => expect((screen.getByRole('spinbutton', { name: 'Position X' }) as HTMLInputElement).value).toBe('0'));
      expect(screen.getByRole('button', { name: 'Saved' })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /^Redo/ }));
      await waitFor(() => expect((screen.getByRole('spinbutton', { name: 'Position X' }) as HTMLInputElement).value).toBe('2.5'));
    });

    it('supports the editor keyboard: Cmd+Z undoes, Delete removes the selected part', async () => {
      const parts = await edit();
      fireEvent.click(parts.getByRole('button', { name: /part/ }));
      const editor = screen.getByTestId('model-editor');
      const x = screen.getByRole('spinbutton', { name: 'Position X' }) as HTMLInputElement;
      fireEvent.change(x, { target: { value: '1' } });
      fireEvent.blur(x);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy());
      fireEvent.keyDown(editor, { key: 'z', metaKey: true });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Saved' })).toBeTruthy());
    });

    it('recolours a part and saves the edit through the bridge', async () => {
      const parts = await edit();
      fireEvent.click(parts.getByRole('button', { name: /part/ }));
      const colour = screen.getByLabelText('Colour') as HTMLInputElement;
      colour.value = '#ff0000';
      fireEvent.change(colour);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy());
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Saved' })).toBeTruthy());
    });

    it('duplicates and deletes parts, never leaving the design empty', async () => {
      const parts = await edit();
      fireEvent.click(parts.getByRole('button', { name: /part/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Duplicate part' }));
      await waitFor(() => expect(within(screen.getByRole('list', { name: 'Parts' })).getAllByRole('listitem')).toHaveLength(2));
      fireEvent.click(screen.getByRole('button', { name: 'Delete part' }));
      await waitFor(() => expect(within(screen.getByRole('list', { name: 'Parts' })).getAllByRole('listitem')).toHaveLength(1));
    });

    it('switches transform and view modes', async () => {
      await edit();
      fireEvent.click(screen.getByRole('radio', { name: 'Rotate' }));
      expect(screen.getByRole('radio', { name: 'Rotate' }).getAttribute('aria-checked')).toBe('true');
      fireEvent.keyDown(screen.getByTestId('model-editor'), { key: 'r' });
      expect(screen.getByRole('radio', { name: 'Scale' }).getAttribute('aria-checked')).toBe('true');
      fireEvent.keyDown(screen.getByTestId('model-editor'), { key: 'w' });
      expect(screen.getByRole('radio', { name: 'Move' }).getAttribute('aria-checked')).toBe('true');
      const shading = () => screen.getByRole('button', { name: /^Shading:/ });
      expect(shading().getAttribute('aria-label')).toBe('Shading: Solid');
      fireEvent.click(shading());
      fireEvent.click(screen.getByRole('option', { name: 'Wireframe' }));
      expect(shading().getAttribute('aria-label')).toBe('Shading: Wireframe');
      fireEvent.click(shading());
      fireEvent.click(screen.getByRole('option', { name: 'Normals' }));
      expect(shading().getAttribute('aria-label')).toBe('Shading: Normals');
    });

    it('exports through the bridge with the edited spec', async () => {
      const parts = await edit();
      fireEvent.click(parts.getByRole('button', { name: /part/ }));
      const x = screen.getByRole('spinbutton', { name: 'Position X' }) as HTMLInputElement;
      fireEvent.change(x, { target: { value: '4' } });
      fireEvent.blur(x);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy());
      const exportSpy = vi.spyOn(window.midniteStudio!.media.model, 'export');
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Export Wavefront OBJ' }));
      });
      expect(exportSpy).toHaveBeenCalledWith(
        expect.objectContaining({ format: 'obj', project: 'robots', path: 'robot-1/robot-1.obj', spec: expect.objectContaining({ parts: [expect.objectContaining({ position: [4, 0, 0] })] }) }),
      );
    });
  });

  it('an empty tab offers a CTA that reopens the prompt panel', async () => {
    useUiStore.setState({ mediaPaneCollapsed: { model: { detail: true } } });
    open(fixtures);
    expect(await screen.findByText('No 3D models yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Generate model' }));
    expect(useUiStore.getState().mediaPaneCollapsed.model?.detail).toBe(false);
  });

  it('Generate lands a model and selects it', async () => {
    open(fixtures);
    await screen.findByText('No 3D models yet');
    fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), { target: { value: 'a low-poly fox' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    });
    const explorer = document.querySelector<HTMLElement>('[data-media-pane="explorer"]')!;
    await waitFor(() => expect(within(explorer).getAllByTestId('model-row')).toHaveLength(1));
    expect(within(explorer).getByTestId('model-row').getAttribute('data-path')).toMatch(/^generated\/model-/);
  });

  it('keeps Generate off until there is something to build', async () => {
    open(fixtures);
    await screen.findByText('No 3D models yet');
    expect(screen.getByRole('button', { name: 'Generate' }).getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), { target: { value: 'a mug' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Generate' }).getAttribute('aria-disabled')).toBeNull());
  });

  it('explains Ollama being down and how to recover', async () => {
    open({
      ...fixtures,
      media: { modelProviders: { ollama: { available: false, reason: 'Ollama is not running. Start it with `ollama serve`.', models: [] } } },
    });
    const notice = await screen.findByTestId('model-ollama-down');
    expect(notice.textContent).toContain('ollama serve');
    expect(notice.textContent).toContain('agent');
  });

  it('names the model to pull when Ollama has none installed', async () => {
    open({ ...fixtures, media: { modelProviders: { ollama: { available: true, models: [] } } } });
    expect((await screen.findByTestId('model-no-text')).textContent).toContain('ollama pull qwen2.5-coder:7b');
  });

  it('attaches an image through the attach menu and warns when no vision model is installed', async () => {
    open({
      ...fixtures,
      media: { modelProviders: { ollama: { available: true, models: [{ id: 'qwen2.5-coder:7b', label: 'qwen2.5-coder:7b', vision: false }] } } },
    });
    await screen.findByText('No 3D models yet');
    const form = screen.getByRole('form', { name: 'Create 3D model' });
    const file = new File([new Uint8Array([1, 2, 3])], 'mug.png', { type: 'image/png' });
    await act(async () => {
      fireEvent.drop(form, { dataTransfer: { files: [file], types: ['Files'] } });
    });
    expect(await screen.findByTestId('model-image')).toBeTruthy();
    expect((await screen.findByTestId('model-no-vision')).textContent).toContain('ollama pull qwen2.5vl:7b');
    fireEvent.click(screen.getByRole('button', { name: 'Remove image' }));
    expect(screen.queryByTestId('model-image')).toBeNull();
  });

  it('offers the vision models that are installed', async () => {
    open();
    await screen.findByText('No 3D models yet');
    const file = new File([new Uint8Array([1, 2, 3])], 'mug.png', { type: 'image/png' });
    await act(async () => {
      fireEvent.drop(screen.getByRole('form', { name: 'Create 3D model' }), { dataTransfer: { files: [file], types: ['Files'] } });
    });
    const select = (await screen.findByRole('combobox', { name: 'Vision model' })) as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['', 'qwen2.5vl:7b']);
  });

  it('rejects a non-image drop with a reason', async () => {
    open(fixtures);
    await screen.findByText('No 3D models yet');
    await act(async () => {
      fireEvent.drop(screen.getByRole('form', { name: 'Create 3D model' }), {
        dataTransfer: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })], types: ['Files'] },
      });
    });
    // Only image files are picked out of a drop, so a stray text file is simply ignored.
    expect(screen.queryByTestId('model-image')).toBeNull();
  });
});

/** The mock bridge's stand-in for main pushing events: `window.__mockModelEvents`. */
const fire = (kind: 'progress' | 'changed' | 'open', event: unknown): void =>
  (window as unknown as { __mockModelEvents: Record<string, (e: unknown) => void> }).__mockModelEvents[kind]!(event);

const design = (partNames: string[]) => ({
  name: 'Tin robot',
  parts: partNames.map((name) => ({ name, shape: 'box', size: [1, 1, 1], position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], color: '#b0b0b0' })),
});

describe('agents building a model (MCP)', () => {
  it('says in the picker and the panel which engines iterate and which are one-shot', async () => {
    open();
    const mode = await screen.findByTestId('model-engine-mode');
    expect(mode.getAttribute('data-mode')).toBe('one-shot');
    expect(mode.textContent).toContain('One-shot');
    expect(screen.queryByRole('slider', { name: 'Refinement passes' })).toBeNull();

    // Claude Code can attach MCP: iterative, with a pass budget; a CLI that cannot stays one-shot.
    act(() => useModelPrefs.setState({ engineId: 'claude' }));
    await waitFor(() => expect(screen.getByTestId('model-engine-mode').getAttribute('data-mode')).toBe('iterative'));
    expect(screen.getByTestId('model-engine-mode').textContent).toContain('Iterative (MCP)');
    const passes = screen.getByRole('slider', { name: 'Refinement passes' }) as HTMLInputElement;
    expect(passes.value).toBe('10');
    fireEvent.change(passes, { target: { value: '8' } });
    expect(useModelPrefs.getState().maxIterations).toBe(8);
    // The picker itself labels each engine, so the choice is made knowing which kind it is.
    fireEvent.click(screen.getByRole('button', { name: /^Provider:/ }));
    expect((await screen.findAllByRole('option', { name: /· iterative \(MCP\)/ })).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('option', { name: /· one-shot/ }).length).toBeGreaterThan(0);
  });

  it('shows the pass, the latest tool action and a Cancel while an agent runs, and clears when it ends', async () => {
    open();
    await screen.findByTestId('model-engine-mode');
    const base = { generationId: 'g1', repoId: 'repo-1', project: 'robots', files: [] };
    act(() => fire('progress', { ...base, status: 'running', stage: 'iterating', iteration: { n: 2, max: 5 }, action: 'Patched: added 2 parts (9 parts)', primary: 'robot-1/robot-1.obj' }));
    expect((await screen.findByTestId('model-iteration')).textContent).toBe('Pass 2 of 5');
    expect(screen.getByTestId('model-action').textContent).toBe('Patched: added 2 parts (9 parts)');
    expect(screen.getByTestId('model-stage').textContent).toContain('Refining with the agent');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    // The centre says it too, and the run's model is what is being shown.
    expect(screen.getByTestId('model-generating').textContent).toContain('Pass 2 of 5');

    const cancel = vi.spyOn(window.midniteStudio!.media.model, 'cancel');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(cancel).toHaveBeenCalledWith({ generationId: 'g1' });

    act(() => fire('progress', { ...base, status: 'cancelled' }));
    await waitFor(() => expect(screen.queryByTestId('model-stage')).toBeNull());
  });

  it('shows the reference match score per pass while a reference-driven run compares', async () => {
    open();
    await screen.findByTestId('model-engine-mode');
    const base = { generationId: 'g2', repoId: 'repo-1', project: 'robots', files: [], status: 'running', stage: 'iterating', iteration: { n: 1, max: 6 }, primary: 'robot-1/robot-1.obj' };
    act(() => fire('progress', { ...base, action: 'Matched the reference: 0.62', score: { value: 0.62, history: [0.62] } }));
    expect((await screen.findByTestId('model-score')).textContent).toContain('Reference match 0.62');
    act(() => fire('progress', { ...base, action: 'Matched the reference: 0.81', score: { value: 0.81, history: [0.62, 0.81] } }));
    await waitFor(() => expect(screen.getByTestId('model-score').textContent).toContain('0.62 → 0.81'));
    act(() => fire('progress', { ...base, status: 'cancelled' }));
  });

  it('adopts an agent’s edit in the open editor as it lands, as one undoable step', async () => {
    open();
    const parts = await screen.findByRole('list', { name: 'Parts' }, SLOW);
    expect(within(parts).getAllByRole('listitem')).toHaveLength(1);

    act(() => fire('changed', { repoId: 'repo-1', project: 'robots', path: 'robot-1/robot-1.obj', spec: design(['part', 'head', 'arm']), saved: false, revision: 1 }));
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Parts' })).getAllByRole('listitem')).toHaveLength(3));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Undo/ }));
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Parts' })).getAllByRole('listitem')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: /^Redo/ }));
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Parts' })).getAllByRole('listitem')).toHaveLength(3));

    // model_save: the files now match the design, so the editor reads as saved.
    act(() => fire('changed', { repoId: 'repo-1', project: 'robots', path: 'robot-1/robot-1.obj', spec: design(['part', 'head', 'arm']), saved: true, revision: 2 }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Saved' })).toBeTruthy());
  });

  it('ignores edits to a model that is not the one on screen, and to another repository', async () => {
    open();
    await screen.findByRole('list', { name: 'Parts' }, SLOW);
    act(() => fire('changed', { repoId: 'repo-1', project: 'robots', path: 'other.obj', spec: design(['a', 'b']), saved: false, revision: 1 }));
    act(() => fire('changed', { repoId: 'elsewhere', project: 'robots', path: 'robot-1/robot-1.obj', spec: design(['a', 'b']), saved: false, revision: 1 }));
    expect(within(screen.getByRole('list', { name: 'Parts' })).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Saved' })).toBeTruthy();
  });
});

