import type { WorkflowAction, WorkflowNode } from '@midnite/studio-shared';

/**
 * The one place a node kind is bound to the code that runs it.
 *
 * Typed as a `Record` over the `kind` union from `workflow.ts` rather than a
 * `Map` with a runtime `get`: adding node #6 to the union then becomes a
 * compile error here, which is the whole reason that union is closed.
 */

/**
 * What an executor answers with.
 *
 * `output` is what downstream nodes interpolate against. `port` is which
 * out-port the node settled on (Phase 97 Theme B) — every kind but
 * `condition` has exactly one success out-port (`'out'`), so `port` is
 * optional and defaults there; `condition` is the one kind that must name
 * which of `'true'`/`'false'` it settled on. This replaces the old
 * `skipDownstream` flag: a false predicate is no longer a special signal the
 * engine hard-codes for one node kind, it is an ordinary untaken edge like
 * any other routed port (see `workflow-engine.ts`'s per-edge readiness pass).
 */
export type NodeOutcome =
  | { ok: true; output: unknown; truncated?: boolean; port?: string }
  /**
   * `timedOut` is what makes the node's recorded status `timeout` rather than
   * `failed`. It matters because the executor is the only party that can abort
   * the work — the engine's own deadline can stop *waiting*, but it cannot
   * close a socket — so an executor that honours `context.timeoutMs` has to be
   * able to say which kind of failure it produced. Without this the six-value
   * status enum would collapse to five in practice.
   */
  | { ok: false; error: string; timedOut?: boolean };

/**
 * A cancel signal, not an `AbortSignal`.
 *
 * The engine has to answer "was this cancelled?" at several points inside an
 * executor, and a plain thunk keeps the executor testable without constructing
 * a controller. Executors that make a real request build their own
 * `AbortController` from it.
 */
export type CancelSignal = { cancelled: () => boolean };

export type ExecutorContext = {
  /** Node id → that node's recorded output, for `{{...}}` resolution. */
  upstream: Record<string, unknown>;
  signal: CancelSignal;
  /** Milliseconds; the engine has already applied the node's own override. */
  timeoutMs: number;
  /**
   * The run this node belongs to (Phase 95 Theme J) — `agent`/`script`
   * executors need both to stamp `TerminalSession.workflowRunRef`, which
   * `node.id` alone cannot supply (the run knows its own id and its
   * workflow's; the node schema knows neither). Every other executor ignores
   * these two fields entirely.
   */
  workflowId: string;
  runId: string;
  /** The folder the run works in. A node's own working directory wins; unset means the home directory. */
  cwd?: string;
  /**
   * Record this node's `TerminalSession` id onto the run (Phase 95 Theme J),
   * as soon as `agent`/`script` know it — not only once the node settles.
   * Without this, the terminal accordion group and the canvas node's live
   * glow would have no `sessionId` to bind to until the node was already
   * done, which is exactly the window they most need it. A no-op for every
   * other executor.
   */
  reportSessionId: (sessionId: string) => Promise<void>;
  /**
   * Patch this node's own status from `running` to `waiting` (Phase 97 Theme
   * D), the moment the `gate` executor starts — the same mid-flight-patch
   * idiom as {@link reportSessionId}, one call site above. Every other
   * executor ignores this; a gate calls it once, before it starts waiting on
   * a decision that may take an arbitrary amount of real time.
   */
  reportWaiting: () => Promise<void>;
  /**
   * What actually fired this run, for the `trigger` node alone (Phase 97
   * Theme H) — `undefined` for a plain manual Run or a bare schedule tick,
   * the PR's own facts (`{number, title, headRef, url, author}`) for a
   * `forge-pr` trigger. This is a **run-time** fact, never part of the
   * node's own config (`WorkflowTriggerConfigSchema` only says how the
   * workflow is armed, not what any one run was armed BY) — set once, on
   * `EngineDeps.triggerPayload`, by whichever `runWorkflow` call started this
   * run (`workflow-service.ts`), and threaded straight through unchanged.
   * Every executor but `executors/trigger.ts` ignores this.
   */
  triggerPayload?: unknown;
  /**
   * The Contract + Context slots of the `frame` node containing this one
   * (Phase 97 Theme I), pre-formatted and ready to prepend — see
   * `formatFrameContractContext` in `shared/src/workflow.ts`. Set by the
   * engine (`workflow-engine.ts`'s `runNode`) only for an `agent` node whose
   * `frameId` names a real frame with something in either slot. Optional —
   * the same convention `triggerPayload` above already uses — so every
   * pre-Theme-I `ExecutorContext` fixture across the test suite still
   * typechecks with no changes; `undefined` reads as `''` at the one call
   * site that reads it (`executors/agent.ts`). Every executor but that one
   * ignores this entirely.
   */
  promptPrefix?: string;
  /**
   * Actions this node declared that no governing `policy` node allows (Phase
   * 97 Theme I), computed once by the engine from `checkNodePolicy` before
   * this executor runs. `validateWorkflow` already refuses to start a run
   * with a denied action, so this is the runtime backstop for whatever
   * bypasses that — a run started from a workflow edited between an
   * explicit re-validate and this node's own turn. Optional, same reasoning
   * as `promptPrefix` above; `undefined` reads as `[]`. Only `httpExecutor`
   * (the one the phase doc calls out by name) reads this; every other
   * executor ignores it.
   */
  deniedActions?: readonly WorkflowAction[];
};

/**
 * **Executors never throw.** A rejection out of one is a bug in the executor,
 * not a node failure — the engine treats it as such rather than quietly
 * recording it as the user's mistake. Everything a user can get wrong comes
 * back as `{ ok: false, error }`.
 */
export type NodeExecutor = (node: WorkflowNode, context: ExecutorContext) => Promise<NodeOutcome>;

export type ExecutorRegistry = Record<WorkflowNode['kind'], NodeExecutor>;
