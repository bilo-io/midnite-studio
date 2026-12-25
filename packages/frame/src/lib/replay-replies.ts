/**
 * Keeps replayed output from typing into the pty.
 *
 * Old output still holds the queries a TUI sent (device attributes, cursor
 * position, mode and colour queries). xterm answers them again while parsing,
 * through the same `onData` stream as the keyboard, and a shell prompt echoes
 * the answers. While a replay write is being parsed, {@link ReplayReplyGuard.blocks}
 * drops anything shaped like one of those answers; typing and pastes pass, and
 * queries in output written after the replay are answered as usual.
 */

/* eslint-disable no-control-regex */
/** The replies xterm 6 generates on its own. No keyboard sends these, bar CPR, which F3 with a modifier shares. */
const AUTO_REPLIES: readonly RegExp[] = [
  /^\x1b\[[IO]$/, // focus reports
  /^\x1b\[\??\d+;\d+R$/, // cursor position (CPR / DECXCPR)
  /^\x1b\[0n$/, // device status
  /^\x1b\[[?>][\d;]*c$/, // device attributes (DA1 / DA2)
  /^\x1b\[\??\d+;\d+\$y$/, // mode reports (DECRPM)
  /^\x1b\[[468];\d+;\d+t$/, // window reports
  /^\x1b\](?:4;\d+|1[012]);rgb:[\da-f/]+(?:\x07|\x1b\\)$/i, // colour reports (OSC 4 / 10-12)
  /^\x1bP[\s\S]*\x1b\\$/, // DCS replies (DECRQSS)
];
/* eslint-enable no-control-regex */

export function isXtermAutoReply(data: string): boolean {
  return AUTO_REPLIES.some((shape) => shape.test(data));
}

export type ReplayReplyGuard = {
  /**
   * Write replayed bytes; the window lasts exactly until xterm has parsed them. Pass `focus` when a
   * live program is behind the replay, so it can still be told the pane has focus.
   */
  write: (term: ReplayTarget, bytes: Uint8Array, focus?: FocusRestore) => void;
  /** True when this `onData` chunk is a reply to replayed output and must not be forwarded. */
  blocks: (data: string) => boolean;
};

export type FocusRestore = {
  send: (report: string) => void;
  /** The caller's veto, asked as the window closes: e.g. the pane is known to be at a shell prompt. */
  allowed?: () => boolean;
};

type ReplayTarget = {
  write: (data: Uint8Array, callback?: () => void) => void;
  readonly modes?: { readonly sendFocusMode: boolean };
  readonly textarea?: HTMLTextAreaElement | undefined;
};

/**
 * A replayed `?1004h` makes xterm report focus at once, and on a reattach that is the only time the
 * program would hear it: the pane was focused before the mode was back on. So if one was dropped, say
 * it again, once, provided the mode outlived the replay and the pane really has focus.
 */
function restoreFocus(term: ReplayTarget, focus: FocusRestore): void {
  if (!term.modes?.sendFocusMode) return;
  if (!term.textarea || term.textarea !== document.activeElement) return;
  if (focus.allowed && !focus.allowed()) return;
  focus.send('\x1b[I');
}

/** One per xterm instance. */
export function createReplayReplyGuard(): ReplayReplyGuard {
  let parsing = 0;
  let droppedFocus = false;
  return {
    write(term, bytes, focus) {
      parsing += 1;
      try {
        term.write(bytes, () => {
          parsing -= 1;
          if (parsing > 0) return;
          const dropped = droppedFocus;
          droppedFocus = false;
          if (dropped && focus) restoreFocus(term, focus);
        });
      } catch (error) {
        parsing -= 1;
        throw error;
      }
    },
    blocks(data) {
      if (parsing === 0 || !isXtermAutoReply(data)) return false;
      // The last report wins: xterm's own `O` means a window blur the textarea cannot show.
      if (data === '\x1b[I' || data === '\x1b[O') droppedFocus = data === '\x1b[I';
      return true;
    },
  };
}
