// @vitest-environment node
import { execFileSync } from 'node:child_process';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentDefinition, SessionActivity, WorkflowNode } from '@midnite/studio-shared';

import { configureWorkflowsPorts } from '../../ports';
import { fakeWorkflowsPorts } from '../../testing';
import type { ExecutorContext, NodeOutcome } from '../executor-registry';
import { createAgentExecutor } from './agent';
import type { AgentNodeOutput } from './agent';
import type { NodePtyDeps } from './node-pty-deps';
import { createRouterExecutor } from './router';
import { createScriptExecutor } from './script';
import type { ScriptNodeOutput } from './script';

/**
 * Lifecycle tests for the `agent`/`script` node executors (Phase 95 Theme J)
 * against a FAKE pty layer — never a real shell or a real agent CLI. Each
 * fixture records the `onPty` callbacks main would normally wire to a real
 * broker/inproc pty, so a test can fire `data`/`exit` on demand and assert
 * on the outcome without a socket or a process in sight.
 */

beforeEach(() => {
  vi.useFakeTimers();
  configureWorkflowsPorts(fakeWorkflowsPorts());
});
afterEach(() => {
  vi.useRealTimers();
  configureWorkflowsPorts(null);
});

function fakePty(): {
  deps: NodePtyDeps;
  emitData: (text: string) => void;
  emitExit: (exitCode: number) => void;
  activity: { current: SessionActivity | null };
  killed: string[];
} {
  let onData: ((bytes: Uint8Array) => void) | null = null;
  let onExit: ((exitCode: number) => void) | null = null;
  const killed: string[] = [];
  const activity: { current: SessionActivity | null } = { current: 'idle' };

  const deps: NodePtyDeps = {
    listAgents: async (): Promise<AgentDefinition[]> => [
      { id: 'claude', label: 'Claude', command: 'claude', args: [], accent: '#000000' },
    ],
    startSession: async (params) => ({
      ok: true,
      ptyId: 'pty-1',
      session: {
        id: 'session-1',
        kind: params.kind,
        ...(params.agentId === undefined ? {} : { agentId: params.agentId }),
        title: 'Workflow',
        name: params.nodeLabel,
        cwd: params.cwd,
        repoId: 'workflow',
        createdAt: 0,
        workflowRunRef: { workflowId: params.workflowId, runId: params.runId, nodeId: params.nodeId },
      },
    }),
    onPty: (_ptyId, onDataCb, onExitCb) => {
      onData = onDataCb;
      onExit = onExitCb;
    },
    offPty: () => {},
    killPty: (ptyId) => killed.push(ptyId),
    activityFor: () => activity.current,
    now: () => 0,
  };

  return {
    deps,
    emitData: (text: string) => onData?.(new TextEncoder().encode(text)),
    emitExit: (exitCode: number) => onExit?.(exitCode),
    activity,
    killed,
  };
}

function context(reported: string[], over: Partial<ExecutorContext> = {}): ExecutorContext {
  return {
    upstream: {},
    signal: { cancelled: () => false },
    timeoutMs: 5_000,
    workflowId: 'w1',
    runId: 'r1',
    reportSessionId: async (id) => {
      reported.push(id);
    },
    reportWaiting: async () => {},
    ...over,
  };
}

function scriptNode(command: string): WorkflowNode {
  return { id: 'n1', label: 'Run it', x: 0, y: 0, kind: 'script', config: { command, env: {} } };
}

function agentNode(agentId: string, prompt: string): WorkflowNode {
  return { id: 'n1', label: 'Ask it', x: 0, y: 0, kind: 'agent', config: { agentId, prompt } };
}

describe('script executor', () => {
  it('succeeds on a zero exit code and captures output', async () => {
    const fake = fakePty();
    const executor = createScriptExecutor(fake.deps);
    const reported: string[] = [];
    const promise = executor(scriptNode('echo hi'), context(reported));

    // `startSession` resolves on a microtask before the executor registers
    // its `onPty` callbacks — flush that one tick before emitting anything,
    // or `emitData`/`emitExit` below fire into a still-null callback.
    await vi.advanceTimersByTimeAsync(0);
    fake.emitData('hi\n');
    fake.emitExit(0);

    const outcome = await promise;
    expect(outcome.ok).toBe(true);
    expect(reported).toEqual(['session-1']);
    if (outcome.ok) {
      const output = outcome.output as ScriptNodeOutput;
      expect(output.exitCode).toBe(0);
      expect(output.output).toContain('hi');
    }
  });

  it('fails on a non-zero exit code', async () => {
    const fake = fakePty();
    const executor = createScriptExecutor(fake.deps);
    const promise = executor(scriptNode('false'), context([]));

    await vi.advanceTimersByTimeAsync(0);
    fake.emitExit(1);

    const outcome = await promise;
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error).toContain('1');
  });

  it('kills the pty and resolves cancelled when the signal fires', async () => {
    const fake = fakePty();
    const executor = createScriptExecutor(fake.deps);
    let cancelled = false;
    const promise = executor(scriptNode('sleep 100'), context([], { signal: { cancelled: () => cancelled } }));

    cancelled = true;
    await vi.advanceTimersByTimeAsync(200);

    const outcome = await promise;
    expect(outcome.ok).toBe(false);
    expect(fake.killed).toEqual(['pty-1']);
  });

  it('refuses an empty command with no pty at all', async () => {
    const fake = fakePty();
    const started = vi.fn(fake.deps.startSession);
    const executor = createScriptExecutor({ ...fake.deps, startSession: started });
    const outcome = await executor(scriptNode(''), context([]));
    expect(outcome.ok).toBe(false);
    expect(started).not.toHaveBeenCalled();
  });
});

describe('agent executor', () => {
  it('settles once the done marker is seen AND activity is idle — not on the marker alone', async () => {
    const fake = fakePty();
    fake.activity.current = 'thinking';
    const executor = createAgentExecutor(fake.deps);
    const reported: string[] = [];
    const promise = executor(agentNode('claude', 'Do the thing'), context(reported));

    await vi.advanceTimersByTimeAsync(0);
    fake.emitData('working...\n');
    fake.emitData('MIDNITE_WORKFLOW_NODE_DONE: ok\n');
    // The marker alone, while still "thinking", must not settle the node —
    // advance past a poll tick and confirm nothing resolved yet.
    await vi.advanceTimersByTimeAsync(250);
    let settled = false;
    void promise.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);

    fake.activity.current = 'idle';
    await vi.advanceTimersByTimeAsync(150);

    const outcome = await promise;
    expect(outcome.ok).toBe(true);
    expect(reported).toEqual(['session-1']);
    if (outcome.ok) {
      const output = outcome.output as AgentNodeOutput;
      expect(output.output).toContain('working');
    }
  });

  it('fails when the agent reports it could not finish', async () => {
    const fake = fakePty();
    const executor = createAgentExecutor(fake.deps);
    const promise = executor(agentNode('claude', 'Do the thing'), context([]));

    await vi.advanceTimersByTimeAsync(0);
    fake.emitData('MIDNITE_WORKFLOW_NODE_DONE: fail\n');
    await vi.advanceTimersByTimeAsync(150);

    const outcome = await promise;
    expect(outcome.ok).toBe(false);
  });

  it('stops the node when the agent is closed but its shell stays open', async () => {
    const fake = fakePty();
    let typed = '';
    const executor = createAgentExecutor({
      ...fake.deps,
      startSession: (params) => {
        typed = params.initialInput ?? '';
        return fake.deps.startSession(params);
      },
    });
    let settled = false;
    const promise = executor(agentNode('claude', 'Do the thing'), context([])).finally(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(0);

    // The shell echoing the line it was given is not the agent exiting.
    fake.emitData(typed);
    await vi.advanceTimersByTimeAsync(250);
    expect(settled).toBe(false);

    // What the shell really prints for that line, split across two chunks.
    const notice = execFileSync('/bin/sh', ['-c', typed.slice(typed.lastIndexOf('; printf') + 2).trim()], { encoding: 'utf8' });
    fake.emitData(notice.slice(0, 9));
    fake.emitData(notice.slice(9));
    expect(await promise).toEqual({ ok: false, error: 'The agent was closed before it finished this step.' });
    expect(fake.killed).toEqual([]);
  });

  it('keeps a finished step finished when the agent closes right after its done marker', async () => {
    const fake = fakePty();
    fake.activity.current = 'thinking';
    const promise = createAgentExecutor(fake.deps)(agentNode('claude', 'Do the thing'), context([]));
    await vi.advanceTimersByTimeAsync(0);
    fake.emitData('MIDNITE_WORKFLOW_NODE_DONE: ok\n');
    fake.emitData('\x1b]6973;graph-agent-exit\x07');
    expect((await promise).ok).toBe(true);
  });

  it("starts in the run's folder, and a script's own folder still wins", async () => {
    const started: string[] = [];
    const run = async (node: WorkflowNode, make: typeof createAgentExecutor | typeof createScriptExecutor) => {
      const fake = fakePty();
      const promise = make({
        ...fake.deps,
        startSession: (params) => {
          started.push(params.cwd);
          return fake.deps.startSession(params);
        },
      })(node, context([], { cwd: '/repo' }));
      await vi.advanceTimersByTimeAsync(0);
      fake.emitExit(0);
      await promise;
    };
    await run(agentNode('claude', 'Do it'), createAgentExecutor);
    await run(scriptNode('ls'), createScriptExecutor);
    await run({ ...scriptNode('ls'), config: { command: 'ls', env: {}, cwd: '/own' } } as WorkflowNode, createScriptExecutor);
    expect(started).toEqual(['/repo', '/repo', '/own']);
  });

  it('fails when the session ends before the marker ever appears', async () => {
    const fake = fakePty();
    const executor = createAgentExecutor(fake.deps);
    const promise = executor(agentNode('claude', 'Do the thing'), context([]));

    await vi.advanceTimersByTimeAsync(0);
    fake.emitExit(0);

    const outcome: NodeOutcome = await promise;
    expect(outcome.ok).toBe(false);
  });

  it('refuses an agent id not on the roster, with no pty started', async () => {
    const fake = fakePty();
    const started = vi.fn(fake.deps.startSession);
    const executor = createAgentExecutor({ ...fake.deps, startSession: started });
    const outcome = await executor(agentNode('not-installed', 'Do it'), context([]));
    expect(outcome.ok).toBe(false);
    expect(started).not.toHaveBeenCalled();
  });

  it('an Ollama-bound agent id (Phase 96 Theme H) composes the recipe and passes its env through', async () => {
    configureWorkflowsPorts(
      fakeWorkflowsPorts({ agentBinding: (id) => (id === 'claude' ? { backend: 'ollama', model: 'qwen3:14b' } : undefined) }),
    );

    const fake = fakePty();
    const started = vi.fn(fake.deps.startSession);
    const executor = createAgentExecutor({ ...fake.deps, startSession: started });
    const promise = executor(agentNode('claude', 'Do the thing'), context([]));

    await vi.advanceTimersByTimeAsync(0);
    fake.emitData('MIDNITE_WORKFLOW_NODE_DONE: ok\n');
    await vi.advanceTimersByTimeAsync(150);
    await promise;

    expect(started).toHaveBeenCalledTimes(1);
    const params = started.mock.calls[0]![0];
    expect(params.initialInput).toContain('claude --model qwen3:14b');
    expect(params.env).toEqual({
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:11434',
      ANTHROPIC_AUTH_TOKEN: 'ollama',
      ANTHROPIC_API_KEY: '',
    });
    expect(params.backend).toBe('ollama');
    expect(params.ollamaModel).toBe('qwen3:14b');
  });

  it('a native (unbound) agent id passes no env and no backend fields', async () => {
    const fake = fakePty();
    const started = vi.fn(fake.deps.startSession);
    const executor = createAgentExecutor({ ...fake.deps, startSession: started });
    const promise = executor(agentNode('claude', 'Do the thing'), context([]));

    await vi.advanceTimersByTimeAsync(0);
    fake.emitData('MIDNITE_WORKFLOW_NODE_DONE: ok\n');
    await vi.advanceTimersByTimeAsync(150);
    await promise;

    const params = started.mock.calls[0]![0];
    expect(params.env).toBeUndefined();
    expect(params.backend).toBeUndefined();
    expect(params.ollamaModel).toBeUndefined();
  });
});

function profileAgentNode(profileId: string): WorkflowNode {
  return {
    id: 'n1',
    label: 'Ask it',
    x: 0,
    y: 0,
    kind: 'agent',
    config: { agentId: 'claude', agentProfileId: profileId, prompt: 'Do the thing' },
  };
}

describe('agent executor — a custom agent (#1699)', () => {
  it("types the custom agent's prepared line and binds its launch to the session", async () => {
    const prepareLaunch = vi.fn(async (_profileId: string, _cwd: string, _prompt: string) => ({
      kind: 'ready' as const,
      launchId: 'launch-1',
      line: "claude --append-system-prompt-file '/p' 'Do the thing'",
      name: 'Reviewer',
      baseAgentId: 'claude',
    }));
    configureWorkflowsPorts(fakeWorkflowsPorts({ agentProfiles: { prepareLaunch } }));
    const fake = fakePty();
    const started = vi.fn(fake.deps.startSession);
    const promise = createAgentExecutor({ ...fake.deps, startSession: started })(profileAgentNode('profile-a'), context([]));

    await vi.advanceTimersByTimeAsync(0);
    fake.emitData('MIDNITE_WORKFLOW_NODE_DONE: ok\n');
    await vi.advanceTimersByTimeAsync(150);
    const outcome = await promise;

    expect(outcome.ok).toBe(true);
    expect(prepareLaunch.mock.calls[0]![0]).toBe('profile-a');
    expect(prepareLaunch.mock.calls[0]![2]).toContain('Do the thing');
    const params = started.mock.calls[0]![0];
    expect(params.initialInput).toMatch(/^claude --append-system-prompt-file '\/p' 'Do the thing'; printf .*\r$/);
    expect(params).toMatchObject({ agentId: 'claude', profileId: 'profile-a', profileLaunchId: 'launch-1' });
    if (outcome.ok) expect((outcome.output as AgentNodeOutput).agentProfileFallback).toBeUndefined();
  });

  it('a deleted custom agent runs as its roster agent and says so', async () => {
    configureWorkflowsPorts(fakeWorkflowsPorts({ agentProfiles: { prepareLaunch: async () => ({ kind: 'missing' }) } }));
    const fake = fakePty();
    const started = vi.fn(fake.deps.startSession);
    const promise = createAgentExecutor({ ...fake.deps, startSession: started })(profileAgentNode('profile-gone'), context([]));

    await vi.advanceTimersByTimeAsync(0);
    fake.emitData('MIDNITE_WORKFLOW_NODE_DONE: ok\n');
    await vi.advanceTimersByTimeAsync(150);
    const outcome = await promise;

    expect(outcome.ok).toBe(true);
    const params = started.mock.calls[0]![0];
    expect(params.initialInput.startsWith('claude ')).toBe(true);
    expect(params.profileId).toBeUndefined();
    if (outcome.ok) expect((outcome.output as AgentNodeOutput).agentProfileFallback).toBe('deleted');
  });

  it('a custom agent that cannot start fails the node and never runs the bare CLI', async () => {
    configureWorkflowsPorts(
      fakeWorkflowsPorts({ agentProfiles: { prepareLaunch: async () => ({ kind: 'error', message: 'Codex is not installed.' }) } }),
    );
    const fake = fakePty();
    const started = vi.fn(fake.deps.startSession);
    const outcome = await createAgentExecutor({ ...fake.deps, startSession: started })(profileAgentNode('profile-a'), context([]));

    expect(outcome).toEqual({ ok: false, error: 'Codex is not installed.' });
    expect(started).not.toHaveBeenCalled();
  });
});

function routerAgentLabelNode(cases: { id: string; label: string }[]): WorkflowNode {
  return {
    id: 'n1',
    label: 'Route',
    x: 0,
    y: 0,
    kind: 'router',
    config: { mode: 'agent-label', cases, agent: { agentId: 'claude', prompt: 'Classify this' } },
  };
}

describe('router executor — a custom agent (#1713)', () => {
  it('types the custom agent line and binds its launch', async () => {
    const prepareLaunch = vi.fn(async (_id: string, _cwd: string, _prompt: string) => ({
      kind: 'ready' as const,
      launchId: 'launch-r',
      line: "claude --append-system-prompt-file '/p' 'x'",
      name: 'Triager',
      baseAgentId: 'claude',
    }));
    configureWorkflowsPorts(fakeWorkflowsPorts({ agentProfiles: { prepareLaunch } }));
    const fake = fakePty();
    const started = vi.fn(fake.deps.startSession);
    const node = routerAgentLabelNode([{ id: 'urgent', label: 'Urgent' }]);
    if (node.kind === 'router' && node.config.agent) node.config.agent.agentProfileId = 'profile-tri';
    const promise = createRouterExecutor({ ...fake.deps, startSession: started })(node, context([]));

    await vi.advanceTimersByTimeAsync(0);
    fake.emitData('MIDNITE_WORKFLOW_NODE_DONE: route=urgent\n');
    await vi.advanceTimersByTimeAsync(150);
    const outcome = await promise;

    expect(outcome.ok && outcome.port).toBe('urgent');
    expect(prepareLaunch.mock.calls[0]![0]).toBe('profile-tri');
    expect(started.mock.calls[0]![0]).toMatchObject({ profileId: 'profile-tri', profileLaunchId: 'launch-r' });
  });
});

describe('agent executor — an app with no custom-agents port (#1713)', () => {
  it('runs as the roster agent and says the custom agent was unavailable', async () => {
    configureWorkflowsPorts(fakeWorkflowsPorts());
    const fake = fakePty();
    const started = vi.fn(fake.deps.startSession);
    const promise = createAgentExecutor({ ...fake.deps, startSession: started })(profileAgentNode('profile-a'), context([]));

    await vi.advanceTimersByTimeAsync(0);
    fake.emitData('MIDNITE_WORKFLOW_NODE_DONE: ok\n');
    await vi.advanceTimersByTimeAsync(150);
    const outcome = await promise;

    expect(outcome.ok).toBe(true);
    expect(started.mock.calls[0]![0].profileId).toBeUndefined();
    if (outcome.ok) expect((outcome.output as AgentNodeOutput).agentProfileFallback).toBe('unavailable');
  });
});

describe('router executor (Theme F, agent-label mode)', () => {
  it('settles on the out-port named by the marker when it is a known case id', async () => {
    const fake = fakePty();
    const executor = createRouterExecutor(fake.deps);
    const promise = executor(
      routerAgentLabelNode([
        { id: 'urgent', label: 'Urgent' },
        { id: 'spam', label: 'Spam' },
      ]),
      context([]),
    );

    await vi.advanceTimersByTimeAsync(0);
    fake.emitData('MIDNITE_WORKFLOW_NODE_DONE: route=urgent\n');
    await vi.advanceTimersByTimeAsync(150);

    const outcome = await promise;
    expect(outcome.ok).toBe(true);
    expect(outcome.ok && outcome.port).toBe('urgent');
    expect(outcome.ok && (outcome.output as { case: string }).case).toBe('urgent');
  });

  it('routes to default, never a guess, when the marker names no configured case', async () => {
    const fake = fakePty();
    const executor = createRouterExecutor(fake.deps);
    const promise = executor(
      routerAgentLabelNode([
        { id: 'urgent', label: 'Urgent' },
        { id: 'spam', label: 'Spam' },
      ]),
      context([]),
    );

    await vi.advanceTimersByTimeAsync(0);
    fake.emitData('MIDNITE_WORKFLOW_NODE_DONE: route=something-else\n');
    await vi.advanceTimersByTimeAsync(150);

    const outcome = await promise;
    expect(outcome.ok).toBe(true);
    expect(outcome.ok && outcome.port).toBe('default');
    expect(outcome.ok && (outcome.output as { reason: { label: string } }).reason.label).toBe('something-else');
  });

  it('refuses an agent-label router with no agent selected, with no pty started', async () => {
    const fake = fakePty();
    const started = vi.fn(fake.deps.startSession);
    const executor = createRouterExecutor({ ...fake.deps, startSession: started });
    const node: WorkflowNode = {
      id: 'n1',
      label: 'Route',
      x: 0,
      y: 0,
      kind: 'router',
      config: { mode: 'agent-label', cases: [{ id: 'a', label: 'A' }], agent: { agentId: '', prompt: 'x' } },
    };
    const outcome = await executor(node, context([]));
    expect(outcome.ok).toBe(false);
    expect(started).not.toHaveBeenCalled();
  });
});

describe('agent executor — local models, compaction and subagents', () => {
  /** Runs an agent node on `config` and returns what it launched with. */
  async function launch(config: Partial<Extract<WorkflowNode, { kind: 'agent' }>['config']>, over = {}) {
    configureWorkflowsPorts(fakeWorkflowsPorts(over));
    const fake = fakePty();
    const started = vi.fn(fake.deps.startSession);
    const listAgents = async (): Promise<AgentDefinition[]> =>
      ['claude', 'codex', 'aider'].map((id) => ({ id, label: id, command: id, args: [], accent: '#000000' }));
    const node = agentNode('claude', 'Do the thing');
    if (node.kind === 'agent') Object.assign(node.config, config);
    const promise = createAgentExecutor({ ...fake.deps, listAgents, startSession: started })(node, context([]));
    await vi.advanceTimersByTimeAsync(0);
    fake.emitData('MIDNITE_WORKFLOW_NODE_DONE: ok\n');
    await vi.advanceTimersByTimeAsync(150);
    return { outcome: await promise, params: started.mock.calls[0]?.[0] };
  }

  it("runs on the node's local model over the Settings binding, told its real context", async () => {
    const { params } = await launch(
      { ollamaModel: 'gemma4' },
      { agentBinding: () => ({ backend: 'ollama', model: 'other' }), ollamaContextTokens: async () => 131_072 },
    );
    expect(params?.initialInput).toContain('claude --model gemma4');
    expect(params?.env).toMatchObject({ ANTHROPIC_AUTH_TOKEN: 'ollama', CLAUDE_CODE_MAX_CONTEXT_TOKENS: '131072' });
    expect(params?.ollamaModel).toBe('gemma4');
  });

  it('refuses a local context too small for Claude, rather than compacting on every turn', async () => {
    const { outcome, params } = await launch({ ollamaModel: 'gemma4' }, { ollamaContextTokens: async () => 32_768 });
    expect(outcome).toMatchObject({ ok: false, error: expect.stringContaining('Claude needs at least 48k') });
    expect(params).toBeUndefined();
  });

  it('still starts when the context lookup fails', async () => {
    const { outcome, params } = await launch({ ollamaModel: 'gemma4' }, { ollamaContextTokens: () => Promise.reject(new Error('down')) });
    expect(outcome.ok).toBe(true);
    expect(params?.env).not.toHaveProperty('CLAUDE_CODE_MAX_CONTEXT_TOKENS');
  });

  it('fails an agent that cannot run a local model instead of using its own', async () => {
    const { outcome, params } = await launch({ agentId: 'aider', ollamaModel: 'gemma4' });
    expect(outcome).toMatchObject({ ok: false, error: expect.stringContaining('cannot run on a local model') });
    expect(params).toBeUndefined();
  });

  it('types the compaction words before the prompt, quoted for the shell', async () => {
    const claude = await launch({ autoCompactTokens: 150_000 });
    expect(claude.params?.initialInput).toContain(`claude --settings '{"autoCompactEnabled":true}' `);
    expect(claude.params?.env).toEqual({ CLAUDE_CODE_AUTO_COMPACT_WINDOW: '150000' });
    const codex = await launch({ agentId: 'codex', autoCompactTokens: 64_000 });
    expect(codex.params?.initialInput).toContain('codex -c model_auto_compact_token_limit=64000 exec ');
  });

  it('makes the agent the orchestrator, unless the node or the agent says otherwise', async () => {
    expect((await launch({})).params?.initialInput).toContain('You are the orchestrator of this step.');
    expect((await launch({ subagents: false })).params?.initialInput).not.toContain('orchestrator');
    expect((await launch({ agentId: 'aider' })).params?.initialInput).not.toContain('orchestrator');
  });

  it('hands a custom agent the same compaction words and environment', async () => {
    const prepareLaunch = vi.fn(async (..._args: unknown[]) => ({
      kind: 'ready' as const,
      launchId: 'l',
      line: 'claude x',
      name: 'Reviewer',
      baseAgentId: 'claude',
    }));
    const { params } = await launch({ agentProfileId: 'profile-a', autoCompactTokens: 200_000 }, { agentProfiles: { prepareLaunch } });
    expect(prepareLaunch.mock.calls[0]![2]).toContain('You are the orchestrator of this step.');
    const extraArgsFor = prepareLaunch.mock.calls[0]![3] as (base: string) => string[];
    expect(extraArgsFor('claude')).toEqual(['--settings', '{"autoCompactEnabled":true}']);
    // Moved to Codex after the node saved it: never Claude's flags.
    expect(extraArgsFor('codex')).toEqual(['-c', 'model_auto_compact_token_limit=200000']);
    expect(params?.env).toEqual({ CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000' });
  });
});
