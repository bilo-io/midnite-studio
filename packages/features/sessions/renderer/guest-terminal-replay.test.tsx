import { act, cleanup, render, waitFor } from '@testing-library/react';
import { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import { GuestTerminal } from './guest-terminal';

/** A real xterm: only it answers the queries held in a broker snapshot. */
const { snapshot, input, onDataHandlers } = vi.hoisted(() => ({
  snapshot: vi.fn(),
  input: vi.fn(),
  onDataHandlers: [] as Array<(payload: { ptyId: string; data: Uint8Array }) => void>,
}));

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
    },
  }),
}));

const enc = (text: string) => new TextEncoder().encode(text);
/** Ends with focus reporting turned off again, as a TUI that exited cleanly leaves the ring. */
const QUERIES = '\x1b]10;?\x07\x1b]11;?\x07\x1b[c\x1b[6n\x1b[?1007$p\x1b[?1004h\x1b[?1004l';

beforeEach(() => {
  // The jsdom gaps xterm hits on open(); this package has no setup file.
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  onDataHandlers.length = 0;
});

async function parsed(write: MockInstance<Terminal['write']>) {
  await waitFor(() => expect(write.mock.contexts.length).toBeGreaterThan(0));
  const term = write.mock.contexts[0] as Terminal;
  await act(() => new Promise<void>((resolve) => term.write('', () => resolve())));
}

const sent = () => input.mock.calls.map(([arg]) => (arg as { data: string }).data);

describe('GuestTerminal replaying a snapshot', () => {
  it('sends nothing back for replayed queries, and answers the live chunk held behind them', async () => {
    let answer!: (value: { bytes: Uint8Array }) => void;
    snapshot.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const write = vi.spyOn(Terminal.prototype, 'write');
    render(<GuestTerminal ptyId="pty-1" title="repo" />);

    onDataHandlers.forEach((h) => h({ ptyId: 'pty-1', data: enc('\x1b[c') }));
    await act(async () => answer({ bytes: enc(QUERIES) }));
    await parsed(write);

    expect(sent()).toEqual(['\x1b[?1;2c']);
  });

  it('reports focus once to a program that still wants it', async () => {
    let answer!: (value: { bytes: Uint8Array }) => void;
    snapshot.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const write = vi.spyOn(Terminal.prototype, 'write');
    const view = render(<GuestTerminal ptyId="pty-1" title="repo" />);

    act(() => view.container.querySelector('textarea')!.focus());
    await act(async () => answer({ bytes: enc('\x1b[?1004h') }));
    await parsed(write);

    expect(sent()).toEqual(['\x1b[I']);
  });

  it('still shows held and later output when the snapshot fails', async () => {
    let fail!: (error: Error) => void;
    snapshot.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
    const write = vi.spyOn(Terminal.prototype, 'write');
    render(<GuestTerminal ptyId="pty-1" title="repo" />);

    onDataHandlers.forEach((h) => h({ ptyId: 'pty-1', data: enc('\x1b[c') }));
    await act(async () => fail(new Error('gone')));
    await parsed(write);

    expect(sent()).toEqual(['\x1b[?1;2c']);
  });
});
