// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';

import {
  WORKFLOW_ERROR_PORT_ID,
  WORKFLOW_STATE_MAX_BYTES,
  type Workflow,
  type WorkflowEdge,
  type WorkflowFailurePolicy,
  type WorkflowLoopConfig,
  type WorkflowNode,
  type WorkflowRun,
} from '@midnite/studio-shared';

import { startFixtureServer, type FixtureServer } from '../demo-api/fixture-server';
import type { ExecutorRegistry, NodeExecutor, NodeOutcome } from './executor-registry';
import { createGateExecutor } from './executors/gate';
import { httpExecutor } from './executors/http';
import { stateExecutor } from './executors/state';
import { transformExecutor } from './executors/transform';
import { resetGateWaitersForTests } from './gate-waiters';
import {
  cancelWorkflowRun,
  decideWorkflowGate,
  forgetInFlightForTests,
  resumeWorkflowRun,
  runLocksSizeForTests,
  startWorkflowRun,
  type EngineDeps,
} from './workflow-engine';

/**
 * The engine's own tests run against fake executors and a fake clock — no
 * sockets, no 120-second waits. `http.test.ts` covers the real HTTP path
 * against Theme D's demo API.
 */

// --- fixtures ----------------------------------------------------------------

function delayNode(id: string, ms = 0): WorkflowNode {
  return { id, label: id, x: 0, y: 0, kind: 'delay', config: { ms } };
}

function conditionNode(id: string, left: string, right: string): WorkflowNode {
  return { id, label: id, x: 0, y: 0, kind: 'condition', config: { left, op: 'eq', right } };
}

function workflow(nodes: WorkflowNode[], edges: [string, string][]): Workflow {
  return {
    id: 'w1',
    name: 'Test',
    nodes,
    edges: edges.map(([from, to], i) => ({ id: `e${i}`, from, to })),
    createdAt: 1,
    updatedAt: 1,
  };
}

/** A store that records every write, so a dropped one is visible. */
function makeStore() {
  const runs = new Map<string, WorkflowRun>();
  let writes = 0;
  return {
    writes: () => writes,
    get: (id: string) => runs.get(id),
    saveRun: async (run: WorkflowRun) => {
      writes += 1;
      // Deep-copied on the way in AND out: a store that hands back the same
      // object reference would hide exactly the read-modify-write race these
      // tests exist to catch.
      runs.set(run.id, structuredClone(run));
    },
    getRun: async (runId: string) => {
      const run = runs.get(runId);
      return run ? structuredClone(run) : null;
    },
  };
}

type Recorder = { started: string[]; settled: string[] };

/**
 * A registry whose every kind answers from one scripted table, so a test says
 * what each node does by id rather than by node kind.
 */
function fakeRegistry(
  script: Record<string, () => Promise<NodeOutcome>>,
  recorder: Recorder,
): ExecutorRegistry {
  const executor: NodeExecutor = async (node, context) => {
    recorder.started.push(node.id);
    const run = script[node.id] ?? (async () => ({ ok: true, output: { id: node.id } }));
    const outcome = await run();
    if (context.signal.cancelled()) return { ok: false, error: 'Cancelled.' };
    recorder.settled.push(node.id);
    return outcome;
  };
  return {
    http: executor,
    transform: executor,
    condition: executor,
    delay: executor,
    note: executor,
    agent: executor,
    script: executor,
    // A join never reaches an executor (it settles inline in the driver) —
    // included only so this fixture registry satisfies `ExecutorRegistry`'s
    // exhaustive `Record`.
    join: executor,
    gate: executor,
    router: executor,
    verify: executor,
    trigger: executor,
    state: executor,
    frame: executor,
    policy: executor,
    'ai-prompt': executor,
    'ai-extract': executor,
    assert: executor,
    fail: executor,
    command: executor,
    'read-file': executor,
    'git-status': executor,
    'forge-comment': executor,
    'forge-issue': executor,
    'set-fields': executor,
    'json-extract': executor,
    coalesce: executor,
    notify: executor,
    'write-file': executor,
    clipboard: executor,
  };
}

function deps(store: ReturnType<typeof makeStore>, over: Partial<EngineDeps> = {}): EngineDeps {
  return {
    saveRun: store.saveRun,
    getRun: store.getRun,
    emitChanged: () => {},
    ...over,
  };
}

async function settle(): Promise<void> {
  // Two macrotask turns: enough for a run whose executors resolve immediately.
  for (let i = 0; i < 40; i += 1) await new Promise((resolve) => setTimeout(resolve, 1));
}

beforeEach(async () => {
  // A prior test may not await its run to the end; give its lock a few turns to drain
  // (under CI load the drain can land after the next beforeEach has started).
  for (let i = 0; i < 200 && runLocksSizeForTests() > 0; i += 1) await new Promise((r) => setTimeout(r, 5));
  expect(runLocksSizeForTests()).toBe(0);
  resetGateWaitersForTests();
});

// --- the tests ---------------------------------------------------------------

describe('graph traversal', () => {
  it('joins a diamond — the join node runs once, after both branches', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow(
      [delayNode('a'), delayNode('b'), delayNode('c'), delayNode('d')],
      [
        ['a', 'b'],
        ['a', 'c'],
        ['b', 'd'],
        ['c', 'd'],
      ],
    );

    const started = await startWorkflowRun(w, deps(store, { executors: fakeRegistry({}, recorder) }));
    expect(started.ok).toBe(true);
    await settle();

    expect(recorder.started.filter((id) => id === 'd')).toHaveLength(1);
    expect(recorder.started.indexOf('d')).toBeGreaterThan(recorder.settled.indexOf('b'));
    expect(recorder.started.indexOf('d')).toBeGreaterThan(recorder.settled.indexOf('c'));

    const run = store.get(started.ok ? started.value.id : '')!;
    expect(run.status).toBe('completed');
    expect(run.nodes.every((n) => n.status === 'succeeded')).toBe(true);
  });

  it('runs independent branches in parallel', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    let concurrent = 0;
    let peak = 0;
    const hold = async (): Promise<NodeOutcome> => {
      concurrent += 1;
      peak = Math.max(peak, concurrent);
      await new Promise((resolve) => setTimeout(resolve, 5));
      concurrent -= 1;
      return { ok: true, output: {} };
    };
    const w = workflow([delayNode('a'), delayNode('b'), delayNode('c')], []);

    await startWorkflowRun(
      w,
      deps(store, { executors: fakeRegistry({ a: hold, b: hold, c: hold }, recorder) }),
    );
    await settle();
    expect(peak).toBeGreaterThan(1);
  });

  it('caps in-flight nodes at four, however wide the fan-out', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    let concurrent = 0;
    let peak = 0;
    const hold = async (): Promise<NodeOutcome> => {
      concurrent += 1;
      peak = Math.max(peak, concurrent);
      await new Promise((resolve) => setTimeout(resolve, 5));
      concurrent -= 1;
      return { ok: true, output: {} };
    };
    const ids = Array.from({ length: 12 }, (_, i) => `n${i}`);
    const script = Object.fromEntries(ids.map((id) => [id, hold]));

    await startWorkflowRun(
      workflow(ids.map((id) => delayNode(id)), []),
      deps(store, { executors: fakeRegistry(script, recorder) }),
    );
    await settle();
    expect(peak).toBeLessThanOrEqual(4);
    expect(recorder.settled).toHaveLength(12);
  });

  it('rejects a cycle before anything runs, naming the edge', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow(
      [delayNode('a'), delayNode('b')],
      [
        ['a', 'b'],
        ['b', 'a'],
      ],
    );

    const result = await startWorkflowRun(w, deps(store, { executors: fakeRegistry({}, recorder) }));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.kind === 'error' && result.message).toContain('cycle');
    // Not a hang, and not a half-started run.
    expect(recorder.started).toEqual([]);
    expect(store.writes()).toBe(0);
  });
});

describe('failure propagation', () => {
  it('marks every dependant of a failed node skipped', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow(
      [delayNode('a'), delayNode('b'), delayNode('c'), delayNode('d')],
      [
        ['a', 'b'],
        ['b', 'c'],
        ['a', 'd'],
      ],
    );

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry({ b: async () => ({ ok: false, error: 'boom' }) }, recorder),
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.a!.status).toBe('succeeded');
    expect(byId.b!.status).toBe('failed');
    expect(byId.c!.status).toBe('skipped');
    // `d` is on the other branch and unaffected — a failure skips dependants,
    // not the whole run.
    expect(byId.d!.status).toBe('succeeded');
    expect(run.status).toBe('failed');
    expect(recorder.started).not.toContain('c');
  });

  it('a false condition gates downstream without claiming it did not run', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow([conditionNode('gate', 'a', 'b'), delayNode('after')], [['gate', 'after']]);

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry(
          { gate: async () => ({ ok: true, output: { passed: false }, port: 'false' }) },
          recorder,
        ),
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const gate = run.nodes.find((n) => n.nodeId === 'gate')!;
    const after = run.nodes.find((n) => n.nodeId === 'after')!;
    expect(gate.status).toBe('succeeded');
    expect(gate.settledPort).toBe('false');
    expect(after.status).toBe('skipped');
    expect(after.error).toContain('true');
    // Nothing failed, so the run completed — a branch that did not apply is
    // not a broken run.
    expect(run.status).toBe('completed');
  });

  it('treats an executor that throws as a failure rather than taking main down', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const started = await startWorkflowRun(
      workflow([delayNode('a')], []),
      deps(store, {
        executors: fakeRegistry(
          {
            a: async () => {
              throw new Error('executor bug');
            },
          },
          recorder,
        ),
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    expect(run.nodes[0]!.status).toBe('failed');
    expect(run.nodes[0]!.error).toContain('Executor error: executor bug');
  });
});

describe('timeouts', () => {
  it('times a hung node out without blocking its siblings', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const never = () => new Promise<NodeOutcome>(() => {});
    const w = workflow([delayNode('hung'), delayNode('fine')], []);

    // The injected clock is what makes the 120-second default testable in
    // milliseconds — no fake timers, which fight real promise scheduling.
    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry({ hung: never }, recorder),
        clock: {
          now: () => Date.now(),
          setTimeout: (fn, _ms) => {
            const timer = setTimeout(fn, 20);
            timer.unref?.();
            return timer;
          },
          clearTimeout: ((handle: never) => clearTimeout(handle)) as never,
        },
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.hung!.status).toBe('timeout');
    expect(byId.hung!.error).toBe('Timed out.');
    expect(byId.fine!.status).toBe('succeeded');
    expect(run.status).toBe('failed');
  });

  it("uses deps.defaultTimeoutMs (Theme I's settings page) for a node with no override of its own", async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow([delayNode('a')], []);
    const seenDeadlines: number[] = [];

    await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry({}, recorder),
        defaultTimeoutMs: 5_000,
        clock: {
          now: () => Date.now(),
          setTimeout: (fn, ms) => {
            seenDeadlines.push(ms);
            const timer = setTimeout(fn, 0);
            timer.unref?.();
            return timer;
          },
          clearTimeout: ((handle: never) => clearTimeout(handle)) as never,
        },
      }),
    );
    await settle();

    expect(seenDeadlines).toEqual([5_000]);
  });

  it('gives a step that runs an agent hours, whatever the default is', async () => {
    const seen: Record<string, number> = {};
    const record: NodeExecutor = async (node, context) => {
      seen[node.id] = context.timeoutMs;
      return { ok: true, output: {} };
    };
    const at = { x: 0, y: 0 };
    const w = workflow(
      [
        { id: 'work', label: 'Work', ...at, kind: 'agent', config: { agentId: 'claude', prompt: 'x' } },
        { id: 'check', label: 'Check', ...at, kind: 'verify', config: { check: 'agent', agentId: 'claude', prompt: 'x' } },
        delayNode('wait'),
      ],
      [],
    );
    await startWorkflowRun(
      w,
      deps(makeStore(), {
        executors: { ...fakeRegistry({}, { started: [], settled: [] }), agent: record, verify: record, delay: record },
        defaultTimeoutMs: 5_000,
      }),
    );
    await settle();
    expect(seen).toEqual({ work: 21_600_000, check: 21_600_000, wait: 5_000 });
  });
});

describe('cancellation', () => {
  it('leaves zero nodes pending and zero running', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const slow = () => new Promise<NodeOutcome>((resolve) => {
      const timer = setTimeout(() => resolve({ ok: true, output: {} }), 300);
      timer.unref?.();
    });
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const w = workflow(
      ids.map((id) => delayNode(id)),
      [
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'd'],
        ['d', 'e'],
      ],
    );

    const started = await startWorkflowRun(
      w,
      deps(store, { executors: fakeRegistry(Object.fromEntries(ids.map((i) => [i, slow])), recorder) }),
    );
    expect(started.ok).toBe(true);
    const runId = started.ok ? started.value.id : '';

    await new Promise((resolve) => setTimeout(resolve, 20));
    const cancelled = await cancelWorkflowRun(runId, deps(store));
    expect(cancelled.ok).toBe(true);

    const run = store.get(runId)!;
    expect(run.status).toBe('cancelled');
    expect(run.nodes.filter((n) => n.status === 'pending')).toHaveLength(0);
    expect(run.nodes.filter((n) => n.status === 'running')).toHaveLength(0);
    expect(run.endedAt).toBeDefined();
  });

  it('refuses to cancel a run that already finished', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const started = await startWorkflowRun(
      workflow([delayNode('a')], []),
      deps(store, { executors: fakeRegistry({}, recorder) }),
    );
    await settle();
    const result = await cancelWorkflowRun(started.ok ? started.value.id : '', deps(store));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.kind === 'error' && result.message).toContain('already finished');
  });
});

describe('the per-run lock', () => {
  it('does not drop a write when twenty nodes settle at once', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const ids = Array.from({ length: 20 }, (_, i) => `n${i}`);
    // Every node settles on the same turn — the read-modify-write race that
    // `withRunLock` exists to serialise. Without the lock, later settles read a
    // stale run and the recorded outcomes come up short.
    const script = Object.fromEntries(
      ids.map((id) => [id, async (): Promise<NodeOutcome> => ({ ok: true, output: { id } })]),
    );

    const started = await startWorkflowRun(
      workflow(ids.map((id) => delayNode(id)), []),
      deps(store, { executors: fakeRegistry(script, recorder) }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    expect(run.nodes.filter((n) => n.status === 'succeeded')).toHaveLength(20);
    expect(run.nodes.filter((n) => n.output !== undefined)).toHaveLength(20);
  });

  it('holds no lock entries once a run reaches a terminal state', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    await startWorkflowRun(
      workflow([delayNode('a'), delayNode('b')], [['a', 'b']]),
      deps(store, { executors: fakeRegistry({}, recorder) }),
    );
    await settle();
    // The leak the councils original would have had without `evictIfCurrent`:
    // one map entry per run, for the life of the process.
    expect(runLocksSizeForTests()).toBe(0);
  });
});

describe('the frozen snapshot', () => {
  it('executes the graph as it was at run start, not as it is now', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow([delayNode('a'), delayNode('b')], [['a', 'b']]);

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry(
          { a: async () => new Promise((r) => setTimeout(() => r({ ok: true, output: {} }), 15)) },
          recorder,
        ),
      }),
    );
    // Editing the live workflow mid-run must not reach the run.
    w.nodes.push(delayNode('c'));
    w.edges.push({ id: 'e9', from: 'b', to: 'c' });
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    expect(run.nodes.map((n) => n.nodeId)).toEqual(['a', 'b']);
    expect(recorder.started).not.toContain('c');
  });

  it('persists the run before the first node launches', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const started = await startWorkflowRun(
      workflow([delayNode('a')], []),
      deps(store, { executors: fakeRegistry({}, recorder) }),
    );
    expect(started.ok).toBe(true);
    // Written and readable the moment `startWorkflowRun` resolves — a settle
    // that landed first would otherwise have nowhere to write.
    expect(store.get(started.ok ? started.value.id : '')).toBeDefined();
  });

  it('leaves notes out of the run entirely', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const started = await startWorkflowRun(
      workflow(
        [delayNode('a'), { id: 'n', label: 'Why', x: 0, y: 0, kind: 'note', config: { text: '' } }],
        [],
      ),
      deps(store, { executors: fakeRegistry({}, recorder) }),
    );
    await settle();
    const run = store.get(started.ok ? started.value.id : '')!;
    expect(run.nodes.map((n) => n.nodeId)).toEqual(['a']);
  });
});

describe('validation', () => {
  it('refuses to start an invalid workflow, quoting the issue', async () => {
    const store = makeStore();
    const invalid: Workflow = {
      ...workflow([], []),
      nodes: [
        { id: 'h', label: 'Fetch', x: 0, y: 0, kind: 'http', config: { method: 'GET', url: '', headers: {}, params: {}, queryShaped: false } },
      ],
    };
    const result = await startWorkflowRun(invalid, deps(store));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.kind === 'error' && result.message).toContain('has no URL');
    expect(store.writes()).toBe(0);
  });
});

describe('upstream outputs', () => {
  it('hands a node every ancestor output, keyed by node id', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    let seen: Record<string, unknown> | null = null;
    const capture: NodeExecutor = async (_node, context) => {
      seen = context.upstream;
      return { ok: true, output: {} };
    };
    const registry = fakeRegistry(
      { a: async () => ({ ok: true, output: { token: 'abc' } }) },
      recorder,
    );

    const started = await startWorkflowRun(
      workflow(
        [
          delayNode('a'),
          { id: 'b', label: 'b', x: 0, y: 0, kind: 'transform', config: { picks: [{ from: 'a.token', to: 't' }] } },
        ],
        [['a', 'b']],
      ),
      // Only the `transform` kind captures, so `a` still runs the scripted
      // executor and `b` sees what `a` produced.
      deps(store, { executors: { ...registry, transform: capture } }),
    );
    expect(started.ok).toBe(true);
    await settle();

    expect(seen).toEqual({ a: { token: 'abc' }, state: {} });
  });

  it('reads upstream fresh, so a node that waited sees what landed while it waited', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    let seen: Record<string, unknown> | null = null;
    const capture: NodeExecutor = async (_node, context) => {
      seen = context.upstream;
      return { ok: true, output: {} };
    };
    const registry = fakeRegistry(
      {
        a: async () => ({ ok: true, output: { first: 1 } }),
        // `b` finishes late, after `c` has already been waiting on the join.
        b: () =>
          new Promise((resolve) => {
            const timer = setTimeout(() => resolve({ ok: true, output: { second: 2 } }), 15);
            timer.unref?.();
          }),
      },
      recorder,
    );

    const started = await startWorkflowRun(
      workflow(
        [
          delayNode('a'),
          delayNode('b'),
          { id: 'c', label: 'c', x: 0, y: 0, kind: 'transform', config: { picks: [{ from: 'a.first', to: 'f' }] } },
        ],
        [
          ['a', 'c'],
          ['b', 'c'],
        ],
      ),
      deps(store, { executors: { ...registry, transform: capture } }),
    );
    expect(started.ok).toBe(true);
    await settle();

    expect(seen).toEqual({ a: { first: 1 }, b: { second: 2 }, state: {} });
  });
});

describe('the terminal write', () => {
  it('still closes the run out when the driver throws mid-flight', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    let throwOnce = false;
    const brittle: EngineDeps = {
      ...deps(store, { executors: fakeRegistry({}, recorder) }),
      getRun: async (runId) => {
        if (throwOnce) {
          throwOnce = false;
          throw new Error('read failed');
        }
        return store.getRun(runId);
      },
    };

    const started = await startWorkflowRun(
      workflow([delayNode('a'), delayNode('b')], [['a', 'b']]),
      brittle,
    );
    expect(started.ok).toBe(true);
    throwOnce = true;
    await settle();

    /*
      Whatever broke, the run must not be left `running` with nobody left to
      advance it — the next launch would otherwise "finalise" it as interrupted,
      which is a lie about what happened. The write itself is not what this
      guards: the real stores swallow their own errors, so `saveRun` does not
      throw. What can throw is the driver's own read-modify-write.
    */
    const run = store.get(started.ok ? started.value.id : '')!;
    expect(run.status).toBe('failed');
    expect(run.error).toBe('read failed');
    expect(run.endedAt).toBeDefined();
    expect(run.nodes.every((node) => node.status !== 'pending' && node.status !== 'running')).toBe(
      true,
    );
    expect(runLocksSizeForTests()).toBe(0);
  });

  it('records an executor-reported timeout as `timeout`, with its own message', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const started = await startWorkflowRun(
      workflow([delayNode('a')], []),
      deps(store, {
        executors: fakeRegistry(
          { a: async () => ({ ok: false, error: 'Timed out after 5000 ms.', timedOut: true }) },
          recorder,
        ),
      }),
    );
    await settle();

    const node = store.get(started.ok ? started.value.id : '')!.nodes[0]!;
    expect(node.status).toBe('timeout');
    expect(node.error).toBe('Timed out after 5000 ms.');
  });
});

describe('the skip cascade, regardless of node array order', () => {
  // `workflow.nodes` order is drop order on the canvas, so a user who places
  // C, then B, then A and wires a→b→c produces exactly this array. A cascade
  // that is one pass in array order marks `b` skipped, writes that into the
  // status map, and then finds `c` eligible — because `skipped` is terminal —
  // so `c` RUNS under a failed grandparent. If `c` is an http node that is a
  // real request that should never have been sent.
  it.each([
    ['a,b,c', ['a', 'b', 'c']],
    ['c,b,a', ['c', 'b', 'a']],
    ['b,c,a', ['b', 'c', 'a']],
  ])('skips a grandchild of a failed node with node order %s', async (_label, order) => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow(
      order.map((id) => delayNode(id)),
      [
        ['a', 'b'],
        ['b', 'c'],
      ],
    );

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry({ a: async () => ({ ok: false, error: 'boom' }) }, recorder),
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.a!.status).toBe('failed');
    expect(byId.b!.status).toBe('skipped');
    expect(byId.c!.status).toBe('skipped');
    expect(recorder.started).toEqual(['a']);
  });

  it('skips a grandchild behind a false condition whatever the node order', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow(
      [delayNode('c'), delayNode('b'), conditionNode('gate', 'x', 'y')],
      [
        ['gate', 'b'],
        ['b', 'c'],
      ],
    );

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry(
          { gate: async () => ({ ok: true, output: { passed: false }, port: 'false' }) },
          recorder,
        ),
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.b!.status).toBe('skipped');
    expect(byId.c!.status).toBe('skipped');
    expect(recorder.started).toEqual(['gate']);
  });
});

describe('upstream is ancestry, not whatever settled', () => {
  it('does not hand a node the output of an unconnected branch', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    let seen: Record<string, unknown> | null = null;
    const capture: NodeExecutor = async (_node, context) => {
      seen = context.upstream;
      return { ok: true, output: {} };
    };
    const registry = fakeRegistry(
      {
        a: async () => ({ ok: true, output: { from: 'a' } }),
        // `b` settles fast, so with a scheduling-dependent "every settled
        // output" upstream it would be visible to `d` — coupling two branches
        // the graph never connected, and doing so only sometimes.
        b: async () => ({ ok: true, output: { from: 'b' } }),
        c: () =>
          new Promise((resolve) => {
            const timer = setTimeout(() => resolve({ ok: true, output: { from: 'c' } }), 15);
            timer.unref?.();
          }),
      },
      recorder,
    );

    const started = await startWorkflowRun(
      workflow(
        [
          delayNode('a'),
          delayNode('b'),
          delayNode('c'),
          { id: 'd', label: 'd', x: 0, y: 0, kind: 'transform', config: { picks: [{ from: 'c.from', to: 'f' }] } },
        ],
        [
          ['a', 'b'],
          ['c', 'd'],
        ],
      ),
      deps(store, { executors: { ...registry, transform: capture } }),
    );
    expect(started.ok).toBe(true);
    await settle();

    // Only `c`, `d`'s single ancestor. Not `a` and not `b`.
    expect(seen).toEqual({ c: { from: 'c' }, state: {} });
  });

  it('hands a node every ancestor, not just its direct parents', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    let seen: Record<string, unknown> | null = null;
    const capture: NodeExecutor = async (_node, context) => {
      seen = context.upstream;
      return { ok: true, output: {} };
    };
    const registry = fakeRegistry(
      {
        a: async () => ({ ok: true, output: { from: 'a' } }),
        b: async () => ({ ok: true, output: { from: 'b' } }),
      },
      recorder,
    );

    const started = await startWorkflowRun(
      workflow(
        [
          delayNode('a'),
          delayNode('b'),
          { id: 'c', label: 'c', x: 0, y: 0, kind: 'transform', config: { picks: [{ from: 'a.from', to: 'f' }] } },
        ],
        [
          ['a', 'b'],
          ['b', 'c'],
        ],
      ),
      deps(store, { executors: { ...registry, transform: capture } }),
    );
    expect(started.ok).toBe(true);
    await settle();

    // A grandparent is still upstream — `{{a.from}}` two hops down must work.
    expect(seen).toEqual({ a: { from: 'a' }, b: { from: 'b' }, state: {} });
  });
});

// --- Theme B: join, routing, the error port ----------------------------------

function joinNode(id: string, mode: 'all' | 'any' | 'allSettled', inputs: number): WorkflowNode {
  return { id, label: id, x: 0, y: 0, kind: 'join', config: { mode, inputs } };
}

function transformNode(id: string, from: string, to: string): WorkflowNode {
  return { id, label: id, x: 0, y: 0, kind: 'transform', config: { picks: [{ from, to }] } };
}

/** A raw `Workflow` builder for tests that need explicit `toPort`/`fromPort`/`kind` on edges. */
function typedWorkflow(nodes: WorkflowNode[], edges: WorkflowEdge[]): Workflow {
  return { id: 'w1', name: 'Test', nodes, edges, createdAt: 1, updatedAt: 1 };
}

describe('join (Theme B)', () => {
  it("mode 'all' waits for every input and joins their outputs in port order", async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = typedWorkflow(
      [delayNode('a'), delayNode('b'), joinNode('j', 'all', 2)],
      [
        { id: 'e1', from: 'a', to: 'j', toPort: 'in-1' },
        { id: 'e2', from: 'b', to: 'j', toPort: 'in-2' },
      ],
    );

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry(
          { a: async () => ({ ok: true, output: { id: 'a' } }), b: async () => ({ ok: true, output: { id: 'b' } }) },
          recorder,
        ),
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const j = run.nodes.find((n) => n.nodeId === 'j')!;
    expect(j.status).toBe('succeeded');
    expect(j.settledPort).toBe('out');
    expect(j.output).toEqual({ results: [{ id: 'a' }, { id: 'b' }] });
    expect(run.status).toBe('completed');
  });

  it("mode 'all' fails, with an error naming the input that was not taken, if any input fails", async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = typedWorkflow(
      [delayNode('a'), delayNode('b'), joinNode('j', 'all', 2), delayNode('after')],
      [
        { id: 'e1', from: 'a', to: 'j', toPort: 'in-1' },
        { id: 'e2', from: 'b', to: 'j', toPort: 'in-2' },
        { id: 'e3', from: 'j', to: 'after' },
      ],
    );

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry(
          {
            a: async () => ({ ok: true, output: { id: 'a' } }),
            b: async () => ({ ok: false, error: 'boom' }),
          },
          recorder,
        ),
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.j!.status).toBe('failed');
    expect(byId.j!.error).toContain('in-2');
    // No error edge wired off `j`, so the legacy cascade applies to its own
    // dependants exactly as it does for any other failed node.
    expect(byId.after!.status).toBe('skipped');
  });

  it("mode 'any' settles the instant one input is taken — the slower sibling keeps running, uncancelled", async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = typedWorkflow(
      [delayNode('fast'), delayNode('slow'), joinNode('j', 'any', 2)],
      [
        { id: 'e1', from: 'fast', to: 'j', toPort: 'in-1' },
        { id: 'e2', from: 'slow', to: 'j', toPort: 'in-2' },
      ],
    );

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry(
          {
            fast: async () => ({ ok: true, output: { id: 'fast' } }),
            slow: () =>
              new Promise((resolve) => {
                const timer = setTimeout(() => resolve({ ok: true, output: { id: 'slow' } }), 15);
                timer.unref?.();
              }),
          },
          recorder,
        ),
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.j!.status).toBe('succeeded');
    expect(byId.j!.output).toEqual({ result: { id: 'fast' }, from: 'fast' });
    // Nothing cancels the sibling — it ran to its own real completion.
    expect(byId.slow!.status).toBe('succeeded');
  });

  it("mode 'allSettled' always waits for every input and always succeeds, splitting fulfilled/rejected", async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = typedWorkflow(
      [delayNode('a'), delayNode('b'), joinNode('j', 'allSettled', 2)],
      [
        { id: 'e1', from: 'a', to: 'j', toPort: 'in-1' },
        { id: 'e2', from: 'b', to: 'j', toPort: 'in-2' },
      ],
    );

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry(
          {
            a: async () => ({ ok: true, output: { id: 'a' } }),
            b: async () => ({ ok: false, error: 'boom' }),
          },
          recorder,
        ),
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const j = run.nodes.find((n) => n.nodeId === 'j')!;
    expect(j.status).toBe('succeeded');
    expect(j.output).toEqual({ fulfilled: [{ id: 'a' }], rejected: [{ nodeId: 'b', portId: 'in-2' }] });
  });

  it('names the node with a join that has nothing wired to it', async () => {
    const store = makeStore();
    const w = typedWorkflow([joinNode('j', 'all', 2)], []);
    const result = await startWorkflowRun(w, deps(store));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.kind === 'error' && result.message).toContain('nothing to join');
  });
});

describe('the error port (Theme B)', () => {
  it('routes a failed node through its wired error edge instead of skipping the dependant', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    let seen: Record<string, unknown> | null = null;
    const capture: NodeExecutor = async (_node, context) => {
      seen = context.upstream;
      return { ok: true, output: {} };
    };
    const w = typedWorkflow(
      [delayNode('a'), transformNode('recover', 'a.message', 'm')],
      [{ id: 'e1', from: 'a', to: 'recover', fromPort: 'error', toPort: 'in', kind: 'error' }],
    );

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: {
          ...fakeRegistry({ a: async () => ({ ok: false, error: 'boom' }) }, recorder),
          transform: capture,
        },
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.a!.status).toBe('failed');
    expect(byId.a!.settledPort).toBe('error');
    expect(byId.a!.output).toEqual({ message: 'boom', status: 500 });
    // The recovery node actually ran — not skipped — and its upstream carries
    // the failure's own `{message, status}` error-port payload.
    expect(byId.recover!.status).toBe('succeeded');
    expect(seen).toEqual({ a: { message: 'boom', status: 500 }, state: {} });
  });

  it('still cascades the legacy way when a failed node has no wired error edge', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow([delayNode('a'), delayNode('b')], [['a', 'b']]);

    const started = await startWorkflowRun(
      w,
      deps(store, { executors: fakeRegistry({ a: async () => ({ ok: false, error: 'boom' }) }, recorder) }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.a!.settledPort).toBeUndefined();
    expect(byId.b!.status).toBe('skipped');
  });

  it("only a true/false branch that actually fired runs — the other is skipped, not silently run", async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = typedWorkflow(
      [conditionNode('gate', 'x', 'y'), delayNode('onTrue'), delayNode('onFalse')],
      [
        { id: 'e1', from: 'gate', to: 'onTrue', fromPort: 'true', kind: 'conditional' },
        { id: 'e2', from: 'gate', to: 'onFalse', fromPort: 'false', kind: 'conditional' },
      ],
    );

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry({ gate: async () => ({ ok: true, output: { passed: true }, port: 'true' }) }, recorder),
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.onTrue!.status).toBe('succeeded');
    expect(byId.onFalse!.status).toBe('skipped');
    expect(byId.onFalse!.error).toContain('false');
    expect(recorder.started).toEqual(['gate', 'onTrue']);
  });
});

// --- Phase 97 Theme C: controlled cycles --------------------------------------

describe('controlled cycles (Theme C)', () => {
  /**
   * build -> verify -> decide -[true]-> done
   *                       \-[loop,false]-> build
   *                        \-[exhausted]-> gate
   *
   * `decide`'s own script controls which port it settles on (Theme B's
   * `NodeOutcome.port`) — the fake registry bypasses the real `condition`
   * executor entirely, so a test script returning `port: 'false'` IS "the
   * predicate failed", exactly like `conditionExecutor` itself would report.
   */
  function loopWorkflow(loopOver: Partial<WorkflowLoopConfig> = {}): Workflow {
    return {
      id: 'w1',
      name: 'Loop',
      nodes: [
        delayNode('build'),
        delayNode('verify'),
        conditionNode('decide', '{{verify.passed}}', 'true'),
        delayNode('done'),
        delayNode('gate'),
      ],
      edges: [
        { id: 'e1', from: 'build', to: 'verify' },
        { id: 'e2', from: 'verify', to: 'decide' },
        { id: 'e3', from: 'decide', to: 'done', fromPort: 'true', kind: 'conditional' },
        {
          id: 'loop1',
          from: 'decide',
          to: 'build',
          fromPort: 'false',
          kind: 'loop',
          loop: { maxIterations: 3, budgetMs: 3_600_000, ...loopOver },
        },
        { id: 'e4', from: 'decide', to: 'gate', fromPort: 'exhausted', toPort: 'in', kind: 'conditional' },
      ],
      createdAt: 1,
      updatedAt: 1,
    };
  }

  it('passes on attempt 2: build/verify/decide each run twice, done runs once, gate never runs', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    let decideCalls = 0;
    const script: Record<string, () => Promise<NodeOutcome>> = {
      decide: async () => {
        decideCalls += 1;
        return decideCalls === 1
          ? { ok: true, output: { passed: false }, port: 'false' }
          : { ok: true, output: { passed: true }, port: 'true' };
      },
    };

    const started = await startWorkflowRun(loopWorkflow(), deps(store, { executors: fakeRegistry(script, recorder) }));
    expect(started.ok).toBe(true);
    await settle();

    expect(recorder.started.filter((id) => id === 'build')).toHaveLength(2);
    expect(recorder.started.filter((id) => id === 'verify')).toHaveLength(2);
    expect(recorder.started.filter((id) => id === 'decide')).toHaveLength(2);
    expect(recorder.started.filter((id) => id === 'done')).toHaveLength(1);
    expect(recorder.started.filter((id) => id === 'gate')).toHaveLength(0);

    const run = store.get(started.ok ? started.value.id : '')!;
    expect(run.status).toBe('completed');
    expect(run.nodes.find((n) => n.nodeId === 'done')?.status).toBe('succeeded');
    expect(run.nodes.find((n) => n.nodeId === 'gate')?.status).toBe('skipped');
  });

  it('terminates at maxIterations, taking the exhausted port instead of looping forever', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const script: Record<string, () => Promise<NodeOutcome>> = {
      // Always "fails" — never converges on its own.
      decide: async () => ({ ok: true, output: { passed: false }, port: 'false' }),
    };

    const started = await startWorkflowRun(
      loopWorkflow({ maxIterations: 2 }),
      deps(store, { executors: fakeRegistry(script, recorder) }),
    );
    expect(started.ok).toBe(true);
    await settle();

    // Exactly maxIterations (2) passes through the body — the loop does not
    // run forever even though `decide` never once "passes".
    expect(recorder.started.filter((id) => id === 'build')).toHaveLength(2);
    expect(recorder.started.filter((id) => id === 'decide')).toHaveLength(2);
    expect(recorder.started.filter((id) => id === 'gate')).toHaveLength(1);
    expect(recorder.started.filter((id) => id === 'done')).toHaveLength(0);

    const run = store.get(started.ok ? started.value.id : '')!;
    const decideRecords = run.nodes.filter((n) => n.nodeId === 'decide');
    const lastDecide = decideRecords[decideRecords.length - 1]!;
    expect(lastDecide.loopExit).toBe('max-iterations');
    expect(lastDecide.settledPort).toBe('exhausted');
    expect(run.loopStates).toHaveLength(1);
    expect(run.loopStates![0]!.exitReason).toBe('max-iterations');
    expect(run.nodes.find((n) => n.nodeId === 'gate')?.status).toBe('succeeded');
    expect(run.nodes.find((n) => n.nodeId === 'done')?.status).toBe('skipped');
  });

  it('stops on budget with an injected clock, even under maxIterations', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const script: Record<string, () => Promise<NodeOutcome>> = {
      decide: async () => ({ ok: true, output: { passed: false }, port: 'false' }),
    };
    // Every `now()` call jumps 1s forward — the second settle of `decide`
    // sees far more than `budgetMs` elapsed since the loop's own start.
    let tick = 0;
    const started = await startWorkflowRun(
      loopWorkflow({ maxIterations: 10, budgetMs: 50 }),
      deps(store, {
        executors: fakeRegistry(script, recorder),
        clock: {
          now: () => {
            tick += 1000;
            return tick;
          },
          setTimeout: (fn, _ms) => {
            const timer = setTimeout(fn, 0);
            timer.unref?.();
            return timer;
          },
          clearTimeout: ((handle: never) => clearTimeout(handle)) as never,
        },
      }),
    );
    expect(started.ok).toBe(true);
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    expect(run.loopStates).toHaveLength(1);
    expect(run.loopStates![0]!.exitReason).toBe('budget');
    expect(run.nodes.find((n) => n.nodeId === 'gate')?.status).toBe('succeeded');
    // Stopped well short of the 10-iteration cap.
    expect(recorder.started.filter((id) => id === 'decide').length).toBeLessThan(10);
  });

  it('converges on a repeated dry-rounds key rather than looping forever, taking the alternate (non-exhausted) port', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const script: Record<string, () => Promise<NodeOutcome>> = {
      // Always "rejects", and always the SAME idea — nothing new is ever produced.
      decide: async () => ({ ok: true, output: { passed: false, idea: { id: 'x1' } }, port: 'false' }),
    };

    const started = await startWorkflowRun(
      loopWorkflow({
        maxIterations: 20,
        convergence: { kind: 'dry-rounds', rounds: 2, keyPath: 'idea.id' },
      }),
      deps(store, { executors: fakeRegistry(script, recorder) }),
    );
    expect(started.ok).toBe(true);
    await settle();

    // Round 1 (fresh key) + 2 repeats to reach a dryStreak of `rounds` (2).
    expect(recorder.started.filter((id) => id === 'decide')).toHaveLength(3);

    const run = store.get(started.ok ? started.value.id : '')!;
    expect(run.status).toBe('completed');
    expect(run.loopStates).toHaveLength(1);
    expect(run.loopStates![0]!.exitReason).toBe('converged');
    const decideRecords = run.nodes.filter((n) => n.nodeId === 'decide');
    expect(decideRecords[decideRecords.length - 1]!.loopExit).toBe('converged');
    // `decide`'s single non-loop, non-error out-port is `true` — converged
    // takes that (not `exhausted`), so `done` runs and `gate` does not.
    expect(run.nodes.find((n) => n.nodeId === 'done')?.status).toBe('succeeded');
    expect(run.nodes.find((n) => n.nodeId === 'gate')?.status).toBe('skipped');
  });

  it('cancels mid-iteration: no node left pending or running, and the open loop is marked cancelled', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const slow = () =>
      new Promise<NodeOutcome>((resolve) => {
        const timer = setTimeout(() => resolve({ ok: true, output: {} }), 300);
        timer.unref?.();
      });
    const script: Record<string, () => Promise<NodeOutcome>> = {
      build: slow,
      decide: async () => ({ ok: true, output: { passed: false }, port: 'false' }),
    };

    const started = await startWorkflowRun(loopWorkflow(), deps(store, { executors: fakeRegistry(script, recorder) }));
    expect(started.ok).toBe(true);
    const runId = started.ok ? started.value.id : '';

    // Let the first pass reach `build` (slow) mid-flight, then cancel.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const cancelled = await cancelWorkflowRun(runId, deps(store));
    expect(cancelled.ok).toBe(true);

    const run = store.get(runId)!;
    expect(run.status).toBe('cancelled');
    expect(run.nodes.filter((n) => n.status === 'pending')).toHaveLength(0);
    expect(run.nodes.filter((n) => n.status === 'running')).toHaveLength(0);
  });

  it('still rejects a cycle made only of non-loop edges', async () => {
    const store = makeStore();
    const w: Workflow = {
      id: 'w3',
      name: 'Bad cycle',
      nodes: [delayNode('a'), delayNode('b'), delayNode('c')],
      edges: [
        { id: 'e1', from: 'a', to: 'b' },
        { id: 'e2', from: 'b', to: 'c' },
        { id: 'e3', from: 'c', to: 'a' }, // no `kind: 'loop'` — a plain data-edge cycle.
      ],
      createdAt: 1,
      updatedAt: 1,
    };
    const started = await startWorkflowRun(w, deps(store, { executors: fakeRegistry({}, { started: [], settled: [] }) }));
    expect(started.ok).toBe(false);
    expect(!started.ok && started.kind === 'error' && started.message).toContain('cycle');
  });
});

describe('a verify node as a loop source (Theme E)', () => {
  /**
   * build -> verify -[loop,fail]-> build
   *              \-[pass]-> done
   *
   * A `verify` node's `'fail'` port is not an executor failure (same as
   * `condition`'s `false`), so it can source a loop edge exactly like the
   * `decide`/`condition` node above does with its `false` port — the only
   * difference this test cares about is that `loop-controller.ts`'s
   * `buildLoopContext` recognises a `verify` node's `'fail'` settle as a
   * loop failure too, and prefers its own evidence `message` over a raw
   * `JSON.stringify` of the whole evidence object.
   */
  it("a verify fail carries its evidence into iteration 2's {{loop.failures}}", async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };

    let verifyCalls = 0;
    const verifyScript = async (): Promise<NodeOutcome> => {
      verifyCalls += 1;
      return verifyCalls === 1
        ? {
            ok: true,
            output: {
              check: 'exit-code',
              passed: 0,
              failed: 1,
              message: 'Exited with code 1.',
              failures: ['Exited with code 1.'],
            },
            port: 'fail',
          }
        : {
            ok: true,
            output: { check: 'exit-code', passed: 1, failed: 0, message: 'Exited with code 0.', failures: [] },
            port: 'pass',
          };
    };

    // `delay` (not `verify`) so this can also stand in for `build` and
    // capture what `runNode` injected under `upstream.loop` for it, without
    // a second fake-registry override just for one node id.
    const capturedLoopContext: unknown[] = [];
    const buildExecutor: NodeExecutor = async (node, context) => {
      // Mirrors `fakeRegistry`'s own started/settled bookkeeping (this
      // replaces its `delay` entry entirely, rather than layering on top of
      // it, so this node id's own recorder pushes have to happen here).
      recorder.started.push(node.id);
      if (node.id === 'build') capturedLoopContext.push(context.upstream['loop']);
      if (context.signal.cancelled()) return { ok: false, error: 'Cancelled.' };
      recorder.settled.push(node.id);
      return { ok: true, output: { id: node.id } };
    };

    const w: Workflow = {
      id: 'w1',
      name: 'Verify loop',
      nodes: [
        delayNode('build'),
        { id: 'verify', label: 'verify', x: 0, y: 0, kind: 'verify', config: { check: 'exit-code', command: 'exit 0', env: {} } },
        delayNode('done'),
      ],
      edges: [
        { id: 'e1', from: 'build', to: 'verify' },
        { id: 'e2', from: 'verify', to: 'done', fromPort: 'pass', kind: 'conditional' },
        {
          id: 'loop1',
          from: 'verify',
          to: 'build',
          fromPort: 'fail',
          kind: 'loop',
          loop: { maxIterations: 3, budgetMs: 3_600_000 },
        },
      ],
      createdAt: 1,
      updatedAt: 1,
    };

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: { ...fakeRegistry({ verify: verifyScript }, recorder), delay: buildExecutor },
      }),
    );
    expect(started.ok).toBe(true);
    await settle();

    expect(recorder.started.filter((id) => id === 'build')).toHaveLength(2);
    expect(recorder.started.filter((id) => id === 'verify')).toHaveLength(2);

    // Iteration 1's `build` runs before the loop edge has ever been taken —
    // no loop state exists for it yet, so `upstream.loop` is unset.
    expect(capturedLoopContext[0]).toBeUndefined();
    // Iteration 2's `build` sees iteration 1's verify failure carried
    // forward, with the verify node's own evidence `message` — not a raw
    // `JSON.stringify` of the whole evidence object.
    expect(capturedLoopContext[1]).toMatchObject({
      iteration: 2,
      failures: [{ iteration: 1, nodeId: 'verify', message: 'Exited with code 1.' }],
    });

    const run = store.get(started.ok ? started.value.id : '')!;
    expect(run.status).toBe('completed');
    expect(run.nodes.find((n) => n.nodeId === 'done')?.status).toBe('succeeded');
    const verifyRecords = run.nodes.filter((n) => n.nodeId === 'verify');
    expect(verifyRecords.map((n) => n.settledPort)).toEqual(['fail', 'pass']);
  });
});

function httpDemoNode(id: string, url = '{{demo.baseUrl}}/items'): WorkflowNode {
  return { id, label: id, x: 0, y: 0, kind: 'http', config: { method: 'GET', url, headers: {}, params: {}, queryShaped: false } };
}

/**
 * `{{demo.baseUrl}}` (Phase 97 Theme M) with the real `httpExecutor` swapped
 * in for the `http` kind — every other kind stays the fake registry, since
 * these two tests are only about the reserved `demo` root the engine injects
 * into `upstream`, not about routing or joins.
 */
describe('demo API interpolation (Phase 97 Theme M)', () => {
  it('resolves {{demo.baseUrl}} against the running demo API', async () => {
    const api: FixtureServer = await startFixtureServer();
    try {
      const store = makeStore();
      const recorder: Recorder = { started: [], settled: [] };
      const w = workflow([httpDemoNode('h')], []);

      const started = await startWorkflowRun(
        w,
        deps(store, { executors: { ...fakeRegistry({}, recorder), http: httpExecutor } }),
      );
      expect(started.ok).toBe(true);
      await settle();

      const run = store.get(started.ok ? started.value.id : '')!;
      const node = run.nodes.find((n) => n.nodeId === 'h');
      expect(node?.status).toBe('succeeded');
    } finally {
      await api.stop();
    }
  });

  it('fails an http node referencing {{demo.baseUrl}} with a friendly message when the demo API is not running', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow([httpDemoNode('h')], []);

    const started = await startWorkflowRun(
      w,
      deps(store, { executors: { ...fakeRegistry({}, recorder), http: httpExecutor } }),
    );
    expect(started.ok).toBe(true);
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const node = run.nodes.find((n) => n.nodeId === 'h');
    expect(node?.status).toBe('failed');
    expect(node?.error).toBe('Demo API is not running — start it from the Demo API pill.');
  });
});

// --- Phase 97 Theme D: the gate node ------------------------------------------

function gateNode(id: string, timeoutMs?: number): WorkflowNode {
  return {
    id,
    label: id,
    x: 0,
    y: 0,
    kind: 'gate',
    config: { title: 'Ship it?', instructions: '', onTimeout: 'reject', ...(timeoutMs !== undefined ? { timeoutMs } : {}) },
  };
}

function gateRegistry(recorder: Recorder): ExecutorRegistry {
  return { ...fakeRegistry({}, recorder), gate: createGateExecutor() };
}

describe('gate node (Phase 97 Theme D)', () => {
  it('pauses the run: the node reaches waiting, and the run itself stays running', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow([gateNode('g')], []);

    const started = await startWorkflowRun(w, deps(store, { executors: gateRegistry(recorder) }));
    expect(started.ok).toBe(true);
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    expect(run.status).toBe('running');
    expect(run.nodes.find((n) => n.nodeId === 'g')?.status).toBe('waiting');
  });

  it('approve settles succeeded on the approved port — an ordinary branch, never a failure — and runs only that branch', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = typedWorkflow(
      [gateNode('g'), delayNode('onApproved'), delayNode('onRejected')],
      [
        { id: 'e1', from: 'g', to: 'onApproved', fromPort: 'approved' },
        { id: 'e2', from: 'g', to: 'onRejected', fromPort: 'rejected' },
      ],
    );

    const started = await startWorkflowRun(w, deps(store, { executors: gateRegistry(recorder) }));
    const runId = started.ok ? started.value.id : '';
    await settle();

    const decided = await decideWorkflowGate(runId, 'g', 'approved', 'lgtm', 'panel', deps(store));
    expect(decided.ok).toBe(true);
    await settle();

    const run = store.get(runId)!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.g!.status).toBe('succeeded');
    expect(byId.g!.settledPort).toBe('approved');
    expect(byId.g!.output).toEqual({ decision: 'approved', note: 'lgtm', decidedBy: 'panel' });
    expect(byId.onApproved!.status).toBe('succeeded');
    expect(byId.onRejected!.status).toBe('skipped');
    expect(run.status).toBe('completed');
  });

  it('reject settles succeeded on the rejected port and runs only that branch', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = typedWorkflow(
      [gateNode('g'), delayNode('onApproved'), delayNode('onRejected')],
      [
        { id: 'e1', from: 'g', to: 'onApproved', fromPort: 'approved' },
        { id: 'e2', from: 'g', to: 'onRejected', fromPort: 'rejected' },
      ],
    );

    const started = await startWorkflowRun(w, deps(store, { executors: gateRegistry(recorder) }));
    const runId = started.ok ? started.value.id : '';
    await settle();

    const decided = await decideWorkflowGate(runId, 'g', 'rejected', undefined, 'panel', deps(store));
    expect(decided.ok).toBe(true);
    await settle();

    const run = store.get(runId)!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.g!.status).toBe('succeeded');
    expect(byId.g!.settledPort).toBe('rejected');
    expect(byId.g!.output).toEqual({ decision: 'rejected', note: null, decidedBy: 'panel' });
    expect(byId.onApproved!.status).toBe('skipped');
    expect(byId.onRejected!.status).toBe('succeeded');
  });

  it('auto-rejects at its own config.timeoutMs, well before the generic per-node deadline could ever fire', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow([gateNode('g', 5)], []);

    const started = await startWorkflowRun(w, deps(store, { executors: gateRegistry(recorder) }));
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const node = run.nodes.find((n) => n.nodeId === 'g')!;
    // Succeeded, not the generic `timeout` status — a gate's own timeout is
    // an ordinary rejected branch, never a run-failing category.
    expect(node.status).toBe('succeeded');
    expect(node.settledPort).toBe('rejected');
    expect(node.output).toEqual({ decision: 'rejected', note: 'Timed out.', decidedBy: 'timeout' });
    expect(run.status).toBe('completed');
  });

  it('decideWorkflowGate refuses a decision for a node that is not (or no longer) waiting', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow([gateNode('g')], []);
    const started = await startWorkflowRun(w, deps(store, { executors: gateRegistry(recorder) }));
    const runId = started.ok ? started.value.id : '';
    await settle();

    const first = await decideWorkflowGate(runId, 'g', 'approved', undefined, 'panel', deps(store));
    expect(first.ok).toBe(true);
    await settle();

    // Decided once already — a second decide (a race between two channels)
    // is refused, not silently re-applied.
    const second = await decideWorkflowGate(runId, 'g', 'rejected', undefined, 'mcp', deps(store));
    expect(second.ok).toBe(false);

    // A node id that was never a gate at all.
    const bogus = await decideWorkflowGate(runId, 'nope', 'approved', undefined, 'panel', deps(store));
    expect(bogus.ok).toBe(false);
  });

  it('cancelling a run with a waiting gate settles it failed with "Cancelled." and the run itself as cancelled', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow([gateNode('g')], []);

    const started = await startWorkflowRun(w, deps(store, { executors: gateRegistry(recorder) }));
    const runId = started.ok ? started.value.id : '';
    await settle();
    expect(store.get(runId)!.nodes.find((n) => n.nodeId === 'g')?.status).toBe('waiting');

    const cancelled = await cancelWorkflowRun(runId, deps(store));
    expect(cancelled.ok).toBe(true);

    const run = store.get(runId)!;
    expect(run.status).toBe('cancelled');
    const node = run.nodes.find((n) => n.nodeId === 'g')!;
    expect(node.status).toBe('failed');
    expect(node.error).toBe('Cancelled.');

    // Nothing left waiting on this gate — a decide arriving after the fact
    // (a slow PR-comment poll tick, say) is a clean no-op, not a crash.
    const lateDecide = await decideWorkflowGate(runId, 'g', 'approved', undefined, 'pr-comment', deps(store));
    expect(lateDecide.ok).toBe(false);
  });
});

// --- Phase 97 Theme G: durable run state, resume, per-node failure policy ----

function stateNode(id: string, op: 'set' | 'merge' | 'append', key: string, value: string): WorkflowNode {
  return { id, label: id, x: 0, y: 0, kind: 'state', config: { op, key, value } };
}

/** `fakeRegistry`'s generic stand-in answers every kind alike, `transform` included — these tests need the REAL `state`/`transform` executors to actually read/write. */
function withRealState(registry: ExecutorRegistry): ExecutorRegistry {
  return { ...registry, state: stateExecutor, transform: transformExecutor };
}

describe('durable state (Phase 97 Theme G)', () => {
  it('set writes a value, readable downstream as {{state.<key>}}', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow(
      [stateNode('s', 'set', 'counted', '42'), transformNode('read', 'state.counted', 'value')],
      [['s', 'read']],
    );

    const started = await startWorkflowRun(w, deps(store, { executors: withRealState(fakeRegistry({}, recorder)) }));
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.s!.status).toBe('succeeded');
    expect(byId.s!.output).toEqual({ op: 'set', key: 'counted', value: 42 });
    expect(run.state).toEqual({ counted: 42 });
    expect(byId.read!.status).toBe('succeeded');
    expect(byId.read!.output).toEqual({ value: '42' });
  });

  it("merge shallow-merges into the key's current object", async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow(
      [stateNode('s1', 'set', 'obj', '{"a":1}'), stateNode('s2', 'merge', 'obj', '{"b":2}')],
      [['s1', 's2']],
    );

    const started = await startWorkflowRun(w, deps(store, { executors: withRealState(fakeRegistry({}, recorder)) }));
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    expect(run.state).toEqual({ obj: { a: 1, b: 2 } });
  });

  it("append pushes onto the key's current array", async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow(
      [stateNode('s1', 'append', 'items', '"x"'), stateNode('s2', 'append', 'items', '"y"')],
      [['s1', 's2']],
    );

    const started = await startWorkflowRun(w, deps(store, { executors: withRealState(fakeRegistry({}, recorder)) }));
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    expect(run.state).toEqual({ items: ['x', 'y'] });
  });

  it('a byte-cap breach fails only the writing node, leaving prior state untouched', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const tooBig = 'x'.repeat(WORKFLOW_STATE_MAX_BYTES);
    const w = workflow([stateNode('s', 'set', 'big', tooBig)], []);

    const started = await startWorkflowRun(w, deps(store, { executors: withRealState(fakeRegistry({}, recorder)) }));
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const node = run.nodes.find((n) => n.nodeId === 's')!;
    expect(node.status).toBe('failed');
    expect(node.error).toContain('byte cap');
    expect(run.state ?? {}).toEqual({});
  });
});

describe('failure policy — retry (Phase 97 Theme G)', () => {
  function withPolicy(node: WorkflowNode, onFailure: WorkflowFailurePolicy): WorkflowNode {
    return { ...node, onFailure };
  }

  /**
   * A clock double for these tests: it RECORDS every requested delay, fires
   * the small (backoff-sized) ones for real, and never fires the large
   * (generic per-node deadline) one — the executors below always settle on
   * their own well before any real deadline could matter, so the deadline
   * timer existing-but-never-firing is exactly "no timeout happened",
   * without a 120-second real wait.
   */
  function backoffClock(seenDelays: number[]): NonNullable<EngineDeps['clock']> {
    return {
      now: () => Date.now(),
      setTimeout: (fn, ms) => {
        seenDelays.push(ms);
        if (ms >= 1000) return { unref: () => undefined } as unknown as ReturnType<typeof setTimeout>;
        const timer = setTimeout(fn, ms);
        timer.unref?.();
        return timer;
      },
      clearTimeout: ((handle: never) => clearTimeout(handle)) as never,
    };
  }

  it('re-runs up to attempts times with a fixed backoff (not exponential), succeeding before exhausting them', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    let calls = 0;
    const seenDelays: number[] = [];
    const w = workflow([withPolicy(delayNode('a'), { kind: 'retry', attempts: 3, backoffMs: 5 })], []);

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry(
          {
            a: async () => {
              calls += 1;
              return calls < 3 ? { ok: false, error: `attempt ${calls} failed` } : { ok: true, output: { ok: true } };
            },
          },
          recorder,
        ),
        clock: backoffClock(seenDelays),
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const node = run.nodes.find((n) => n.nodeId === 'a')!;
    expect(node.status).toBe('succeeded');
    expect(calls).toBe(3);
    // Two backoff waits — between attempt 1→2 and 2→3 — both the exact
    // configured 5ms, never a curve.
    expect(seenDelays.filter((ms) => ms === 5)).toHaveLength(2);
  });

  it('settles failed once attempts are exhausted — the ordinary default cascade, unchanged', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    let calls = 0;
    const w = workflow([withPolicy(delayNode('a'), { kind: 'retry', attempts: 2, backoffMs: 0 })], []);

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry(
          { a: async () => { calls += 1; return { ok: false, error: 'always fails' }; } },
          recorder,
        ),
        clock: backoffClock([]),
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const node = run.nodes.find((n) => n.nodeId === 'a')!;
    expect(calls).toBe(2);
    expect(node.status).toBe('failed');
    expect(node.settledPort).toBeUndefined();
    expect(run.status).toBe('failed');
  });

  function httpNode(id: string, method: 'POST' | 'GET', idempotent?: boolean): WorkflowNode {
    return {
      id,
      label: id,
      x: 0,
      y: 0,
      kind: 'http',
      config: { method, url: 'http://example.invalid', headers: {}, params: {}, queryShaped: false, ...(idempotent !== undefined ? { idempotent } : {}) },
    };
  }

  it('never retries a POST http node without the idempotent opt-in, even with attempts left', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    let calls = 0;
    const w = workflow([withPolicy(httpNode('a', 'POST'), { kind: 'retry', attempts: 5, backoffMs: 0 })], []);

    await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry({ a: async () => { calls += 1; return { ok: false, error: 'boom' }; } }, recorder),
        clock: backoffClock([]),
      }),
    );
    await settle();

    expect(calls).toBe(1);
  });

  it('does retry a POST http node once config.idempotent is set', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    let calls = 0;
    const w = workflow([withPolicy(httpNode('a', 'POST', true), { kind: 'retry', attempts: 3, backoffMs: 0 })], []);

    await startWorkflowRun(
      w,
      deps(store, {
        executors: fakeRegistry(
          { a: async () => { calls += 1; return calls < 3 ? { ok: false, error: 'boom' } : { ok: true, output: {} }; } },
          recorder,
        ),
        clock: backoffClock([]),
      }),
    );
    await settle();

    expect(calls).toBe(3);
  });
});

describe('failure policy — fallback/skip/repair/escalate (Phase 97 Theme G)', () => {
  function withPolicy(node: WorkflowNode, onFailure: WorkflowFailurePolicy): WorkflowNode {
    return { ...node, onFailure };
  }

  it('fallback forces the error port even with no wired error edge', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = typedWorkflow(
      [withPolicy(delayNode('a'), { kind: 'fallback' }), delayNode('onError')],
      [{ id: 'e1', from: 'a', to: 'onError', fromPort: WORKFLOW_ERROR_PORT_ID }],
    );

    const started = await startWorkflowRun(
      w,
      deps(store, { executors: fakeRegistry({ a: async () => ({ ok: false, error: 'boom' }) }, recorder) }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.a!.status).toBe('failed');
    expect(byId.a!.settledPort).toBe(WORKFLOW_ERROR_PORT_ID);
    expect(byId.onError!.status).toBe('succeeded');
  });

  it('skip settles skipped instead of failed, and does not fail the run', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow([withPolicy(delayNode('a'), { kind: 'skip' }), delayNode('downstream')], [['a', 'downstream']]);

    const started = await startWorkflowRun(
      w,
      deps(store, { executors: fakeRegistry({ a: async () => ({ ok: false, error: 'boom' }) }, recorder) }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.a!.status).toBe('skipped');
    expect(byId.downstream!.status).toBe('skipped');
    expect(run.status).toBe('completed');
  });

  it('repair routes the failure to a named step via a synthetic error edge, once that step is otherwise eligible', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = typedWorkflow(
      [
        withPolicy(delayNode('a'), { kind: 'repair', nodeId: 'fix' }),
        delayNode('gatekeeper'),
        transformNode('fix', 'a.message', 'reason'),
      ],
      [{ id: 'e1', from: 'gatekeeper', to: 'fix' }],
    );

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: {
          ...fakeRegistry(
            {
              a: async () => ({ ok: false, error: 'boom' }),
              // Resolves well after 'a' has already failed — proves 'fix'
              // only became eligible once BOTH its real inbound edge and the
              // synthetic repair edge were taken, not because it was a graph
              // root that would have run regardless.
              gatekeeper: () =>
                new Promise<NodeOutcome>((resolve) => {
                  const timer = setTimeout(() => resolve({ ok: true, output: {} }), 5);
                  timer.unref?.();
                }),
            },
            recorder,
          ),
          // The real transform executor — `fakeRegistry`'s stand-in would
          // never actually resolve `{{a.message}}`.
          transform: transformExecutor,
        },
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.a!.status).toBe('failed');
    expect(byId.a!.settledPort).toBe(WORKFLOW_ERROR_PORT_ID);
    expect(run.edges.some((e) => e.from === 'a' && e.to === 'fix' && e.kind === 'error')).toBe(true);
    expect(byId.fix!.status).toBe('succeeded');
    expect(byId.fix!.output).toEqual({ reason: 'boom' });
  });

  it('escalate routes the failure to a named gate step, once that step is otherwise eligible', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = typedWorkflow(
      [withPolicy(delayNode('a'), { kind: 'escalate', nodeId: 'g' }), delayNode('gatekeeper'), gateNode('g')],
      [{ id: 'e1', from: 'gatekeeper', to: 'g' }],
    );

    const started = await startWorkflowRun(
      w,
      deps(store, {
        executors: {
          ...fakeRegistry(
            {
              a: async () => ({ ok: false, error: 'boom' }),
              gatekeeper: () =>
                new Promise<NodeOutcome>((resolve) => {
                  const timer = setTimeout(() => resolve({ ok: true, output: {} }), 20);
                  timer.unref?.();
                }),
            },
            recorder,
          ),
          gate: createGateExecutor(),
        },
      }),
    );
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    const byId = Object.fromEntries(run.nodes.map((n) => [n.nodeId, n]));
    expect(byId.a!.status).toBe('failed');
    expect(run.edges.some((e) => e.from === 'a' && e.to === 'g' && e.kind === 'error')).toBe(true);
    expect(byId.g!.status).toBe('waiting');
  });
});

describe('resume after a simulated crash (Phase 97 Theme G)', () => {
  /** The exact transform `workflow-service.ts`'s boot sweep applies to a dangling `running` run. */
  function interrupt(run: WorkflowRun): WorkflowRun {
    return {
      ...run,
      status: 'interrupted',
      error: 'Interrupted — the app quit while this run was in flight.',
      nodes: run.nodes.map((n) =>
        n.status === 'running' || n.status === 'waiting'
          ? { ...n, status: 'pending' as const, error: undefined, endedAt: undefined, sessionId: undefined }
          : n,
      ),
    };
  }

  it('continues from its last checkpoint: settled nodes stay settled, the mid-flight node re-runs', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow([delayNode('a'), delayNode('b')], [['a', 'b']]);

    const started = await startWorkflowRun(
      w,
      deps(store, {
        // 'b' never resolves — simulates the process dying while it was in flight.
        executors: fakeRegistry({ b: () => new Promise<NodeOutcome>(() => undefined) }, recorder),
      }),
    );
    const runId = started.ok ? started.value.id : '';
    await settle();

    const midFlight = store.get(runId)!;
    expect(midFlight.nodes.find((n) => n.nodeId === 'a')?.status).toBe('succeeded');
    expect(midFlight.nodes.find((n) => n.nodeId === 'b')?.status).toBe('running');

    // The real crash: nothing left in memory to finish driving 'b'.
    forgetInFlightForTests(runId);
    await store.saveRun(interrupt(midFlight));

    const resumed = await resumeWorkflowRun(
      w,
      store.get(runId)!,
      deps(store, { executors: fakeRegistry({}, recorder) }),
    );
    expect(resumed.ok).toBe(true);
    await settle();

    const final = store.get(runId)!;
    expect(final.status).toBe('completed');
    const byId = Object.fromEntries(final.nodes.map((n) => [n.nodeId, n]));
    expect(byId.a!.status).toBe('succeeded');
    expect(byId.b!.status).toBe('succeeded');
    // 'a' was never re-run — only settled once, before the crash.
    expect(recorder.started.filter((id) => id === 'a')).toHaveLength(1);
  });

  it('refuses to resume a run that is not interrupted', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow([delayNode('a')], []);
    const started = await startWorkflowRun(w, deps(store, { executors: fakeRegistry({}, recorder) }));
    await settle();

    const run = store.get(started.ok ? started.value.id : '')!;
    expect(run.status).toBe('completed');
    const result = await resumeWorkflowRun(w, run, deps(store, { executors: fakeRegistry({}, recorder) }));
    expect(result.ok).toBe(false);
  });

  it('re-registers a gate waiter on resume — a waiting gate reset to pending waits again and can be decided', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = workflow([gateNode('g')], []);

    const started = await startWorkflowRun(w, deps(store, { executors: gateRegistry(recorder) }));
    const runId = started.ok ? started.value.id : '';
    await settle();
    expect(store.get(runId)!.nodes.find((n) => n.nodeId === 'g')?.status).toBe('waiting');

    forgetInFlightForTests(runId);
    // The old process-local waiter is gone too — a real restart has no
    // trace of it either (`gate-waiters.ts` is module-level, in-process state).
    resetGateWaitersForTests();
    await store.saveRun(interrupt(store.get(runId)!));

    const resumed = await resumeWorkflowRun(
      w,
      store.get(runId)!,
      deps(store, { executors: gateRegistry(recorder) }),
    );
    expect(resumed.ok).toBe(true);
    await settle();
    expect(store.get(runId)!.nodes.find((n) => n.nodeId === 'g')?.status).toBe('waiting');

    const decided = await decideWorkflowGate(runId, 'g', 'approved', undefined, 'panel', deps(store));
    expect(decided.ok).toBe(true);
    await settle();
    expect(store.get(runId)!.nodes.find((n) => n.nodeId === 'g')?.status).toBe('succeeded');
  });
});

// --- Phase 97 Theme I: harness frame and policy gate --------------------------

function policyNode(id: string, allow: string[], requireApprovalFor: string[] = []): WorkflowNode {
  return { id, label: id, x: 0, y: 0, kind: 'policy', config: { allow, requireApprovalFor } } as WorkflowNode;
}

function httpActionsNode(id: string, actions: string[]): WorkflowNode {
  return {
    id,
    label: id,
    x: 0,
    y: 0,
    kind: 'http',
    config: { method: 'GET', url: 'http://127.0.0.1/x', headers: {}, params: {}, queryShaped: false, actions },
  } as WorkflowNode;
}

function frameNodeFixture(id: string, contract: string, context: string): WorkflowNode {
  return {
    id,
    label: 'THE AGENT HARNESS',
    x: 0,
    y: 0,
    kind: 'frame',
    config: { contract, context, state: '', tools: '', permissions: '', evidence: '', width: 640, height: 320 },
  } as WorkflowNode;
}

function agentNode(id: string, frameId?: string): WorkflowNode {
  return {
    id,
    label: id,
    x: 0,
    y: 0,
    kind: 'agent',
    config: { agentId: 'claude', prompt: 'Do the thing.' },
    ...(frameId !== undefined ? { frameId } : {}),
  } as WorkflowNode;
}

describe('policy-driven approval routing (Phase 97 Theme I)', () => {
  it('pauses the governed node — waiting, its executor never called — until a policy-required approval decides it', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = typedWorkflow(
      [policyNode('p', ['network'], ['network']), httpActionsNode('h', ['network'])],
      [{ id: 'e1', from: 'p', to: 'h' }],
    );

    const started = await startWorkflowRun(w, deps(store, { executors: fakeRegistry({}, recorder) }));
    expect(started.ok).toBe(true);
    const runId = started.ok ? started.value.id : '';
    await settle();

    const waiting = store.get(runId)!;
    expect(waiting.status).toBe('running');
    expect(waiting.nodes.find((n) => n.nodeId === 'h')?.status).toBe('waiting');
    // The implicit gate pauses BEFORE the executor is ever invoked.
    expect(recorder.started).not.toContain('h');

    const decided = await decideWorkflowGate(runId, 'h', 'approved', 'go ahead', 'panel', deps(store));
    expect(decided.ok).toBe(true);
    await settle();

    const done = store.get(runId)!;
    expect(done.nodes.find((n) => n.nodeId === 'h')?.status).toBe('succeeded');
    expect(recorder.started).toContain('h');
    expect(done.status).toBe('completed');
  });

  it('a rejected approval settles the governed node failed, with the rejection note in the error', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = typedWorkflow(
      [policyNode('p', ['network'], ['network']), httpActionsNode('h', ['network'])],
      [{ id: 'e1', from: 'p', to: 'h' }],
    );

    const started = await startWorkflowRun(w, deps(store, { executors: fakeRegistry({}, recorder) }));
    const runId = started.ok ? started.value.id : '';
    await settle();

    const decided = await decideWorkflowGate(runId, 'h', 'rejected', 'not today', 'panel', deps(store));
    expect(decided.ok).toBe(true);
    await settle();

    const run = store.get(runId)!;
    const node = run.nodes.find((n) => n.nodeId === 'h')!;
    expect(node.status).toBe('failed');
    expect(node.error).toContain('not today');
    expect(recorder.started).not.toContain('h');
    expect(run.status).toBe('failed');
  });

  it('reuses the SAME decideWorkflowGate/gate-waiters path a real gate uses — decideWorkflowGate needs no kind check to decide this non-gate node', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = typedWorkflow(
      [policyNode('p', ['network'], ['network']), httpActionsNode('h', ['network'])],
      [{ id: 'e1', from: 'p', to: 'h' }],
    );

    const started = await startWorkflowRun(w, deps(store, { executors: fakeRegistry({}, recorder) }));
    const runId = started.ok ? started.value.id : '';
    await settle();

    // The MCP tool and the run panel both funnel through this exact call —
    // no `kind === 'gate'` branch anywhere in it (see `decideWorkflowGate`'s
    // own doc comment).
    const decided = await decideWorkflowGate(runId, 'h', 'approved', undefined, 'mcp', deps(store));
    expect(decided.ok).toBe(true);
  });

  it('restores "running" before the real executor starts — a mid-flight patch (reportSessionId) lands, proving the node is not still "waiting"', async () => {
    const store = makeStore();
    const executor: NodeExecutor = async (node, context) => {
      if (node.id === 'h') await context.reportSessionId('sess-1');
      return { ok: true, output: null };
    };
    const registry: ExecutorRegistry = { ...fakeRegistry({}, { started: [], settled: [] }), http: executor };
    const w = typedWorkflow(
      [policyNode('p', ['network'], ['network']), httpActionsNode('h', ['network'])],
      [{ id: 'e1', from: 'p', to: 'h' }],
    );

    const started = await startWorkflowRun(w, deps(store, { executors: registry }));
    const runId = started.ok ? started.value.id : '';
    await settle();

    await decideWorkflowGate(runId, 'h', 'approved', undefined, 'panel', deps(store));
    await settle();

    const node = store.get(runId)!.nodes.find((n) => n.nodeId === 'h')!;
    expect(node.sessionId).toBe('sess-1');
  });

  it('cancelling a run with a pending policy approval settles the node failed with "Cancelled."', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = typedWorkflow(
      [policyNode('p', ['network'], ['network']), httpActionsNode('h', ['network'])],
      [{ id: 'e1', from: 'p', to: 'h' }],
    );

    const started = await startWorkflowRun(w, deps(store, { executors: fakeRegistry({}, recorder) }));
    const runId = started.ok ? started.value.id : '';
    await settle();
    expect(store.get(runId)!.nodes.find((n) => n.nodeId === 'h')?.status).toBe('waiting');

    const cancelled = await cancelWorkflowRun(runId, deps(store));
    expect(cancelled.ok).toBe(true);

    const run = store.get(runId)!;
    expect(run.status).toBe('cancelled');
    expect(run.nodes.find((n) => n.nodeId === 'h')?.error).toBe('Cancelled.');
  });

  it('an action that is allowed outright (no requireApprovalFor) never pauses at all', async () => {
    const store = makeStore();
    const recorder: Recorder = { started: [], settled: [] };
    const w = typedWorkflow(
      [policyNode('p', ['network'], []), httpActionsNode('h', ['network'])],
      [{ id: 'e1', from: 'p', to: 'h' }],
    );

    const started = await startWorkflowRun(w, deps(store, { executors: fakeRegistry({}, recorder) }));
    const runId = started.ok ? started.value.id : '';
    await settle();

    const run = store.get(runId)!;
    expect(run.nodes.find((n) => n.nodeId === 'h')?.status).toBe('succeeded');
    expect(run.status).toBe('completed');
  });

  it('startWorkflowRun refuses to start when a node performs an action no governing policy allows', async () => {
    const store = makeStore();
    const w = typedWorkflow(
      [policyNode('p', [], []), httpActionsNode('h', ['network'])],
      [{ id: 'e1', from: 'p', to: 'h' }],
    );

    const started = await startWorkflowRun(w, deps(store, { executors: fakeRegistry({}, { started: [], settled: [] }) }));
    expect(started.ok).toBe(false);
  });
});

describe("a frame's Contract + Context prepend to a contained agent node's prompt (Phase 97 Theme I)", () => {
  it('prepends both slots, formatted, ahead of the agent node’s own prompt', async () => {
    const store = makeStore();
    const prefixes: Record<string, string | undefined> = {};
    const executor: NodeExecutor = async (node, context) => {
      prefixes[node.id] = context.promptPrefix;
      return { ok: true, output: null };
    };
    const registry: ExecutorRegistry = { ...fakeRegistry({}, { started: [], settled: [] }), agent: executor };
    const w = typedWorkflow(
      [frameNodeFixture('f', 'Ship the fix.', 'Repo X, branch Y.'), agentNode('a', 'f')],
      [],
    );

    const started = await startWorkflowRun(w, deps(store, { executors: registry }));
    expect(started.ok).toBe(true);
    await settle();

    expect(prefixes.a).toBe('Contract:\nShip the fix.\n\nContext:\nRepo X, branch Y.\n\n');
  });

  it('is empty for an agent node outside any frame', async () => {
    const store = makeStore();
    const prefixes: Record<string, string | undefined> = {};
    const executor: NodeExecutor = async (node, context) => {
      prefixes[node.id] = context.promptPrefix;
      return { ok: true, output: null };
    };
    const registry: ExecutorRegistry = { ...fakeRegistry({}, { started: [], settled: [] }), agent: executor };
    const w = typedWorkflow([agentNode('a')], []);

    const started = await startWorkflowRun(w, deps(store, { executors: registry }));
    expect(started.ok).toBe(true);
    await settle();

    expect(prefixes.a ?? '').toBe('');
  });

  it('is empty when the frame exists but both slots are blank — an empty frame changes nothing', async () => {
    const store = makeStore();
    const prefixes: Record<string, string | undefined> = {};
    const executor: NodeExecutor = async (node, context) => {
      prefixes[node.id] = context.promptPrefix;
      return { ok: true, output: null };
    };
    const registry: ExecutorRegistry = { ...fakeRegistry({}, { started: [], settled: [] }), agent: executor };
    const w = typedWorkflow([frameNodeFixture('f', '', ''), agentNode('a', 'f')], []);

    const started = await startWorkflowRun(w, deps(store, { executors: registry }));
    expect(started.ok).toBe(true);
    await settle();

    expect(prefixes.a ?? '').toBe('');
  });
});
