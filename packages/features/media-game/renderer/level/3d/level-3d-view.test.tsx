// jsdom: WebGL is not available, so the canvas and the scene are stubbed; what is under test is the view's own
// chrome and keys (Phase 137 Theme D). Real gizmo dragging is covered by the Verification gate.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { checkA11y, formatViolations } from '../a11y-rules';
import { createEditState } from '../level-edit-model';
import { blankLevel3d } from '../test-helpers';
import Level3dView from './level-3d-view';
import { useLevelViewStore } from './level-view-store';

type SceneProps = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- the stub reads whatever the view hands the scene
const scene = vi.hoisted(() => ({ props: null as Record<string, any> | null })); // eslint-disable-line @typescript-eslint/no-explicit-any
vi.mock('@react-three/fiber', () => ({ Canvas: ({ children }: { children?: React.ReactNode }) => <><canvas data-testid="gl" aria-label="3D scene" />{children}</> }));
vi.mock('./level-scene', () => ({
  LevelScene: (p: SceneProps) => {
    scene.props = p;
    // A camera straight above the level, looking down: the pointer's ray hits the ground under the cursor's x.
    p.ray.current = (x: number) => ({ origin: [x / 10, 10, 0], dir: [0, -1, 0] });
    return null;
  }, NO_DRAFT: { volume: null, path: [], aim: null }, SCENE_BACKGROUND: '#000', disposeTree: () => undefined }));

beforeAll(() => {
  // jsdom draws no canvas: the minimap's painter finds no context and stops.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  useLevelViewStore.setState({ pivot: 'pivot', space: 'world' });
});

const mount = (extra: Partial<ComponentProps<typeof Level3dView>> = {}) => {
  const state = createEditState(blankLevel3d());
  return render(
    <Level3dView
      gameId="g1"
      level={state.level}
      terrain={null}
      selection={null}
      selected={[]}
      readOnly={false}
      tool="select"
      entityName="prop"
      objectLayerId={null}
      pathDraft={[]}
      onPathPoint={() => undefined}
      update={() => undefined}
      enterFrom={null}
      handle={{ current: null }}
      onEditorKey={() => undefined}
      {...extra}
    />,
  );
};
const checked = (group: string) => Array.from(screen.getByRole('radiogroup', { name: group }).querySelectorAll('[role=radio]')).find((r) => r.getAttribute('aria-checked') === 'true')?.getAttribute('aria-label');

describe('Level3dView chrome (Phase 137 Theme D)', () => {
  it('D6 Z flips Pivot / Centre and X flips Local / World, and the store keeps them', () => {
    mount();
    const view = screen.getByTestId('level-3d-view');
    expect([checked('Gizmo pivot'), checked('Gizmo space')]).toEqual(['Pivot', 'World']);
    fireEvent.keyDown(view, { key: 'z' });
    fireEvent.keyDown(view, { key: 'x' });
    expect([checked('Gizmo pivot'), checked('Gizmo space')]).toEqual(['Centre', 'Local']);
    expect([useLevelViewStore.getState().pivot, useLevelViewStore.getState().space]).toEqual(['centre', 'local']);
    fireEvent.keyDown(view, { key: 'z' });
    expect(checked('Gizmo pivot')).toBe('Pivot');
  });

  it('the radios click too', () => {
    mount();
    fireEvent.click(screen.getByRole('radio', { name: 'Local' }));
    expect(checked('Gizmo space')).toBe('Local');
  });
});

describe('Level3dView shadow toggle (Phase 144 Theme E)', () => {
  it('E1 the toggle is disabled when the Optimisation preset has shadows off', () => {
    useLevelViewStore.setState({ optimisation: 1 });
    mount();
    expect((screen.getByTestId('level-shadows') as HTMLButtonElement).disabled).toBe(false);
    cleanup();
    useLevelViewStore.setState({ optimisation: 4 });
    mount();
    expect((screen.getByTestId('level-shadows') as HTMLButtonElement).disabled).toBe(true);
    useLevelViewStore.setState({ optimisation: 1 });
  });
  it('the Lit toggle flips the store', () => {
    mount();
    fireEvent.click(screen.getByTestId('level-lit'));
    expect(useLevelViewStore.getState().lit).toBe(false);
    useLevelViewStore.setState({ lit: true });
  });
});

describe('Level3dView review layers (Phase 145 Themes C, D, E, F)', () => {
  afterEach(() => {
    scene.props = null;
    useLevelViewStore.setState({ minimap: true });
  });

  it('C and D hand the scene a box per diff item and a marker per pin', () => {
    mount({
      review: {
        diff: [
          { kind: 'added', id: 1, label: 'crate', x: 64, y: 64 },
          { kind: 'removed', id: 2, label: 'barrel', x: 96, y: 96 },
        ],
        pins: [{ id: 'p1', at: { x: 32, y: 32 }, resolved: false }],
      },
    });
    expect(scene.props?.review.diff.boxes.map((b: { kind: string }) => b.kind)).toEqual(['added', 'removed']);
    expect(scene.props?.review.pins).toHaveLength(1);
  });

  it('draws no review layer for a level with no history, notes or ruler', () => {
    mount({ review: { diff: [], pins: [] } });
    expect(scene.props?.review).toBeUndefined();
  });

  it('E shows the minimap over the scene and drops it with the toggle', () => {
    useLevelViewStore.setState({ minimap: true });
    mount();
    expect(screen.getByTestId('level-minimap')).toBeTruthy();
    cleanup();
    useLevelViewStore.setState({ minimap: false });
    mount();
    expect(screen.queryByTestId('level-minimap')).toBeNull();
  });

  it('E follows the camera with a footprint once the scene reports its pose', () => {
    useLevelViewStore.setState({ minimap: true });
    mount();
    expect(typeof scene.props?.onPose).toBe('function');
  });

  it('F a drag with the Measure tool reports a ruler between two ground points, on a read-only level too', () => {
    const onRuler = vi.fn();
    mount({ tool: 'measure', readOnly: true, onRuler });
    const gl = screen.getByTestId('gl');
    // jsdom has no PointerEvent, so the press is a MouseEvent of that name (React listens by name).
    act(() => void gl.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 })));
    expect(onRuler).toHaveBeenCalledTimes(1);
    expect(onRuler.mock.calls[0]![0].from).toEqual(onRuler.mock.calls[0]![0].to);
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 320, clientY: 0 }));
    const end = onRuler.mock.calls.at(-1)![0];
    expect(end.to.x).toBeGreaterThan(end.from.x);
  });

  it('F the ruler comes back as a readout in the scene', () => {
    mount({ tool: 'measure', ruler: { from: { x: 0, y: 0 }, to: { x: 128, y: 0 }, fromH: 0, toH: 3 } });
    expect(scene.props?.review.ruler.label).toBe('5 m (4 m flat) · 4 tiles · 0°');
  });

  it('G the 3D view with its minimap, a measure tool and the review layers passes the structural a11y rules', () => {
    useLevelViewStore.setState({ minimap: true });
    mount({ tool: 'measure', ruler: { from: { x: 0, y: 0 }, to: { x: 64, y: 0 } }, review: { diff: [{ kind: 'moved', id: 1, label: 'crate', x: 64, y: 64, from: { x: 32, y: 32 } }], pins: [{ id: 'p', at: { x: 0, y: 0 }, resolved: false }] } });
    expect(screen.getByLabelText(/Minimap/)).toBeTruthy();
    expect(formatViolations(checkA11y())).toBe('');
  });

  it('F the minimap is not a tool surface: pressing it with a drawing tool does not start a gesture', () => {
    const onPathPoint = vi.fn();
    useLevelViewStore.setState({ minimap: true });
    mount({ tool: 'path', objectLayerId: 1, onPathPoint });
    act(() => void screen.getByTestId('level-minimap').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 4, clientY: 4 })));
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 4, clientY: 4 }));
    expect(onPathPoint).not.toHaveBeenCalled();
  });
});
