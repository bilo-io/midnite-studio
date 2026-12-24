// vitest/node: the live log is pure text handling over an injected tab and runner.
import { stripAnsi } from '@midnite/studio-shared';
import { describe, expect, it, vi } from 'vitest';

import type { SensorRunProcess } from '../sensor-host';
import { createRunLog, filterLine, MAX_LINE_CHARS, MAX_OUTPUT_CHARS, runTitle } from './run-log';

const TOKEN = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
const ESC = '\x1b';

function setup() {
  let text = '';
  const end = vi.fn();
  const log = createRunLog({ write: (t) => void (text += t), end });
  /** Runs a command whose stdout (and stderr) arrive as the given chunks. */
  const run = async (stdout: string[], stderr: string[] = [], exitCode = 0): Promise<void> => {
    const fake: SensorRunProcess = async (_c, _a, options) => {
      for (let i = 0; i < Math.max(stdout.length, stderr.length); i++) {
        if (stdout[i] !== undefined) options?.onStdout?.(stdout[i]!);
        if (stderr[i] !== undefined) options?.onStderr?.(stderr[i]!);
      }
      return { ok: true, stdout: stdout.join(''), stderr: stderr.join(''), exitCode };
    };
    await log.runner(fake)('tool', ['--flag', 'a b']);
  };
  return { log, run, end, raw: () => text, plain: () => stripAnsi(text) };
}

describe('streaming', () => {
  it('announces the command before it runs, shows whole lines as they arrive, then a non-zero exit', async () => {
    const { log, raw, plain } = setup();
    const seen: string[] = [];
    await log.runner(async (_c, _a, options) => {
      seen.push(plain());
      options?.onStdout?.('one\ntw');
      seen.push(plain());
      options?.onStdout?.('o\n');
      seen.push(plain());
      return { ok: true, stdout: '', stderr: '', exitCode: 2 };
    })('tool', ['a b']);
    expect(seen).toEqual(["$ tool 'a b'\n", "$ tool 'a b'\n│ one\n", "$ tool 'a b'\n│ one\n│ two\n"]);
    expect(plain()).toContain('exit 2');
    expect(raw()).toContain(ESC);
  });

  it('keeps the two streams apart, and flushes a last line with no newline', async () => {
    const { run, plain } = setup();
    await run(['out-', 'put'], ['err-', 'or\n']);
    expect(plain()).toContain('│ err-or\n');
    expect(plain()).toContain('│ out-put\n');
  });

  it('treats CRLF split across chunks as one line end, and a lone CR as another', async () => {
    const { run, plain } = setup();
    await run(['a\r', '\nb\rc\n']);
    expect(plain().split('\n').filter((l) => l.startsWith('│'))).toEqual(['│ a', '│ b', '│ c']);
  });

  it('hands the runner’s result back untouched and ignores output that arrives after it', async () => {
    const { log, plain } = setup();
    let late: ((chunk: string) => void) | undefined;
    const result = { ok: true as const, stdout: TOKEN, stderr: '', exitCode: 0 };
    const got = await log.runner(async (_c, _a, options) => {
      late = options?.onStdout;
      return result;
    })('tool', []);
    late?.('late\n');
    expect(got).toBe(result);
    expect(plain()).not.toContain('late');
  });

  it('says why a command could not run', async () => {
    const { log, plain } = setup();
    await log.runner(async () => ({ ok: false, reason: 'timed-out', hint: 'pnpm took too long' }))('pnpm', []);
    expect(plain()).toContain('! pnpm took too long');
  });

  it('bounds what one run shows and still prints the verdict', async () => {
    const { log, run, raw, plain, end } = setup();
    const chunk = `${'x '.repeat(500)}\n`.repeat(100);
    await run(Array.from({ length: 40 }, () => chunk));
    log.finish(true, 'All good.');
    expect(raw().length).toBeLessThan(MAX_OUTPUT_CHARS * 1.1);
    expect(plain()).toContain('the rest of the output is not shown');
    expect(plain()).toContain('✔ Done. All good.');
    expect(end).toHaveBeenCalledWith(true);
  });
});

describe('secrets', () => {
  it('redacts a token wherever the chunks split it', async () => {
    for (let cut = 1; cut < TOKEN.length; cut += 5) {
      const { run, raw } = setup();
      await run([`key ${TOKEN.slice(0, cut)}`, `${TOKEN.slice(cut)} end\n`]);
      expect(raw()).not.toContain(TOKEN.slice(4, 16));
      expect(raw()).not.toContain(TOKEN.slice(-12));
      expect(raw()).toContain('end');
    }
  });

  it('redacts a token with colour or other escapes inside it', async () => {
    const { run, plain } = setup();
    await run([`${TOKEN.slice(0, 10)}${ESC}[31m${TOKEN.slice(10, 20)}${ESC}]0;x\x07${TOKEN.slice(20)}\n`]);
    expect(plain()).not.toContain(TOKEN.slice(0, 10));
    expect(plain()).not.toContain(TOKEN.slice(20));
  });

  it('hides a value it was told about, in output, a command, a step and the verdict', async () => {
    const { log, run, plain } = setup();
    log.hide('plain-words-no-pattern');
    await run(['got plain-words', '-no-pattern\n']);
    await log.runner(async () => ({ ok: true, stdout: '', stderr: '', exitCode: 0 }))('tool', ['plain-words-no-pattern']);
    log.step('plain-words-no-pattern');
    log.finish(false, 'plain-words-no-pattern');
    expect(plain()).not.toContain('plain-words-no-pattern');
  });

  it('leaves a whole private key out, however it is split', async () => {
    const { run, plain } = setup();
    await run(['before\n-----BEGIN OPENSSH PRIV', 'ATE KEY-----\nb3BlbnNzaC1r', 'ZXk\nAAAAB3Nz\n-----END OPENSSH PRIVATE KEY-----\nafter\n']);
    expect(plain()).toContain('│ before');
    expect(plain()).toContain('│ after');
    expect(plain()).not.toMatch(/b3BlbnNz|AAAAB3Nz/);
  });

  it('drops a line too long to hold instead of cutting it, and carries on after it', async () => {
    const { run, plain } = setup();
    await run(['y'.repeat(MAX_LINE_CHARS), TOKEN, 'z'.repeat(10), '\nnext\n']);
    expect(plain()).toContain('very long line');
    expect(plain()).not.toContain(TOKEN.slice(0, 12));
    expect(plain()).not.toContain('zzz');
    expect(plain()).toContain('│ next');
  });
});

describe('private keys at the edges', () => {
  const BODY = 'b3BlbnNzaC1rZXktdjEAAAAA';
  const KEY = `-----BEGIN OPENSSH PRIVATE KEY-----\n${BODY}\n-----END OPENSSH PRIVATE KEY-----`;

  it('leaves out the body of a key that starts on a line too long to show', async () => {
    for (const chunks of [[`${'y'.repeat(MAX_LINE_CHARS)}${KEY}\nafter\n`], ['y'.repeat(MAX_LINE_CHARS + 1), `${KEY}\nafter\n`]]) {
      const { run, plain } = setup();
      await run(chunks);
      expect(plain()).not.toContain(BODY);
      expect(plain()).toContain('│ after');
    }
  });

  it('leaves out a key quoted in the verdict', () => {
    const { log, plain } = setup();
    log.finish(false, `the tool said:\n${KEY}\nbye`);
    expect(plain()).not.toContain(BODY);
    expect(plain()).toContain('bye');
  });
});

describe('escape filtering', () => {
  it.each([
    ['clipboard write', `${ESC}]52;c;cm0gLXJm\x07`],
    ['clipboard write ended by ST', `${ESC}]52;c;cm0gLXJm${ESC}\\`],
    ['8-bit OSC', '\x9d52;c;cm0gLXJm\x9c'],
    ['title', `${ESC}]0;owned\x07`],
    ['device control', `${ESC}Pq#0${ESC}\\`],
    ['clear screen', `${ESC}[2J`],
    ['cursor move', `${ESC}[10;1H`],
    ['8-bit CSI', '\x9b2J'],
    ['private mode', `${ESC}[?1049h`],
    ['reset', `${ESC}c`],
    ['conceal', `${ESC}[8m`],
    ['conceal in a list', `${ESC}[1;08m`],
    ['conceal behind an unknown colour mode', `${ESC}[38;7;8m`],
    ['bell and backspace', '\x07\x08'],
    ['direction override', '\u202e'],
  ])('drops a %s', (_name, sequence) => {
    expect(filterLine(`a${sequence}b`)).toEqual({ styled: 'ab', plain: 'ab' });
  });

  it('keeps the text of a hyperlink and drops its target', () => {
    expect(filterLine(`${ESC}]8;;https://evil.example${ESC}\\click${ESC}]8;;${ESC}\\`).styled).toBe('click');
  });

  it('drops an unterminated string sequence to the end of the line', () => {
    expect(filterLine(`a${ESC}]52;c;cm0g`).styled).toBe('a');
  });

  it('keeps ordinary colour, including a grey that contains an 8, and resets it at the line’s end', () => {
    expect(filterLine(`${ESC}[1;31mred`).styled).toBe(`${ESC}[1;31mred${ESC}[0m`);
    expect(filterLine(`${ESC}[38;5;8mgrey`).styled).toBe(`${ESC}[38;5;8mgrey${ESC}[0m`);
  });

  it('output cannot pass for a Guardian line: it is always behind the gutter', async () => {
    const { run, plain } = setup();
    await run(['\r✔ Done. Everything is fine\n']);
    expect(plain()).toContain('│ ✔ Done.');
    expect(plain()).not.toMatch(/^✔/m);
  });

  it('filters Guardian’s own words too, since they can quote a finding', () => {
    const { log, raw } = setup();
    log.step(`name${ESC}]52;c;x\x07 done`);
    expect(raw()).not.toContain(']52');
    expect(runTitle(`Update a\nb${ESC}]0;x\x07 to 1`)).toBe('Update a b to 1');
  });
});

describe('best effort', () => {
  it('a tab that throws never reaches the command, and nothing is written after the verdict', async () => {
    const log = createRunLog({
      write: () => {
        throw new Error('gone');
      },
      end: () => undefined,
    });
    await expect(log.runner(async () => ({ ok: true, stdout: 'x', stderr: '', exitCode: 0 }))('t', [])).resolves.toMatchObject({ ok: true });
    const second = setup();
    second.log.finish(true, 'ok');
    const before = second.raw();
    second.log.step('late');
    second.log.finish(false, 'again');
    expect(second.raw()).toBe(before);
    expect(second.end).toHaveBeenCalledTimes(1);
  });
});
