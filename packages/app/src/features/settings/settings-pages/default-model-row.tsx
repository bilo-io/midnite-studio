import { formatBytes } from '@midnite/studio-frame';
import { ollamaModelFit, type OllamaModel } from '@midnite/studio-shared';
import { useMemo, useState } from 'react';
import { LuArrowRight, LuDownload, LuTriangleAlert } from 'react-icons/lu';

import { IconSelect, type IconSelectOption } from '../../../components/select/icon-select';
import { useUiStore } from '../../../store/ui-store';
import {
  useOllamaMachine,
  useOllamaModels,
  useOllamaSettings,
  useOllamaStatus,
  useSetOllamaSettings,
} from '@midnite/studio-feature-models/renderer';

const BUTTON =
  'inline-flex h-7 shrink-0 items-center rounded-md border border-border bg-accent/40 px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-accent';

/** Installed-model options for the default-model picker, plus a stale saved name when needed. */
export function buildDefaultModelOptions(
  models: OllamaModel[],
  saved: string | null,
): IconSelectOption[] {
  const options: IconSelectOption[] = models.map((m) => ({ id: m.name, label: m.name }));
  if (saved && !models.some((m) => m.name === saved)) {
    options.unshift({
      id: saved,
      label: `${saved} (not installed)`,
      isDisabled: true,
      disabledReason: 'Pull this model from the Models view',
    });
  }
  return options;
}

/**
 * Settings ▸ Ollama — default model for new agent bindings (Phase 96 Theme C),
 * limited to models already on disk via `ollama list`.
 */
export function DefaultModelRow() {
  const settings = useOllamaSettings();
  const setSettings = useSetOllamaSettings();
  const status = useOllamaStatus();
  const { data: models, isLoading } = useOllamaModels();
  const machine = useOllamaMachine().data;
  const [asking, setAsking] = useState<string | null>(null);

  const saved = settings.data?.defaultModel ?? null;
  const options = useMemo(
    () => buildDefaultModelOptions(models ?? [], saved),
    [models, saved],
  );
  const unreachable = status.data !== undefined && !status.data.reachable;
  const value = saved ?? '';

  const tooBig = (name: string): OllamaModel | undefined =>
    machine
      ? models?.find((m) => m.name === name && ollamaModelFit(m.size, machine.totalMemory) === 'too-big')
      : undefined;
  const setDefault = (name: string | null) => {
    setAsking(null);
    setSettings.mutate({ defaultModel: name });
  };
  const choose = (name: string) => {
    if (name !== saved && tooBig(name)) setAsking(name);
    else setDefault(name.length > 0 ? name : null);
  };
  const warned = tooBig(asking ?? value);

  const goToModels = () => useUiStore.getState().setActiveView('models');

  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-foreground">Default model</p>
      <p className="text-[11px] text-muted-foreground">
        Pre-fills the model picker for a new agent, and is what the + menu’s Ollama row opens in your coding CLI.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[220px] flex-1">
          <IconSelect
            ariaLabel="Default Ollama model"
            options={options}
            value={value}
            isClearable
            isDisabled={unreachable || isLoading}
            placeholder={
              unreachable
                ? 'Ollama isn’t reachable'
                : options.length === 0
                  ? 'No models installed'
                  : 'Select a model…'
            }
            onChange={choose}
          />
        </div>
        <button
          type="button"
          onClick={goToModels}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border bg-accent/40 px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
        >
          <LuDownload aria-hidden className="h-3 w-3" />
          Download local models
          <LuArrowRight aria-hidden className="h-2.5 w-2.5" />
        </button>
      </div>
      {warned && machine ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 bg-card/40 px-2 py-1.5 text-[11px] text-muted-foreground"
        >
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <LuTriangleAlert aria-hidden className="h-3 w-3 shrink-0" />
            {warned.name} is {formatBytes(warned.size)}, too big for this Mac’s {Math.round(machine.totalMemory / 1024 ** 3)} GB of
            memory. It will be very slow or fail to load.
          </span>
          {asking ? (
            <>
              <button type="button" className={BUTTON} onClick={() => setAsking(null)}>
                Cancel
              </button>
              <button type="button" className={BUTTON} onClick={() => setDefault(asking)}>
                Use it anyway
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      {unreachable ? (
        <p className="text-[11px] text-muted-foreground">
          Start Ollama (Settings ▸ Health or the Models view) to list installed models.
        </p>
      ) : null}
      {!unreachable && !isLoading && (models ?? []).length === 0 ? (
        <p className="text-[11px] text-muted-foreground">
          No models on this machine yet — use Download local models to open the Models view.
        </p>
      ) : null}
    </div>
  );
}
