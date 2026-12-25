import type { PtyForeground, TerminalSession } from '@midnite/studio-shared';

import { useTerminalStore } from './terminal-store';

/**
 * Records main's answer about a session's foreground, from a change event or a snapshot reply, and says
 * whether its xterm should turn reporting modes off. `undefined` is unknown and never asks for that.
 */
export function applyForeground(
  session: Pick<TerminalSession, 'id' | 'kind'>,
  foreground: PtyForeground | undefined,
): boolean {
  if (!foreground) return false;
  const store = useTerminalStore.getState();
  const { command, atPrompt = false } = foreground;
  store.setForegroundCommand(session.id, command);
  // A non-null command also names a shell; an agent's name comes from its own OSC title.
  if (command && session.kind === 'shell') store.setAutoName(session.id, command);
  return atPrompt;
}
