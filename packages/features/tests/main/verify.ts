import { realpath } from 'node:fs/promises';

import { computeTestDiscovery } from '@midnite/studio-git-engine';
import {
  testSuiteFingerprint,
  type AgentRunVerdict,
  type TestRunReason,
  type TestRunResult,
  type TestSuite,
} from '@midnite/studio-shared';

import { runTestSuite, TEST_RUN_TIMEOUT_MS, type RunSuiteDeps, type TestTrustStore } from './testing';

/**
 * The sensor (Phase 94 Theme B): a loop iteration checked by the repository's
 * own trusted test suite.
 *
 * It lives in the tests feature's main half, beside the runner and the trust
 * store it is made of, rather than in the loop-run ledger: a feature may not
 * import another feature, and the ledger (Studio's `loop-runs.ts`) is the
 * caller, handing in `record` to write the verdict onto its run. It is a third
 * caller of `runTestSuite`, not a third spawner — it never touches the process
 * runner itself.
 *
 * **It never writes to the repository.** No stash, no checkout, no commit: the
 * one process it starts is the suite's own argument vector, against the tree as
 * the agent left it. A dirty tree is part of what the verdict measures.
 *
 * Never rejects — every outcome, a missing suite or an untrusted one included,
 * is a verdict the loop tab renders.
 */

export type VerifyRunRequest = {
  /** The run the verdict belongs to — passed through to `record`. */
  runId: string;
  repoId: string;
  suiteId: string;
  /** Where the run's session worked; absent on a record that predates it. */
  cwd?: string;
};

export type RunVerifierDeps = {
  /** The repository's checkout, from main's own registry — never a path the renderer sent. */
  workdir: (repoId: string) => Promise<string | null>;
  /** The live trust store (read per call, so a grant or revoke made since boot counts). */
  trust: () => TestTrustStore;
  /** Writes the verdict onto the run. A rejection is swallowed here — log it inside `record`. */
  record?: (runId: string, verdict: AgentRunVerdict) => Promise<void>;
  /** Re-discovery of the suite, by id. Defaults to the same scan the Tests view runs. */
  findSuite?: (repoId: string, repoRoot: string, suiteId: string) => Promise<TestSuite | null>;
  /** The process seam, for tests: every command the check would start goes through here. */
  spawn?: RunSuiteDeps['spawn'];
  now?: () => number;
  /** Defaults to the runner's {@link TEST_RUN_TIMEOUT_MS} — ten minutes. */
  timeoutMs?: number;
};

/** Same directory once symlinks are resolved. A linked worktree nested under the checkout is not the same one. */
async function sameDirectory(a: string, b: string): Promise<boolean> {
  const resolve = (path: string) => realpath(path).catch(() => path);
  return (await resolve(a)) === (await resolve(b));
}

async function discoverSuite(repoId: string, repoRoot: string, suiteId: string): Promise<TestSuite | null> {
  const packages = await computeTestDiscovery({ repoId, repoRoot });
  for (const pkg of packages) {
    const found = pkg.suites.find((s) => s.id === suiteId);
    if (found) return found;
  }
  return null;
}

function unavailable(suiteId: string, checkedAt: number, reason: TestRunReason): AgentRunVerdict {
  return { checkedAt, suiteId, outcome: 'unavailable', passed: 0, failed: 0, skipped: 0, durationMs: 0, failures: [], reason };
}

/**
 * `TestRunResult` → `AgentRunVerdict`. A suite that ran is `fail` when it
 * reported a failure *or* exited non-zero (an unstructured runner has only its
 * exit code to go on), else `pass`. A suite that did not run — not installed,
 * timed out — is `unavailable`, never `fail`: a slow machine is not a broken
 * agent.
 */
export function verdictFromResult(suiteId: string, result: TestRunResult, checkedAt: number): AgentRunVerdict {
  if (!result.ok) return unavailable(suiteId, checkedAt, result.reason);
  const failedRun = result.failed > 0 || (result.exitCode !== null && result.exitCode !== 0);
  return {
    checkedAt,
    suiteId,
    outcome: failedRun ? 'fail' : 'pass',
    passed: result.passed,
    failed: result.failed,
    skipped: result.skipped,
    durationMs: result.durationMs,
    failures: result.failures,
  };
}

export type RunVerifier = {
  verifyRun: (req: VerifyRunRequest) => Promise<AgentRunVerdict>;
};

/**
 * One verification at a time per repository: a second call for the same
 * checkout queues behind the first instead of starting a parallel suite — two
 * suites against one tree is how a port collision turns into a `fail`. A small
 * promise chain keyed by checkout path, in the spirit of git-engine's write
 * queue but not an import of it (that queue is about git).
 */
export function createRunVerifier(deps: RunVerifierDeps): RunVerifier {
  const now = deps.now ?? Date.now;
  const findSuite = deps.findSuite ?? discoverSuite;
  const queues = new Map<string, Promise<unknown>>();

  function enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = queues.get(key) ?? Promise.resolve();
    const next = previous.then(task, task);
    const settled = next.catch(() => undefined);
    queues.set(key, settled);
    void settled.then(() => {
      if (queues.get(key) === settled) queues.delete(key);
    });
    return next;
  }

  async function check(req: VerifyRunRequest, repoRoot: string): Promise<AgentRunVerdict> {
    const suite = await findSuite(req.repoId, repoRoot, req.suiteId).catch(() => null);
    if (!suite) return unavailable(req.suiteId, now(), 'no-suite');

    // The grant is keyed on the suite's command fingerprint: a suite whose
    // command changed since it was trusted is untrusted again, and never runs.
    const status = await deps
      .trust()
      .status(req.repoId, req.suiteId, testSuiteFingerprint(suite))
      .catch(() => ({ state: 'untrusted' as const }));
    if (status.state !== 'trusted') return unavailable(req.suiteId, now(), 'untrusted');

    const runDeps: RunSuiteDeps = { timeoutMs: deps.timeoutMs ?? TEST_RUN_TIMEOUT_MS };
    if (deps.spawn) runDeps.spawn = deps.spawn;
    if (deps.now) runDeps.now = deps.now;
    const result = await runTestSuite(suite, runDeps);
    return verdictFromResult(req.suiteId, result, now());
  }

  async function verifyRun(req: VerifyRunRequest): Promise<AgentRunVerdict> {
    const repoRoot = await deps.workdir(req.repoId).catch(() => null);
    let verdict: AgentRunVerdict;
    if (!repoRoot) verdict = unavailable(req.suiteId, now(), 'no-suite');
    // The suite would run against a tree the agent did not work in: neither a pass nor a fail of its work.
    else if (req.cwd !== undefined && !(await sameDirectory(req.cwd, repoRoot))) {
      verdict = unavailable(req.suiteId, now(), 'other-checkout');
    } else {
      verdict = await enqueue(repoRoot, () => check(req, repoRoot)).catch(() => unavailable(req.suiteId, now(), 'no-suite'));
    }
    await deps.record?.(req.runId, verdict).catch(() => undefined);
    return verdict;
  }

  return { verifyRun };
}
