import type { AgentDefinition } from '@midnite/studio-shared';

import type { LocalLaunchGuard, LocalLaunchTarget } from './host';
import { useTerminalStore } from './terminal-store';

/** The id every row of the picker's "Local" section carries; it is not a roster agent. */
export const LOCAL_AGENT_ID = 'ollama';

/** A "Local" row's agent, with what its command opens. */
export type LocalAgentDefinition = AgentDefinition & { local: LocalLaunchTarget };

export function isLocalAgent(agent: AgentDefinition | undefined): agent is LocalAgentDefinition {
  return agent?.id === LOCAL_AGENT_ID && 'local' in agent;
}

const openUnchecked: LocalLaunchGuard = (_target, open) => open();
/** Stands in for a host without `useLocalLaunchGuard`. */
export const useOpenUnchecked = () => openUnchecked;

/**
 * Open a "Local" row: a shell with the row's own command typed and run.
 *
 * Not an agent session, because the panel looks an agent session's command up
 * in the roster by id, finds no `ollama` there, and types nothing. The live
 * process probe still names whichever CLI Ollama starts in it.
 */
export function openLocalModelSession(
  agent: LocalAgentDefinition,
  target: { cwd: string; repoId: string },
  guard: LocalLaunchGuard,
): void {
  guard(agent.local, () => {
    const store = useTerminalStore.getState();
    const session = store.openSession({ kind: 'shell', title: agent.label, ...target });
    store.queueInput(session.id, `${[agent.command, ...(agent.args ?? [])].join(' ')}\r`);
  });
}
