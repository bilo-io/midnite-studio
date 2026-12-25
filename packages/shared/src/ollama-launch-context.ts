import {
  AGENT_MIN_CONTEXT_LENGTH,
  deriveNumCtx,
  isOllamaCloudModelName,
  type OllamaAppState,
  type OllamaModelDetail,
  type OllamaRunningModel,
} from './ollama';

/** Why a coding CLI would get too little context, and how much it would get. */
export type ShortLaunchContext = {
  tokens: number;
  /** Which of these to change: the model itself, its `num_ctx`, the app's setting, or the app's Auto choice. */
  cause: 'model-limit' | 'model-setting' | 'app-setting' | 'app-auto';
};

/** Whether `host` is the server the Ollama app on this Mac runs, the only one its settings describe. */
function isAppServer(host: string | null): boolean {
  const value = host?.trim();
  return !value || /^(?:http:\/\/)?(?:127\.0\.0\.1|localhost)(?::11434)?\/*$/i.test(value);
}

/**
 * Whether opening a coding CLI on `model` is known to leave it short of
 * {@link AGENT_MIN_CONTEXT_LENGTH}. `null` when it is enough or can't be told
 * (another host, a server started without the app), so a warning is never a guess.
 *
 * Same precedence as Ollama: the model's own `num_ctx` wins over the app's
 * setting, and neither exceeds what the model supports.
 */
export function shortLaunchContext({
  model,
  detail,
  app,
  host,
}: {
  model: string | null;
  detail: Pick<OllamaModelDetail, 'parameters' | 'contextLength'> | null;
  app: OllamaAppState | null;
  host: string | null;
}): ShortLaunchContext | null {
  // Cloud models always run at their full context.
  if (model && isOllamaCloudModelName(model)) return null;
  const short = (tokens: number | null | undefined, cause: ShortLaunchContext['cause']) =>
    tokens && tokens < AGENT_MIN_CONTEXT_LENGTH ? { tokens, cause } : null;

  const limit = short(detail?.contextLength, 'model-limit');
  if (limit) return limit;
  const numCtx = deriveNumCtx(detail?.parameters);
  if (numCtx) return short(numCtx, 'model-setting');
  if (!isAppServer(host) || !app?.config) return null;
  if (app.config.contextLength) return short(app.config.contextLength, 'app-setting');
  return short(app.autoContextCeiling, 'app-auto');
}

const sameModel = (a: string, b: string): boolean => {
  const tagged = (name: string) => (name.includes(':') ? name : `${name}:latest`);
  return tagged(a) === tagged(b);
};

/**
 * The context `model` really runs with, in tokens; `null` when it can't be told. A loaded model answers for
 * itself; otherwise the same precedence as {@link shortLaunchContext}.
 */
export function launchContextTokens({
  model,
  detail,
  app,
  host,
  running,
}: {
  model: string;
  detail: Pick<OllamaModelDetail, 'parameters' | 'contextLength'> | null;
  app: OllamaAppState | null;
  host: string | null;
  running: readonly Pick<OllamaRunningModel, 'name' | 'contextLength'>[];
}): number | null {
  const limit = detail?.contextLength ?? null;
  if (isOllamaCloudModelName(model)) return limit;
  const loaded = running.find((entry) => sameModel(entry.name, model))?.contextLength;
  if (loaded) return loaded;
  const configured =
    deriveNumCtx(detail?.parameters) ??
    (isAppServer(host) && app?.config ? (app.config.contextLength ?? app.autoContextCeiling) : undefined);
  if (!configured) return null;
  return limit ? Math.min(configured, limit) : configured;
}
