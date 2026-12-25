import { OLLAMA_FEATURED_CLI_IDS, type OllamaFeaturedCli } from '@midnite/studio-shared';
import { runInShell } from '@midnite/studio-runtime';

const TIMEOUT_MS = 8_000;

type Run = (command: string, timeoutMs: number) => Promise<{ output: string }>;

/** One framed line per CLI, so whatever the user's rc files print cannot be read as an answer. */
const PROBE_SCRIPT = OLLAMA_FEATURED_CLI_IDS.map(
  (id) => `if command -v ${id} >/dev/null 2>&1; then printf '\\n__MSTUDIO_CLI_${id}=1\\n'; else printf '\\n__MSTUDIO_CLI_${id}=0\\n'; fi`,
).join('; ');

/**
 * Which featured CLIs the user's terminal can find.
 *
 * Asked of a login shell, because these installers put their command in places
 * like `~/.local/bin` that only an rc file adds to PATH. A CLI with no answer
 * (a shell that hung or died) is left out: unknown, not missing.
 */
export async function probeLaunchClis(run: Run = runInShell): Promise<{ id: OllamaFeaturedCli; installed: boolean }[]> {
  const { output } = await run(PROBE_SCRIPT, TIMEOUT_MS);
  return OLLAMA_FEATURED_CLI_IDS.flatMap((id) => {
    const answer = new RegExp(`^__MSTUDIO_CLI_${id}=([01])\\r?$`, 'm').exec(output)?.[1];
    return answer ? [{ id, installed: answer === '1' }] : [];
  });
}
