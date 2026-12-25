import type { TerminalSession } from '@midnite/studio-shared';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultTerminalHost } from './default-host';
import { TerminalHostProvider } from './host';
import { useTerminalStore } from './terminal-store';
import { TerminalView } from './terminal-view';

/** A real xterm behind the real component: the queries in replayed output must never reach the pty. */
const { snapshot, input, create, onDataHandlers } = vi.hoisted(() => ({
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
      onCommandChanged: () => () => {},
    },
  }),
}));

const enc = (text: string) => new TextEncoder().encode(text);
/** OSC 10/11, DA1, CPR, DECRQM, DSR, focus reporting: what an exited TUI leaves in the ring. */
const QUERIES = '\x1b]10;?\x07\x1b]11;?\x07\x1b[c\x1b[6n\x1b[?1007$p\x1b[5n\x1b[?1004h';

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
  useTerminalStore.setState({ sessions: [], states: {}, ptyIds: {}, errors: {}, replay: {} });
});

const mount = () =>
  render(
    <TerminalHostProvider host={createDefaultTerminalHost('studio')}>
      <TerminalView session={session} active fitSignal={0} />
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

describe('TerminalView replaying a restored transcript', () => {
  it('does not let the replies wake a dead pane', async () => {
    useTerminalStore.setState({ states: { s1: 'exited' }, replay: { s1: enc(QUERIES) } });
    create.mockResolvedValue({ ok: false, message: 'no pty in this test' });
    await act(async () => void mount());
    await parsed();

    expect(create).not.toHaveBeenCalled();
    expect(sent()).toEqual([]);
  });
});
