import { describe, expect, it } from 'vitest';

import { createReplayReplyGuard, isXtermAutoReply } from './replay-replies';

describe('isXtermAutoReply', () => {
  it.each([
    '\x1b[I',
    '\x1b[O',
    '\x1b[18;1R',
    '\x1b[?18;1R',
    '\x1b[0n',
    '\x1b[?1;2c',
    '\x1b[>0;276;0c',
    '\x1b[?1007;0$y',
    '\x1b[4;0$y',
    '\x1b[8;24;80t',
    '\x1b]10;rgb:e4e4/e4e4/e7e7\x1b\\',
    '\x1b]11;rgb:0909/0909/0b0b\x07',
    '\x1b]4;12;rgb:0000/0000/ffff\x1b\\',
    '\x1bP1$r0m\x1b\\',
  ])('recognises %j', (reply) => {
    expect(isXtermAutoReply(reply)).toBe(true);
  });

  it.each([
    'ls\r',
    'c',
    '\x1b',
    '\r',
    '\x1b[A',
    '\x1bOR',
    '\x1b[3~',
    '\x1b[<0;3;4M',
    '\x1b[200~\x1b[?1;2c pasted\x1b[201~',
    'see \x1b[0n',
  ])('lets %j through', (typed) => {
    expect(isXtermAutoReply(typed)).toBe(false);
  });
});

describe('createReplayReplyGuard', () => {
  it('blocks only between a replay write and its parsed callback', () => {
    const guard = createReplayReplyGuard();
    let done: (() => void) | undefined;
    expect(guard.blocks('\x1b[0n')).toBe(false);
    guard.write({ write: (_bytes, callback) => (done = callback) }, new Uint8Array([1]));
    expect(guard.blocks('\x1b[0n')).toBe(true);
    expect(guard.blocks('y')).toBe(false);
    done?.();
    expect(guard.blocks('\x1b[0n')).toBe(false);
  });

  // F3 with a modifier has the bytes of a cursor position report: accepted, and only for the window.
  it('drops Shift+F3 while a replay is being parsed and passes it afterwards', () => {
    const guard = createReplayReplyGuard();
    let done: (() => void) | undefined;
    guard.write({ write: (_bytes, callback) => (done = callback) }, new Uint8Array([1]));
    expect(guard.blocks('\x1b[1;2R')).toBe(true);
    done?.();
    expect(guard.blocks('\x1b[1;2R')).toBe(false);
  });

  it('closes the window when the write throws', () => {
    const guard = createReplayReplyGuard();
    const term = {
      write: () => {
        throw new Error('disposed');
      },
    };
    expect(() => guard.write(term, new Uint8Array([1]))).toThrow('disposed');
    expect(guard.blocks('\x1b[0n')).toBe(false);
  });
});
