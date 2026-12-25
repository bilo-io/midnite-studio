import { BUILTIN_AGENTS } from './terminal';

/**
 * The coding CLIs `ollama launch <id>` can start on a model, and the command
 * line for it. Unlike `ollama-launch.ts`'s recipes (a roster agent rebound to
 * an Ollama model), here the user picked the model first and Ollama does the
 * wiring for whichever CLI they prefer.
 */

/** Terminal CLIs from `ollama launch --help`; its desktop apps are left out. */
export const OLLAMA_LAUNCH_CLI_IDS = [
  'claude',
  'codex',
  'opencode',
  'hermes',
  'openclaw',
  'copilot',
  'cline',
  'droid',
  'qwen',
  'kimi',
  'pi',
  'omp',
  'muse',
  'pool',
] as const;
export type OllamaLaunchCli = (typeof OLLAMA_LAUNCH_CLI_IDS)[number];

export const OLLAMA_LAUNCH_CLI_LABELS: Readonly<Record<OllamaLaunchCli, string>> = {
  claude: 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode',
  hermes: 'Hermes Agent',
  openclaw: 'OpenClaw',
  copilot: 'Copilot CLI',
  cline: 'Cline',
  droid: 'Droid',
  qwen: 'Qwen Code',
  kimi: 'Kimi Code CLI',
  pi: 'Pi',
  omp: 'OMP',
  muse: 'Muse Code',
  pool: 'Pool',
};

/** The CLIs Settings ▸ Ollama lists with an Install button. Each one's command is its id. */
export const OLLAMA_FEATURED_CLI_IDS = ['claude', 'opencode', 'hermes', 'openclaw'] as const satisfies readonly OllamaLaunchCli[];
export type OllamaFeaturedCli = (typeof OLLAMA_FEATURED_CLI_IDS)[number];

const rosterInstall = (id: OllamaFeaturedCli): string => {
  const command = BUILTIN_AGENTS.find((agent) => agent.id === id)?.install;
  if (!command) throw new Error(`No install command for ${id}`);
  return command;
};

/** Each project's own installer. Hermes and OpenClaw skip their setup wizards, because `ollama launch` configures them. */
export const OLLAMA_FEATURED_CLI_INSTALL: Readonly<Record<OllamaFeaturedCli, string>> = {
  claude: rosterInstall('claude'),
  opencode: rosterInstall('opencode'),
  hermes: 'curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash -s -- --skip-setup',
  openclaw: 'curl -fsSL https://openclaw.ai/install.sh | bash -s -- --no-onboard',
};

/** Bare when every character is inert in a shell, single-quoted otherwise. */
function shellWord(word: string): string {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, String.raw`'\''`)}'`;
}

/**
 * `ollama`, pointed at Studio's configured host when there is one. The CLI reads only
 * `OLLAMA_HOST`, so without this it would look for the model on this Mac instead.
 */
export function ollamaCommand(host: string | null): string {
  const value = host?.trim();
  return value ? `OLLAMA_HOST=${shellWord(value)} ollama` : 'ollama';
}

/**
 * The words after `ollama` for opening `model` (or no particular model).
 *
 * With a preferred CLI: `launch claude --model qwen3:14b`; with no model
 * either, `ollama launch claude` asks for one itself. Without a CLI: `run
 * qwen3:14b`, or nothing at all, which is Ollama's own menu.
 */
export function ollamaOpenArgs(model: string | null, cli: OllamaLaunchCli | null): string[] {
  if (cli) return ['launch', cli, ...(model ? ['--model', shellWord(model)] : [])];
  return model ? ['run', shellWord(model)] : [];
}
