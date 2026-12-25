import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FrameChromeProvider } from '@midnite/studio-frame';
import type { ScienceNotebook, ScienceSimulationCell } from '@midnite/studio-shared';

import { SCIENCE_CHROME } from '../compose/science-chrome';
import { NotebookEditor } from './notebook-editor';
import { SimulationCellView, type RenderSimulationCell } from './simulation-cell';

const simA: ScienceSimulationCell = {
  kind: 'simulation',
  id: 'c-11111111',
  scenarioId: 'sim-aaaaaaaaaaaa',
  simKind: 'life',
  title: 'Glider gun',
  seed: 42,
  paramsSnapshot: { rule: 'B3/S23', width: 128, height: 128, density: 0.25 },
  notes: 'Classic Gosper glider gun',
};

const simB: ScienceSimulationCell = {
  kind: 'simulation',
  id: 'c-22222222',
  scenarioId: 'sim-bbbbbbbbbbbb',
  simKind: 'nbody',
  title: 'Sun-Earth-Moon',
  seed: 7,
  paramsSnapshot: { G: 1, dt: 0.01 },
};

const notebook: ScienceNotebook = {
  version: 2,
  id: 'nb-aaaaaaaaaaaa',
  title: 'Simulations',
  discipline: 'physics',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  cells: [simA, simB],
};

beforeEach(() => {
  window.midniteStudio = {
    science: {
      write: vi.fn().mockResolvedValue({ ok: true, value: { updatedAt: '2026-01-02T00:00:00.000Z' } }),
      rename: vi.fn().mockResolvedValue({ ok: true }),
    },
  } as unknown as typeof window.midniteStudio;
});

afterEach(() => {
  cleanup();
  window.midniteStudio = undefined;
});

describe('SimulationCellView', () => {
  it('renders a graceful fallback card when no slot renderer is provided', () => {
    const onOpen = vi.fn();
    render(
      <SimulationCellView
        cell={simA}
        active={false}
        onActivate={vi.fn()}
        onDeactivate={vi.fn()}
        onOpenInSimulator={onOpen}
        onChange={vi.fn()}
      />,
    );

    const card = screen.getByTestId('simulation-cell-fallback');
    expect(card.textContent).toContain('Glider gun');
    expect(card.textContent).toContain('Game of Life');
    expect(card.textContent).toContain('seed 42');
    expect(card.textContent).toContain('rule: B3/S23');
    expect(card.textContent).toContain('Classic Gosper glider gun');
    expect(card.textContent).toContain('sim-aaaaaaaaaaaa');

    fireEvent.click(screen.getByRole('button', { name: 'Open in Simulator' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('delegates to renderSimulationCell and merges onSyncParams', () => {
    const onChange = vi.fn();
    const slot: RenderSimulationCell = ({ cell, active, onSyncParams }) => (
      <div data-testid="custom-slot" data-active={active ? 'yes' : 'no'}>
        <span>{cell.title}</span>
        <button type="button" onClick={() => onSyncParams({ seed: 99, title: 'Updated' })}>
          Sync
        </button>
      </div>
    );

    render(
      <SimulationCellView
        cell={simA}
        active={true}
        onActivate={vi.fn()}
        onDeactivate={vi.fn()}
        onOpenInSimulator={vi.fn()}
        onChange={onChange}
        renderSimulationCell={slot}
      />,
    );

    expect(screen.getByTestId('custom-slot').getAttribute('data-active')).toBe('yes');
    fireEvent.click(screen.getByRole('button', { name: 'Sync' }));
    expect(onChange).toHaveBeenCalledWith({ ...simA, seed: 99, title: 'Updated' });
  });
});

describe('NotebookEditor simulation slot', () => {
  it('enforces at most one active inline simulation preview per notebook', () => {
    const slot: RenderSimulationCell = ({ cell, active, onActivate, onDeactivate }) => (
      <div data-testid={`slot-${cell.id}`} data-preview-active={active ? 'true' : 'false'}>
        <button type="button" onClick={onActivate}>
          Run {cell.title}
        </button>
        <button type="button" onClick={onDeactivate}>
          Stop {cell.title}
        </button>
      </div>
    );

    const onOpenSimulation = vi.fn();
    render(
      <FrameChromeProvider chrome={SCIENCE_CHROME}>
        <NotebookEditor
          notebook={notebook}
          onSaved={() => undefined}
          renderSimulationCell={slot}
          onOpenSimulation={onOpenSimulation}
        />
      </FrameChromeProvider>,
    );

    const slotA = () => screen.getByTestId(`slot-${simA.id}`).getAttribute('data-preview-active');
    const slotB = () => screen.getByTestId(`slot-${simB.id}`).getAttribute('data-preview-active');

    // Initially neither is active.
    expect(slotA()).toBe('false');
    expect(slotB()).toBe('false');

    // Activating A activates only A.
    fireEvent.click(screen.getByRole('button', { name: 'Run Glider gun' }));
    expect(slotA()).toBe('true');
    expect(slotB()).toBe('false');

    // Activating B automatically deactivates A.
    fireEvent.click(screen.getByRole('button', { name: 'Run Sun-Earth-Moon' }));
    expect(slotA()).toBe('false');
    expect(slotB()).toBe('true');

    // Stopping B deactivates B.
    fireEvent.click(screen.getByRole('button', { name: 'Stop Sun-Earth-Moon' }));
    expect(slotA()).toBe('false');
    expect(slotB()).toBe('false');
  });

  it('adds a simulation cell via the Add cell menu', () => {
    render(
      <FrameChromeProvider chrome={SCIENCE_CHROME}>
        <NotebookEditor notebook={{ ...notebook, cells: [] }} onSaved={() => undefined} />
      </FrameChromeProvider>,
    );

    fireEvent.click(screen.getByText('Add cell'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Simulation' }));
    expect(screen.getByTestId('simulation-cell-fallback')).toBeTruthy();
  });
});
