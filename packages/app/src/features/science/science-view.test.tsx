import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const appendToNotebook = vi.hoisted(() => vi.fn());
const requestScenario = vi.hoisted(() => vi.fn());

vi.mock('@midnite/studio-module-science/renderer', async () => {
  const { LuBookOpen, LuLayoutTemplate, LuNotebookText } = await import('react-icons/lu');
  const { PiFlaskFill } = await import('react-icons/pi');
  return {
    scienceManifest: { module: 'science', label: 'Science', glyph: 'PiFlaskFill', accent: '#06b6d4', features: [], views: [] },
    SCIENCE_NAV_GROUP: {
      id: 'science',
      label: 'Science',
      icon: PiFlaskFill,
      accent: '#06b6d4',
      views: [
        { id: 'notebooks', label: 'Notebooks', icon: LuNotebookText },
        { id: 'templates', label: 'Templates', icon: LuLayoutTemplate },
        { id: 'reference', label: 'Reference', icon: LuBookOpen },
      ],
    },
    appendToNotebook,
    SciencePane: ({ view, onOpenSimulation }: { view: string; onOpenSimulation: (cell: object) => void }) => (
      <div data-testid="mock-science-pane" data-view={view}>
        Science:{view}
        <button type="button" onClick={() => onOpenSimulation({ scenarioId: 'sim-aaaaaaaaaaaa', simKind: 'nbody' })}>
          open cell
        </button>
      </div>
    ),
  };
});

vi.mock('@midnite/studio-module-simulator/renderer', async () => {
  const { LuBird, LuGrid3X3, LuOrbit } = await import('react-icons/lu');
  const { PiPlanetFill } = await import('react-icons/pi');
  return {
    simulatorManifest: { module: 'simulator', label: 'Simulator', glyph: 'PiPlanetFill', accent: '#6366f1', features: [], views: [] },
    SIMULATOR_NAV_GROUP: {
      id: 'simulator',
      label: 'Simulator',
      icon: PiPlanetFill,
      accent: '#6366f1',
      views: [
        { id: 'sim-automata', label: 'Emergence', icon: LuGrid3X3 },
        { id: 'sim-worlds', label: 'Virtual worlds', icon: LuOrbit },
        { id: 'sim-agents', label: 'Agent environments', icon: LuBird },
      ],
    },
    requestScenario,
    SimulatorPane: ({ view, onExportRunToTable }: { view: string; onExportRunToTable: (payload: object) => void }) => (
      <div data-testid="mock-simulator-pane" data-view={view}>
        Simulator:{view}
        <button type="button" onClick={() => onExportRunToTable({ title: 'Run', simKind: 'life', columns: ['tick'], rows: [[0]] })}>
          export
        </button>
      </div>
    ),
  };
});

import { useToastStore } from '@midnite/studio-frame';

import { useScienceUi } from './science-ui-store';
import { ScienceView } from './science-view';

beforeEach(() => {
  useToastStore.getState().clearToasts();
  useScienceUi.setState({
    section: 'science',
    scienceView: 'notebooks',
    simView: 'sim-automata',
    tab: 'notebooks',
  });
});

afterEach(() => {
  cleanup();
});

describe('ScienceView', () => {
  it('renders two-level tabs for Science and switches to Simulator while keeping both panes mounted', () => {
    render(<ScienceView />);

    const scienceToggle = screen.getByRole('button', { name: 'Science' });
    const simToggle = screen.getByRole('button', { name: 'Simulator' });
    expect(scienceToggle.getAttribute('aria-pressed')).toBe('true');
    expect(simToggle.getAttribute('aria-pressed')).toBe('false');

    const tablist = screen.getByRole('tablist', { name: 'Science views' });
    expect(tablist.querySelectorAll('[role="tab"]').length).toBe(3);
    expect(screen.getByRole('tab', { name: 'Notebooks' }).getAttribute('aria-selected')).toBe('true');

    fireEvent.click(screen.getByRole('tab', { name: 'Reference' }));
    expect(screen.getByTestId('mock-science-pane').getAttribute('data-view')).toBe('reference');

    fireEvent.click(simToggle);
    expect(simToggle.getAttribute('aria-pressed')).toBe('true');
    const simTablist = screen.getByRole('tablist', { name: 'Simulator views' });
    expect(simTablist.querySelectorAll('[role="tab"]').length).toBe(3);

    fireEvent.click(screen.getByRole('tab', { name: 'Virtual worlds' }));
    expect(screen.getByTestId('mock-simulator-pane').getAttribute('data-view')).toBe('sim-worlds');

    // Both panes remain mounted so open notebook state is preserved across section switches.
    expect(screen.getByTestId('mock-science-pane').getAttribute('data-view')).toBe('reference');
    const sciencePanel = screen.getByTestId('mock-science-pane').parentElement!;
    const simPanel = screen.getByTestId('mock-simulator-pane').parentElement!;
    expect(sciencePanel.hidden).toBe(true);
    expect(simPanel.hidden).toBe(false);
  });

  it('says where an exported run went, with a way back to the notebook', async () => {
    appendToNotebook.mockResolvedValue({ ok: true, value: { id: 'nb-aaaaaaaaaaaa', title: 'Lab notes' } });
    useScienceUi.setState({ section: 'simulator' });
    render(<ScienceView />);
    fireEvent.click(screen.getByText('export'));
    await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
    expect(appendToNotebook).toHaveBeenCalledWith({ kind: 'table', name: 'Run', columns: ['tick'], rows: [[0]] });
    const [toast] = useToastStore.getState().toasts;
    expect(toast).toMatchObject({ message: 'Added to “Lab notes”', status: 'success' });
    toast!.action!.onAction();
    expect(useScienceUi.getState()).toMatchObject({ section: 'science', scienceView: 'notebooks' });
  });

  it('reports a failed export', async () => {
    appendToNotebook.mockResolvedValue({ ok: false, kind: 'error', message: 'disk full' });
    render(<ScienceView />);
    fireEvent.click(screen.getByText('export'));
    await waitFor(() => expect(useToastStore.getState().toasts).toMatchObject([{ message: 'disk full', status: 'error' }]));
  });

  it("opens a cell's scenario in the view for its kind", () => {
    render(<ScienceView />);
    fireEvent.click(screen.getByText('open cell'));
    expect(requestScenario).toHaveBeenCalledWith({ id: 'sim-aaaaaaaaaaaa', kind: 'nbody' });
    expect(useScienceUi.getState()).toMatchObject({ section: 'simulator', simView: 'sim-worlds' });
  });
});
