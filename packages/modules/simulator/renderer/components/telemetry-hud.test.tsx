import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Sparkline } from './sparkline';
import { formatDriftPercent, TelemetryHud } from './telemetry-hud';

const store = new Map<string, string>();
const memoryStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    store.set(k, v);
  },
  removeItem: (k: string) => {
    store.delete(k);
  },
  clear: () => {
    store.clear();
  },
};

beforeEach(() => {
  Object.defineProperty(window, 'localStorage', { value: memoryStorage, configurable: true });
  window.localStorage.clear();
});

afterEach(cleanup);

describe('formatDriftPercent', () => {
  it('formats zero, tiny, small, and larger drifts cleanly', () => {
    expect(formatDriftPercent(undefined)).toBe('—');
    expect(formatDriftPercent(Number.NaN)).toBe('—');
    expect(formatDriftPercent(0)).toBe('0.00%');
    expect(formatDriftPercent(1e-7)).toBe('<0.001%');
    expect(formatDriftPercent(0.0025)).toBe('0.250%');
    expect(formatDriftPercent(0.035)).toBe('3.50%');
  });
});

describe('TelemetryHud', () => {
  it('renders nbody kinetic, potential, total energy, and drift badge', () => {
    render(
      <TelemetryHud
        kind="nbody"
        fps={60}
        tickRate={120}
        stats={{ kinetic: 1.25, potential: -2.5, energy: -1.25, energyDrift: 0.0002 }}
      />,
    );
    expect(screen.getByTestId('hud-kinetic').textContent).toBe('1.250');
    expect(screen.getByTestId('hud-potential').textContent).toBe('-2.500');
    expect(screen.getByTestId('hud-energy').textContent).toBe('-1.250');
    expect(screen.getByTestId('hud-energy-drift').textContent).toBe('0.020%');
    expect(screen.getByText('60 fps')).toBeDefined();
    expect(screen.getByText('120 tick/s')).toBeDefined();
  });

  it('renders predprey counts and ratio, boids metrics, and life metrics', () => {
    const { rerender } = render(<TelemetryHud kind="predprey" stats={{ prey: 120, predators: 15 }} />);
    expect(screen.getByTestId('hud-prey').textContent).toBe('120');
    expect(screen.getByTestId('hud-predators').textContent).toBe('15');
    expect(screen.getByTestId('hud-ratio').textContent).toBe('8.0 : 1');

    rerender(<TelemetryHud kind="boids" stats={{ count: 400, meanSpeed: 3.45, polarisation: 0.782 }} />);
    expect(screen.getByTestId('hud-count').textContent).toBe('400');
    expect(screen.getByTestId('hud-mean-speed').textContent).toBe('3.45');
    expect(screen.getByTestId('hud-alignment').textContent).toBe('78.2%');

    rerender(<TelemetryHud kind="life" stats={{ population: 512, density: 12.5, births: 34, deaths: 21 }} />);
    expect(screen.getByTestId('hud-alive').textContent).toBe('512');
    expect(screen.getByTestId('hud-density').textContent).toBe('12.5%');
    expect(screen.getByTestId('hud-delta').textContent).toBe('+34 / -21');
  });

  it('embeds multi-series sparkline and toggles collapsed state', () => {
    render(
      <TelemetryHud
        kind="predprey"
        storageKey="test-pp-hud"
        stats={{ prey: 50, predators: 10 }}
        chart={
          <Sparkline
            compact
            series={[
              { label: 'Prey', color: '#22c55e', values: [40, 50] },
              { label: 'Predators', color: '#ef4444', values: [8, 10] },
            ]}
          />
        }
      />,
    );
    expect(screen.getByRole('img', { name: 'Prey and Predators' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Hide telemetry HUD' }));
    expect(screen.queryByRole('img', { name: 'Prey and Predators' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show telemetry HUD' }));
    expect(screen.getByRole('img', { name: 'Prey and Predators' })).toBeDefined();
  });
});
