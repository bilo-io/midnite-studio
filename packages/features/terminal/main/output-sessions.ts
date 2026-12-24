import { randomUUID } from 'node:crypto';

import { defineFeatureMain } from '@midnite/studio-runtime';
import {
  CHANNELS,
  EVENT_CHANNELS,
  schemas,
  type SuiteAppId,
  type TerminalOutputDataEvent,
  type TerminalOutputEntry,
  type TerminalSession,
} from '@midnite/studio-shared';

/**
 * Read-only output tabs: text main streams into a terminal the user watches (a Guardian action's live run).
 *
 * Nothing here is a pty. There is no process, no broker session and no file, so a tab leaves nothing behind when
 * the app quits, and there is no write path back: a renderer can list, read and close a tab, and that is all.
 * Closing one drops its buffer; whatever was writing to it carries on and its later writes go nowhere.
 *
 * The caller owns what is written: it must already be safe to show (escape sequences filtered, secrets redacted).
 */

/** Kept per tab. A longer run loses its oldest lines, never its result. */
export const OUTPUT_BUFFER_CHARS = 512 * 1024;
/** Open tabs at once. Past it `open` answers null rather than closing one the user may still be reading. */
export const MAX_OUTPUT_TABS = 24;

export interface OutputTab {
  write(text: string): void;
  end(ok: boolean): void;
}

export interface OutputSessionsDeps {
  /** Push to every window that may show the tab; false when there is no window to show it in. */
  emit(channel: string, payload: unknown): boolean;
  appId?: SuiteAppId;
  now?: () => number;
}

export interface OutputSessions {
  /** Opens a tab and brings it into view, or null when it cannot be shown. Never throws. */
  open(input: { title: string; group: string; cwd: string; repoId: string }): OutputTab | null;
  list(): TerminalOutputEntry[];
  snapshot(sessionId: string): { text: string; end: number };
  close(sessionId: string): void;
}

interface Entry {
  session: TerminalSession;
  text: string;
  /** Offset just past `text`, counted from the run's first character. */
  end: number;
  ended: { ok: boolean } | null;
}

export function createOutputSessions(deps: OutputSessionsDeps): OutputSessions {
  const entries = new Map<string, Entry>();
  const emit = (channel: string, payload: unknown): boolean => {
    try {
      return deps.emit(channel, payload);
    } catch {
      // Watching is best effort: a window that went away mid-send must not reach the run.
      return false;
    }
  };

  return {
    open({ title, group, cwd, repoId }) {
      if (entries.size >= MAX_OUTPUT_TABS) return null;
      const id = `output-${randomUUID()}`;
      const session: TerminalSession = {
        id,
        kind: 'shell',
        title: group,
        name: title,
        cwd,
        repoId,
        createdAt: (deps.now ?? Date.now)(),
        surface: 'output',
        ...(deps.appId ? { appId: deps.appId } : {}),
      };
      const entry: Entry = { session, text: '', end: 0, ended: null };
      entries.set(id, entry);
      if (!emit(EVENT_CHANNELS.terminalOutputOpened, { session })) {
        entries.delete(id);
        return null;
      }
      return {
        write(text) {
          if (text.length === 0 || entry.ended || entries.get(id) !== entry) return;
          const event: TerminalOutputDataEvent = { sessionId: id, offset: entry.end, text };
          entry.end += text.length;
          entry.text += text;
          if (entry.text.length > OUTPUT_BUFFER_CHARS) {
            // Cut after a newline, so what is left never starts inside a colour sequence or a character.
            const from = entry.text.length - OUTPUT_BUFFER_CHARS;
            const newline = entry.text.indexOf('\n', from);
            entry.text = entry.text.slice(newline === -1 ? from : newline + 1);
          }
          emit(EVENT_CHANNELS.terminalOutputData, event);
        },
        end(ok) {
          if (entry.ended) return;
          entry.ended = { ok };
          if (entries.get(id) === entry) emit(EVENT_CHANNELS.terminalOutputEnded, { sessionId: id, ok });
        },
      };
    },
    list: () => [...entries.values()].map(({ session, ended }) => ({ session, ended })),
    snapshot(sessionId) {
      const entry = entries.get(sessionId);
      return entry ? { text: entry.text, end: entry.end } : { text: '', end: 0 };
    },
    close(sessionId) {
      entries.delete(sessionId);
    },
  };
}

export type OutputSessionsServices = { outputs: OutputSessions; warn?: (issue: string) => void };

/** The tabs' channels, apart from `terminalMain` so an app with no terminal of its own can still mount them. */
export const outputSessionsMain = defineFeatureMain<OutputSessionsServices>({
  feature: 'terminal',
  channels: [CHANNELS.terminalOutputList, CHANNELS.terminalOutputSnapshot, CHANNELS.terminalOutputClose],
  register({ ipc }, { outputs, warn = () => undefined }) {
    ipc.handleBare(CHANNELS.terminalOutputList, () => ({ outputs: outputs.list() }));
    ipc.handle(
      CHANNELS.terminalOutputSnapshot,
      schemas.TerminalOutputRequest,
      ({ sessionId }) => outputs.snapshot(sessionId),
      (issue) => {
        warn(issue);
        return { text: '', end: 0 };
      },
    );
    ipc.send(CHANNELS.terminalOutputClose, schemas.TerminalOutputRequest, ({ sessionId }) => outputs.close(sessionId), warn);
  },
});
