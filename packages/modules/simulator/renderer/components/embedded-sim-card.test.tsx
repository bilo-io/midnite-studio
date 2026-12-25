import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { scenariosChanged } from '../scenario-events';
import { EmbeddedSimCard, type EmbeddedSimCardProps } from './embedded-sim-card';

const read = vi.fn();
const list = vi.fn();

beforeEach(() => {
  list.mockReset().mockResolvedValue({ ok: true, value: { scenarios: [], quarantined: 0 } });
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
    simulator: { read, list },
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
    expect(screen.getByRole('button', { name: 'Run preview' })).toHaveProperty('disabled', false);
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

  const card = (over: Partial<EmbeddedSimCardProps> = {}) => (
    <EmbeddedSimCard
      scenarioId="sim-aaaaaaaaaaaa"
      simKind="life"
      title="Glider gun"
      seed={42}
      paramsSnapshot={{ density: 0.25, rule: 'B3/S23', height: 64, width: 64 }}
      active={false}
      onActivate={vi.fn()}
      onDeactivate={vi.fn()}
      onOpenInSimulator={vi.fn()}
      {...over}
    />
  );
  const saved = async () => (await read.mock.results[0]!.value).value.scenario;

  it('offers no Sync while the cell matches the saved scenario, whatever the key order', async () => {
    render(card({ onSyncParams: vi.fn() }));
    await screen.findByText(/^saved /);
    expect(screen.queryByRole('button', { name: 'Sync' })).toBeNull();
  });

  it('shows what the cell stores and offers Sync once the saved scenario changes', async () => {
    const onSyncParams = vi.fn();
    render(card({ onSyncParams }));
    await screen.findByText(/^saved /);
    const scenario = { ...(await saved()), title: 'Glider gun II', params: { width: 64, height: 64, rule: 'B36/S23', density: 0.25 } };
    read.mockResolvedValue({ ok: true, value: { scenario } });
    // Saved in Simulator while the notebook stays mounted beside it.
    scenariosChanged();

    fireEvent.click(await screen.findByRole('button', { name: 'Sync' }));
    expect(screen.getByText('rule: B3/S23')).toBeTruthy();
    expect(onSyncParams).toHaveBeenCalledWith({
      scenarioId: 'sim-aaaaaaaaaaaa',
      simKind: 'life',
      title: 'Glider gun II',
      seed: 42,
      paramsSnapshot: scenario.params,
    });
  });

  it('links a saved scenario to a cell that has none', async () => {
    const onSyncParams = vi.fn();
    const scenario = (await read()).value.scenario;
    read.mockImplementation(async ({ id }: { id: string }) =>
      id === scenario.id ? { ok: true, value: { scenario } } : { ok: false, kind: 'error', message: 'Not found' },
    );
    list.mockResolvedValue({ ok: true, value: { scenarios: [scenario], quarantined: 0 } });
    render(card({ scenarioId: 'sim-000000000000', paramsSnapshot: undefined, onSyncParams }));
    expect(await screen.findByText('No saved scenario is linked to this cell.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Run preview' })).toHaveProperty('disabled', true);
    fireEvent.change(await screen.findByLabelText('Link a saved scenario'), { target: { value: scenario.id } });
    await waitFor(() => expect(onSyncParams).toHaveBeenCalledWith(expect.objectContaining({ scenarioId: scenario.id, title: 'Glider gun' })));
  });
});
