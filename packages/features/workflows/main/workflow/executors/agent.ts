import { homedir } from 'node:os';

import {
  WORKFLOW_AGENT_DONE_MARKER_PATTERN,
  agentCompactLaunch,
  agentInteractiveArgs,
  agentNodeDonePrompt,
  formatLoopFailuresBlock,
  isOllamaCloudModelName,
  localContextProblem,
  ollamaLaunchRecipe,
  resolveAgentLaunch,
  shellQuote,
  shellWord,
  toAgentPrompt,
  withOrchestratorPrompt,
  type WorkflowLoopFailure,
} from '@midnite/studio-shared';

import { appendCapped, cleanCapturedOutput } from '@midnite/studio-runtime';
import { workflowsPorts } from '../../ports';
import type { NodeExecutor, NodeOutcome } from '../executor-registry';
import { defaultNodePtyDeps, NODE_PTY_POLL_MS, type NodePtyDeps } from './node-pty-deps';

/**
 * The `agent` node (Phase 95 Theme J) — runs a roster agent **interactively**
 * (not headless, unlike `companion/ask.ts`'s one-shot question) in a real pty,
 * auto-sent, exactly like `script.ts`.
 *
 * **"Done" is activity-idle plus an explicit marker** — the phase doc's own
 * resolved decision, because activity-idle alone is ambiguous for an agent
 * paused on a question of its own (an option sheet, a permission prompt also
 * reads as "not thinking"). `agentNodeDonePrompt` appends the instruction to
 * print {@link WORKFLOW_AGENT_DONE_MARKER_PATTERN} to the node's own prompt;
 * this executor watches every chunk of output for that marker AND polls
 * `activityFor(ptyId)` for `'idle'`, settling only once both are true — so a
 * marker printed mid-turn (quoted by the agent, say) settles nothing on its
 * own, and an agent that goes idle waiting on a permission prompt is not
 * mistaken for done.
 *
 * **Unlike `script.ts`, the shell is never asked to `exit`** — an agent
 * session stays open and interactive after the node completes, exactly like
 * any other agent session in this app (Play, drag-to-skill, Auto-mate): the
 * node's own completion is a judgement this executor makes by watching the
 * transcript, not the pty's own exit. A pty that DOES exit early (the user
 * killed the session, the shell crashed) still settles the node — as a
 * failure, via `onExit` — so a closed session can never leave a node stuck
 * `running` until the outer per-node deadline. Neither can an agent the user
 * quits (or whose trust prompt they decline): the shell outlives it, so the
 * line typed into it ends with {@link AGENT_EXIT_NOTICE}, which only prints
 * once the CLI has returned.
 *
 * **{@link runAgentToDoneMarker}** is this executor's core — roster lookup,
 * launch resolution, the pty session and the idle poll — factored out
 * (Phase 97 Theme F) so any node whose marker grammar differs (Theme F's
 * `router` agent-label mode, Theme E's `verify` agent check) never has to
 * re-implement the loop, only its own {@link AgentDoneMarkerWatch}:
 * `buildPrompt` wraps the caller's own task text with whatever sentinel
 * instruction the agent must print, `parseMarker` reads the accumulated
 * output for it, and `toOutcome` turns a found marker plus the captured
 * transcript into THIS caller's actual settle — different callers settle on
 * different ports (an `agent` node fails on `'fail'`; `verify`'s `'fail'` is
 * an ordinary `pass`/`fail` port, never a failure; `router`'s watch names a
 * case id instead of `ok`/`fail` at all). `createAgentExecutor` below is a
 * thin, behaviour-preserving wrapper over it.
 */

const AGENT_OUTPUT_CAP_BYTES = 200_000;

/**
 * Typed after the agent's command, so the shell reports that the CLI returned.
 * An unassigned OSC sequence: terminals swallow it, so nothing shows, and the
 * echoed command line cannot match because it holds the escapes as text. No
 * `$?`, which fish refuses to parse.
 */
const AGENT_EXIT_NOTICE = String.raw`; printf '\033]6973;graph-agent-exit\007'`;
const AGENT_EXIT_SEQUENCE = '\x1b]6973;graph-agent-exit\x07';

export type AgentNodeOutput = {
  output: string;
  truncated: boolean;
  /**
   * The node's custom agent could not run as itself, so it ran as its roster agent: `deleted` (#1699), or
   * `unavailable` — this app has no custom-agents port (#1713).
   */
  agentProfileFallback?: 'deleted' | 'unavailable';
};

/** What a roster agent node needs to launch — the subset every done-marker watcher shares regardless of what marker grammar it watches for. */
export type AgentLaunchConfig = {
  agentId: string;
  prompt: string;
  model?: string;
  /** A custom agent to run as instead (#1699); a deleted one falls back to `agentId`. */
  agentProfileId?: string;
  /** Run `agentId` on this Ollama model, over its own model and any binding in Settings. */
  ollamaModel?: string | undefined;
  /** Compact the agent's context at this many tokens. */
  autoCompactTokens?: number | undefined;
  /** `true`/unset hands parallel work to subagents where the agent has them; `false` says nothing about them. */
  subagents?: boolean | undefined;
};

/**
 * How one done-marker watcher differs from another — everything that is
 * NOT the roster-lookup/pty-launch/idle-poll/cancel machinery below.
 *
 * `buildPrompt` wraps the caller's own task text with whatever sentinel
 * instruction it needs the agent to print (`agentNodeDonePrompt`'s `ok`/
 * `fail` for a plain `agent` node or a `verify` agent check, Theme F's
 * `routerAgentLabelPrompt` for a `router` in agent-label mode). `parseMarker`
 * scans the accumulated output so far and returns the parsed marker, or
 * `null` while it hasn't appeared yet. `toOutcome` turns a found marker plus
 * the captured transcript into this node's actual settle — different
 * callers settle on different ports.
 */
export type AgentDoneMarkerWatch<T> = {
  buildPrompt: (prompt: string) => string;
  parseMarker: (bufferText: string) => T | null;
  toOutcome: (marker: T, output: AgentNodeOutput) => NodeOutcome;
};

/**
 * The `ok`/`fail` marker grammar every plain agent-flavoured node shares (the
 * `agent` node itself, and Theme E's `verify` agent check) — the two only
 * ever differ in what `toOutcome` does with the result, never in how the
 * marker is written or read.
 */
export function parseAgentDoneMarker(bufferText: string): 'ok' | 'fail' | null {
  const match = WORKFLOW_AGENT_DONE_MARKER_PATTERN.exec(bufferText);
  if (!match) return null;
  return match[1] === 'fail' ? 'fail' : 'ok';
}

/**
 * Roster lookup, launch, and pty-watch for "run a roster agent until it
 * prints a done marker and goes idle" — extracted out of `agentExecutor`
 * (Phase 97 Theme F) so a second caller with a different marker grammar
 * (`router`'s agent-label mode, `verify`'s agent check) never has to
 * re-implement this loop. `agentExecutor` below is a thin, behaviour-
 * preserving wrapper over this.
 */
export async function runAgentToDoneMarker<T>(
  config: AgentLaunchConfig,
  node: { id: string; label: string },
  context: Pick<Parameters<NodeExecutor>[1], 'workflowId' | 'runId' | 'reportSessionId' | 'signal' | 'cwd'>,
  deps: NodePtyDeps,
  watch: AgentDoneMarkerWatch<T>,
): Promise<NodeOutcome> {
  // A custom agent's `agentId` is its base CLI, so one lookup covers both.
  const prompt = watch.buildPrompt(withOrchestratorPrompt(config.prompt, config.agentId, config.subagents));
  const cwd = context.cwd ?? homedir();

  // #1699: a custom agent's whole line comes from main's launch service (its prompt, model and private
  // tool socket), with this node's task as the first prompt. Only a deleted one falls back to the roster.
  let profileFallback: 'deleted' | 'unavailable' | undefined;
  const profilePorts = config.agentProfileId ? workflowsPorts().agentProfiles : undefined;
  if (config.agentProfileId && profilePorts) {
    // Keyed on the base CLI it has at launch: a custom agent can be moved to another one after the node saved it.
    const compactFor = (baseAgentId: string) => agentCompactLaunch(baseAgentId, { tokens: config.autoCompactTokens });
    const prepared = await profilePorts.prepareLaunch(config.agentProfileId, cwd, prompt, (base) => compactFor(base).args);
    if (prepared.kind === 'error') return { ok: false, error: prepared.message };
    if (prepared.kind === 'ready') {
      const line = prepared.line + AGENT_EXIT_NOTICE;
      const { env } = compactFor(prepared.baseAgentId);
      const started = await deps.startSession({
        workflowId: context.workflowId,
        runId: context.runId,
        nodeId: node.id,
        kind: 'agent',
        agentId: prepared.baseAgentId,
        nodeLabel: node.label,
        cwd,
        initialInput: `${line}\r`,
        ...(Object.keys(env).length > 0 ? { env } : {}),
        profileId: config.agentProfileId,
        profileLaunchId: prepared.launchId,
      });
      if (!started.ok) return { ok: false, error: started.message };
      await context.reportSessionId(started.session.id);
      return watchSession(started.ptyId, line, context, deps, watch, undefined);
    }
    profileFallback = 'deleted';
  } else if (config.agentProfileId) {
    // An app with no custom-agents port (the Agents app) runs the node as its roster agent, and says so.
    profileFallback = 'unavailable';
  }

  const roster = await deps.listAgents();
  const agent = roster.find((a) => a.id === config.agentId);
  if (!agent) return { ok: false, error: `Agent "${config.agentId}" is not in the roster.` };

  // Phase 96 Theme H: an agent node whose agent id is bound to Ollama in
  // Settings ▸ Agent resolves through the same table every other launch
  // path does. When bound, the recipe's own `--model` (or `ollama
  // launch`'s config-file selection) replaces the node's native `--model`
  // field — the two select a model on two different backends, and only
  // one backend is actually running.
  // The node's own local model wins over that binding, and an agent that
  // cannot run one fails here rather than quietly using its own model.
  const ollamaModel = config.ollamaModel?.trim();
  if (ollamaModel && !ollamaLaunchRecipe(agent.id, ollamaModel, workflowsPorts().ollamaBaseUrl())) {
    return { ok: false, error: `${agent.label} cannot run on a local model. Pick another agent, or its own model.` };
  }
  const binding = ollamaModel
    ? ({ backend: 'ollama', model: ollamaModel } as const)
    : workflowsPorts().agentBinding(agent.id);
  // Phase 96 Theme F: main-side already, so a cloud-model binding resolves
  // the vault key straight into `authToken` — see the identical comment in
  // `council-runner.ts`.
  const authToken = binding?.model && isOllamaCloudModelName(binding.model) ? await workflowsPorts().ollamaApiKey() : null;
  const launch = resolveAgentLaunch(agent, binding, workflowsPorts().ollamaBaseUrl(), authToken ?? undefined);

  const localModel = launch.backend === 'ollama' ? launch.model : undefined;
  const contextTokens = localModel ? await localContextTokens(localModel) : null;
  const problem = localModel ? localContextProblem(agent.id, localModel, contextTokens) : null;
  if (problem) return { ok: false, error: problem };
  const compact = agentCompactLaunch(agent.id, {
    tokens: config.autoCompactTokens,
    ...(localModel ? { local: { contextTokens } } : {}),
  });
  const env = { ...launch.env, ...compact.env };

  const words = [
    launch.command,
    ...(launch.backend === 'ollama' ? launch.argsBefore : config.model ? ['--model', config.model] : []),
    ...compact.args.map(shellWord),
    ...agentInteractiveArgs(agent.id),
    shellQuote(toAgentPrompt(prompt, agent.id)),
  ];
  const invocation = words.join(' ') + AGENT_EXIT_NOTICE;

  const started = await deps.startSession({
    workflowId: context.workflowId,
    runId: context.runId,
    nodeId: node.id,
    kind: 'agent',
    agentId: agent.id,
    nodeLabel: node.label,
    cwd,
    initialInput: `${invocation}\r`,
    ...(Object.keys(env).length > 0 ? { env } : {}),
    ...(launch.backend === 'ollama' ? { backend: launch.backend, ollamaModel: launch.model } : {}),
  });
  if (!started.ok) return { ok: false, error: started.message };
  await context.reportSessionId(started.session.id);
  return watchSession(started.ptyId, invocation, context, deps, watch, profileFallback);
}

/** The local model's real context, or `null` when the app cannot tell. Never fails the step. */
async function localContextTokens(model: string): Promise<number | null> {
  try {
    return (await workflowsPorts().ollamaContextTokens?.(model)) ?? null;
  } catch {
    return null;
  }
}

/** The idle poll and done-marker watch over one started node session — shared by the roster and custom-agent paths. */
function watchSession<T>(
  ptyId: string,
  invocation: string,
  context: Pick<Parameters<NodeExecutor>[1], 'signal'>,
  deps: NodePtyDeps,
  watch: AgentDoneMarkerWatch<T>,
  profileFallback: 'deleted' | 'unavailable' | undefined,
): Promise<NodeOutcome> {
  return new Promise((resolve) => {
    let buffer = new Uint8Array(0);
    let truncated = false;
    let marker: T | null = null;
    let settled = false;
    /** The end of the last chunk, so an exit notice split across two is still seen. */
    let tail = '';

    const finish = (outcome: NodeOutcome) => {
      if (settled) return;
      settled = true;
      clearInterval(poll);
      deps.offPty(ptyId);
      resolve(outcome);
    };

    const maybeSettle = (agentExited = false) => {
      if (marker === null || settled) return;
      if (!agentExited && deps.activityFor(ptyId) !== 'idle') return;
      const output: AgentNodeOutput = {
        output: cleanCapturedOutput(new TextDecoder().decode(buffer), invocation),
        truncated,
        ...(profileFallback ? { agentProfileFallback: profileFallback } : {}),
      };
      finish(watch.toOutcome(marker, output));
    };

    const poll = setInterval(() => {
      if (context.signal.cancelled()) {
        deps.killPty(ptyId);
        finish({ ok: false, error: 'Cancelled.' });
        return;
      }
      maybeSettle();
    }, NODE_PTY_POLL_MS);
    poll.unref?.();

    deps.onPty(
      ptyId,
      (bytes) => {
        const capped = appendCapped(buffer, bytes, AGENT_OUTPUT_CAP_BYTES);
        buffer = capped.buffer as Uint8Array<ArrayBuffer>;
        truncated = truncated || capped.truncated;

        if (marker === null) {
          marker = watch.parseMarker(new TextDecoder().decode(buffer));
        }
        const text = tail + new TextDecoder().decode(bytes);
        const agentExited = text.includes(AGENT_EXIT_SEQUENCE);
        tail = text.slice(-AGENT_EXIT_SEQUENCE.length);
        maybeSettle(agentExited);
        if (agentExited) finish({ ok: false, error: 'The agent was closed before it finished this step.' });
      },
      () => {
        // The shell ended before this executor decided the node was done —
        // whatever killed it (the accordion group's kill switch, a crash),
        // the node did not finish, so it did not succeed.
        finish({ ok: false, error: 'The session ended before this node finished.' });
      },
    );
  });
}

/** The plain `agent` node's own watch: `ok` succeeds, `fail` is an executor failure (unlike `verify`'s use of the identical marker grammar). */
const agentNodeDoneMarkerWatch: AgentDoneMarkerWatch<'ok' | 'fail'> = {
  buildPrompt: (prompt) => agentNodeDonePrompt(prompt),
  parseMarker: parseAgentDoneMarker,
  toOutcome: (marker, output) =>
    marker === 'ok'
      ? { ok: true, output, truncated: output.truncated }
      : { ok: false, error: 'The agent reported it could not complete this task.' },
};

export function createAgentExecutor(deps: NodePtyDeps = defaultNodePtyDeps): NodeExecutor {
  return async (node, context): Promise<NodeOutcome> => {
    if (node.kind !== 'agent') return { ok: false, error: 'Not an agent node.' };
    const config = node.config;
    if (config.agentId.trim() === '') return { ok: false, error: 'This node has no agent selected.' };
    if (config.prompt.trim() === '') return { ok: false, error: 'This node has no prompt.' };

    // Phase 97 Theme C — "failure carried forward": `{{loop.failures}}` is
    // injected by `workflow-engine.ts`'s `runNode` only for a node sitting
    // inside an active loop body, so this is a no-op for every agent node
    // outside one (which is every agent node in a non-looping workflow).
    const loopContext = context.upstream.loop as { failures?: WorkflowLoopFailure[] } | undefined;
    const promptWithLoopFailures = config.prompt + formatLoopFailuresBlock(loopContext?.failures ?? []);

    // Phase 97 Theme I — the containing frame's Contract + Context slots,
    // PREPENDED (loop failures above append) — set by `workflow-engine.ts`'s
    // `runNode` only when this node's `frameId` names a real frame with
    // something in either slot, `undefined` otherwise (every agent node
    // outside a frame, which is every agent node saved before this theme).
    const promptWithFramePrefix = (context.promptPrefix ?? '') + promptWithLoopFailures;

    return runAgentToDoneMarker(
      {
        agentId: config.agentId,
        prompt: promptWithFramePrefix,
        ...(config.model === undefined ? {} : { model: config.model }),
        ...(config.agentProfileId === undefined ? {} : { agentProfileId: config.agentProfileId }),
        ollamaModel: config.ollamaModel,
        autoCompactTokens: config.autoCompactTokens,
        subagents: config.subagents,
      },
      node,
      context,
      deps,
      agentNodeDoneMarkerWatch,
    );
  };
}

export const agentExecutor = createAgentExecutor();
