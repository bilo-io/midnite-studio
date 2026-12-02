// vitest: the comparison run's dispatch — ordering, the concurrency cap, timing, truncation and cancellation.
import { describe, expect, it, vi } from 'vitest';

import { COMPARE_LIMITS, hostedWarning, isHostedOllamaModel, isLoopbackHost, runComparison, type ComparisonTarget, type TargetRunner, type TargetRunOutcome } from './run';

const target = (id: string, extra: Partial<ComparisonTarget> = {}): ComparisonTarget => ({
  id,
  label: id.toUpperCase(),
  engine: 'ollama',
  agentProfileId: null,
  model: id,
  kind: 'ollama',
  hosted: false,
  available: true,
  ...extra,
});

/** A runner whose runs the test settles by hand. */
function manualRunner() {
  const runs: { target: ComparisonTarget; signal: AbortSignal; emit: (text: string) => void; settle: (o: TargetRunOutcome) => void }[] = [];
  const runner: TargetRunner = (t, _prompt, { signal, onEvent }) =>
    new Promise((resolve) => {
      runs.push({ target: t, signal, emit: (text) => onEvent({ kind: 'delta', text }), settle: resolve });
    });
  return { runner, runs };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('runComparison', () => {
  it('sends the prompt to every target and records output, first-token and completion times', async () => {
    let clock = 1000;
    const runner: TargetRunner = async (t, prompt, { onEvent }) => {
      clock += 40;
      onEvent({ kind: 'delta', text: `${t.id}:` });
      clock += 60;
      onEvent({ kind: 'delta', text: prompt });
      onEvent({ kind: 'usage', outputTokens: 7 });
      return { status: 'done' };
    };
    const cells = await runComparison({
      targets: [target('a'), target('b')],
      prompt: 'hello world',
      runner,
      signal: new AbortController().signal,
      onUpdate: () => undefined,
      now: () => clock,
      concurrency: 1,
    });
    expect(cells.map((c) => [c.targetId, c.status, c.output])).toEqual([
      ['a', 'done', 'a:hello world'],
      ['b', 'done', 'b:hello world'],
    ]);
    expect(cells[0]).toMatchObject({ ttftMs: 40, totalMs: 100, reportedTokens: 7 });
    expect(cells[0]!.estimatedTokens).toBeGreaterThan(0);
  });

  it('never runs more than `concurrency` targets at once, and caps a run at four', async () => {
    const { runner, runs } = manualRunner();
    const all = ['a', 'b', 'c', 'd', 'e'].map((id) => target(id));
    const done = runComparison({ targets: all, prompt: 'p', runner, signal: new AbortController().signal, onUpdate: () => undefined, concurrency: 2 });
    await tick();
    expect(runs.map((r) => r.target.id)).toEqual(['a', 'b']);
    runs[0]!.settle({ status: 'done' });
    await tick();
    expect(runs.map((r) => r.target.id)).toEqual(['a', 'b', 'c']);
    runs[1]!.settle({ status: 'done' });
    runs[2]!.settle({ status: 'done' });
    await tick();
    runs[3]!.settle({ status: 'done' });
    const cells = await done;
    expect(cells).toHaveLength(COMPARE_LIMITS.maxTargets);
    expect(runs.map((r) => r.target.id)).not.toContain('e');
  });

  it('refuses an unavailable target without calling the runner', async () => {
    const runner = vi.fn<TargetRunner>(async () => ({ status: 'done' }));
    const cells = await runComparison({
      targets: [target('a', { available: false, reason: 'Ollama is not running' })],
      prompt: 'p',
      runner,
      signal: new AbortController().signal,
      onUpdate: () => undefined,
    });
    expect(runner).not.toHaveBeenCalled();
    expect(cells[0]).toMatchObject({ status: 'error', error: 'Ollama is not running' });
  });

  it('stops a run whose output passes the cap and marks it truncated', async () => {
    const { runner, runs } = manualRunner();
    const done = runComparison({ targets: [target('a')], prompt: 'p', runner, signal: new AbortController().signal, onUpdate: () => undefined, maxOutputChars: 10 });
    await tick();
    runs[0]!.emit('0123456');
    expect(runs[0]!.signal.aborted).toBe(false);
    runs[0]!.emit('789abc');
    expect(runs[0]!.signal.aborted).toBe(true);
    runs[0]!.emit('ignored');
    runs[0]!.settle({ status: 'cancelled' });
    const [cell] = await done;
    expect(cell).toMatchObject({ status: 'truncated', output: '0123456789' });
  });

  it('cancels running targets and skips queued ones when the run is aborted', async () => {
    const { runner, runs } = manualRunner();
    const ac = new AbortController();
    const done = runComparison({ targets: [target('a'), target('b')], prompt: 'p', runner, signal: ac.signal, onUpdate: () => undefined, concurrency: 1 });
    await tick();
    ac.abort();
    expect(runs[0]!.signal.aborted).toBe(true);
    runs[0]!.settle({ status: 'cancelled' });
    const cells = await done;
    expect(cells.map((c) => c.status)).toEqual(['cancelled', 'cancelled']);
    expect(runs).toHaveLength(1);
  });

  it('turns a runner that throws into an error cell', async () => {
    const runner: TargetRunner = () => Promise.reject(new Error('boom'));
    const [cell] = await runComparison({ targets: [target('a')], prompt: 'p', runner, signal: new AbortController().signal, onUpdate: () => undefined });
    expect(cell).toMatchObject({ status: 'error', error: 'boom' });
  });
});

describe('hostedWarning / isHostedOllamaModel', () => {
  it('asks only when a target leaves this machine', () => {
    expect(hostedWarning([target('a')])).toBeNull();
    expect(hostedWarning([target('a'), target('claude', { hosted: true, label: 'Claude' })])).toContain('Claude');
  });

  it('spots Ollama cloud models', () => {
    expect(isHostedOllamaModel('gpt-oss:120b-cloud')).toBe(true);
    expect(isHostedOllamaModel('deepseek-v3.1:671b:cloud')).toBe(true);
    expect(isHostedOllamaModel('llama3.1:8b')).toBe(false);
  });
});

describe('isLoopbackHost', () => {
  it('treats this machine as local and anything else as remote', () => {
    for (const h of ['', 'http://127.0.0.1:11434', 'localhost:11434', 'http://[::1]:11434', '0.0.0.0']) expect(isLoopbackHost(h)).toBe(true);
    for (const h of ['http://gpu-box.lan:11434', '10.0.0.5:11434', 'https://ollama.example.com']) expect(isLoopbackHost(h)).toBe(false);
  });
});
