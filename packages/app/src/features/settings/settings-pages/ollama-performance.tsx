import { formatBytes } from '@midnite/studio-frame';
import {
  isOllamaCloudModelName,
  ollamaModelFit,
  suggestOllamaModel,
  type OllamaModel,
  type OllamaModelFit,
  type OllamaSpeedTest,
} from '@midnite/studio-shared';
import {
  useOllamaMachine,
  useOllamaModelDetails,
  useOllamaModels,
  useOllamaSettings,
  useOllamaSpeedTest,
  useOllamaStatus,
  useSetOllamaSettings,
} from '@midnite/studio-feature-models/renderer';
import { LuGauge } from 'react-icons/lu';

const BUTTON =
  'inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border bg-accent/40 px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50';

const FIT: Readonly<Record<OllamaModelFit, { label: string; title: string; className: string }>> = {
  fits: {
    label: 'Fits',
    title: 'Runs on the GPU with room for long prompts.',
    className: 'text-green-600 dark:text-green-400',
  },
  tight: {
    label: 'Tight',
    title: 'Loads, but long conversations may run out of memory.',
    className: 'text-amber-600 dark:text-amber-400',
  },
  'too-big': {
    label: 'Too big',
    title: 'Needs more memory than this Mac’s GPU can use.',
    className: 'text-destructive',
  },
};

/** The kept result, unless the model was updated or the server changed since. */
function currentSpeed(
  model: OllamaModel,
  tests: Readonly<Record<string, OllamaSpeedTest>> | undefined,
  host: string | undefined,
): OllamaSpeedTest | null {
  const test = tests?.[model.name];
  return test && test.digest === model.digest && test.host === host ? test : null;
}

/**
 * Settings ▸ Ollama ▸ Speed and fit — which installed models this Mac can run,
 * how fast each one is, and which to use as the default on that evidence.
 */
export function OllamaPerformance() {
  const settings = useOllamaSettings().data;
  const setSettings = useSetOllamaSettings();
  const status = useOllamaStatus().data;
  const { data: machine = null, isPending: machinePending } = useOllamaMachine();
  const speedTest = useOllamaSpeedTest();
  const models = (useOllamaModels().data ?? []).filter((m) => !isOllamaCloudModelName(m.name));
  const details = useOllamaModelDetails(models.map((m) => m.name));

  if (!status?.reachable || machinePending || models.length === 0) return null;

  const rows = models.map((model) => ({
    model,
    fit: machine ? ollamaModelFit(model.size, machine.totalMemory) : null,
    speed: currentSpeed(model, settings?.speedTests, status.host),
    detail: details.get(model.name),
  }));
  const suggestion = suggestOllamaModel(
    rows.map(({ model, fit, speed, detail }) => ({
      name: model.name,
      fit,
      speed,
      capabilities: detail?.capabilities ?? [],
      contextLength: detail?.contextLength ?? null,
      parameterSize: detail?.details?.parameterSize ?? model.details?.parameterSize,
    })),
  );
  const testing = speedTest.isPending ? speedTest.variables : null;

  return (
    <div className="space-y-1" data-testid="ollama-performance">
      <p className="text-xs font-medium text-foreground">Speed and fit</p>
      <p className="text-[11px] text-muted-foreground">
        {machine
          ? `${machine.chip} with ${Math.round(machine.totalMemory / 1024 ** 3)} GB of memory. `
          : 'These models run on another machine, so whether they fit is not known. '}
        A test runs one short prompt. It takes a few seconds, or longer if the model has to load, and may unload another
        model.
      </p>
      <ul
        aria-label="Speed and fit"
        className="divide-y divide-border/60 rounded-md border border-border/60 bg-card/40"
      >
        {rows.map(({ model, fit, speed, detail }) => {
          const chats = detail?.capabilities?.includes('completion') ?? true;
          return (
            <li key={model.name} aria-label={model.name} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-xs text-foreground">{model.name}</p>
                <p className="text-[11px] text-muted-foreground">
                  {formatBytes(model.size)}
                  {speed
                    ? ` · reads ${Math.round(speed.readPerSecond).toLocaleString('en-US')} tokens/s · writes ${Math.round(speed.writePerSecond)} tokens/s`
                    : ''}
                </p>
              </div>
              {fit ? (
                <span className={`shrink-0 text-[11px] font-medium ${FIT[fit].className}`} title={FIT[fit].title}>
                  {FIT[fit].label}
                </span>
              ) : null}
              {chats && fit !== 'too-big' ? (
                <button
                  type="button"
                  className={BUTTON}
                  aria-label={`Test the speed of ${model.name}`}
                  disabled={testing !== null}
                  onClick={() => speedTest.mutate(model.name)}
                >
                  <LuGauge aria-hidden className="h-3 w-3" />
                  {testing === model.name ? 'Testing…' : speed ? 'Test again' : 'Test speed'}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {suggestion ? (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <p className="min-w-0 flex-1">
            Suggested default: <span className="font-mono text-foreground">{suggestion.name}</span>. Of the models you
            tested, it has the best balance of size and speed: about {Math.max(1, Math.round(suggestion.turnSeconds))}s
            for a coding CLI’s first answer. This does not judge how good its answers are.
          </p>
          {settings?.defaultModel === suggestion.name ? (
            <span className="shrink-0 font-medium text-foreground">Already your default</span>
          ) : (
            <button
              type="button"
              className={BUTTON}
              disabled={setSettings.isPending}
              onClick={() => setSettings.mutate({ defaultModel: suggestion.name })}
            >
              Use as default
            </button>
          )}
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          Test the models you use to get a suggested default. Only models that support tools are suggested.
        </p>
      )}
    </div>
  );
}
