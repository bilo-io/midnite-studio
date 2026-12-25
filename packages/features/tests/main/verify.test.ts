// @vitest-environment node
import { testSuiteFingerprint, type AgentRunVerdict, type TestSuite, type TestTrustStatus } from '@midnite/studio-shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SpawnFn, SpawnedProcess } from '@midnite/studio-runtime';
import type { TestTrustStore } from './testing';
import { TEST_RUN_TIMEOUT_MS } from './testing';
import { createRunVerifier, type RunVerifierDeps } from './verify';

/*
  Fakes only. No test here discovers or runs a real suite: discovery is
  `findSuite`, the process is `spawn`, and every command the check would start
  is recorded by the fake so the "never writes to the repository" rule is an
  assertion over the whole list, not a hope.
*/

const SUITE: TestSuite = {
  id: 'app::test',
  package: 'packages/app',
  packageName: '@midnite/studio-app',
  name: 'test',
  kind: 'unit',
  source: 'package.json',
  sourceFile: 'packages/app/package.json',
  displayCommand: 'pnpm run test',
  run: { command: 'pnpm', args: ['run', 'test'], cwd: '/repo/packages/app' },
};

type Child = {
  process: SpawnedProcess;
  stdout: (chunk: string) => void;
  close: (code: number | null) => void;
};

function fakeChild(): Child {
  const stdout: ((c: string) => void)[] = [];
  const close: ((c: number | null) => void)[] = [];
  return {
    process: {
      onStdout: (h) => stdout.push(h),
      onStderr: () => undefined,
      onError: () => undefined,
      onClose: (h) => close.push(h),
      kill: vi.fn(),
    },
    stdout: (c) => stdout.forEach((h) => h(c)),
    close: (code) => close.forEach((h) => h(code)),
  };
}

/** A fake exec: records every command, and hands each spawn the next scripted child. */
function fakeExec() {
  const commands: { command: string; args: readonly string[]; cwd: string }[] = [];
  const children: Child[] = [];
  const spawn = vi.fn<SpawnFn>((command, args, cwd) => {
    commands.push({ command, args, cwd });
    const child = fakeChild();
    children.push(child);
    return child.process;
  });
  return { spawn, commands, children };
}

function trustStore(state: TestTrustStatus['state']): TestTrustStore {
  const status = vi.fn(async () => ({ state, trustedAt: state === 'trusted' ? 1 : null }) as TestTrustStatus);
  return { status, trust: vi.fn(), untrust: vi.fn() } as unknown as TestTrustStore;
}

function harness(overrides: Partial<RunVerifierDeps> = {}) {
  const exec = fakeExec();
  const recorded: { runId: string; verdict: AgentRunVerdict }[] = [];
  const store = trustStore('trusted');
  const deps: RunVerifierDeps = {
    workdir: async () => '/repo',
    trust: () => store,
    findSuite: async (_repoId, _root, suiteId) => (suiteId === SUITE.id ? SUITE : null),
    spawn: exec.spawn,
    now: () => 1_000,
    record: async (runId, verdict) => {
      recorded.push({ runId, verdict });
    },
    ...overrides,
  };
  return { verifier: createRunVerifier(deps), exec, recorded, store };
}

/** Let the queue and the async discovery/trust hops reach the spawn. */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

const VITEST_PASS = JSON.stringify({ numTotalTests: 3, numPassedTests: 3, numFailedTests: 0, numPendingTests: 0, testResults: [] });
const VITEST_FAIL = JSON.stringify({
  numTotalTests: 3,
  numPassedTests: 2,
  numFailedTests: 1,
  numPendingTests: 0,
  testResults: [
    {
      name: '/repo/packages/app/src/a.test.ts',
      assertionResults: [{ status: 'failed', fullName: 'adds two numbers', title: 'adds two numbers', failureMessages: ['expected 3 to be 4'] }],
    },
  ],
});

afterEach(() => {
  vi.useRealTimers();
});

describe('verifyRun', () => {
  it('records a passing suite as pass, with its counts', async () => {
    const { verifier, exec, recorded } = harness();
    const pending = verifier.verifyRun({ runId: 'run-1', repoId: 'repo-1', suiteId: SUITE.id });
    await flush();
    exec.children[0]!.stdout(VITEST_PASS);
    exec.children[0]!.close(0);
    const verdict = await pending;
    expect(verdict).toMatchObject({ outcome: 'pass', suiteId: SUITE.id, passed: 3, failed: 0, failures: [] });
    expect(recorded).toEqual([{ runId: 'run-1', verdict }]);
  });

  it('records a failing suite as fail, with failures[] populated', async () => {
    const { verifier, exec } = harness();
    const pending = verifier.verifyRun({ runId: 'run-1', repoId: 'repo-1', suiteId: SUITE.id });
    await flush();
    exec.children[0]!.stdout(VITEST_FAIL);
    exec.children[0]!.close(1);
    const verdict = await pending;
    expect(verdict.outcome).toBe('fail');
    expect(verdict.failed).toBe(1);
    expect(verdict.failures.length).toBeGreaterThan(0);
    expect(verdict.failures[0]?.name).toContain('adds two numbers');
  });

  it('fails an unstructured runner on its exit code alone', async () => {
    const { verifier, exec } = harness();
    const pending = verifier.verifyRun({ runId: 'run-1', repoId: 'repo-1', suiteId: SUITE.id });
    await flush();
    exec.children[0]!.stdout('not ok 1 - something\n');
    exec.children[0]!.close(2);
    expect((await pending).outcome).toBe('fail');
  });

  it('does not check a run that worked in another worktree: unavailable, and nothing spawns', async () => {
    const { verifier, exec, recorded } = harness();
    const verdict = await verifier.verifyRun({ runId: 'r1', repoId: 'repo', suiteId: SUITE.id, cwd: '/repo/.worktrees/x' });
    expect(verdict).toMatchObject({ outcome: 'unavailable', reason: 'other-checkout' });
    expect(exec.commands).toEqual([]);
    expect(recorded).toHaveLength(1);
  });

  it('checks a run that worked in the checkout itself', async () => {
    const { verifier, exec } = harness();
    const done = verifier.verifyRun({ runId: 'r1', repoId: 'repo', suiteId: SUITE.id, cwd: '/repo' });
    await vi.waitFor(() => expect(exec.children).toHaveLength(1));
    exec.children[0]!.stdout(VITEST_PASS);
    exec.children[0]!.close(0);
    expect((await done).outcome).toBe('pass');
  });

  it('refuses an untrusted suite as unavailable, and spawns nothing', async () => {
    const store = trustStore('untrusted');
    const { verifier, exec, recorded } = harness({ trust: () => store });
    const verdict = await verifier.verifyRun({ runId: 'run-1', repoId: 'repo-1', suiteId: SUITE.id });
    expect(verdict).toMatchObject({ outcome: 'unavailable', reason: 'untrusted' });
    expect(exec.spawn).not.toHaveBeenCalled();
    expect(store.status).toHaveBeenCalledWith('repo-1', SUITE.id, testSuiteFingerprint(SUITE));
    expect(recorded[0]?.verdict.reason).toBe('untrusted');
  });

  it('records a suite that is gone as unavailable: no-suite, and spawns nothing', async () => {
    const { verifier, exec } = harness();
    const verdict = await verifier.verifyRun({ runId: 'run-1', repoId: 'repo-1', suiteId: 'gone::test' });
    expect(verdict).toMatchObject({ outcome: 'unavailable', reason: 'no-suite' });
    expect(exec.spawn).not.toHaveBeenCalled();
  });

  it('records an unknown repository as unavailable: no-suite', async () => {
    const { verifier, exec } = harness({ workdir: async () => null });
    const verdict = await verifier.verifyRun({ runId: 'run-1', repoId: 'nope', suiteId: SUITE.id });
    expect(verdict.reason).toBe('no-suite');
    expect(exec.spawn).not.toHaveBeenCalled();
  });

  it('records a ten-minute timeout as unavailable: timed-out — never as a failure', async () => {
    vi.useFakeTimers();
    expect(TEST_RUN_TIMEOUT_MS).toBe(10 * 60 * 1000);
    const { verifier, exec } = harness();
    const pending = verifier.verifyRun({ runId: 'run-1', repoId: 'repo-1', suiteId: SUITE.id });
    await flush();
    expect(exec.spawn).toHaveBeenCalledTimes(1);
    // One millisecond short of the deadline the run is still live…
    await vi.advanceTimersByTimeAsync(TEST_RUN_TIMEOUT_MS - 1);
    // …and at it, the runner kills the child and the check says why.
    await vi.advanceTimersByTimeAsync(1);
    const verdict = await pending;
    expect(verdict).toMatchObject({ outcome: 'unavailable', reason: 'timed-out', failed: 0 });
    expect(exec.children[0]!.process.kill).toHaveBeenCalled();
  });

  it('serialises two checks of one repository: the second spawns only after the first settles', async () => {
    const { verifier, exec } = harness();
    const first = verifier.verifyRun({ runId: 'run-1', repoId: 'repo-1', suiteId: SUITE.id });
    const second = verifier.verifyRun({ runId: 'run-2', repoId: 'repo-1', suiteId: SUITE.id });
    await flush();
    expect(exec.spawn).toHaveBeenCalledTimes(1);

    exec.children[0]!.stdout(VITEST_PASS);
    exec.children[0]!.close(0);
    await first;
    await flush();
    expect(exec.spawn).toHaveBeenCalledTimes(2);

    exec.children[1]!.stdout(VITEST_PASS);
    exec.children[1]!.close(0);
    expect((await second).outcome).toBe('pass');
  });

  it('does not hold one repository behind another', async () => {
    const { verifier, exec } = harness({ workdir: async (repoId) => `/repos/${repoId}` });
    void verifier.verifyRun({ runId: 'run-1', repoId: 'a', suiteId: SUITE.id });
    void verifier.verifyRun({ runId: 'run-2', repoId: 'b', suiteId: SUITE.id });
    await flush();
    expect(exec.spawn).toHaveBeenCalledTimes(2);
  });

  it('never writes to the repository: the one command it starts is the suite itself', async () => {
    const { verifier, exec } = harness();
    const pending = verifier.verifyRun({ runId: 'run-1', repoId: 'repo-1', suiteId: SUITE.id });
    await flush();
    exec.children[0]!.stdout(VITEST_FAIL);
    exec.children[0]!.close(1);
    await pending;
    // Even on a failing, dirty-tree run: no stash to "clean up", no checkout, no commit.
    expect(exec.commands).toEqual([{ command: 'pnpm', args: ['run', 'test'], cwd: '/repo/packages/app' }]);
    expect(exec.commands.some((c) => c.command === 'git' || c.args.includes('git'))).toBe(false);
  });

  it('never rejects when writing the verdict fails', async () => {
    const store = trustStore('untrusted');
    const { verifier } = harness({ trust: () => store, record: async () => Promise.reject(new Error('disk full')) });
    await expect(verifier.verifyRun({ runId: 'run-1', repoId: 'repo-1', suiteId: SUITE.id })).resolves.toMatchObject({
      outcome: 'unavailable',
    });
  });
});
