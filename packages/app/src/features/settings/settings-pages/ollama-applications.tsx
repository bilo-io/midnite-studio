import { useEffect, useState } from 'react';
import { LuCheck, LuCopy, LuDownload } from 'react-icons/lu';

import {
  OLLAMA_FEATURED_CLI_IDS,
  OLLAMA_FEATURED_CLI_INSTALL,
  OLLAMA_LAUNCH_CLI_LABELS,
  ollamaCommand,
  ollamaOpenArgs,
  type OllamaFeaturedCli,
} from '@midnite/studio-shared';
import {
  useOllamaLaunchClis,
  useOllamaModels,
  useOllamaSettings,
  useSetOllamaSettings,
} from '@midnite/studio-feature-models/renderer';

import { recheckAgents } from '../../agent/agent-probe-store';
import { resolveAgentIcon } from '../../../components/icons';
import { copyText } from '../../../services/queries';
import { submitCommand } from '../../terminal/submit-command';

const BUTTON =
  'inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border bg-accent/40 px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50';

const ACCENT: Readonly<Record<OllamaFeaturedCli, string | undefined>> = {
  claude: '#D97757',
  opencode: undefined,
  hermes: undefined,
  openclaw: '#EF4444',
};

/**
 * Settings ▸ Ollama ▸ Applications — the CLIs a local model can open in, each
 * with the exact command, whether it is installed, and a way to install it.
 */
export function OllamaApplications() {
  const settings = useOllamaSettings();
  const setSettings = useSetOllamaSettings();
  const { data: models } = useOllamaModels();
  const [installing, setInstalling] = useState<ReadonlySet<OllamaFeaturedCli>>(new Set());
  const [copied, setCopied] = useState<string | null>(null);
  const clis = useOllamaLaunchClis(installing.size > 0).data;

  // An install that landed ends its polling, and tells the agent menus too.
  useEffect(() => {
    const landed = [...installing].filter((id) => clis?.find((c) => c.id === id)?.installed);
    if (landed.length === 0) return;
    setInstalling((current) => new Set([...current].filter((id) => !landed.includes(id))));
    void recheckAgents();
  }, [clis, installing]);

  const model = settings.data?.defaultModel ?? models?.[0]?.name ?? null;
  const preferred = settings.data?.launchCli ?? null;

  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-foreground">Applications</p>
      <p className="text-[11px] text-muted-foreground">
        {model
          ? 'Commands use your default model. Picking another local model from the terminal opens that one instead.'
          : 'Install a model to use these with it.'}
      </p>
      <ul aria-label="Applications" className="divide-y divide-border/60 rounded-md border border-border/60 bg-card/40">
        {OLLAMA_FEATURED_CLI_IDS.map((id) => {
          const label = OLLAMA_LAUNCH_CLI_LABELS[id];
          const Icon = resolveAgentIcon({ id });
          const installed = clis?.find((c) => c.id === id)?.installed;
          const command = [ollamaCommand(settings.data?.host ?? null), ...ollamaOpenArgs(model, id)].join(' ');
          return (
            <li key={id} aria-label={label} className="flex items-center gap-3 px-3 py-2">
              <Icon aria-hidden className="h-6 w-6 shrink-0" style={ACCENT[id] ? { color: ACCENT[id] } : undefined} />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-foreground">{label}</p>
                <code className="block truncate font-mono text-[11px] text-muted-foreground" title={command}>
                  {command}
                </code>
              </div>
              {preferred === id ? (
                <span className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-foreground">
                  <LuCheck aria-hidden className="h-3.5 w-3.5 text-green-600 dark:text-green-400" />
                  Preferred
                </span>
              ) : null}
              {installed === false ? (
                <button
                  type="button"
                  className={BUTTON}
                  aria-label={`Install ${label}`}
                  title={OLLAMA_FEATURED_CLI_INSTALL[id]}
                  onClick={() => {
                    submitCommand(OLLAMA_FEATURED_CLI_INSTALL[id], `Install ${label}`);
                    setInstalling((current) => new Set(current).add(id));
                  }}
                >
                  <LuDownload aria-hidden className="h-3 w-3" />
                  Install
                </button>
              ) : preferred === id ? null : (
                <button
                  type="button"
                  className={BUTTON}
                  aria-label={`Make ${label} the preferred coding CLI`}
                  disabled={settings.isLoading || setSettings.isPending}
                  onClick={() => setSettings.mutate({ launchCli: id })}
                >
                  Make preferred
                </button>
              )}
              <button
                type="button"
                className="shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                aria-label={copied === command ? `Copied the ${label} command` : `Copy the ${label} command`}
                onClick={() => void copyText(command).then((ok) => ok && setCopied(command))}
              >
                {copied === command ? <LuCheck aria-hidden className="h-4 w-4" /> : <LuCopy aria-hidden className="h-4 w-4" />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
