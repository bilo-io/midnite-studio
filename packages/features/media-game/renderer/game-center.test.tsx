// vitest/jsdom: the centre tabs — roles, hidden panels, arrow keys and the live dot. The native view's hide is
// asserted in game-runner-host.test.tsx; none of this needs a real browser.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GameCenter } from './game-center';
import { useGameRunStore } from './game-run-store';
import type { GameMode } from './use-game-mode';

vi.mock('./game-runner-host', () => ({ GameRunnerHost: () => <div data-testid="runner" /> }));
vi.mock('./level/levels-panel', () => ({ LevelsPanel: ({ onOpened }: { onOpened: () => void }) => <button type="button" onClick={onOpened}>open scene</button> }));
vi.mock('./level/level-editor', () => ({ LevelEditor: () => <div data-testid="level-editor" /> }));
vi.mock('./game-console-drawer', () => ({ GameConsoleDrawer: () => <div data-testid="console" /> }));

beforeEach(() => useGameRunStore.setState({ runs: {}, logs: {}, clearedAt: {}, popped: null }));
afterEach(cleanup);

function Harness({ initial = 'editor' as GameMode }) {
  const [mode, setMode] = useState<GameMode>(initial);
  return <GameCenter game={{ gameId: 'g1' }} mode={mode} onMode={setMode} resolution="fit" sceneSlot={<span>scenes</span>} />;
}

describe('GameCenter', () => {
  it('renders three tabs (Levels, Editor, Preview) with roles and aria-selected, and hides the inactive panel', () => {
    render(<Harness />);
    expect(screen.getByRole('tablist', { name: 'Game view' })).toBeTruthy();
    const editor = screen.getByRole('tab', { name: 'Editor' });
    const play = screen.getByRole('tab', { name: 'Preview' });
    expect(editor.getAttribute('aria-selected')).toBe('true');
    expect(play.getAttribute('aria-selected')).toBe('false');
    expect(document.getElementById('game-panel-play')?.hidden).toBe(true);
    expect(document.getElementById('game-panel-editor')?.hidden).toBe(false);
    // Both panels stay mounted.
    expect(screen.getByTestId('runner')).toBeTruthy();
    expect(screen.getByTestId('level-editor')).toBeTruthy();
    expect(screen.getByText('scenes')).toBeTruthy();
  });

  it('lists the scenes on the Levels tab, and a picked scene switches to the Editor', () => {
    render(<Harness initial="levels" />);
    expect(screen.getByRole('tab', { name: 'Levels' }).getAttribute('aria-selected')).toBe('true');
    expect(document.getElementById('game-panel-editor')?.hidden).toBe(true);
    fireEvent.click(screen.getByText('open scene'));
    expect(screen.getByRole('tab', { name: 'Editor' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByText('open scene')).toBeNull();
  });

  it('lays the pane toggles out in the bar, before the tabs and after the scene picker', () => {
    render(
      <GameCenter
        game={{ gameId: 'g1' }}
        mode="editor"
        onMode={() => undefined}
        resolution="fit"
        sceneSlot={<span>scenes</span>}
        leading={<button type="button">Hide games</button>}
        trailing={<button type="button">Hide details</button>}
      />,
    );
    const bar = screen.getByRole('tablist', { name: 'Game view' }).parentElement!;
    const order = [...bar.querySelectorAll('button, span')]
      .map((el) => el.textContent)
      .filter((text) => text === 'Hide games' || text === 'Editor' || text === 'scenes' || text === 'Hide details');
    expect(order).toEqual(['Hide games', 'Editor', 'scenes', 'Hide details']);
  });

  it('switches on click and moves with the arrow keys', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    expect(document.getElementById('game-panel-play')?.hidden).toBe(false);
    expect(document.getElementById('game-panel-editor')?.hidden).toBe(true);
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Preview' }), { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Editor' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Editor' }), { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Preview' }).getAttribute('aria-selected')).toBe('true');
  });

  it('shows a live dot on the Play tab while a run is live and the editor is showing', () => {
    render(<Harness />);
    expect(screen.queryByRole('img', { name: 'Running' })).toBeNull();
    act(() => useGameRunStore.getState().applyRunState({ gameId: 'g1', runId: 'r1', state: 'running' }));
    expect(screen.getByRole('img', { name: 'Running' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Preview/ }));
    expect(screen.queryByRole('img', { name: 'Running' })).toBeNull();
  });
});
