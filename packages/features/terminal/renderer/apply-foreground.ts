import type { PtyForeground, TerminalSession } from '@midnite/studio-shared';

import { useTerminalStore } from './terminal-store';

/**
 * Records main's answer about a session's foreground, from a change event or a snapshot reply, and says
 * whether its xterm should turn reporting modes off. `undefined` is unknown: it drops any remembered
 * "at the prompt", which may be from before this pane stopped listening, and never asks for a reset.
 */
export function applyForeground(
  session: Pick<TerminalSession, 'id' | 'kind'>,
  foreground: PtyForeground | undefined,
): boolean {
  const store = useTerminalStore.getState();
  if (!foreground) {
    store.clearAtPrompt(session.id);
    return false;
  }
  const { command, atPrompt = false } = foreground;
  store.setForegroundCommand(session.id, command, atPrompt);
  // A non-null command also names a shell; an agent's name comes from its own OSC title.
  if (command && session.kind === 'shell') store.setAutoName(session.id, command);
  return atPrompt;
}
