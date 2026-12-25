import { act, cleanup, render, waitFor } from '@testing-library/react';
import { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import { GuestTerminal } from './guest-terminal';

/** A real xterm: only it answers the queries held in a broker snapshot. */
type Command = { ptyId: string; command: string | null; atPrompt?: boolean };
const { snapshot, input, unsubscribe, onDataHandlers, commandHandlers } = vi.hoisted(() => ({
  unsubscribe: vi.fn(),
  commandHandlers: [] as Array<(payload: { ptyId: string; command: string | null; atPrompt?: boolean }) => void>,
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
      unsubscribe,
      onData: (handler: (payload: { ptyId: string; data: Uint8Array }) => void) => {
        onDataHandlers.push(handler);
        return () => {};
      },
      onExit: () => () => {},
      onCommandChanged: (handler: (payload: Command) => void) => {
        commandHandlers.push(handler);
        return () => {};
      },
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
  commandHandlers.length = 0;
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

/** A TUI that died without cleaning up, plus the shell's own bracketed paste. */
const DIED = '\x1b[?1049h\x1b[?1004h\x1b[?1000h\x1b[?1002h\x1b[?1003h\x1b[?1006h\x1b[?2004h';

describe('GuestTerminal over a program that was killed', () => {
  type Reply = { bytes: Uint8Array; foreground?: { command: string | null; atPrompt?: boolean } };

  async function open(reply: Reply) {
    let answer!: (value: Reply) => void;
    snapshot.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const write = vi.spyOn(Terminal.prototype, 'write');
    const view = render(<GuestTerminal ptyId="pty-1" title="repo" />);
    return {
      view,
      data: (text: string) => onDataHandlers.forEach((h) => h({ ptyId: 'pty-1', data: enc(text) })),
      command: (event: Command) => commandHandlers.forEach((h) => h(event)),
      replay: async () => {
        await act(async () => answer(reply));
        await parsed(write);
      },
      settle: () => parsed(write),
      modes: () => (write.mock.contexts[0] as Terminal).modes,
      buffer: () => (write.mock.contexts[0] as Terminal).buffer.active.type,
    };
  }
  type Pane = Awaited<ReturnType<typeof open>>;

  const expectOff = (pane: Pane) => {
    expect(pane.modes()).toMatchObject({ sendFocusMode: false, mouseTrackingMode: 'none', bracketedPasteMode: true });
    expect(pane.buffer()).toBe('alternate');
  };
  const expectOn = (pane: Pane) => expect(pane.modes()).toMatchObject({ sendFocusMode: true, mouseTrackingMode: 'any' });

  const prompt = { command: null, atPrompt: true };

  it('replays its modes off when the shell is at its prompt, and types nothing', async () => {
    const pane = await open({ bytes: enc(DIED), foreground: prompt });
    act(() => pane.view.container.querySelector('textarea')!.focus());
    await pane.replay();
    expectOff(pane);
    expect(sent()).toEqual([]);
  });

  it.each([
    ['unknown', undefined],
    ['a program', { command: 'vim' }],
    ['no program, but not at the prompt', { command: null }],
  ])('keeps them when the foreground is %s', async (_name, foreground) => {
    const pane = await open({ bytes: enc(DIED), ...(foreground ? { foreground } : {}) });
    await pane.replay();
    expectOn(pane);
  });

  it('keeps what a program started since the snapshot has set', async () => {
    const pane = await open({ bytes: enc('$ '), foreground: prompt });
    pane.data(DIED);
    await pane.replay();
    expectOn(pane);
  });

  it('turns them off when it dies under an open pane, for that pty only', async () => {
    const pane = await open({ bytes: enc(DIED) });
    await pane.replay();
    pane.command({ ptyId: 'pty-2', ...prompt });
    pane.command({ ptyId: 'pty-1', command: 'vim' });
    pane.command({ ptyId: 'pty-1', command: null });
    await pane.settle();
    expectOn(pane);

    pane.command({ ptyId: 'pty-1', ...prompt });
    await pane.settle();
    expectOff(pane);
    expect(sent()).toEqual([]);
  });

  it('keeps a prompt seen during the replay in order with the output around it', async () => {
    const before = await open({ bytes: enc(DIED) });
    before.command({ ptyId: 'pty-1', ...prompt });
    await before.replay();
    expectOff(before);
    cleanup();
    vi.restoreAllMocks();
    onDataHandlers.length = 0;
    commandHandlers.length = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

    const after = await open({ bytes: enc('$ ') });
    after.command({ ptyId: 'pty-1', ...prompt });
    after.data(DIED);
    await after.replay();
    expectOn(after);
  });

  it('stops watching when the window goes away without unmounting it', async () => {
    const pane = await open({ bytes: enc('') });
    window.dispatchEvent(new Event('pagehide'));
    expect(unsubscribe).toHaveBeenCalledWith({ ptyId: 'pty-1' });
    pane.view.unmount();
  });
});
