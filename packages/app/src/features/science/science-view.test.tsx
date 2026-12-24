import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
    SciencePane: ({ view }: { view: string; onView: (v: string) => void }) => (
      <div data-testid="mock-science-pane" data-view={view}>
        Science:{view}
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
    SimulatorPane: ({ view }: { view: string; onView: (v: string) => void }) => (
      <div data-testid="mock-simulator-pane" data-view={view}>
        Simulator:{view}
      </div>
    ),
  };
});

import { useScienceUi } from './science-ui-store';
import { ScienceView } from './science-view';

beforeEach(() => {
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
});
