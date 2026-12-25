/**
 * What a graph's agent step adds to its agent's own launch: when the CLI compacts its context, and the
 * instruction to hand parallel work to subagents. Pure tables, beside `ollama-launch.ts`; the workflows
 * feature's `executors/agent.ts` is the one caller.
 */

/** Agents whose compaction point can be set per launch. The others compact on their own terms. */
export const COMPACT_CONTROLLED_AGENTS: ReadonlySet<string> = new Set(['claude', 'codex']);

/** Agents that can spawn subagents of their own. The others are never told to. */
export const SUBAGENT_CAPABLE_AGENTS: ReadonlySet<string> = new Set(['claude', 'codex', 'opencode']);

/** Claude Code treats a smaller auto-compact window as this one, except for a model it does not know. */
export const CLAUDE_MIN_COMPACT_TOKENS = 100_000;

/**
 * The smallest context Claude Code can work in. Measured on 2.1.358 with `/context`: its own instructions take
 * about 18k, and it compacts at the window less the reply limit less 13k, so a 32k window is over its limit
 * before the first message and would compact on every turn.
 */
export const CLAUDE_MIN_LOCAL_CONTEXT_TOKENS = 48_000;

/** The reply limit for Claude on a window under 100k; its default reserves 20k of the window. */
const CLAUDE_SMALL_WINDOW_OUTPUT_TOKENS = 8_192;

/** Why `agentId` cannot work on a local model with this context, or `null` when it can (or it is unknown). */
export function localContextProblem(agentId: string, model: string, contextTokens: number | null): string | null {
  if (agentId !== 'claude' || contextTokens === null || contextTokens >= CLAUDE_MIN_LOCAL_CONTEXT_TOKENS) return null;
  const k = (tokens: number) => `${Math.round(tokens / 1000)}k`;
  return `${model} runs with a ${k(contextTokens)} context, and Claude needs at least ${k(CLAUDE_MIN_LOCAL_CONTEXT_TOKENS)}. Raise Ollama's context length, or pick another model or agent.`;
}

export type AgentCompactLaunch = { args: string[]; env: Record<string, string> };

/**
 * The words and environment that make `agentId` compact in time. Words are unquoted: the caller types them
 * into a shell. `tokens` is the step's own limit (unset = the agent's default). `local` is set when the
 * agent runs on a local model, with that model's real context when it is known.
 *
 * A local model needs its window spelled out: neither CLI recognises the name, so each would assume a far
 * larger window and overflow the real one before it ever compacted. Claude Code reads
 * `CLAUDE_CODE_MAX_CONTEXT_TOKENS` for an unrecognised model only, which has no 100k floor.
 */
export function agentCompactLaunch(
  agentId: string,
  options: { tokens?: number | undefined; local?: { contextTokens: number | null } | undefined },
): AgentCompactLaunch {
  const { tokens, local } = options;
  const context = local?.contextTokens ?? undefined;
  const limit = tokens !== undefined && context !== undefined ? Math.min(tokens, context) : (tokens ?? context);

  if (agentId === 'claude') {
    const env: Record<string, string> = {};
    if (local) {
      if (limit !== undefined) {
        const window = Math.max(limit, CLAUDE_MIN_LOCAL_CONTEXT_TOKENS);
        env.CLAUDE_CODE_MAX_CONTEXT_TOKENS = String(window);
        if (window < CLAUDE_MIN_COMPACT_TOKENS) env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(CLAUDE_SMALL_WINDOW_OUTPUT_TOKENS);
      }
    } else if (tokens !== undefined) {
      env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = String(Math.max(tokens, CLAUDE_MIN_COMPACT_TOKENS));
    }
    // On even when the user's own settings turn it off: nobody is watching to type /compact.
    return { args: ['--settings', '{"autoCompactEnabled":true}'], env };
  }

  if (agentId === 'codex') {
    const args: string[] = [];
    if (context !== undefined) args.push('-c', `model_context_window=${context}`);
    // Compacting takes a turn of its own, so on a known window it starts a tenth short of full.
    const compactAt = context === undefined ? tokens : Math.min(tokens ?? context, Math.floor(context * 0.9));
    if (compactAt !== undefined) args.push('-c', `model_auto_compact_token_limit=${compactAt}`);
    return { args, env: {} };
  }

  return { args: [], env: {} };
}

/** Appended to the step's task when its agent can spawn subagents. */
export const AGENT_ORCHESTRATOR_PROMPT = [
  'You are the orchestrator of this step. When the work splits into independent tasks of the same kind, always give each one to its own subagent and run them in parallel, then check and combine their results yourself.',
  'Tasks that change the same files run one after another. Do not hand the whole step to a single subagent, and do small work yourself.',
  'You have finished only once every subagent has reported back.',
].join(' ');

/** `prompt` with the orchestrator instruction, unless the step opted out or its agent has no subagents. */
export function withOrchestratorPrompt(prompt: string, agentId: string, subagents: boolean | undefined): string {
  if (subagents === false || !SUBAGENT_CAPABLE_AGENTS.has(agentId)) return prompt;
  return `${prompt}\n\n${AGENT_ORCHESTRATOR_PROMPT}`;
}
