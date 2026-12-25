import type { TerminalSession } from '@midnite/studio-shared';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { Terminal } from '@xterm/xterm';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useTerminalStore } from '../terminal/terminal-store';
import { LiveSessionTerminal } from './live-session-terminal';

/** A real xterm (unlike `live-session-terminal.test.tsx`): only it answers the queries in a replay. */
const { snapshot, input, onDataHandlers } = vi.hoisted(() => ({
  snapshot: vi.fn(),
  input: vi.fn(),
  onDataHandlers: [] as Array<(payload: { ptyId: string; data: Uint8Array }) => void>,
}));

vi.mock('../themes/resolve-palette', () => ({ resolveTerminalPalette: () => ({ terminal: {} }) }));

vi.mock('@midnite/studio-frame', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@midnite/studio-frame')>()),
  bridge: () => ({
    pty: {
      snapshot,
      input,
      resize: vi.fn(),
      subscribe: vi.fn(),
      unsubscribe: vi.fn(),
      onData: (handler: (payload: { ptyId: string; data: Uint8Array }) => void) => {
        onDataHandlers.push(handler);
        return () => {};
      },
      onExit: () => () => {},
      onActivity: () => () => {},
      onAgentChanged: () => () => {},
      onCommandChanged: () => () => {},
    },
  }),
}));

const enc = (text: string) => new TextEncoder().encode(text);
/** Ends with focus reporting turned off again, as a TUI that exited cleanly leaves the ring. */
const QUERIES = '\x1b]10;?\x07\x1b]11;?\x07\x1b[c\x1b[6n\x1b[?1007$p\x1b[?1004h\x1b[?1004l';
const session: TerminalSession = { id: 's1', kind: 'shell', cwd: '/repo', repoId: 'r1', title: 'repo', createdAt: 1 };

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  onDataHandlers.length = 0;
  useTerminalStore.setState({ sessions: [], states: {}, ptyIds: {}, errors: {}, foregroundCommand: {} });
});

describe('LiveSessionTerminal replaying a snapshot', () => {
  it('sends nothing back for replayed queries, and answers the live chunk held behind them', async () => {
    useTerminalStore.setState({ ptyIds: { s1: 'pty-1' }, states: { s1: 'open' } });
    let answer!: (value: { bytes: Uint8Array }) => void;
    snapshot.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const write = vi.spyOn(Terminal.prototype, 'write');
    await act(async () => void render(<LiveSessionTerminal session={session} />));

    onDataHandlers.forEach((h) => h({ ptyId: 'pty-1', data: enc('\x1b[c') }));
    await act(async () => answer({ bytes: enc(QUERIES) }));
    await waitFor(() => expect(write.mock.contexts.length).toBeGreaterThan(0));
    const term = write.mock.contexts[0] as Terminal;
    await act(() => new Promise<void>((resolve) => term.write('', () => resolve())));

    expect(input.mock.calls.map(([arg]) => (arg as { data: string }).data)).toEqual(['\x1b[?1;2c']);
  });

  it.each([
    ['a running program', undefined, ['\x1b[I']],
    ['a pty back at a bare prompt', null, []],
  ])('reports focus once to %s only', async (_name, command, expected) => {
    useTerminalStore.setState({
      ptyIds: { s1: 'pty-1' },
      states: { s1: 'open' },
      foregroundCommand: command === undefined ? {} : { s1: command },
    });
    let answer!: (value: { bytes: Uint8Array }) => void;
    snapshot.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const write = vi.spyOn(Terminal.prototype, 'write');
    let view!: ReturnType<typeof render>;
    await act(async () => void (view = render(<LiveSessionTerminal session={session} />)));
    act(() => view.container.querySelector('textarea')!.focus());
    await act(async () => answer({ bytes: enc('\x1b[?1004h') }));
    const term = write.mock.contexts[0] as Terminal;
    await act(() => new Promise<void>((resolve) => term.write('', () => resolve())));

    expect(input.mock.calls.map(([arg]) => (arg as { data: string }).data)).toEqual(expected);
  });
});
