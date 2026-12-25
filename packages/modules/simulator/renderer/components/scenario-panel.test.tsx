// vitest/jsdom: the panel over a fake `window.midniteStudio.simulator` bridge.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FrameChromeProvider } from '@midnite/studio-frame';
import type { SimScenario, SimScenarioSummary } from '@midnite/studio-shared';

import { SIMULATOR_CHROME, SimulatorDialogHost } from '../compose/simulator-chrome';
import { requestScenario } from '../scenario-events';
import { ScenarioPanel, type NotebookActionResult } from './scenario-panel';

const scenario = (over: Partial<SimScenario> = {}): SimScenario => ({
  version: 1,
  id: 'sim-aaaaaaaaaaaa',
  kind: 'life',
  title: 'Glider',
  seed: 1,
  params: {},
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...over,
});
const summary = (s: SimScenario): SimScenarioSummary => ({ id: s.id, kind: s.kind, title: s.title, updatedAt: s.updatedAt });

function install(stored: SimScenario[]) {
  const api = {
    list: vi.fn(async () => ({ ok: true as const, value: { scenarios: stored.map(summary), quarantined: 0 } })),
    read: vi.fn(async ({ id }: { id: string }) => ({ ok: true as const, value: { scenario: stored.find((s) => s.id === id)! } })),
    save: vi.fn(async ({ scenario: d }: { scenario: { title: string } }) => {
      const made = scenario({ id: 'sim-bbbbbbbbbbbb', title: d.title });
      stored.push(made);
      return { ok: true as const, value: { scenario: made } };
    }),
    rename: vi.fn(),
    remove: vi.fn(),
  };
  Object.assign(window, { midniteStudio: { simulator: api } });
  return api;
}

const mount = (apply: (s: SimScenario) => string | null = () => null) =>
  render(
    <FrameChromeProvider chrome={SIMULATOR_CHROME}>
      <ScenarioPanel kinds={['life', 'elementary']} kind="life" capture={async () => ({ seed: 1, params: {} })} apply={apply} />
      <SimulatorDialogHost />
    </FrameChromeProvider>,
  );

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (window as { midniteStudio?: unknown }).midniteStudio;
});

describe('ScenarioPanel', () => {
  it('lists only the scenarios of its kinds', async () => {
    install([scenario(), scenario({ id: 'sim-cccccccccccc', kind: 'nbody', title: 'Orbit' })]);
    mount();
    expect(await screen.findByText('Glider')).toBeTruthy();
    expect(screen.queryByText('Orbit')).toBeNull();
  });

  it('still loads its list when StrictMode mounts it twice', async () => {
    install([scenario()]);
    render(
      <StrictMode>
        <FrameChromeProvider chrome={SIMULATOR_CHROME}>
          <ScenarioPanel kinds={['life']} kind="life" capture={async () => ({ seed: 1, params: {} })} apply={() => null} />
        </FrameChromeProvider>
      </StrictMode>,
    );
    expect(await screen.findByText('Glider')).toBeTruthy();
  });

  it('asks for a title on Save, then lists the new scenario', async () => {
    const api = install([]);
    mount();
    await screen.findByText('No saved scenarios yet.');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const input = await screen.findByRole('textbox');
    fireEvent.change(input, { target: { value: 'My run' } });
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Save' }).at(-1)!);
    });
    await waitFor(() => expect(api.save).toHaveBeenCalled());
    expect(await screen.findByText('My run')).toBeTruthy();
  });

  it('shows the cannot-open message for a scenario whose params do not fit, and keeps it listed', async () => {
    install([scenario()]);
    mount(() => 'invalid');
    fireEvent.click(await screen.findByText('Glider'));
    expect(await screen.findByText(/cannot be opened/)).toBeTruthy();
    expect(screen.getByText('Glider')).toBeTruthy();
  });

  it('shows an error banner with Retry when the list fails', async () => {
    const api = install([]);
    api.list.mockResolvedValueOnce({ ok: false, kind: 'error', message: 'disk gone' } as never);
    mount();
    expect(await screen.findByText('disk gone')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No saved scenarios yet.')).toBeTruthy();
  });

  const withNotebook = (props: Partial<Parameters<typeof ScenarioPanel>[0]>) =>
    render(
      <FrameChromeProvider chrome={SIMULATOR_CHROME}>
        <ScenarioPanel kinds={['life']} kind="life" capture={async () => ({ seed: 3, params: { rule: 'B3/S23' } })} apply={() => null} {...props} />
      </FrameChromeProvider>,
    );

  it('saves an unsaved run before embedding it, then names the notebook it went to', async () => {
    const api = install([]);
    const onEmbedInNotebook = vi.fn(async (): Promise<NotebookActionResult> => ({ ok: true, value: { title: 'Lab notes' } }));
    withNotebook({ onEmbedInNotebook });
    await screen.findByText('No saved scenarios yet.');
    fireEvent.click(screen.getByRole('button', { name: 'Embed in notebook' }));
    expect(await screen.findByText('Added to “Lab notes”')).toBeTruthy();
    expect(api.save).toHaveBeenCalledTimes(1);
    expect(onEmbedInNotebook).toHaveBeenCalledWith(
      expect.objectContaining({ scenarioId: 'sim-bbbbbbbbbbbb', simKind: 'life', seed: 3, paramsSnapshot: { rule: 'B3/S23' } }),
    );
  });

  it('shows why an export failed instead of claiming it worked', async () => {
    install([]);
    withNotebook({ onExportRunToTable: async () => ({ ok: false, kind: 'error', message: 'disk full' }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Export run to table' }));
    expect((await screen.findByRole('alert')).textContent).toBe('disk full');
    expect(screen.queryByText(/Added to/)).toBeNull();
  });

  it('opens a scenario asked for from outside, and leaves one of another kind for its own view', async () => {
    install([scenario()]);
    const apply = vi.fn(() => null);
    requestScenario({ id: 'sim-aaaaaaaaaaaa', kind: 'nbody' });
    mount(apply);
    await screen.findByText('Glider');
    expect(apply).not.toHaveBeenCalled();
    act(() => requestScenario({ id: 'sim-aaaaaaaaaaaa', kind: 'life' }));
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: /Glider/ }).getAttribute('aria-current')).toBe('true'));
  });
});
