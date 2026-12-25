import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EmbeddedSimCard } from './embedded-sim-card';

const read = vi.fn();

beforeEach(() => {
  read.mockReset().mockResolvedValue({
    ok: true,
    value: {
      scenario: {
        version: 1,
        id: 'sim-aaaaaaaaaaaa',
        kind: 'life',
        title: 'Glider gun',
        seed: 42,
        params: { width: 64, height: 64, rule: 'B3/S23', density: 0.25 },
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    },
  });
  window.midniteStudio = {
    simulator: { read },
  } as unknown as typeof window.midniteStudio;
});

afterEach(() => {
  cleanup();
  window.midniteStudio = undefined;
});

describe('EmbeddedSimCard', () => {
  it('mounts zero canvases when resting', async () => {
    const onActivate = vi.fn();
    const onOpen = vi.fn();
    render(
      <EmbeddedSimCard
        scenarioId="sim-aaaaaaaaaaaa"
        simKind="nbody"
        title="Sun-Earth-Moon"
        seed={1}
        paramsSnapshot={{ G: 1, dt: 0.01 }}
        notes="Resting card test"
        active={false}
        onActivate={onActivate}
        onDeactivate={vi.fn()}
        onOpenInSimulator={onOpen}
      />,
    );

    expect(document.querySelectorAll('canvas').length).toBe(0);
    expect(screen.queryByTestId('embedded-sim-preview')).toBeNull();
    expect(screen.getByText('Sun-Earth-Moon')).toBeTruthy();
    expect(screen.getByText('Resting card test')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Run preview' }));
    expect(onActivate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Open in Simulator' }));
    expect(onOpen).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(read).toHaveBeenCalledWith({ id: 'sim-aaaaaaaaaaaa' }));
    expect(document.querySelectorAll('canvas').length).toBe(0);
  });

  it('shows a graceful notice when the referenced scenario is missing', async () => {
    read.mockResolvedValue({ ok: false, kind: 'error', message: 'Not found' });
    render(
      <EmbeddedSimCard
        scenarioId="sim-bbbbbbbbbbbb"
        simKind="boids"
        title="Flock"
        seed={9}
        paramsSnapshot={{ count: 200, radius: 5 }}
        active={false}
        onActivate={vi.fn()}
        onDeactivate={vi.fn()}
        onOpenInSimulator={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('embedded-sim-missing')).toBeTruthy());
    expect(screen.getByTestId('embedded-sim-missing').textContent).toContain('sim-bbbbbbbbbbbb');
    expect(screen.getByText('Use snapshot')).toBeTruthy();
    expect(document.querySelectorAll('canvas').length).toBe(0);
  });

  it('mounts the preview canvas only once activated', () => {
    const onDeactivate = vi.fn();
    render(
      <EmbeddedSimCard
        scenarioId="sim-aaaaaaaaaaaa"
        simKind="life"
        title="Glider gun"
        seed={42}
        paramsSnapshot={{ width: 32, height: 32, rule: 'B3/S23', density: 0.25 }}
        active={true}
        onActivate={vi.fn()}
        onDeactivate={onDeactivate}
        onOpenInSimulator={vi.fn()}
      />,
    );

    expect(screen.getByTestId('embedded-sim-preview')).toBeTruthy();
    expect(document.querySelectorAll('canvas').length).toBe(1);

    fireEvent.click(screen.getAllByRole('button', { name: 'Stop preview' })[0]!);
    expect(onDeactivate).toHaveBeenCalled();
  });
});
