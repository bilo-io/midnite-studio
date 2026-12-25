import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PLOT_COLORS, PlotSvg, niceTicks } from './plot-svg';
import { samplePlot, type PlotCell, type PlotSamples } from './sample';

afterEach(cleanup);

function mockRect(svg: SVGSVGElement) {
  svg.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 640, bottom: 360, width: 640, height: 360, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
}

function dispatchPointer(el: Element, type: 'pointerdown' | 'pointermove' | 'pointerup', init: { clientX: number; clientY: number; button?: number }) {
  fireEvent(
    el,
    new MouseEvent(type, { bubbles: true, cancelable: true, button: init.button ?? 0, clientX: init.clientX, clientY: init.clientY }),
  );
}

const plot = (exprs: string[], min: number, max: number): PlotCell => ({
  kind: 'plot',
  id: 'c-aaaaaaaa',
  series: exprs.map((expr) => ({ expr })),
  x: { min, max },
  y: 'auto',
});

const linearSamples: PlotSamples = {
  xs: [0, 1, 2, 3, 4],
  series: [{ label: 'obs', ys: [1, 3, 5, 7, 9] }],
};

describe('niceTicks', () => {
  it('rounds to 1, 2, 5 steps', () => {
    expect(niceTicks(0, 10, 6)).toEqual([0, 2, 4, 6, 8, 10]);
  });
});

describe('PlotSvg', () => {
  it('breaks the path at the asymptotes of tan(x)', () => {
    const { container } = render(<PlotSvg samples={samplePlot(plot(['tan(x)'], -3, 3), new Map())} y={{ min: -5, max: 5 }} />);
    const d = container.querySelector('path')!.getAttribute('d')!;
    expect(d.match(/M/g)!.length).toBeGreaterThan(1);
  });

  it('draws one path per series in the first colours', () => {
    const { container } = render(<PlotSvg samples={samplePlot(plot(['sin(x)', 'cos(x)'], 0, 6), new Map())} y="auto" />);
    const paths = [...container.querySelectorAll('path')];
    expect(paths.map((p) => p.getAttribute('stroke'))).toEqual([PLOT_COLORS[0], PLOT_COLORS[1]]);
  });

  it('renders scatter circles and bar rects for those modes', () => {
    const { container, rerender } = render(<PlotSvg samples={linearSamples} y="auto" mode="scatter" />);
    expect(container.querySelectorAll('[data-series-mode="scatter"] circle')).toHaveLength(5);

    rerender(<PlotSvg samples={linearSamples} y="auto" mode="bar" />);
    expect(container.querySelectorAll('[data-series-mode="bar"] rect')).toHaveLength(5);
  });

  it('displays optional title and axis labels', () => {
    render(<PlotSvg samples={linearSamples} y="auto" title="Velocity" xLabel="t (s)" yLabel="v (m/s)" />);
    expect(screen.getByText('Velocity')).toBeTruthy();
    expect(screen.getByText('t (s)')).toBeTruthy();
    expect(screen.getByText('v (m/s)')).toBeTruthy();
  });

  it('renders a dashed regression overlay and R² badge', () => {
    render(<PlotSvg samples={linearSamples} y="auto" mode="scatter" fit={{ kind: 'linear', seriesIndex: 0 }} />);
    expect(screen.getByTestId('plot-fit-curve')).toBeTruthy();
    const badge = screen.getByTestId('plot-fit-badge');
    expect(badge.textContent).toContain('y = 2x + 1');
    expect(badge.textContent).toContain('R² = 1.0000');
  });

  it('shows a non-NaN status message when curve fit is underdetermined', () => {
    const onePoint: PlotSamples = { xs: [1], series: [{ label: 'obs', ys: [2] }] };
    render(<PlotSvg samples={onePoint} y="auto" fit={{ kind: 'linear', seriesIndex: 0 }} />);
    expect(screen.getByTestId('plot-fit-error').textContent).toContain('Need at least 2');
    expect(screen.queryByTestId('plot-fit-badge')).toBeNull();
  });

  it('shows hover crosshair and tooltip snapping to nearest point', () => {
    const { container } = render(<PlotSvg samples={linearSamples} y={{ min: 0, max: 10 }} />);
    const svg = container.querySelector('svg')!;
    mockRect(svg);
    dispatchPointer(svg, 'pointermove', { clientX: 340, clientY: 180 });
    expect(screen.getByTestId('plot-crosshair')).toBeTruthy();
    const tooltip = screen.getByTestId('plot-tooltip');
    expect(tooltip.textContent).toContain('obs');
    expect(tooltip.textContent).toContain('x = 2');
    expect(tooltip.textContent).toContain('y = 5');
  });

  it('supports drag-to-zoom and Reset zoom', () => {
    const { container } = render(<PlotSvg samples={linearSamples} y={{ min: 0, max: 10 }} />);
    const svg = container.querySelector('svg')!;
    mockRect(svg);
    expect(screen.queryByText('Reset zoom')).toBeNull();

    dispatchPointer(svg, 'pointerdown', { button: 0, clientX: 120, clientY: 80 });
    dispatchPointer(svg, 'pointermove', { clientX: 300, clientY: 220 });
    expect(screen.getByTestId('plot-zoom-box')).toBeTruthy();
    dispatchPointer(svg, 'pointerup', { button: 0, clientX: 300, clientY: 220 });
    expect(screen.getByText('Reset zoom')).toBeTruthy();

    fireEvent.click(screen.getByText('Reset zoom'));
    expect(screen.queryByText('Reset zoom')).toBeNull();
  });

  it('leaves a plain wheel to the page', () => {
    const { container } = render(<PlotSvg samples={linearSamples} y={{ min: 0, max: 10 }} />);
    const svg = container.querySelector('svg')!;
    mockRect(svg);
    // `fireEvent` answers false when the event was cancelled.
    expect(fireEvent.wheel(svg, { clientX: 320, clientY: 180, deltaY: -100 })).toBe(true);
    expect(screen.queryByText('Reset zoom')).toBeNull();
  });

  it.each([
    ['a pinch', { ctrlKey: true }],
    ['Cmd+wheel', { metaKey: true }],
  ])('zooms on %s and stops the page from zooming or scrolling', (_name, modifier) => {
    const add = vi.spyOn(SVGSVGElement.prototype, 'addEventListener');
    const { container } = render(<PlotSvg samples={linearSamples} y={{ min: 0, max: 10 }} />);
    // jsdom cancels passive listeners too, so the option itself is what proves the browser will honour it.
    expect(add.mock.calls.filter(([type]) => type === 'wheel').map(([, , options]) => options)).toEqual([{ passive: false }]);
    add.mockRestore();
    const svg = container.querySelector('svg')!;
    mockRect(svg);
    expect(fireEvent.wheel(svg, { clientX: 320, clientY: 180, deltaY: -100, ...modifier })).toBe(false);
    expect(screen.getByText('Reset zoom')).toBeTruthy();
  });
});
