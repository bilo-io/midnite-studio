import { useMemo } from 'react';

import type { AgentDefinition } from '@midnite/studio-shared';
import { useOllamaModels } from '@midnite/studio-feature-models/renderer';
import { LuTerminal } from 'react-icons/lu';

import type { IconComponent } from '../../components/icon-button';
import { resolveAgentIcon, resolveLocalModelIcon } from '../../components/icons';
import { isAgentUnconfigured } from '../agent/agent-install-status';
import { useAgents } from './use-agents';

/** One tile of the Mod+T switcher: the pinned "Terminal" option, an installed agent, or a local Ollama model. */
export type SwitcherOption =
  | { kind: 'terminal'; id: 'terminal'; label: string; icon: IconComponent }
  | { kind: 'agent'; id: string; label: string; icon: IconComponent; agent: AgentDefinition }
  | { kind: 'ollama'; id: string; label: string; icon: IconComponent; accent: string; modelName: string };

/**
 * The Mod+T switcher's tiles, in cycling order: Terminal, installed agents, local models.
 *
 * One hook for both the overlay that draws them and the `terminal.new` command
 * that advances the highlight, so a repeated Mod+T always wraps against
 * exactly the tiles on screen.
 */
export function useTerminalSwitcherOptions(): SwitcherOption[] {
  const { agents, status } = useAgents();
  const { data: ollamaModels } = useOllamaModels();

  return useMemo<SwitcherOption[]>(
    () => [
      { kind: 'terminal', id: 'terminal', label: 'Terminal', icon: LuTerminal },
      ...agents
        .filter((agent) => !isAgentUnconfigured(agent, status))
        .map((agent) => ({
          kind: 'agent' as const,
          id: agent.id,
          label: agent.label,
          icon: resolveAgentIcon(agent),
          agent,
        })),
      ...(ollamaModels ?? []).map((model) => {
        const visual = resolveLocalModelIcon(model.name);
        return {
          kind: 'ollama' as const,
          id: `ollama:${model.name}`,
          label: model.name,
          icon: resolveAgentIcon({ id: 'ollama', icon: visual.icon }),
          accent: visual.accent,
          modelName: model.name,
        };
      }),
    ],
    [agents, status, ollamaModels],
  );
}
