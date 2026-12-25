import type { TerminalSession } from '@midnite/studio-shared';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultTerminalHost } from './default-host';
import { TerminalHostProvider } from './host';
import { useTerminalStore } from './terminal-store';
import { TerminalView } from './terminal-view';

/** A real xterm behind the real component: the queries in replayed output must never reach the pty. */
const { snapshot, input, create, onDataHandlers, commandHandlers } = vi.hoisted(() => ({
  commandHandlers: [] as Array<(payload: { ptyId: string; command: string | null; atPrompt?: boolean }) => void>,
  snapshot: vi.fn(),
  input: vi.fn(),
  create: vi.fn(),
  onDataHandlers: [] as Array<(payload: { ptyId: string; data: Uint8Array }) => void>,
}));

vi.mock('@midnite/studio-frame', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@midnite/studio-frame')>()),
  bridge: () => ({
    pty: {
      snapshot,
      input,
      create,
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
      onCommandChanged: (handler: (payload: { ptyId: string; command: string | null; atPrompt?: boolean }) => void) => {
        commandHandlers.push(handler);
        return () => {};
      },
    },
  }),
}));

const enc = (text: string) => new TextEncoder().encode(text);
/** OSC 10/11, DA1, CPR, DECRQM, DSR, focus reporting on: what a running TUI leaves in the ring. */
const RUNNING = '\x1b]10;?\x07\x1b]11;?\x07\x1b[c\x1b[6n\x1b[?1007$p\x1b[5n\x1b[?1004h';
/** The same once the TUI has exited cleanly, turning focus reporting off behind it. */
const QUERIES = `${RUNNING}\x1b[?1004l`;

const session: TerminalSession = { id: 's1', kind: 'shell', cwd: '/repo', repoId: 'r1', title: 'repo', createdAt: 1 };

let terms: Terminal[] = [];
/** Runs once, right after the first write was queued and before xterm parsed it. */
let afterFirstWrite: ((term: Terminal) => void) | null = null;

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
  const write = Terminal.prototype.write;
  vi.spyOn(Terminal.prototype, 'write').mockImplementation(function (this: Terminal, data, callback) {
    if (!terms.includes(this)) terms.push(this);
    write.call(this, data, callback);
    const hook = afterFirstWrite;
    afterFirstWrite = null;
    hook?.(this);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  terms = [];
  afterFirstWrite = null;
  onDataHandlers.length = 0;
  commandHandlers.length = 0;
  useTerminalStore.setState({ sessions: [], states: {}, ptyIds: {}, errors: {}, replay: {}, foregroundCommand: {}, atPrompt: {} });
});

const mount = (autoFocus = true) =>
  render(
    <TerminalHostProvider host={createDefaultTerminalHost('studio')}>
      <TerminalView session={session} active autoFocus={autoFocus} fitSignal={0} />
    </TerminalHostProvider>,
  );

/** Resolves once everything queued so far has been parsed. */
const parsed = async () => {
  await waitFor(() => expect(terms.length).toBeGreaterThan(0));
  await act(() => new Promise<void>((resolve) => terms[0]!.write('', () => resolve())));
};

const sent = () => input.mock.calls.map(([arg]) => (arg as { data: string }).data);

const live = () => useTerminalStore.setState({ ptyIds: { s1: 'pty-1' }, states: { s1: 'open' } });

describe('TerminalView replaying a live pty snapshot', () => {
  it('sends nothing back for the queries in the replayed bytes', async () => {
    live();
    snapshot.mockResolvedValue({ bytes: enc(QUERIES) });
    await act(async () => void mount());
    await parsed();

    expect(sent()).toEqual([]);
  });

  it('answers the same queries in a live chunk held behind the snapshot', async () => {
    live();
    let answer!: (value: { bytes: Uint8Array }) => void;
    snapshot.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await act(async () => void mount());

    onDataHandlers.forEach((h) => h({ ptyId: 'pty-1', data: enc('\x1b[c') }));
    await act(async () => answer({ bytes: enc(QUERIES) }));
    await parsed();

    expect(sent()).toEqual(['\x1b[?1;2c']);
  });

  it('keeps what the user types while the snapshot is being parsed', async () => {
    live();
    snapshot.mockResolvedValue({ bytes: enc(QUERIES) });
    afterFirstWrite = (term) => term.input('ls\r');
    await act(async () => void mount());
    await parsed();

    expect(sent()).toEqual(['ls\r']);
  });

  it('answers later queries after an empty snapshot', async () => {
    live();
    snapshot.mockResolvedValue({ bytes: new Uint8Array() });
    await act(async () => void mount());
    await act(async () => onDataHandlers.forEach((h) => h({ ptyId: 'pty-1', data: enc('\x1b[c') })));
    await parsed();

    expect(sent()).toEqual(['\x1b[?1;2c']);
  });

  it('answers later queries after a failed snapshot', async () => {
    live();
    snapshot.mockRejectedValue(new Error('gone'));
    await act(async () => void mount());
    await act(async () => onDataHandlers.forEach((h) => h({ ptyId: 'pty-1', data: enc('\x1b[c') })));
    await parsed();

    expect(sent()).toEqual(['\x1b[?1;2c']);
  });
});

describe('TerminalView replaying a TUI that still wants focus reports', () => {
  /** The pane takes focus while the snapshot is still in flight, as it does on a reveal. */
  const replay = async (autoFocus = true, beforeAnswer?: () => void, foreground?: { command: string | null; atPrompt?: boolean }) => {
    live();
    let answer!: (value: { bytes: Uint8Array; foreground?: { command: string | null; atPrompt?: boolean } }) => void;
    snapshot.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await act(async () => void mount(autoFocus));
    beforeAnswer?.();
    await act(async () => answer({ bytes: enc(RUNNING), ...(foreground ? { foreground } : {}) }));
    await parsed();
  };

  it('tells a focused pane’s program about focus, exactly once, and answers nothing else', async () => {
    await replay();
    expect(sent()).toEqual(['\x1b[I']);
  });

  it('says nothing for a pane without focus', async () => {
    await replay(false);
    expect(sent()).toEqual([]);
  });

  // A window blur leaves the textarea as `activeElement`; only xterm knows the focus went.
  it('says nothing when the window lost focus but the textarea is still the active element', async () => {
    await replay(true, () => {
      const textarea = document.querySelector('textarea')!;
      expect(document.activeElement).toBe(textarea);
      act(() => void textarea.dispatchEvent(new FocusEvent('blur')));
      expect(document.activeElement).toBe(textarea);
    });
    expect(sent()).toEqual([]);
  });

  it('says nothing when main answers that the pty is at a bare shell prompt', async () => {
    await replay(true, undefined, { command: null, atPrompt: true });
    expect(sent()).toEqual([]);
  });
});

/** A TUI that died without cleaning up: focus and mouse reporting on, plus the shell's own bracketed paste. */
const DIED = '\x1b[?1004h\x1b[?1000h\x1b[?1002h\x1b[?1003h\x1b[?1006h\x1b[?2004h';
const AT_PROMPT = { command: null, atPrompt: true };

describe('TerminalView after the program that turned reporting on has gone', () => {
  const modes = () => terms[0]!.modes;
  /** Blur and focus the pane, as a user clicking away and back does. */
  const refocus = () => {
    input.mockClear();
    const textarea = document.querySelector('textarea')!;
    act(() => void textarea.dispatchEvent(new FocusEvent('blur')));
    act(() => void textarea.dispatchEvent(new FocusEvent('focus')));
  };
  const reattach = async (answer: { foreground?: { command: string | null; atPrompt?: boolean } }) => {
    live();
    snapshot.mockResolvedValue({ bytes: enc(DIED), ...answer });
    await act(async () => void mount());
    await parsed();
  };
  const emit = async (event: { command: string | null; atPrompt?: boolean }) => {
    await act(async () => commandHandlers.forEach((h) => h({ ptyId: 'pty-1', ...event })));
    await parsed();
  };
  const expectOff = () => {
    expect(modes().sendFocusMode).toBe(false);
    expect(modes().mouseTrackingMode).toBe('none');
    expect(modes().bracketedPasteMode).toBe(true);
    refocus();
    expect(sent()).toEqual([]);
  };
  const expectOn = () => {
    expect(modes().sendFocusMode).toBe(true);
    expect(modes().mouseTrackingMode).toBe('any');
    refocus();
    expect(sent()).toEqual(['\x1b[O', '\x1b[I']);
  };

  it('turns the modes off when it dies while the pane is mounted', async () => {
    await reattach({ foreground: { command: 'claude' } });
    expectOn();
    await emit(AT_PROMPT);
    expectOff();
  });

  it('turns them off on remount when it died while the pane was unmounted', async () => {
    useTerminalStore.setState({ foregroundCommand: { s1: 'claude' } });
    await reattach({ foreground: AT_PROMPT });
    expectOff();
    expect(useTerminalStore.getState().foregroundCommand['s1']).toBeNull();
  });

  it('turns them off after a reload, when the store remembers nothing', async () => {
    await reattach({ foreground: AT_PROMPT });
    expectOff();
  });

  it('keeps them for a running program', async () => {
    await reattach({ foreground: { command: 'claude' } });
    expectOn();
  });

  it('resets nothing when main does not know, whatever the store last heard', async () => {
    useTerminalStore.setState({ foregroundCommand: { s1: null }, atPrompt: { s1: true } });
    await reattach({});
    expectOn();
  });

  it('leaves a program in the snapshot alone when the prompt event beat the reply', async () => {
    live();
    let answer!: (value: { bytes: Uint8Array }) => void;
    snapshot.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await act(async () => void mount());
    await act(async () => commandHandlers.forEach((h) => h({ ptyId: 'pty-1', ...AT_PROMPT })));
    await act(async () => answer({ bytes: enc(DIED) }));
    await parsed();
    expectOn();
  });
});

describe('TerminalView replaying a restored transcript', () => {
  it('does not let the replies wake a dead pane', async () => {
    // Focus reporting left on: nothing is running behind a transcript, so nothing may be told.
    useTerminalStore.setState({ states: { s1: 'exited' }, replay: { s1: enc(RUNNING) } });
    create.mockResolvedValue({ ok: false, message: 'no pty in this test' });
    await act(async () => void mount());
    await parsed();

    expect(create).not.toHaveBeenCalled();
    expect(sent()).toEqual([]);
  });
});
