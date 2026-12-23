import { OLLAMA_LAUNCH_CLI_IDS, OLLAMA_LAUNCH_CLI_LABELS, ollamaCommand, ollamaOpenArgs } from '@midnite/studio-shared';
import { useOllamaSettings, useSetOllamaSettings } from '@midnite/studio-feature-models/renderer';

import { resolveAgentIcon } from '../../../components/icons';
import { IconSelect, type IconSelectOption } from '../../../components/select/icon-select';

const CHAT = 'chat';

const OPTIONS: IconSelectOption[] = [
  { id: CHAT, label: 'Ollama chat (no coding CLI)', icon: resolveAgentIcon({ id: 'ollama', icon: 'SiOllama' }) },
  ...OLLAMA_LAUNCH_CLI_IDS.map((id) => ({
    id,
    label: OLLAMA_LAUNCH_CLI_LABELS[id],
    icon: resolveAgentIcon({ id, ...(id === 'qwen' ? { icon: 'SiQwen' } : {}) }),
  })),
];

/** Settings ▸ Ollama — which coding CLI a local model opens in from the `+` menu and the ⌘T switcher. */
export function OllamaLaunchCliRow() {
  const settings = useOllamaSettings();
  const setSettings = useSetOllamaSettings();
  const cli = settings.data?.launchCli ?? null;
  const example = [
    ollamaCommand(settings.data?.host ?? null),
    ...ollamaOpenArgs(settings.data?.defaultModel ?? 'qwen3:14b', cli),
  ].join(' ');

  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-foreground">Preferred coding CLI</p>
      <p className="text-[11px] text-muted-foreground">
        What opens when you pick a local model from the terminal’s + menu or switcher. Ollama connects the CLI to that
        model.
      </p>
      <IconSelect
        ariaLabel="Preferred coding CLI for local models"
        options={OPTIONS}
        value={cli ?? CHAT}
        isDisabled={settings.isLoading}
        onChange={(id) => setSettings.mutate({ launchCli: OLLAMA_LAUNCH_CLI_IDS.find((known) => known === id) ?? null })}
      />
      <p className="text-[11px] text-muted-foreground">
        Runs <code className="font-mono">{example}</code>
      </p>
    </div>
  );
}
