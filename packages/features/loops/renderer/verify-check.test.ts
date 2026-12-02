import type { LoopRunRecord, TestSuite } from '@midnite/studio-shared';
import { describe, expect, it } from 'vitest';

import { verdictPill } from './verdict-pill';
import { NO_CHECK, resolveVerifyPick, resolveVerifyValue, verifySuiteOptions } from './verify-suite-picker';

const run = (over: Partial<LoopRunRecord> = {}): LoopRunRecord => ({
  id: 'r1',
  loopId: 'automate',
  sessionId: 's1',
  startedAt: 1,
  composedPrompt: '/loop /midnite-build',
  checkedModifierIds: [],
  status: 'stopped',
  endedAt: 2,
  ...over,
});

const base = { checkedAt: 3, suiteId: 'app::test', passed: 4, failed: 0, skipped: 1, durationMs: 9, failures: [] };

describe('verdictPill', () => {
  it('draws nothing for a run with no Check — every run before Phase 94 B', () => {
    expect(verdictPill(run())).toBeNull();
  });

  it('draws nothing while the iteration is still live', () => {
    expect(verdictPill(run({ status: 'running', endedAt: undefined, verifySuiteId: 'app::test' }))).toBeNull();
  });

  it('says checking once the run ended and no verdict has landed', () => {
    expect(verdictPill(run({ verifySuiteId: 'app::test' }))?.tone).toBe('checking');
  });

  it('reads pass and fail off the suite counts', () => {
    expect(verdictPill(run({ verifySuiteId: 'app::test', verdict: { ...base, outcome: 'pass' } }))).toMatchObject({ tone: 'pass', label: 'Pass 4' });
    expect(verdictPill(run({ verifySuiteId: 'app::test', verdict: { ...base, outcome: 'fail', failed: 2 } }))).toMatchObject({ tone: 'fail', label: 'Fail 2' });
  });

  it('shows a timeout as unchecked, never as a failure', () => {
    const pill = verdictPill(run({ verifySuiteId: 'app::test', verdict: { ...base, outcome: 'unavailable', reason: 'timed-out' } }));
    expect(pill).toMatchObject({ tone: 'unavailable', label: 'Unchecked' });
    expect(pill?.title).toContain('timed out');
  });
});

const suite = (id: string): TestSuite => ({
  id,
  package: 'packages/app',
  packageName: '@midnite/studio-app',
  name: id.split('::')[1] ?? 'test',
  kind: 'unit',
  source: 'package.json',
  sourceFile: 'packages/app/package.json',
  displayCommand: 'pnpm run test',
  run: { command: 'pnpm', args: ['run', 'test'], cwd: '/repo/packages/app' },
});

describe('the Check picker', () => {
  const suites = [
    { suite: suite('app::test'), trusted: true },
    { suite: suite('app::e2e'), trusted: false },
  ];

  it('leads with No check, and lists an untrusted suite only as disabled', () => {
    const options = verifySuiteOptions(suites);
    expect(options[0]).toMatchObject({ id: NO_CHECK, label: 'No check' });
    expect(options.find((o) => o.id === 'app::test')?.isDisabled).toBeUndefined();
    expect(options.find((o) => o.id === 'app::e2e')).toMatchObject({ isDisabled: true });
  });

  it('defaults to No check, keeps a saved suite whose grant lapsed on show, and drops one that is gone', () => {
    expect(resolveVerifyValue(null, suites)).toBe(NO_CHECK);
    expect(resolveVerifyValue('app::test', suites)).toBe('app::test');
    // Still named by the run, so main records it Unchecked — the select must not say No check.
    expect(resolveVerifyValue('app::e2e', suites)).toBe('app::e2e');
    expect(resolveVerifyValue('gone::test', suites)).toBe(NO_CHECK);
  });

  it('with the host trust prompt, lists an untrusted suite as choosable and marks it not trusted', () => {
    const options = verifySuiteOptions(suites, { inlineTrust: true });
    expect(options.find((o) => o.id === 'app::e2e')).toMatchObject({ label: expect.stringContaining('(not trusted)') });
    expect(options.find((o) => o.id === 'app::e2e')?.isDisabled).toBeUndefined();
  });

  it('saves a trusted pick at once, and holds an untrusted one for its grant', () => {
    expect(resolveVerifyPick(NO_CHECK, suites)).toEqual({ save: null });
    expect(resolveVerifyPick('app::test', suites)).toEqual({ save: 'app::test' });
    expect(resolveVerifyPick('app::e2e', suites)).toEqual({ awaitTrust: 'app::e2e' });
  });
});
