import { useOutputSessions } from '@midnite/studio-feature-terminal/renderer';

import { revealSession } from './reveal-session';
import { useTerminalStore } from './terminal-store';

/** The main window: a Guardian run's tab opens the terminal panel on itself. Mounted once, from `App`. */
export function useStudioOutputSessions(): void {
  useOutputSessions(revealSession);
}

/** A popped-out terminal is already the panel: only the active tab moves. */
export function DetachedOutputTabs() {
  useOutputSessions((sessionId) => useTerminalStore.getState().setActive(sessionId));
  return null;
}
