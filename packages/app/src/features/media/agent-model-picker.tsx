import { loopModelsFor, type LoopModel } from '@midnite/studio-shared';
import { SiOllama } from 'react-icons/si';

import { useOllamaModels, useOllamaStatus } from '@midnite/studio-feature-models/renderer';

import { ProviderModelPicker, type PickerModel, type PickerProvider } from '../../components/ai-thread';
import { resolveAgentIcon } from '../../components/icons';

/** The slice of an agent roster row the picker needs. */
export type PickerAgent = { id: string; label: string; icon?: string; accent?: string };

/** Picker rows for a roster of agents; the primary agent is the recommended default. */
export function agentPickerProviders(
  agents: readonly PickerAgent[],
  primaryAgentId: string,
  ollama?: { reachable: boolean; modelCount: number },
): PickerProvider[] {
  const rows: PickerProvider[] = agents.map((a) => ({
    id: a.id,
    label: a.label,
    icon: resolveAgentIcon(a),
    ...(a.accent ? { color: a.accent } : {}),
    ...(a.id === primaryAgentId ? { recommended: true } : {}),
  }));
  if (ollama) {
    const usable = ollama.reachable && ollama.modelCount > 0;
    rows.push({
      id: 'ollama',
      label: 'Ollama',
      group: 'Local',
      icon: SiOllama,
      color: '#F5F5F5',
      ...(primaryAgentId === 'ollama' ? { recommended: true } : {}),
      ...(usable
        ? {}
        : {
            disabled: true,
            reason: ollama.reachable
              ? 'No Ollama models are installed — pull one on the Models page'
              : 'Ollama is not running',
          }),
    });
  }
  return rows;
}

/**
 * The provider/model picker for Media's agent-backed composers (Docs ▸ Ask AI,
 * Video ▸ Edit): the provider is the headless agent (plus local Ollama under
 * "Local"), the model is that agent's `LOOP_MODELS` list with "Default" as the
 * recommended pick — or installed Ollama models defaulting to the first one.
 */
export function AgentModelPicker({
  agents,
  primaryAgentId,
  agentId,
  onAgentChange,
  model,
  onModelChange,
  ollamaModel,
  onOllamaModelChange,
  allowLocal = true,
  testId,
}: {
  agents: readonly PickerAgent[];
  primaryAgentId: string;
  agentId: string;
  onAgentChange: (id: string) => void;
  model: LoopModel;
  onModelChange: (model: LoopModel) => void;
  /** Selected Ollama model tag when `agentId === 'ollama'`. */
  ollamaModel?: string | null;
  /** Called when the user picks an Ollama model tag. */
  onOllamaModelChange?: (model: string) => void;
  /** When false, hides the Local/Ollama option (e.g. terminal-only PTY composers). */
  allowLocal?: boolean;
  testId: string;
}) {
  const ollamaModelsQuery = useOllamaModels();
  const ollamaStatusQuery = useOllamaStatus();
  const ollamaNames = (ollamaModelsQuery.data ?? []).map((m) => m.name);
  const ollamaReachable = ollamaStatusQuery.data?.reachable ?? false;

  const isOllama = allowLocal && agentId === 'ollama';
  const models: PickerModel[] = isOllama
    ? ollamaNames.map((name, i) => ({ id: name, label: name, ...(i === 0 ? { recommended: true } : {}) }))
    : loopModelsFor(agentId).map((m) => ({
        id: m.id,
        label: m.label,
        ...(m.id === 'default' ? { recommended: true } : {}),
      }));

  const activeModel = isOllama
    ? ollamaModel && ollamaNames.includes(ollamaModel)
      ? ollamaModel
      : (ollamaNames[0] ?? '')
    : models.some((m) => m.id === model)
      ? model
      : 'default';

  return (
    <ProviderModelPicker
      testId={testId}
      providers={agentPickerProviders(
        agents,
        primaryAgentId,
        allowLocal ? { reachable: ollamaReachable, modelCount: ollamaNames.length } : undefined,
      )}
      provider={agentId}
      onProviderChange={(id) => {
        onAgentChange(id);
        if (id === 'ollama' && ollamaNames.length > 0 && (!ollamaModel || !ollamaNames.includes(ollamaModel))) {
          onOllamaModelChange?.(ollamaNames[0]!);
        }
      }}
      models={isOllama ? models : models.length > 1 ? models : []}
      model={activeModel}
      onModelChange={(id) => {
        if (isOllama) {
          onOllamaModelChange?.(id);
        } else {
          onModelChange(id as LoopModel);
        }
      }}
    />
  );
}
