// vitest/jsdom: the accessibility pass over the level editor's panels (Phase 145 Theme G). jsdom has no layout, so
// this is the structural half of an axe run (names, roles, focus, id references: `a11y-rules.ts`); the visual half
// (contrast, focus rings) belongs to the app:visual baselines.
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';

import { checkA11y, formatViolations } from './a11y-rules';
import { LevelEditor } from './level-editor';
import { LevelEnvironmentPopover } from './level-environment-popover';
import { LevelShortcutHelp } from './level-shortcut-help';
import { LevelSnapPopover } from './level-snap-popover';
import { DEFAULT_LEVEL_SNAP } from './level-snap';
import { useLevelStore } from './level-store';
import { NewSceneDialog } from './new-scene-dialog';
import { ScatterPanel } from './scatter-panel';
import { DEFAULT_SCATTER } from './level-scatter';
import { ScenePicker } from './scene-picker';
import { buildBlankLevel } from './new-scene-model';
import { WangsetEditor } from './wangset-editor';
import { blankLevel, installBridge, newClient, removeBridge, stubCanvas, stubPointerEvents } from './test-helpers';

const get = vi.fn();
const list = vi.fn();
const history = vi.fn();
const at = vi.fn();
const notes = vi.fn();
const setNotes = vi.fn();

const object = (id: number, x: number, y: number) => ({ id, name: `o${id}`, type: 'enemy', x, y, width: 0, height: 0, rotation: 0, visible: true });
const withObjects = () => {
  const level = blankLevel() as unknown as { layers: Array<Record<string, unknown>> };
  return { ...level, layers: [...level.layers, { id: 50, type: 'objectgroup', name: 'objects', objects: [object(1, 10, 10), object(2, 40, 40)], x: 0, y: 0, opacity: 1, visible: true, draworder: 'topdown' }] };
};
const commit = { sha: 'a'.repeat(40), author: 'bilo', email: 'b@x', date: '2026-12-01T10:00:00Z', subject: 'Edit level level' };

beforeEach(() => {
  stubCanvas();
  stubPointerEvents();
  for (const m of [get, list, history, at, notes, setNotes]) m.mockReset();
  list.mockResolvedValue({ ok: true, value: { scenes: [{ scene: 'level', bytes: 1, dimension: '2d', issue: null }], start: 'level', readsLevels: true } });
  get.mockResolvedValue({ ok: true, value: { level: withObjects(), issues: [], images: [] } });
  history.mockResolvedValue({ ok: true, value: { commits: [commit], more: false } });
  at.mockResolvedValue({ ok: true, value: { sha: commit.sha, level: withObjects(), issues: [] } });
  notes.mockResolvedValue({ ok: true, value: { notes: { version: 1, pins: [{ id: 'p1', x: 5, y: 6, text: 'check this', author: 'bilo', createdAt: '2026-12-01T10:00:00Z' }] } } });
  setNotes.mockResolvedValue({ ok: true, value: { sha: 'c0ffee' } });
  installBridge({ list, get, history, at, notes, setNotes });
  useLevelStore.setState({ byGame: {}, newSceneFor: null });
});
afterEach(() => {
  cleanup();
  removeBridge();
});

const pass = (label: string): void => {
  const violations = checkA11y(document.body);
  expect(violations, `${label}\n${formatViolations(violations)}`).toEqual([]);
};
const chrome = (node: React.ReactNode) => <FrameChromeProvider chrome={createFrameChrome().chrome}>{node}</FrameChromeProvider>;
const client = (node: React.ReactNode) => <QueryClientProvider client={newClient()}>{node}</QueryClientProvider>;

describe('the a11y rules themselves', () => {
  it('flag an unnamed button, a bad role, a positive tabindex and a duplicate id', () => {
    render(<div><button type="button" /><div role="nonsense" /><span tabIndex={3} /><i id="x" /><i id="x" /><div role="button" /></div>);
    expect(checkA11y().map((v) => v.rule).sort()).toEqual(['accessible-name', 'accessible-name', 'aria-valid-role', 'duplicate-id', 'tabindex-positive', 'widget-focusable']);
  });
});

describe('level editor panels', () => {
  it('G1 the editor: toolbar, canvas, outliner and inspector', async () => {
    render(chrome(client(<LevelEditor gameId="g1" />)));
    await screen.findByTestId('level-editor');
    expect(screen.getByTestId('level-editor')).toBeTruthy();
    pass('editor');
  });

  it('G1 the History tab, a commit selected and the read-only version banner', async () => {
    render(chrome(client(<LevelEditor gameId="g1" />)));
    await screen.findByTestId('level-editor');
    fireEvent.click(screen.getByTestId('level-history-toggle'));
    fireEvent.click(await screen.findByRole('button', { name: /Edit level level/ }));
    await screen.findByTestId('level-history-summary');
    expect(screen.getByTestId('level-history')).toBeTruthy();
    pass('history');
    fireEvent.click(await screen.findByTestId('level-history-view'));
    pass('history, read-only version');
  });

  it('G1 the Pins tab', async () => {
    render(chrome(client(<LevelEditor gameId="g1" />)));
    await screen.findByTestId('level-editor');
    fireEvent.click(screen.getByTestId('level-history-toggle'));
    fireEvent.click(screen.getByRole('tab', { name: /Pins/ }));
    await screen.findByTestId('level-pin-row');
    pass('pins');
  });

  it('G1 the scatter panel', () => {
    render(chrome(<ScatterPanel settings={{ ...DEFAULT_SCATTER, sources: [{ kind: 'model', name: 'tree.glb', weight: 1 }], seed: 9 }} prefabs={[{ name: 'camp', dimension: '3d', objects: 3 }]} onChange={() => undefined} is3d />));
    expect(screen.getByTestId('scatter-panel')).toBeTruthy();
    pass('scatter');
  });

  it('G1 the wangset editor', () => {
    const level = { ...buildBlankLevel({ width: 4, height: 4, tilewidth: 16, tileheight: 16, orientation: 'orthogonal', baseLayer: 'ground' }), tilesets: [{ firstgid: 1, name: 'ground', image: 'g.png', columns: 2, tilecount: 4, tilewidth: 16, tileheight: 16, margin: 0, spacing: 0 }] };
    render(chrome(<WangsetEditor level={level} images={[]} initialTileset={0} onDone={() => undefined} onCancel={() => undefined} />));
    fireEvent.click(screen.getByText('New set'));
    pass('wangset');
  });

  it('G1 the environment and snap popovers, open', () => {
    render(<div><LevelEnvironmentPopover level={{}} readOnly={false} onWeather={vi.fn()} onTimeOfDay={vi.fn()} onTimeScale={vi.fn()} onProps={vi.fn()} onStroke={vi.fn()} onReset={vi.fn()} /><LevelSnapPopover snap={DEFAULT_LEVEL_SNAP} onChange={vi.fn()} is3d /></div>);
    fireEvent.click(screen.getByRole('button', { name: 'Environment' }));
    fireEvent.click(screen.getByRole('button', { name: 'Snap settings' }));
    expect(screen.getByLabelText('Weather')).toBeTruthy();
    expect(screen.getByLabelText('Angle snap')).toBeTruthy();
    pass('popovers');
  });

  it('G1 the shortcut help and the scene picker with its new-scene dialog', async () => {
    render(client(<div><LevelShortcutHelp open onClose={() => undefined} view="plan" dimension="2d" mac /><ScenePicker gameId="g1" /><NewSceneDialog gameId="g1" onClose={() => undefined} onCreated={() => undefined} /></div>));
    await screen.findByLabelText('Scene');
    expect(screen.getByRole('button', { name: 'Create' })).toBeTruthy();
    pass('help, picker, dialog');
  });
});
