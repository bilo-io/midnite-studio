/**
 * Turns off the modes that make xterm type into the pty by itself: focus reporting (1004) and mouse
 * reporting (9, 1000, 1002, 1003, with encodings 1005, 1006, 1015, 1016). A program that is killed
 * never turns them off, and its shell then receives a report on every focus change, hover and click.
 *
 * Written into an xterm only, never to the pty, and only for a pty known to be at its shell's prompt.
 * Deliberately narrower than a full reset: a live prompt sets bracketed paste (2004) for itself, and
 * may be drawn on the alternate screen.
 */
export const REPORTING_MODES_OFF: Uint8Array = new TextEncoder().encode(
  ['9', '1000', '1002', '1003', '1004', '1005', '1006', '1015', '1016'].map((mode) => `\x1b[?${mode}l`).join(''),
);
