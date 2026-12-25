// @vitest-environment node
import { createRecordingContext, type ProcessRow, type BrokerClient, type BrokerSessionInfo, type SharedBroker } from '@midnite/studio-runtime';
import { CHANNELS, EVENT_CHANNELS, type TerminalSession } from '@midnite/studio-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sessionsManifest } from '../manifest';
import { registerGuestSessions } from './guest-sessions';
import { sessionsGuestMain, shutdownGuestSessions } from './index';

/** A guest client over nothing: what the test drives instead of a broker socket. */
function fakeBroker(sessions: BrokerSessionInfo[]) {
  let onData: ((ptyId: string, bytes: Uint8Array) => void) | null = null;
  let onExit: ((ptyId: string, code: number) => void) | null = null;
  const served = new Set(sessions.map((s) => s.ptyId));
  const client = {
    serves: (ptyId: string) => served.has(ptyId),
    onData: (l: typeof onData) => ((onData = l), () => (onData = null)),
    onExit: (l: typeof onExit) => ((onExit = l), () => (onExit = null)),
    writePty: vi.fn(),
    resizePty: vi.fn(async () => true),
    snapshot: vi.fn(async (sessionId: string) => new TextEncoder().encode(`scrollback of ${sessionId}`)),
    createPty: vi.fn(),
    killPty: vi.fn(),
  } as unknown as BrokerClient;
  const broker: SharedBroker = {
    client: async () => client,
    listSessions: async () => ({ sessions, status: { mode: 'broker' } }),
    dispose: vi.fn(async () => undefined),
  };
  return { broker, client, data: (ptyId: string, text: string) => onData?.(ptyId, new TextEncoder().encode(text)), exit: (ptyId: string) => (served.delete(ptyId), onExit?.(ptyId, 0)), drop: () => served.clear() };
}

const live = (sessionId: string, owner: string | null, cwd = '/work/widgets'): BrokerSessionInfo => ({
  ptyId: `p-${sessionId}`,
  sessionId,
  pid: 42,
  cols: 80,
  rows: 24,
  cwd,
  legacy: false,
  owner,
});

const studioRecord: TerminalSession = { id: 's1', kind: 'agent', agentId: 'claude', title: 'widgets', cwd: '/w', repoId: 'r1', createdAt: 1000 };

describe('guest sessions — the host’s sessions, from an app with no pty server', () => {
  it('registers exactly the manifest’s channels — no create, no kill', () => {
    const ctx = createRecordingContext();
    sessionsGuestMain.register(ctx, { broker: fakeBroker([]).broker, hostSessions: () => new Map() });
    expect([...ctx.channels].sort()).toEqual([...sessionsManifest.ipc, ...sessionsManifest.sends].sort());
    expect(ctx.channels).not.toContain(CHANNELS.ptyCreate);
    expect(ctx.channels).not.toContain(CHANNELS.ptyKill);
    return shutdownGuestSessions();
  });

  it('lists the host’s sessions titled from its records, and another app’s by folder and app', async () => {
    const ctx = createRecordingContext();
    const { broker } = fakeBroker([live('s1', 'studio'), live('a1', 'agents')]);
    registerGuestSessions(ctx, { broker, hostSessions: () => new Map([['s1', studioRecord]]), now: () => 5000 });
    const list = (await ctx.invoke(CHANNELS.terminalList)) as { sessions: { session: TerminalSession; live: { ptyId: string } }[] };
    expect(list.sessions.map((s) => s.session)).toEqual([
      studioRecord,
      { id: 'a1', kind: 'shell', title: 'widgets', name: 'Started by Midnite Agents', cwd: '/work/widgets', repoId: '/work/widgets', createdAt: 5000, appId: 'agents' },
    ]);
    expect(list.sessions[1]!.live.ptyId).toBe('p-a1');
  });

  it('snapshots, writes and resizes only a session it has listed, and streams only what a window subscribed to', async () => {
    const ctx = createRecordingContext();
    const fake = fakeBroker([live('s1', 'studio')]);
    registerGuestSessions(ctx, { broker: fake.broker, hostSessions: () => new Map() });
    await ctx.invoke(CHANNELS.ptyInput, { ptyId: 'p-s1', data: 'early' });
    expect(fake.client.writePty).not.toHaveBeenCalled();

    await ctx.invoke(CHANNELS.terminalList);
    const snap = (await ctx.invoke(CHANNELS.ptySnapshot, { ptyId: 'p-s1' })) as { bytes: Uint8Array };
    expect(new TextDecoder().decode(snap.bytes)).toBe('scrollback of s1');
    await ctx.invoke(CHANNELS.ptyInput, { ptyId: 'p-s1', data: 'ls\r' });
    await ctx.invoke(CHANNELS.ptyInput, { ptyId: 'p-unknown', data: 'rm -rf\r' });
    expect(fake.client.writePty).toHaveBeenCalledTimes(1);
    expect(fake.client.writePty).toHaveBeenCalledWith('p-s1', 'ls\r');
    await ctx.invoke(CHANNELS.ptyResize, { ptyId: 'p-s1', cols: 100, rows: 30 });
    expect(fake.client.resizePty).toHaveBeenCalledWith('p-s1', 100, 30);

    fake.data('p-s1', 'unwatched');
    await ctx.invoke(CHANNELS.ptySubscribe, { ptyId: 'p-s1' });
    fake.data('p-s1', 'watched');
    fake.exit('p-s1');
    expect(ctx.emitted.map((e) => e.channel)).toEqual([EVENT_CHANNELS.ptyData, EVENT_CHANNELS.ptyExit]);
    expect(new TextDecoder().decode((ctx.emitted[0]!.payload as { data: Uint8Array }).data)).toBe('watched');
    expect(fake.client.createPty).not.toHaveBeenCalled();
    expect(fake.client.killPty).not.toHaveBeenCalled();
  });

  it('answers an empty list when no host broker is running', async () => {
    const ctx = createRecordingContext();
    const broker: SharedBroker = {
      client: async () => null,
      listSessions: async () => ({ sessions: [], status: { mode: 'inproc', reason: 'no shared terminal broker is running' } }),
      dispose: async () => undefined,
    };
    registerGuestSessions(ctx, { broker, hostSessions: () => new Map() });
    expect(await ctx.invoke(CHANNELS.terminalList)).toEqual({ broker: { mode: 'inproc', reason: 'no shared terminal broker is running' }, sessions: [] });
    expect(await ctx.invoke(CHANNELS.ptySnapshot, { ptyId: 'p-x' })).toEqual({ bytes: new Uint8Array(0) });
  });
});

describe('the process probe behind the pane', () => {
  const PID = 42;
  const row = (pid: number, stat: string, args: string, ppid = 1): ProcessRow => ({ pid, ppid, stat, rssBytes: 0, cpuPercent: 0, args });
  const SHELL = [row(PID, 'Ss+', '-zsh')];
  const TUI = [row(PID, 'Ss', '-zsh'), row(43, 'S+', 'vim', PID)];
  const MOVE = '\x1b[<35;4;4M';
  const prompt = { ptyId: 'p-s1', command: null, atPrompt: true };

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  async function open(rows: ProcessRow[] | null, { subscribe = true } = {}) {
    const ctx = createRecordingContext();
    const fake = fakeBroker([live('s1', 'studio')]);
    const table = { rows, reading: null as Promise<void> | null };
    const readRows = vi.fn(async () => {
      const answer = table.rows;
      await table.reading;
      return answer;
    });
    const guest = registerGuestSessions(ctx, { broker: fake.broker, hostSessions: () => new Map(), probe: { readRows } });
    await ctx.invoke(CHANNELS.terminalList);
    if (subscribe) await ctx.invoke(CHANNELS.ptySubscribe, { ptyId: 'p-s1' });
    return {
      ctx,
      fake,
      table,
      readRows,
      guest,
      snapshot: () => ctx.invoke(CHANNELS.ptySnapshot, { ptyId: 'p-s1' }) as Promise<{ bytes: Uint8Array; foreground?: unknown }>,
      input: (data: string) => ctx.invoke(CHANNELS.ptyInput, { ptyId: 'p-s1', data }),
      commands: () => ctx.emitted.filter((e) => e.channel === EVENT_CHANNELS.ptyCommandChanged).map((e) => e.payload),
    };
  }

  it('says in the snapshot that the shell is at its prompt, and names a running program', async () => {
    expect((await (await open(SHELL)).snapshot()).foreground).toEqual({ command: null, atPrompt: true });
    expect((await (await open(TUI)).snapshot()).foreground).toEqual({ command: 'vim' });
    expect('foreground' in (await (await open(null)).snapshot())).toBe(false);
  });

  it('leaves the snapshot’s answer out when output arrived while it was being made', async () => {
    const t = await open(SHELL);
    let finish!: () => void;
    t.table.reading = new Promise((resolve) => (finish = resolve));
    const asked = t.snapshot();
    await vi.advanceTimersByTimeAsync(0);
    t.fake.data('p-s1', '\x1b[?1003h');
    finish();
    expect('foreground' in (await asked)).toBe(false);
    expect(t.commands()).toEqual([]);
  });

  it('tells the window when a program that ran is gone', async () => {
    const t = await open(TUI);
    t.fake.data('p-s1', '\x1b[?1003h');
    await vi.advanceTimersByTimeAsync(1500);
    expect(t.commands()).toEqual([{ ptyId: 'p-s1', command: 'vim' }]);
    t.table.rows = SHELL;
    t.fake.data('p-s1', 'zsh: killed  vim\r\n');
    await vi.advanceTimersByTimeAsync(1500);
    expect(t.commands().at(-1)).toEqual(prompt);
  });

  /** The pointer moving over the pane, the shell echoing every report. */
  const move = async (t: Awaited<ReturnType<typeof open>>, ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 100) {
      await t.input(MOVE);
      t.fake.data('p-s1', '^[[<35;4;4M');
      await vi.advanceTimersByTimeAsync(100);
    }
  };

  it('finds the prompt while the pointer keeps moving', async () => {
    const t = await open(SHELL);
    await move(t, 1600);
    expect(t.commands()).toEqual([prompt]);
    expect(t.fake.client.writePty).toHaveBeenCalledTimes(16); // The reports themselves, and nothing of ours.
  });

  // Typed in Studio, so nothing here saw it: only the output tells that a program started.
  it('never calls a program the host just started a prompt', async () => {
    const t = await open(SHELL);
    let finish!: () => void;
    t.table.reading = new Promise((resolve) => (finish = resolve));
    await move(t, 1600);
    expect(t.readRows).toHaveBeenCalledTimes(1);
    t.table.rows = TUI;
    t.fake.data('p-s1', '\x1b[?1049h\x1b[?1000;1006h');
    finish();
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.commands()).toEqual([{ ptyId: 'p-s1', command: 'vim' }]);
  });

  it('reads nothing for a session no window shows', async () => {
    const t = await open(SHELL, { subscribe: false });
    expect('foreground' in (await t.snapshot())).toBe(false);
    t.fake.data('p-s1', 'busy');
    await move(t, 6000);
    expect(t.readRows).not.toHaveBeenCalled();
  });

  it.each([
    ['unsubscribe', (t: Awaited<ReturnType<typeof open>>) => t.ctx.invoke(CHANNELS.ptyUnsubscribe, { ptyId: 'p-s1' })],
    ['exit', async (t: Awaited<ReturnType<typeof open>>) => t.fake.exit('p-s1')],
    ['dispose', (t: Awaited<ReturnType<typeof open>>) => t.guest.dispose()],
  ])('cancels the pending probe on %s', async (_name, stop) => {
    const t = await open(SHELL);
    t.fake.data('p-s1', '$ ');
    await stop(t);
    t.fake.data('p-s1', 'late');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.readRows).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  // The pid may be another process's by now.
  it('makes no claim about a pty its broker stopped serving, before or during the read', async () => {
    const gone = await open(SHELL);
    gone.fake.drop();
    expect('foreground' in (await gone.snapshot())).toBe(false);
    expect(gone.readRows).not.toHaveBeenCalled();

    const going = await open(SHELL);
    let finish!: () => void;
    going.table.reading = new Promise((resolve) => (finish = resolve));
    const asked = going.snapshot();
    await vi.advanceTimersByTimeAsync(0);
    going.fake.drop();
    finish();
    expect('foreground' in (await asked)).toBe(false);
    expect(going.commands()).toEqual([]);
  });

  it('starts over for a pane opened again', async () => {
    const t = await open(TUI);
    await t.snapshot();
    await t.ctx.invoke(CHANNELS.ptyUnsubscribe, { ptyId: 'p-s1' });
    t.table.rows = SHELL;
    await t.ctx.invoke(CHANNELS.ptySubscribe, { ptyId: 'p-s1' });
    expect((await t.snapshot()).foreground).toEqual({ command: null, atPrompt: true });
  });
});
