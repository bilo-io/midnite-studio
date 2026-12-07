// vitest/jsdom: the Levels tab lists the selected game's scenes and opens a picked one in the Editor.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LevelsPanel } from './levels-panel';
import { useLevelStore } from './level-store';

const levelsResult = {
  scenes: [
    { scene: 'town', bytes: 10, dimension: '2d', issue: null },
    { scene: 'cave', bytes: 12, dimension: '3d', issue: null },
  ],
  start: 'town',
  readsLevels: true,
};

const open = vi.fn();
vi.mock('./use-levels', () => ({
  useLevels: (gameId: string | null) => ({ data: gameId ? levelsResult : null, isLoading: false }),
  fetchLevel: vi.fn(async (_client: unknown, _gameId: string, scene: string) => ({ scene })),
  useGotoScene: () => ({ mutateAsync: vi.fn(async () => ({ ok: true, value: { via: 'live' } })) }),
  useSaveOpenLevel: () => vi.fn(async () => true),
}));

beforeEach(() => {
  open.mockReset();
  useLevelStore.setState({ byGame: {}, newSceneFor: null } as never);
  useLevelStore.setState({ open: ((...args: unknown[]) => open(...args)) as never });
});
afterEach(cleanup);

const wrap = (node: React.ReactElement) => (
  <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>
);

describe('LevelsPanel', () => {
  it('asks for a game first', () => {
    render(wrap(<LevelsPanel gameId={null} onOpened={() => undefined} />));
    expect(screen.getByText('No game selected')).toBeTruthy();
  });

  it('lists the scenes, marks the start scene, and opens a picked one in the editor', async () => {
    const onOpened = vi.fn();
    render(wrap(<LevelsPanel gameId="g1" onOpened={onOpened} />));
    expect(screen.getByText('2 levels')).toBeTruthy();
    expect(screen.getByText('Start')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /cave/ }));
    await waitFor(() => expect(onOpened).toHaveBeenCalledTimes(1));
    expect(open).toHaveBeenCalledWith('g1', 'cave', { scene: 'cave' });
  });
});
