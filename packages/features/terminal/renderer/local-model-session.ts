import type { AgentDefinition } from '@midnite/studio-shared';

import { useTerminalStore } from './terminal-store';

/** The id every row of the picker's "Local" section carries; it is not a roster agent. */
export const LOCAL_AGENT_ID = 'ollama';

/**
 * Open a "Local" row: a shell with the row's own command typed and run.
 *
 * Not an agent session, because the panel looks an agent session's command up
 * in the roster by id, finds no `ollama` there, and types nothing. The live
 * process probe still names whichever CLI Ollama starts in it.
 */
export function openLocalModelSession(
  agent: AgentDefinition,
  target: { cwd: string; repoId: string },
): void {
  const store = useTerminalStore.getState();
  const session = store.openSession({ kind: 'shell', title: agent.label, ...target });
  store.queueInput(session.id, `${[agent.command, ...(agent.args ?? [])].join(' ')}\r`);
}
