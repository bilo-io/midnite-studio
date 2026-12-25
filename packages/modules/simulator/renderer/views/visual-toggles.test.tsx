// vitest/jsdom: smoke tests verifying NBodyScene, AgentsScene, and AutomataCanvas honour visual toggles.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@react-three/fiber', () => ({
  Canvas: ({
    children,
    'data-quality': dataQuality,
    'data-grid': dataGrid,
    'data-trails': dataTrails,
  }: {
    children?: ReactNode;
    'data-quality'?: string;
    'data-grid'?: string;
    'data-trails'?: string;
  }) => (
    <div data-testid="r3f-canvas" data-quality={dataQuality} data-grid={dataGrid} data-trails={dataTrails}>
      {children}
    </div>
  ),
  useFrame: () => undefined,
  useThree: () => ({ gl: { capabilities: { isWebGL2: false } } }),
}));

vi.mock('@react-three/drei', () => ({
  OrbitControls: () => null,
  Stars: () => null,
}));

vi.mock('@react-three/postprocessing', () => ({
  EffectComposer: ({ children }: { children?: ReactNode }) => <div data-testid="effect-composer">{children}</div>,
  Bloom: () => <div data-testid="bloom-effect" />,
}));

import { createTrails } from '../sims/trails';
import { AgentsScene } from './agents-scene';
import { AutomataCanvas } from './automata-canvas';
import { NBodyScene } from './nbody-scene';

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('NBodyScene visual toggles', () => {
  it('propagates trails, showGrid, and quality attributes', () => {
    const store = { current: { positions: new Float32Array(3), trails: createTrails(1) } };
    const { rerender } = render(
      <NBodyScene
        bodies={[{ name: 'Sun', mass: 100, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, color: '#facc15', radius: 1 }]}
        store={store}
        bodyScale={10}
        trails
        distance={20}
        target={{ x: 0, y: 0, z: 0 }}
        showGrid
        quality="high"
      />,
    );
    const canvas = screen.getByTestId('r3f-canvas');
    expect(canvas.getAttribute('data-trails')).toBe('on');
    expect(canvas.getAttribute('data-grid')).toBe('on');
    expect(canvas.getAttribute('data-quality')).toBe('high');

    rerender(
      <NBodyScene
        bodies={[{ name: 'Sun', mass: 100, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, color: '#facc15', radius: 1 }]}
        store={store}
        bodyScale={10}
        trails={false}
        distance={20}
        target={{ x: 0, y: 0, z: 0 }}
        showGrid={false}
        quality="standard"
      />,
    );
    expect(canvas.getAttribute('data-trails')).toBe('off');
    expect(canvas.getAttribute('data-grid')).toBe('off');
    expect(canvas.getAttribute('data-quality')).toBe('standard');
  });
});

describe('AgentsScene visual toggles', () => {
  it('propagates trails, showGrid, and quality attributes', () => {
    const store = { current: { data: new Float32Array(0), len: 0 } };
    const { rerender } = render(
      <AgentsScene store={store} box={100} stride={6} max={100} colors={['#6366f1', '#6366f1']} trails showGrid quality="high" />,
    );
    const canvas = screen.getByTestId('r3f-canvas');
    expect(canvas.getAttribute('data-trails')).toBe('on');
    expect(canvas.getAttribute('data-grid')).toBe('on');
    expect(canvas.getAttribute('data-quality')).toBe('high');

    rerender(
      <AgentsScene store={store} box={100} stride={6} max={100} colors={['#6366f1', '#6366f1']} trails={false} showGrid={false} quality="standard" />,
    );
    expect(canvas.getAttribute('data-trails')).toBe('off');
    expect(canvas.getAttribute('data-grid')).toBe('off');
    expect(canvas.getAttribute('data-quality')).toBe('standard');
  });
});

describe('AutomataCanvas visual toggles', () => {
  it('shows gridlines only when enabled and zoomed in, and offers Reset view when transformed', () => {
    const onView = vi.fn();
    const ref = createRef<HTMLCanvasElement>();
    const { rerender } = render(
      <AutomataCanvas w={32} h={32} canvasRef={ref} view={{ zoom: 1, x: 0, y: 0 }} onView={onView} editable onStroke={() => undefined} showGrid />,
    );
    expect(screen.queryByTestId('automata-gridlines')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reset view' })).toBeNull();

    rerender(
      <AutomataCanvas w={32} h={32} canvasRef={ref} view={{ zoom: 4, x: 10, y: -5 }} onView={onView} editable onStroke={() => undefined} showGrid />,
    );
    expect(screen.getByTestId('automata-gridlines')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Reset view' }));
    expect(onView).toHaveBeenCalledWith({ zoom: 1, x: 0, y: 0 });

    rerender(
      <AutomataCanvas w={32} h={32} canvasRef={ref} view={{ zoom: 4, x: 10, y: -5 }} onView={onView} editable onStroke={() => undefined} showGrid={false} />,
    );
    expect(screen.queryByTestId('automata-gridlines')).toBeNull();
  });

  it('marks stamp preview mode when previewPattern is active', () => {
    const ref = createRef<HTMLCanvasElement>();
    render(
      <AutomataCanvas
        w={32}
        h={32}
        canvasRef={ref}
        view={{ zoom: 4, x: 0, y: 0 }}
        onView={() => undefined}
        editable
        onStroke={() => undefined}
        previewPattern={{ width: 3, height: 3, cells: [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]] }}
      />,
    );
    expect(screen.getByRole('img', { name: 'Cellular automaton' }).getAttribute('data-stamp-preview')).toBe('on');
  });
});
