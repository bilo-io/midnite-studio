import { useState } from 'react';
import { LuDownload, LuFolderOpen, LuPlay, LuRotateCcw, LuTerminal, LuTriangleAlert } from 'react-icons/lu';

import {
  OLLAMA_CONTEXT_LENGTHS,
  OLLAMA_DOWNLOAD_URL,
  OLLAMA_INSTALL_BREW_COMMAND,
  OLLAMA_INSTALL_SCRIPT_COMMAND,
  type OllamaAppConfig,
} from '@midnite/studio-shared';
import { useOllamaApp, useOllamaStatus, useSetOllamaApp } from '@midnite/studio-feature-models/renderer';

import { SettingsSwitchRow } from '../../../components/form/settings-switch-row';
import { IconSelect } from '../../../components/select/icon-select';
import { bridge } from '../../../services/bridge';
import { openExternal } from '../../../services/queries';
import { submitCommand } from '../../terminal/submit-command';

const BUTTON =
  'inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border bg-accent/40 px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50';

/** react-select treats an empty id as "nothing chosen", so "automatic" needs one of its own. */
const AUTO = 'auto';

const CONTEXT_OPTIONS = [
  { id: AUTO, label: "Automatic (from this Mac's memory)" },
  ...OLLAMA_CONTEXT_LENGTHS.map((tokens) => ({ id: String(tokens), label: `${tokens / 1024}k tokens` })),
];

/**
 * Settings ▸ Ollama ▸ the Ollama app: installing it, and the settings its own
 * Settings screen offers. The values are the app's (main reads them from its
 * files), so a change made there shows up here and the other way round.
 *
 * Edits collect in a draft because Ollama only reads them at start: one Apply
 * is one restart, however many settings changed.
 */
export function OllamaAppSection() {
  const app = useOllamaApp();
  const status = useOllamaStatus();
  const state = app.data;

  return (
    <div className="space-y-2" data-testid="ollama-app-section">
      <p className="text-xs font-medium text-foreground">Ollama app</p>
      {app.isLoading ? <p className="text-[11px] text-muted-foreground">Checking…</p> : null}
      {state?.reason === 'not-installed' ? (
        <InstallOptions serverRunning={status.data?.reachable ?? false} />
      ) : null}
      {state?.reason === 'not-started' ? (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <span className="flex-1">Installed. Open it once to create its settings, then change them here.</span>
          <button type="button" className={BUTTON} onClick={() => submitCommand('open -a Ollama', 'Start Ollama')}>
            <LuPlay aria-hidden className="h-3 w-3" />
            Open Ollama
          </button>
        </div>
      ) : null}
      {state?.reason === 'unsupported' ? (
        <p role="alert" className="text-[11px] text-muted-foreground">
          This version of Ollama stores its settings in a way Studio can’t read. Change them in Ollama’s own Settings.
        </p>
      ) : null}
      {state?.config ? <AppConfigForm config={state.config} running={state.running} /> : null}
    </div>
  );
}

function InstallOptions({ serverRunning }: { serverRunning: boolean }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] text-muted-foreground">
        {serverRunning
          ? 'An Ollama server is running, but the Ollama app is not installed. Install it to change its settings here. '
          : 'Not installed. '}
        Needs macOS 14 or newer. Homebrew and the install script run in a terminal, where they may ask for your
        password.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BUTTON}
          title={OLLAMA_INSTALL_BREW_COMMAND}
          onClick={() => submitCommand(OLLAMA_INSTALL_BREW_COMMAND, 'Install Ollama')}
        >
          <LuTerminal aria-hidden className="h-3 w-3" />
          Install with Homebrew
        </button>
        <button
          type="button"
          className={BUTTON}
          title={OLLAMA_INSTALL_SCRIPT_COMMAND}
          onClick={() => submitCommand(OLLAMA_INSTALL_SCRIPT_COMMAND, 'Install Ollama')}
        >
          <LuTerminal aria-hidden className="h-3 w-3" />
          Install with Ollama’s script
        </button>
        <button type="button" className={BUTTON} onClick={() => openExternal(OLLAMA_DOWNLOAD_URL)}>
          <LuDownload aria-hidden className="h-3 w-3" />
          Download the disk image
        </button>
      </div>
    </div>
  );
}

function AppConfigForm({ config, running }: { config: OllamaAppConfig; running: boolean }) {
  const apply = useSetOllamaApp();
  const [edits, setEdits] = useState<Partial<OllamaAppConfig>>({});
  const draft: OllamaAppConfig = { ...config, ...edits };

  // Only what differs from the app's current value is sent, so toggling back is not a change.
  const patch = Object.fromEntries(
    Object.entries(edits).filter(([key, value]) => config[key as keyof OllamaAppConfig] !== value),
  ) as Partial<OllamaAppConfig>;
  const dirty = Object.keys(patch).length > 0;
  const edit = (next: Partial<OllamaAppConfig>) => setEdits((previous) => ({ ...previous, ...next }));

  const chooseModelsDir = async () => {
    const path = await bridge()?.repos.pickDirectory();
    if (path) edit({ modelsDir: path });
  };

  const save = () =>
    apply.mutate(patch, {
      onSuccess: (result) => {
        if (result.ok) setEdits({});
      },
    });

  const contextOptions =
    draft.contextLength !== null && !CONTEXT_OPTIONS.some((option) => option.id === String(draft.contextLength))
      ? [...CONTEXT_OPTIONS, { id: String(draft.contextLength), label: `${draft.contextLength} tokens` }]
      : CONTEXT_OPTIONS;

  return (
    <div className="space-y-2">
      <p className="text-[11px] text-muted-foreground">
        The same settings as in the Ollama app. They apply when Ollama restarts.
      </p>

      <div className="space-y-1">
        <p className="text-[11px] font-medium text-foreground">Context length</p>
        <IconSelect
          ariaLabel="Ollama context length"
          options={contextOptions}
          value={draft.contextLength === null ? AUTO : String(draft.contextLength)}
          onChange={(id) => edit({ contextLength: id === AUTO || id === '' ? null : Number(id) })}
        />
        <p className="text-[11px] text-muted-foreground">
          How much a local model can keep in view. Coding CLIs need 64k or more; longer contexts use more memory.
        </p>
      </div>

      <div className="space-y-1">
        <p className="text-[11px] font-medium text-foreground">Model folder</p>
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="ollama-models-dir"
            className="min-w-0 flex-1 truncate rounded-md border border-border bg-card px-2 py-1 font-mono text-xs"
          >
            {draft.modelsDir ?? '~/.ollama/models'}
          </span>
          <button type="button" className={BUTTON} onClick={() => void chooseModelsDir()}>
            <LuFolderOpen aria-hidden className="h-3 w-3" />
            Choose…
          </button>
          {draft.modelsDir !== null ? (
            <button type="button" className={BUTTON} onClick={() => edit({ modelsDir: null })}>
              <LuRotateCcw aria-hidden className="h-3 w-3" />
              Use default
            </button>
          ) : null}
        </div>
        {patch.modelsDir !== undefined ? (
          <p className="text-[11px] text-muted-foreground">
            Models already downloaded stay in the old folder and won’t be listed until you move them.
          </p>
        ) : null}
      </div>

      <SettingsSwitchRow
        id="ollama-cloud"
        label="Cloud models and web search"
        description="Off keeps everything on this Mac: cloud models and Ollama's web search stop working."
        on={!draft.cloudDisabled}
        onToggle={(_id, on) => edit({ cloudDisabled: !on })}
      />
      <SettingsSwitchRow
        id="ollama-expose"
        label="Expose Ollama to the network"
        description="Lets other devices on your network use this Ollama. It has no password."
        on={draft.exposeToNetwork}
        onToggle={(_id, on) => edit({ exposeToNetwork: on })}
      />
      <SettingsSwitchRow
        id="ollama-browser-origins"
        label="Allow websites to use Ollama"
        description="Lets any web page open in your browser call this Ollama."
        on={draft.allowBrowserOrigins}
        onToggle={(_id, on) => edit({ allowBrowserOrigins: on })}
      />
      <SettingsSwitchRow
        id="ollama-auto-update"
        label="Download Ollama updates automatically"
        on={draft.autoUpdate}
        onToggle={(_id, on) => edit({ autoUpdate: on })}
      />

      {dirty ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 bg-card/40 px-2 py-1.5">
          <span className="flex flex-1 items-center gap-1.5 text-[11px] text-muted-foreground">
            {running ? (
              <>
                <LuTriangleAlert aria-hidden className="h-3 w-3 shrink-0" />
                Restarting stops any reply or download in progress.
              </>
            ) : (
              'Takes effect the next time Ollama opens.'
            )}
          </span>
          <button type="button" className={BUTTON} disabled={apply.isPending} onClick={() => setEdits({})}>
            Discard
          </button>
          <button
            type="button"
            className="inline-flex h-7 items-center rounded-md border border-primary bg-primary/10 px-2 text-[11px] font-medium text-primary transition-colors hover:bg-primary/20 disabled:opacity-50"
            disabled={apply.isPending}
            onClick={save}
          >
            {apply.isPending ? 'Applying…' : running ? 'Apply and restart Ollama' : 'Apply'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
