// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { CHANNELS, EVENT_CHANNELS, schemas } from '@midnite/studio-shared';

import { createOutputSessions, MAX_OUTPUT_TABS, OUTPUT_BUFFER_CHARS, outputSessionsMain } from './output-sessions';

const INPUT = { title: 'Update package', group: 'Guardian', cwd: '/repo', repoId: 'r1' };

function setup(shown = true) {
  const sent: { channel: string; payload: unknown }[] = [];
  const outputs = createOutputSessions({
    emit: (channel, payload) => {
      if (shown) sent.push({ channel, payload });
      return shown;
    },
    now: () => 5,
  });
  return { outputs, sent };
}

describe('output sessions', () => {
  it('announces the tab, then its text in order with offsets, then its end, in shapes the wire accepts', () => {
    const { outputs, sent } = setup();
    const tab = outputs.open(INPUT)!;
    tab.write('one\n');
    tab.write('two\n');
    tab.end(true);
    expect(sent.map((s) => s.channel)).toEqual([
      EVENT_CHANNELS.terminalOutputOpened,
      EVENT_CHANNELS.terminalOutputData,
      EVENT_CHANNELS.terminalOutputData,
      EVENT_CHANNELS.terminalOutputEnded,
    ]);
    expect(schemas.TerminalOutputOpenedEvent.parse(sent[0]!.payload).session).toMatchObject({
      name: 'Update package',
      surface: 'output',
    });
    expect(schemas.TerminalOutputDataEvent.parse(sent[2]!.payload)).toMatchObject({ offset: 4, text: 'two\n' });
    expect(schemas.TerminalOutputEndedEvent.parse(sent[3]!.payload).ok).toBe(true);
  });

  it('keeps the text readable after the run ended, and takes nothing more', () => {
    const { outputs } = setup();
    const tab = outputs.open(INPUT)!;
    tab.write('done\n');
    tab.end(false);
    tab.write('late\n');
    const [entry] = outputs.list();
    expect(entry!.ended).toEqual({ ok: false });
    expect(outputs.snapshot(entry!.session.id)).toEqual({ text: 'done\n', end: 5 });
  });

  it('lets the writer carry on after the tab is closed, sending nothing', () => {
    const { outputs, sent } = setup();
    const tab = outputs.open(INPUT)!;
    outputs.close(outputs.list()[0]!.session.id);
    sent.length = 0;
    expect(() => {
      tab.write('still running\n');
      tab.end(true);
    }).not.toThrow();
    expect(sent).toEqual([]);
    expect(outputs.list()).toEqual([]);
  });

  it('bounds the buffer, dropping whole old lines and keeping the offset true', () => {
    const { outputs } = setup();
    const tab = outputs.open(INPUT)!;
    const line = `${'x'.repeat(1023)}\n`;
    for (let i = 0; i < 600; i++) tab.write(line);
    tab.write('last\n');
    const snap = outputs.snapshot(outputs.list()[0]!.session.id);
    expect(snap.text.length).toBeLessThanOrEqual(OUTPUT_BUFFER_CHARS);
    expect(snap.text.startsWith('x'.repeat(1023))).toBe(true);
    expect(snap.text.endsWith('last\n')).toBe(true);
    expect(snap.end).toBe(600 * 1024 + 5);
  });

  it('answers null when no window can show it, when the send throws, and at the cap', () => {
    expect(setup(false).outputs.open(INPUT)).toBeNull();
    const throwing = createOutputSessions({
      emit: () => {
        throw new Error('gone');
      },
    });
    expect(throwing.open(INPUT)).toBeNull();
    expect(throwing.list()).toEqual([]);
    const { outputs } = setup();
    for (let i = 0; i < MAX_OUTPUT_TABS; i++) expect(outputs.open(INPUT)).not.toBeNull();
    expect(outputs.open(INPUT)).toBeNull();
    outputs.close(outputs.list()[0]!.session.id);
    expect(outputs.open(INPUT)).not.toBeNull();
  });

  it('refuses an id that is not an output tab, on every channel that takes one', async () => {
    const { outputs } = setup();
    const snapshot = vi.spyOn(outputs, 'snapshot');
    const close = vi.spyOn(outputs, 'close');
    const handlers = new Map<string, (raw: unknown) => unknown>();
    const parse =
      (channel: string, schema: { safeParse(raw: unknown): { success: boolean; data?: unknown } }, run: (v: never) => unknown, bad: (i: string) => unknown) =>
        void handlers.set(channel, (raw) => {
          const r = schema.safeParse(raw);
          return r.success ? run(r.data as never) : bad('invalid');
        });
    const ipc = { handle: parse, send: parse, handleBare: (c: string, run: () => unknown) => void handlers.set(c, run) };
    outputSessionsMain.register({ ipc } as never, { outputs });
    expect([...handlers.keys()].sort()).toEqual([...outputSessionsMain.channels].sort());
    for (const sessionId of ['', 'pty-1', '../x', 'output-1']) {
      expect(handlers.get(CHANNELS.terminalOutputSnapshot)!({ sessionId })).toEqual({ text: '', end: 0 });
      handlers.get(CHANNELS.terminalOutputClose)!({ sessionId });
    }
    expect(snapshot).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });
});
