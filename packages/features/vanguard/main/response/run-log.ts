import { redactForDisk } from '@midnite/studio-runtime';
import { quotePosixArg, redactionLabel } from '@midnite/studio-shared';

import type { SensorRunProcess } from '../sensor-host';

/**
 * The live log of one confirmed response action: Guardian's own steps in plain words, each command as it starts,
 * its output as it arrives, and the verdict. It goes to a read-only tab the composer opens; nothing comes back.
 *
 * Process output is untrusted (a package's name, a registry's reply), so it is made safe here, a whole line at a
 * time, before it leaves main:
 *
 * 1. Every escape sequence goes except plain colour. No clipboard write, title, link, cursor move or screen clear.
 * 2. Secrets are blanked on the text as it would be *read*, after the escapes are gone, so neither a chunk boundary
 *    nor a colour code in the middle of a token can hide it. An unfinished line waits for its end; one too long to
 *    hold is left out rather than cut, since a cut could leave half a token no pattern knows.
 * 3. Each line sits behind a gutter, so output cannot pass for one of Guardian's own lines or its verdict.
 *
 * Watching is best effort. No method throws, and none can change what the action does.
 */

/** Where the text goes: the composer's read-only tab. */
export interface RunOutput {
  write(text: string): void;
  end(ok: boolean): void;
}

/** Opens somewhere to watch a run, or null when it cannot be shown. */
export type OpenRunOutput = (input: { title: string; repoId?: string }) => RunOutput | null;

export interface RunLog {
  /** One of Guardian's own steps, said as it starts. */
  step(text: string): void;
  /** Never show this value, whatever prints it. */
  hide(value: string): void;
  /** `run`, with each command announced and its output streamed. The result is untouched. */
  runner(run: SensorRunProcess): SensorRunProcess;
  /** The verdict, then the end of the log. */
  finish(ok: boolean, text: string): void;
}

/** For an action nobody is watching: says nothing and hands the runner back as it came. */
export const SILENT_LOG: RunLog = {
  step: () => undefined,
  hide: () => undefined,
  runner: (run) => run,
  finish: () => undefined,
};

export const MAX_LINE_CHARS = 64 * 1024;
/** Process output shown per run. Guardian's own lines and the verdict are always shown. */
export const MAX_OUTPUT_CHARS = 2 * 1024 * 1024;

const RESET = '\x1b[0m';
const paint = (code: string, text: string): string => `\x1b[${code}m${text}${RESET}`;
const GUTTER = `${paint('2', '│')} `;

/** In order: colour (captured), other CSI, string sequences (OSC, DCS…) to their end or the line's, other escapes, controls, invisible direction marks. */
const UNSAFE = new RegExp(
  [
    '(?:\\x1b\\[|\\x9b)([0-9;:]{0,64})m',
    '(?:\\x1b\\[|\\x9b)[0-?]*[ -/]*(?:[@-~]|$)',
    '(?:\\x1b[\\]PX^_]|[\\x90\\x98\\x9d-\\x9f])[\\s\\S]*?(?:\\x07|\\x1b\\\\|\\x9c|$)',
    '\\x1b[ -/]*[0-~]?',
    '[\\x00-\\x08\\x0a-\\x1f\\x7f-\\x9f]',
    '[\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u2069\\ufeff]',
  ].join('|'),
  'g',
);

/** Whether a colour sequence also hides text (SGR 8). `38;5;8` is a grey, not a conceal. */
function conceals(params: string): boolean {
  const codes = params.split(/[;:]/);
  for (let i = 0; i < codes.length; i++) {
    if (codes[i] === '38' || codes[i] === '48' || codes[i] === '58') i += codes[i + 1] === '5' ? 2 : codes[i + 1] === '2' ? 4 : 0;
    else if (Number(codes[i]) === 8) return true;
  }
  return false;
}

/** One line with only its colour left, and the same line as plain text. */
export function filterLine(line: string): { styled: string; plain: string } {
  const plain = line.replace(UNSAFE, '');
  const styled = line.replace(UNSAFE, (_match, params?: string) =>
    params === undefined || conceals(params) ? '' : `\x1b[${params}m`,
  );
  return { styled: styled === plain ? plain : `${styled}${RESET}`, plain };
}

const KEY_BEGIN = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY/;
const KEY_END = /-----END (?:[A-Z0-9]+ )*PRIVATE KEY/;

/** Turns one stream's chunks into safe whole lines. */
function createLineFilter(safe: (line: string) => string, emit: (line: string) => void) {
  let pending = '';
  let dropping = false;
  let inKey = false;

  /** A line left out can still open a key whose body follows on the next lines. */
  const skip = (text: string): void => {
    const { plain } = filterLine(text);
    if (KEY_BEGIN.test(plain) && !KEY_END.test(plain)) inKey = true;
  };
  const line = (raw: string): void => {
    if (dropping) {
      dropping = false;
      return skip(raw);
    }
    if (raw.length > MAX_LINE_CHARS) {
      skip(raw);
      return emit('[a very long line is not shown]');
    }
    const { plain } = filterLine(raw);
    if (inKey) {
      if (KEY_END.test(plain)) inKey = false;
      return;
    }
    if (KEY_BEGIN.test(plain)) {
      inKey = !KEY_END.test(plain);
      return emit(redactionLabel('private-key'));
    }
    emit(safe(raw));
  };

  return {
    push(chunk: string): void {
      pending += chunk;
      // A trailing CR may be the first half of a CRLF still on its way.
      const parts = pending.split(/\r\n|\n|\r(?!$)/);
      pending = parts.pop() ?? '';
      for (const part of parts) line(part);
      if (pending.length > MAX_LINE_CHARS) {
        if (!dropping) emit('[a very long line is not shown]');
        dropping = true;
        skip(pending);
        // Keep a CR that might turn out to end the line.
        pending = pending.endsWith('\r') ? '\r' : '';
      }
    },
    flush(): void {
      const rest = pending.replace(/\r$/, '');
      pending = '';
      if (rest.length > 0) line(rest);
    },
  };
}

export function createRunLog(output: RunOutput): RunLog {
  const hidden = new Set<string>();
  let budget = MAX_OUTPUT_CHARS;
  let finished = false;

  const redact = (plain: string): string => {
    let out = plain;
    for (const value of hidden) out = out.split(value).join(redactionLabel('secret'));
    return redactForDisk(out);
  };
  const safe = (raw: string): string => {
    const { styled, plain } = filterLine(raw);
    const redacted = redact(plain);
    return redacted === plain ? styled : redacted;
  };
  /** Best effort, always: a tab that fails must not reach the action. */
  const attempt = (fn: () => void): void => {
    if (finished) return;
    try {
      fn();
    } catch {
      // The action carries on unwatched.
    }
  };
  /** Guardian's own words. They may quote a finding or a tool's error, so they are filtered the same way. */
  const own = (text: string): string[] =>
    // Redacted as a whole, so a private key quoted over several lines is seen as one.
    redact(text.split(/\r\n|\n|\r/).map((l) => filterLine(l).plain).join('\n')).split('\n');
  const say = (mark: string, text: string): void => {
    const [first = '', ...rest] = own(text);
    output.write([`${mark} ${first}\n`, ...rest.map((l) => `  ${l}\n`)].join(''));
  };

  return {
    step: (text) => attempt(() => say(paint('36', '•'), text)),
    hide: (value) => {
      if (value.length > 0) hidden.add(value);
    },
    runner: (run) => async (command, args, options) => {
      attempt(() => output.write(`${paint('1', `$ ${own([command, ...args].map(quotePosixArg).join(' ')).join(' ')}`)}\n`));
      let lines: string[] = [];
      const emit = (line: string): void => {
        if (budget <= 0) return;
        budget -= line.length + 1;
        lines.push(`${GUTTER}${line}\n`);
        if (budget <= 0) lines.push(`${GUTTER}[the rest of the output is not shown]\n`);
      };
      const send = (): void => {
        const text = lines.join('');
        lines = [];
        if (text) output.write(text);
      };
      // One filter per stream: a stderr chunk must never land inside a half-finished stdout line.
      const out = createLineFilter(safe, emit);
      const err = createLineFilter(safe, emit);
      let open = true;
      const feed = (filter: typeof out) => (chunk: string) => {
        // A killed process can still flush; its command is over.
        if (open) attempt(() => (filter.push(chunk), send()));
      };
      const result = await run(command, args, { ...options, onStdout: feed(out), onStderr: feed(err) });
      open = false;
      attempt(() => {
        out.flush();
        err.flush();
        send();
        if (!result.ok) say(paint('33', '!'), result.hint);
        else if (result.exitCode !== 0) output.write(`${paint('2', `  exit ${result.exitCode ?? 'unknown'}`)}\n`);
      });
      return result;
    },
    finish: (ok, text) => {
      attempt(() => {
        output.write('\n');
        say(ok ? paint('1;32', '✔ Done.') : paint('1;31', '✖ Failed.'), text);
      });
      attempt(() => output.end(ok));
      finished = true;
    },
  };
}

/** Text safe to use as a tab's title: one short plain line. */
export function runTitle(text: string): string {
  const plain = redactForDisk(filterLine(text.replace(/\s+/g, ' ')).plain).trim();
  return plain.length > 80 ? `${plain.slice(0, 79)}…` : plain;
}
