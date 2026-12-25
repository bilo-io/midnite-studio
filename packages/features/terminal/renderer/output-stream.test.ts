import { describe, expect, it, vi } from 'vitest';

import { followOutput } from './output-stream';

const ID = 'output-01234567-89ab-cdef-0123-456789abcdef';

function setup() {
  let onData: (event: { sessionId: string; offset: number; text: string }) => void = () => undefined;
  let answer: (snap: { text: string; end: number }) => void = () => undefined;
  let fail: () => void = () => undefined;
  const off = vi.fn();
  const written: string[] = [];
  const stop = followOutput(
    {
      onData: (handler: typeof onData) => ((onData = handler), off),
      snapshot: () => new Promise((resolve, reject) => ((answer = resolve), (fail = () => reject(new Error('x'))))),
    } as never,
    ID,
    (text) => written.push(text),
  );
  const chunk = (offset: number, text: string, sessionId = ID) => onData({ sessionId, offset, text });
  return { chunk, answer: (s: { text: string; end: number }) => answer(s), fail: () => fail(), off, stop, text: () => written.join('') };
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('followOutput', () => {
  it('writes the snapshot, then live text, with nothing twice when a chunk is in both', async () => {
    const t = setup();
    t.chunk(0, 'one ');
    t.chunk(4, 'two ');
    expect(t.text()).toBe('');
    t.answer({ text: 'one tw', end: 6 });
    await settled();
    t.chunk(8, 'three');
    expect(t.text()).toBe('one two three');
  });

  it('counts from the run’s start when the snapshot lost its oldest text', async () => {
    const t = setup();
    t.answer({ text: 'tail', end: 1000 });
    await settled();
    t.chunk(996, 'tail and more');
    expect(t.text()).toBe('tail and more');
  });

  it('ignores other tabs, survives a failed snapshot, and stops cleanly', async () => {
    const t = setup();
    t.chunk(0, 'mine');
    t.chunk(0, 'other', 'output-ffffffff-89ab-cdef-0123-456789abcdef');
    t.fail();
    await settled();
    expect(t.text()).toBe('mine');
    t.stop();
    t.chunk(4, 'late');
    expect(t.text()).toBe('mine');
    expect(t.off).toHaveBeenCalled();
  });
});
