// vitest/jsdom: adopting read-only output tabs is store logic plus DOM rows — no real xterm needed.
import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';
import type { TerminalSession } from '@midnite/studio-shared';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultTerminalHost } from './default-host';
import { TerminalHostProvider } from './host';
import { TerminalSessionList } from './terminal-session-list';
import { inMainPanel, isOutputSession, onMainSurface, sessionPhase, useTerminalStore } from './terminal-store';
import { useOutputSessions } from './use-output-sessions';

const run = (n: number): TerminalSession => ({
  id: `output-0000000${n}-89ab-cdef-0123-456789abcdef`,
  kind: 'shell',
  title: 'Guardian',
  name: `Update pkg${n}`,
  cwd: '/Users/someone',
  repoId: 'guardian',
  createdAt: n,
  surface: 'output',
});

type Handlers = { opened?: (e: { session: TerminalSession }) => void; ended?: (e: { sessionId: string; ok: boolean }) => void };
let handlers: Handlers;
let listed: { session: TerminalSession; ended: { ok: boolean } | null }[];
let answerList: () => void;
const close = vi.fn();
const save = vi.fn();
const forget = vi.fn();
const kill = vi.fn();

beforeEach(() => {
  handlers = {};
  listed = [];
  for (const mock of [close, save, forget, kill]) mock.mockClear();
  (window as unknown as { midniteStudio: unknown }).midniteStudio = {
    suitePrefs: { get: () => new Promise(() => undefined), set: vi.fn(), onChanged: () => () => undefined },
    pty: { kill },
    terminal: {
      save,
      forget,
      output: {
        list: () => new Promise((resolve) => (answerList = () => resolve({ outputs: listed }))),
        close,
        onOpened: (h: Handlers['opened']) => ((handlers.opened = h), () => delete handlers.opened),
        onEnded: (h: Handlers['ended']) => ((handlers.ended = h), () => delete handlers.ended),
      },
    },
  };
  useTerminalStore.setState({ sessions: [], activeId: null, states: {}, exitCodes: {}, ptyIds: {} });
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { midniteStudio?: unknown }).midniteStudio;
});

function Host({ reveal }: { reveal: (id: string) => void }) {
  useOutputSessions(reveal);
  return null;
}
const state = () => useTerminalStore.getState();
const list = async () => act(async () => answerList());

describe('useOutputSessions', () => {
  it('adopts and reveals a tab main opens, and marks how it ended', async () => {
    const reveal = vi.fn();
    render(<Host reveal={reveal} />);
    act(() => handlers.opened!({ session: run(1) }));
    expect(state().sessions.map((s) => s.id)).toEqual([run(1).id]);
    expect(reveal).toHaveBeenCalledWith(run(1).id);
    expect(state().states[run(1).id]).toBe('open');
    act(() => handlers.ended!({ sessionId: run(1).id, ok: false }));
    expect(state().states[run(1).id]).toBe('exited');
    expect(state().exitCodes[run(1).id]).toBe(1);
  });

  it('adopts tabs that were already there without revealing them, and trusts an end that overtook the list', async () => {
    const reveal = vi.fn();
    listed = [{ session: run(1), ended: { ok: true } }, { session: run(2), ended: null }];
    render(<Host reveal={reveal} />);
    act(() => handlers.ended!({ sessionId: run(2).id, ok: true }));
    await list();
    expect(state().states).toMatchObject({ [run(1).id]: 'exited', [run(2).id]: 'exited' });
    expect(reveal).not.toHaveBeenCalled();
  });

  it('catches up on a run that ended while nothing listened', async () => {
    const first = render(<Host reveal={() => undefined} />);
    act(() => handlers.opened!({ session: run(1) }));
    first.unmount();
    listed = [{ session: run(1), ended: { ok: true } }];
    render(<Host reveal={() => undefined} />);
    await list();
    expect(state().sessions).toHaveLength(1);
    expect(state().states[run(1).id]).toBe('exited');
  });
});

describe('an output tab in the store', () => {
  it('is in the panel but is not a shell the user can work in', () => {
    expect(inMainPanel(run(1))).toBe(true);
    expect(isOutputSession(run(1))).toBe(true);
    expect(onMainSurface(run(1))).toBe(false);
    // Even while its run is going: the kill switch and the session counts must not claim it.
    expect(sessionPhase(run(1), 'open')).toBe('ended');
  });

  it('is never saved, slept, killed or forgotten; closing it only drops its text', () => {
    state().adoptOutput(run(1), null);
    state().renameSession(run(1).id, 'another name');
    state().sleepSession(run(1).id);
    expect(state().states[run(1).id]).toBe('open');
    state().closeSession(run(1).id);
    expect(state().sessions).toEqual([]);
    expect(close).toHaveBeenCalledWith({ sessionId: run(1).id });
    for (const mock of [save, forget, kill]) expect(mock).not.toHaveBeenCalled();
  });
});

describe('the session list', () => {
  it('groups runs under Guardian, newest first, and says closing one does not stop it', () => {
    state().adoptOutput(run(1), { ok: false });
    state().adoptOutput(run(2), null);
    render(
      <FrameChromeProvider chrome={createFrameChrome().chrome}>
        <TerminalHostProvider host={createDefaultTerminalHost('studio')}>
          <TerminalSessionList agents={[]} width={200} />
        </TerminalHostProvider>
      </FrameChromeProvider>,
    );
    expect(screen.getAllByText(/^Update pkg/).map((n) => n.textContent)).toEqual(['Update pkg2', 'Update pkg1']);
    expect(document.querySelectorAll('[data-output-row="failed"]')).toHaveLength(1);
    fireEvent.click(screen.getByText('Update pkg1'));
    expect(state().activeId).toBe(run(1).id);
    fireEvent.click(screen.getByLabelText('Close Update pkg2 (the action keeps running)'));
    expect(close).toHaveBeenCalledWith({ sessionId: run(2).id });
  });
});
