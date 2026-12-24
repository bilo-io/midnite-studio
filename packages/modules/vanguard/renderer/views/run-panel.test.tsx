// vitest/jsdom: the panel's tabs and states. The xterm inside it is stubbed; the store and the channels are real.
import { useTerminalStore } from '@midnite/studio-feature-terminal/renderer';
import type { TerminalSession } from '@midnite/studio-shared';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RunPanel } from './run-panel';

vi.mock('@midnite/studio-feature-terminal/renderer', async (original) => ({
  ...(await original<object>()),
  LazyOutputView: ({ sessionId, ended }: { sessionId: string; ended: { ok: boolean } | null }) => (
    <div data-testid="view">{`${sessionId} ${ended === null ? 'running' : ended.ok}`}</div>
  ),
}));

const run = (n: number): TerminalSession => ({
  id: `output-0000000${n}-89ab-cdef-0123-456789abcdef`,
  kind: 'shell',
  title: 'Guardian',
  name: `Run ${n}`,
  cwd: '/Users/someone',
  repoId: 'guardian',
  createdAt: n,
  surface: 'output',
});

let opened: (e: { session: TerminalSession }) => void;
let ended: (e: { sessionId: string; ok: boolean }) => void;
const close = vi.fn();

beforeEach(() => {
  close.mockClear();
  useTerminalStore.setState({ sessions: [], activeId: null, states: {}, exitCodes: {} });
  // Only what this app's preload exposes: no `terminal.save`, `terminal.forget` or `pty.kill`.
  (window as unknown as { midniteStudio: unknown }).midniteStudio = {
    terminal: {
      output: {
        list: async () => ({ outputs: [] }),
        close,
        onOpened: (h: typeof opened) => ((opened = h), () => undefined),
        onEnded: (h: typeof ended) => ((ended = h), () => undefined),
      },
    },
  };
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
});

describe('RunPanel', () => {
  it('is absent until an action runs, then shows the newest run and its verdict', async () => {
    const { container } = render(<RunPanel />);
    await act(async () => undefined);
    expect(container.innerHTML).toBe('');
    act(() => opened({ session: run(1) }));
    act(() => opened({ session: run(2) }));
    expect(screen.getByTestId('view').textContent).toBe(`${run(2).id} running`);
    act(() => ended({ sessionId: run(2).id, ok: false }));
    expect(screen.getByTestId('view').textContent).toBe(`${run(2).id} false`);
    fireEvent.click(screen.getByRole('button', { name: /^Run 1/ }));
    expect(screen.getByTestId('view').textContent).toBe(`${run(1).id} running`);
  });

  it('closes a tab, saying the action keeps running, and goes away with the last one', async () => {
    const { container } = render(<RunPanel />);
    await act(async () => undefined);
    act(() => opened({ session: run(1) }));
    fireEvent.click(screen.getByLabelText('Close Run 1 (the action keeps running)'));
    expect(close).toHaveBeenCalledWith({ sessionId: run(1).id });
    expect(container.innerHTML).toBe('');
  });
});
