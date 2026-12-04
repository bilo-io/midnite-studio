/**
 * Migrated from `e2e/fab-loops.spec.ts` (Phase 116 Theme C, wave C5b): what a loop Start does to the
 * terminal store and the loop console's own state (sessions, queued command line, the running arc and
 * dot, the waiting notice, rehydration). A loop "is running" when its session's connection state is
 * `open`, so the tests drive `bindPty` / `setState` / `setActivity` the way `use-terminal-ipc` and the
 * activity detector do, and read the Loops group of the real `TerminalSessionList`. No xterm, no
 * stylesheet: everything that needs computed CSS, geometry or xterm stays in Playwright.
 */
import { createFrameChrome, FrameChromeProvider } from '@midnite/studio-frame';
import {
  TerminalHostProvider,
  TerminalSessionList as TerminalSessionListLazy,
} from '@midnite/studio-feature-terminal/renderer';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { STUDIO_TERMINAL_HOST } from '../compose/terminal-host';
import { fixtures } from '../../test-support/fixtures';
import type { MockFixtures } from '../../test-support/mock-bridge';
import { renderView } from '../../test-support/render';
import { FabLoopHalo } from '../features/loops/fab-loop-halo';
import { useLoopAttention } from '../features/loops/use-loop-attention';
import { useTerminalStore } from '../features/terminal/terminal-store';
import { useToastStore } from '../store/toast-store';
import { useUiStore } from '../store/ui-store';
import { FabPanel } from './fab-panel';

const PRISTINE = useUiStore.getState();
const PRISTINE_TERMINAL = useTerminalStore.getState();

beforeEach(() => {
  useUiStore.setState(PRISTINE, true);
  useTerminalStore.setState(PRISTINE_TERMINAL, true);
  useToastStore.setState({ toasts: [] });
  useUiStore.setState({ fabPanelOpen: true, activeFabTab: 'innovate', selectedRepoId: 'repo-1' });
});

afterEach(cleanup);

function mount(over: Partial<MockFixtures> = {}) {
  return renderView(<FabPanel isOpen width={420} />, { fixtures: { ...fixtures, ...over } as MockFixtures });
}

const composer = (id: string) => screen.getByTestId(`loop-composer-${id}`);
const arc = (id: string) => screen.queryByTestId(`loop-active-arc-${id}`);

async function start(id: string): Promise<void> {
  const send = within(composer(id)).getByTestId('loop-extras-send');
  await waitFor(() => expect(send.getAttribute('aria-disabled')).not.toBe('true'));
  fireEvent.click(send);
}

const sessions = () => useTerminalStore.getState().sessions;
const loopSessions = (loopId: string) => sessions().filter((s) => s.loopId === loopId);

/** The pty coming up, as `use-terminal-ipc` reports it. */
function goLive(sessionId: string, ptyId = 'pty-1'): void {
  act(() => {
    useTerminalStore.getState().bindPty(sessionId, ptyId);
    useTerminalStore.getState().setState(sessionId, 'open');
  });
}

function renderList() {
  return renderView(
    <FrameChromeProvider chrome={createFrameChrome().chrome}>
      <TerminalHostProvider host={STUDIO_TERMINAL_HOST}>
        <TerminalSessionListLazy agents={[]} width={240} />
      </TerminalHostProvider>
    </FrameChromeProvider>,
  );
}

function loopRowEls(loopId: string): HTMLElement[] {
  return [...screen.getByTestId('terminal-loops-group').querySelectorAll<HTMLElement>('[data-session-row]')].filter(
    (el) => el.querySelector(`[data-loop-id="${loopId}"]`) !== null,
  );
}

describe('the provider select decides what the launch runs', () => {
  it('queues a different CLI, with or without --model, per press', async () => {
    useUiStore.setState({ activeFabTab: 'watchdog' });
    mount();
    const c = within(composer('watchdog'));
    await waitFor(() => expect(c.getByTestId('loop-extras-send').getAttribute('aria-disabled')).not.toBe('true'));

    fireEvent.mouseDown(c.getByRole('combobox', { name: 'Model' }));
    fireEvent.click(screen.getByRole('option', { name: 'Opus 5' }));
    fireEvent.click(c.getByTestId('loop-extras-send'));
    await waitFor(() => expect(loopSessions('watchdog')).toHaveLength(1));
    const [claude] = loopSessions('watchdog');
    expect(claude?.agentId).toBe('claude');
    expect(useTerminalStore.getState().pendingInput[claude!.id]).toContain('--model claude-opus-5');

    fireEvent.mouseDown(c.getByRole('combobox', { name: 'Provider' }));
    fireEvent.click(screen.getByRole('option', { name: 'Codex' }));
    fireEvent.click(c.getByTestId('loop-extras-send'));
    await waitFor(() => expect(loopSessions('watchdog')).toHaveLength(2));
    const codex = loopSessions('watchdog')[1]!;
    expect(codex.agentId).toBe('codex');
    expect(useTerminalStore.getState().pendingInput[codex.id]).not.toContain('--model');
  });
});

describe('Start', () => {
  it('lists the session under "Loops" in the terminal panel with its loop mark, and opens the panel', async () => {
    mount();
    await start('innovate');
    await waitFor(() => expect(loopSessions('innovate')).toHaveLength(1));

    expect(useUiStore.getState().terminalOpen).toBe(true);
    renderList();
    expect(loopRowEls('innovate')).toHaveLength(1);
    // The Loops panel draws no xterm of its own.
    expect(document.querySelectorAll('[data-fab-tab] .xterm-screen')).toHaveLength(0);
  });

  it('leaves the composer ready after Start, and a second Start runs the same loop again', async () => {
    useUiStore.setState({ activeFabTab: 'medic' });
    mount();
    const c = within(composer('medic'));
    const dependabot = c.getByRole('switch', { name: 'Dependabot PRs' }) as HTMLInputElement;
    if (!dependabot.checked) fireEvent.click(dependabot);
    const startBtn = c.getByTestId('loop-start');
    expect(startBtn.className).toContain('brand-gradient-button');
    await waitFor(() => expect((startBtn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(startBtn);
    await waitFor(() => expect(loopSessions('medic')).toHaveLength(1));
    goLive(loopSessions('medic')[0]!.id);
    await waitFor(() => expect(arc('medic')).not.toBeNull());

    // No running strip and no Stop: the form is still the form.
    expect(c.queryByTestId('loop-stop')).toBeNull();
    expect(c.getByPlaceholderText('Extra instructions…')).toBeTruthy();

    fireEvent.click(startBtn);
    await waitFor(() => expect(loopSessions('medic')).toHaveLength(2));
    renderList();
    expect(loopRowEls('medic')).toHaveLength(2);
  });
});

describe('a loop going waiting', () => {
  it('turns its tab dot and the FAB halo amber', async () => {
    mount();
    render(<FabLoopHalo tab="innovate" />);
    await start('innovate');
    await waitFor(() => expect(loopSessions('innovate')).toHaveLength(1));
    const id = loopSessions('innovate')[0]!.id;
    goLive(id);

    await waitFor(() => expect(screen.getByTestId('loop-dot-innovate').className).toContain('text-cyan-500'));
    act(() => useTerminalStore.getState().setActivity(id, 'waiting'));
    await waitFor(() => expect(screen.getByTestId('loop-dot-innovate').className).toContain('bg-amber-500'));
    expect(screen.getByTestId('fab-loop-halo').className).toContain('is-waiting');
  });

  it('tracks data-loop-state on the active tab: idle, running, then waiting', async () => {
    useUiStore.setState({ activeFabTab: 'watchdog' });
    mount();
    const gradient = () => document.querySelector('.fab-panel-gradient')!;
    expect(gradient().getAttribute('data-loop-state')).toBe('idle');
    expect(gradient().getAttribute('data-loops-running')).toBe('false');

    await start('watchdog');
    await waitFor(() => expect(loopSessions('watchdog')).toHaveLength(1));
    const id = loopSessions('watchdog')[0]!.id;
    goLive(id);
    await waitFor(() => expect(gradient().getAttribute('data-loop-state')).toBe('running'));
    expect(gradient().getAttribute('data-loops-running')).toBe('true');

    act(() => useTerminalStore.getState().setActivity(id, 'waiting'));
    await waitFor(() => expect(gradient().getAttribute('data-loop-state')).toBe('waiting'));
    expect(gradient().getAttribute('data-loops-running')).toBe('true');
  });
});

describe('lifecycle (Theme F)', () => {
  it('a loop that exits on its own drops its running arc, and the halo goes with it', async () => {
    mount();
    render(<FabLoopHalo tab="innovate" />);
    await start('innovate');
    await waitFor(() => expect(loopSessions('innovate')).toHaveLength(1));
    const id = loopSessions('innovate')[0]!.id;
    goLive(id);
    await waitFor(() => expect(arc('innovate')).not.toBeNull());
    expect(screen.getByTestId('fab-loop-halo')).toBeTruthy();

    // The renderer is told about an exit it did not ask for; `running` is derived from the phase.
    act(() => useTerminalStore.getState().setState(id, 'exited'));

    await waitFor(() => expect(arc('innovate')).toBeNull());
    expect(screen.queryByTestId('fab-loop-halo')).toBeNull();
  });

  it('a slept loop keeps its row, and the next Start is a fresh session', async () => {
    mount();
    await start('innovate');
    await waitFor(() => expect(loopSessions('innovate')).toHaveLength(1));
    const first = loopSessions('innovate')[0]!.id;
    goLive(first);
    await waitFor(() => expect(arc('innovate')).not.toBeNull());

    act(() => useTerminalStore.getState().sleepSession(first));
    await waitFor(() => expect(arc('innovate')).toBeNull());

    // Sleep, not close: the row and its transcript stay to be read.
    renderList();
    expect(loopRowEls('innovate')).toHaveLength(1);
    expect(loopRowEls('innovate')[0]?.getAttribute('data-phase')).toBe('asleep');

    await start('innovate');
    await waitFor(() => expect(loopSessions('innovate')).toHaveLength(2));
    // Fresh, not revived: a second session id, and the slept one untouched.
    const [a, b] = loopSessions('innovate');
    expect(a?.id).not.toBe(b?.id);
    expect(a?.asleep).toBe(true);
    expect(b?.asleep).not.toBe(true);
    const runs = (await (window as unknown as { midniteStudio: { loopRuns: { list: () => Promise<{ runs: Array<Record<string, unknown>> }> } } }).midniteStudio.loopRuns.list()).runs;
    expect(runs).toHaveLength(2);
    expect(runs[0]?.['sessionId']).not.toBe(runs[1]?.['sessionId']);
  });
});

describe('the waiting notice (Theme G)', () => {
  const notices = () =>
    useToastStore.getState().toasts.filter((t) => t.message === 'Plan is waiting for input.');

  it('raises one notification whose action reveals its session', async () => {
    mount();
    renderHook(() => useLoopAttention());
    await start('innovate');
    await waitFor(() => expect(loopSessions('innovate')).toHaveLength(1));
    const id = loopSessions('innovate')[0]!.id;
    goLive(id);

    act(() => useTerminalStore.getState().setActivity(id, 'waiting'));
    await waitFor(() => expect(notices()).toHaveLength(1));
    const toast = notices()[0]!;
    expect(toast.action?.label).toBe('Open Plan');

    useUiStore.setState({ terminalOpen: false });
    act(() => toast.action?.onAction());
    // The session that asked lives in the terminal panel: the action reopens it there, on that row.
    expect(useUiStore.getState().terminalOpen).toBe(true);
    expect(useTerminalStore.getState().activeId).toBe(id);
  });

  it('is debounced by transition, not by time', async () => {
    mount();
    renderHook(() => useLoopAttention());
    await start('innovate');
    await waitFor(() => expect(loopSessions('innovate')).toHaveLength(1));
    const id = loopSessions('innovate')[0]!.id;
    goLive(id);

    // A run that sits at one prompt is one notification; repeating the same activity is not a new question.
    act(() => useTerminalStore.getState().setActivity(id, 'waiting'));
    act(() => useTerminalStore.getState().setActivity(id, 'waiting'));
    await waitFor(() => expect(notices()).toHaveLength(1));

    // Going not-waiting rearms it: a second question is a second notice.
    act(() => useTerminalStore.getState().setActivity(id, 'thinking'));
    act(() => useTerminalStore.getState().setActivity(id, 'waiting'));
    await waitFor(() => expect(notices()).toHaveLength(2));
  });
});

describe('rehydration (Theme I)', () => {
  const SLEPT: MockFixtures['terminalSessions'] = [
    {
      session: {
        id: 'sess-fab-innovate',
        kind: 'agent',
        agentId: 'claude',
        title: 'Plan',
        cwd: '/tmp/midnite-studio',
        repoId: 'repo-1',
        createdAt: 1_787_000_000,
        surface: 'fab',
      },
      scrollback: '$ claude /loop /midnite-plan\r\nPhase 37 candidates:\r\n',
      // No `live`: the pty did not survive the quit, which is the whole point.
    },
  ];

  it('a persisted FAB session comes back asleep, listed under Loops with its loop mark, and Plan offers no running arc', async () => {
    useUiStore.setState({ fabSessions: { innovate: 'sess-fab-innovate' } });
    mount({ terminalSessions: SLEPT });
    await act(() => useTerminalStore.getState().hydrate());

    renderList();
    // A row from before `loopId` existed still finds its loop, via `fabSessions`.
    await waitFor(() => expect(loopRowEls('innovate')).toHaveLength(1));
    expect(loopRowEls('innovate')[0]?.getAttribute('data-phase')).toBe('asleep');
    // Asleep is not running, and no process was spawned to show it.
    expect(arc('innovate')).toBeNull();
    expect(Object.keys(useTerminalStore.getState().ptyIds)).toEqual([]);
  });

  it('a fabSessions entry whose session is gone reads as idle, and Start still works', async () => {
    useUiStore.setState({ fabSessions: { innovate: 'sess-long-gone' } });
    mount();
    const c = within(composer('innovate'));
    expect(c.getByTestId('loop-extras-send')).toBeTruthy();
    expect(arc('innovate')).toBeNull();

    await start('innovate');
    await waitFor(() => expect(loopSessions('innovate')).toHaveLength(1));
    goLive(loopSessions('innovate')[0]!.id);
    await waitFor(() => expect(arc('innovate')).not.toBeNull());
  });
});
