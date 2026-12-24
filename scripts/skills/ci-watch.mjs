#!/usr/bin/env node
// CI watcher (Phase 151 Theme H): polls a PR's checks until green/merged/closed and fails fast. The first
// real failure cancels what is left of that run and prints the failing job's log tail, so the fix starts
// at once. With --rerun-flakes-once, a known flake or an outage (a 502, a lost runner) is restarted once,
// and a job that never got a runner up to three times. Stops at once on a billing lock.
//
//   node scripts/skills/ci-watch.mjs <pr> [--until green|merged|closed] [--rerun-flakes-once]
//        [--no-cancel] [--interval s] [--timeout m] [--json] [--no-llm]
//
// Exit codes: 0 reached target, 1 real failure, 2 usage, 3 timeout, 4 billing lock, 5 closed/merged
// when waiting for green, 6 gh error. `--no-llm` is accepted and a no-op (no LLM use here).
import { fileURLToPath } from 'node:url';
import { defaultRun, ghJson, prView } from './lib/gh.mjs';
import { REPO, arg, repoToken } from './lib/pr-common.mjs';
import { FAILURE_LINE, classifyChecks, failureLines } from './pr-feedback.mjs';

export const EXIT = { ok: 0, fail: 1, usage: 2, timeout: 3, billing: 4, closed: 5, error: 6 };
export const LOG_TAIL_LINES = 80;
/** Tries for a job no runner picked up; each costs GitHub's own 15-minute wait. */
export const MAX_NO_RUNNER = 3;
/** Failed gh calls in a row before giving up: a watch runs for an hour, and one network blip must not end it. */
export const MAX_GH_ERRORS = 5;

export const tail = (text, n = LOG_TAIL_LINES) => String(text).split('\n').slice(-n).join('\n');

/** What to read first: the first failure with its assertion, then the end of the step that failed, not the job's cleanup. */
export function failureExcerpt(text) {
  const end = text.search(/^##\[error\]Process completed/m);
  const lines = (end < 0 ? text : text.slice(0, end)).trimEnd().split('\n');
  const first = lines.findIndex((l) => FAILURE_LINE.test(l));
  const rest = Math.max(0, lines.length - LOG_TAIL_LINES);
  if (first < 0 || first >= rest) return tail(lines.join('\n'));
  const half = LOG_TAIL_LINES / 2;
  return [...lines.slice(first, first + half), '…', ...lines.slice(Math.max(first + half, lines.length - half))].join('\n');
}

const isNoRunner = (item, checks) => item.kind === 'infra' && checks.some((c) => c.name === item.name && c.bucket === 'cancel');

const runIdOf = (check) => /\/runs\/(\d+)/.exec(check.link ?? '')?.[1];

/** Pure decision for one poll: `{done, code?, reason, failing[], rerun[]}`. */
export function decide({ view, checks, until = 'green', rerunFlakes = false, reran = new Set(), logs = {}, noRunner = 0 }) {
  const state = view.state; // OPEN | MERGED | CLOSED
  if (until === 'merged') {
    if (state === 'MERGED') return { done: true, code: EXIT.ok, reason: 'merged' };
    if (state === 'CLOSED') return { done: true, code: EXIT.closed, reason: 'closed without merging' };
    return { done: false, reason: 'waiting for merge' };
  }
  if (until === 'closed') return state === 'OPEN' ? { done: false, reason: 'still open' } : { done: true, code: EXIT.ok, reason: state.toLowerCase() };
  if (state !== 'OPEN') return { done: true, code: EXIT.closed, reason: `PR is ${state.toLowerCase()}` };
  const cls = classifyChecks(checks, { logs });
  if (cls.billing) return { done: true, code: EXIT.billing, reason: 'Actions billing lock: CI will not run; reruns will not help', cls };
  const pending = checks.filter((c) => c.bucket === 'pending');
  const never = cls.items.filter((i) => i.runId && isNoRunner(i, checks));
  const ids = (items) => [...new Set(items.map((i) => i.runId))];
  const retry = rerunFlakes ? cls.items.filter((i) => ['flake', 'infra'].includes(i.kind) && i.runId && !reran.has(i.runId) && !never.includes(i)) : [];
  const failing = cls.items.filter((i) => i.kind !== 'cancelled' && !never.includes(i) && !retry.includes(i));
  // A failure that needs a fix comes first: its push starts a new run, so restarting this one is wasted.
  if (failing.length) return { done: true, code: EXIT.fail, reason: `failing: ${failing.map((i) => `${i.kind}:${i.name}`).join(', ')}`, failing };
  if (retry.length) return { done: false, reason: `restarting after ${retry.map((i) => `${i.kind}:${i.name}`).join(', ')}`, rerun: ids(retry) };
  if (cls.items.length && pending.length === 0) {
    // Nothing to fix here, so jobs that did get a runner were left to finish first.
    if (rerunFlakes && never.length && noRunner < MAX_NO_RUNNER) {
      return { done: false, reason: `no runner for ${never.map((i) => i.name).join(', ')}, trying again`, rerun: ids(never), noRunner: true };
    }
    return { done: true, code: EXIT.fail, reason: `did not run: ${cls.items.map((i) => i.name).join(', ')}`, failing: [] };
  }
  if (pending.length) return { done: false, reason: `${pending.length} pending` };
  if (checks.length === 0) return { done: false, reason: 'no checks yet' };
  return { done: true, code: EXIT.ok, reason: 'all checks green' };
}

/**
 * `gh pr checks` exits non-zero (8) while checks fail or pend yet still prints the JSON, so read stdout off
 * the rejection too. "no checks reported" is an empty list; anything unparseable is `null`.
 */
export async function fetchChecks(n, { run, env, repo }) {
  const args = ['pr', 'checks', String(n), '--json', 'name,state,bucket,workflow,link,startedAt,completedAt', '--repo', repo];
  let out;
  try {
    out = await run(args, { env });
  } catch (e) {
    out = e?.stdout;
    if (!out || !String(out).trim()) return /no checks/i.test(String(e?.stderr ?? e?.message ?? '')) ? [] : null;
  }
  try {
    return String(out).trim() ? JSON.parse(out) : [];
  } catch {
    return null;
  }
}

/**
 * A failed or cancelled job's own text: its log, else its annotations (all a job that never started has).
 * `gh run view --log-failed` refuses until the whole run is over, which is what failing fast avoids.
 */
export async function fetchJobText(check, { run, env, repo }) {
  const job = /\/job\/(\d+)/.exec(check.link ?? '')?.[1];
  if (!job) return '';
  const tryRun = (args) => run(args, { env }).then(String, () => '');
  const logs = ['api', `repos/${repo}/actions/jobs/${job}/logs`];
  const log =
    check.bucket === 'cancel'
      ? ''
      : // Newer gh refuses a coloured log without the flag; older gh doesn't know it.
        (await tryRun([...logs, '--allow-escape-sequences'])) || (await tryRun(logs));
  // eslint-disable-next-line no-control-regex
  if (log.trim()) return log.replace(/\u001b\[[0-9;]*m/g, '').replace(/^\S+Z /gm, '');
  return tryRun(['api', `repos/${repo}/check-runs/${job}/annotations`, '-q', '.[].message']);
}

/** Cancel a run and wait until GitHub says it is over; only then can it be rerun. */
async function stopRun(id, { run, env, repo, sleep }) {
  await run(['run', 'cancel', id, '--repo', repo], { env }).catch(() => {});
  for (let i = 0; i < 24; i += 1) {
    const view = await ghJson(['run', 'view', id, '--json', 'status', '--repo', repo], { run, env });
    if (view.ok && view.data?.status === 'completed') return true;
    await sleep(5000);
  }
  return false;
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write('usage: ci-watch.mjs <pr> [--until green|merged|closed] [--rerun-flakes-once] [--no-cancel] [--interval s] [--timeout m] [--json] [--no-llm]\n');
    return EXIT.ok;
  }
  const n = argv.find((a) => /^\d+$/.test(a));
  const until = arg(argv, '--until') ?? 'green';
  if (!n || !['green', 'merged', 'closed'].includes(until)) {
    process.stderr.write('usage: ci-watch.mjs <pr> [--until green|merged|closed] [--rerun-flakes-once] [--interval s] [--timeout m]\n');
    return EXIT.usage;
  }
  const interval = Number(arg(argv, '--interval') ?? 30) * 1000;
  const timeout = Number(arg(argv, '--timeout') ?? 90) * 60_000;
  const json = argv.includes('--json');
  const rerunFlakes = argv.includes('--rerun-flakes-once');
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((s) => process.stderr.write(`${s}\n`));
  const run = deps.ghRun ?? defaultRun;
  const o = { repo: REPO, env: { GH_TOKEN: deps.token ?? repoToken() }, run };
  const start = now();
  const cancel = !argv.includes('--no-cancel');
  const reran = new Set();
  const texts = new Map(); // by job link, which is new for every attempt
  const stale = new Set(); // links of the attempt a rerun replaced, which GitHub lists for a moment longer
  let noRunner = 0;
  let ghErrors = 0;
  let last = null;
  for (;;) {
    const view = await prView(n, { ...o, fields: 'state,isDraft,headRefName,url' });
    const fetched = view.ok ? await fetchChecks(n, o) : null;
    if (fetched === null) {
      log(view.ok ? 'gh pr checks failed' : `gh: ${view.kind}: ${view.message}`);
      ghErrors += 1;
      if (ghErrors >= MAX_GH_ERRORS || view.kind === 'auth' || view.kind === 'not-found') return EXIT.error;
      await sleep(interval);
      continue;
    }
    ghErrors = 0;
    const checks = fetched.map((c) => (stale.has(c.link) ? { ...c, bucket: 'pending' } : c));
    const logs = {};
    for (const c of until === 'green' ? checks : []) {
      if (c.bucket !== 'fail' && c.bucket !== 'cancel') continue;
      if (!texts.has(c.link)) texts.set(c.link, await fetchJobText(c, o));
      // A cancelled job has only annotations, all of them about why.
      logs[c.name] = c.bucket === 'cancel' ? texts.get(c.link) : failureLines(texts.get(c.link));
    }
    const pendingRuns = new Set(checks.filter((c) => c.bucket === 'pending').map(runIdOf));
    const d = decide({ view: view.data, checks, until, rerunFlakes, reran, noRunner, logs });
    if (d.reason !== last) log(`pr #${n}: ${d.reason}`);
    last = d.reason;
    if (d.rerun) {
      if (d.noRunner) noRunner += 1;
      for (const id of d.rerun) {
        if (!d.noRunner) reran.add(id);
        for (const c of checks) if (runIdOf(c) === id && c.bucket !== 'pass' && c.bucket !== 'skipping') stale.add(c.link);
        if (pendingRuns.has(id)) await stopRun(id, { ...o, sleep });
        const r = await (deps.rerun ?? run)(['run', 'rerun', id, '--failed', '--repo', REPO], { env: o.env }).then(() => null, (e) => e);
        if (r) {
          log(`could not rerun ${id}: ${String(r.stderr || r.message).trim().slice(0, 200)}`);
          return EXIT.error;
        }
      }
    } else if (d.done) {
      const failing = (d.failing ?? []).filter((i) => i.runId);
      const tails = failing.slice(0, 2).map((f) => ({ name: f.name, tail: failureExcerpt(texts.get(checks.find((c) => c.name === f.name)?.link) || '(no log available)') }));
      const cancelled = [];
      for (const id of cancel ? new Set(failing.map((f) => f.runId)) : []) {
        if (!pendingRuns.has(id)) continue;
        const ok = await run(['run', 'cancel', id, '--repo', REPO], { env: o.env }).then(() => true, () => false);
        if (ok) cancelled.push(id);
        log(ok ? `cancelled the rest of run ${id}` : `could not cancel run ${id}`);
      }
      const result = { pr: Number(n), code: d.code, reason: d.reason, reran: [...reran], cancelled, logs: tails };
      (deps.out ?? ((s) => process.stdout.write(s)))(json ? `${JSON.stringify(result, null, 2)}\n` : `${d.reason}\n${tails.map((l) => `--- ${l.name}\n${l.tail}`).join('\n')}${tails.length ? '\n' : ''}`);
      return d.code;
    }
    if (now() - start >= timeout) {
      log(`timeout after ${Math.round((now() - start) / 60_000)}m: ${last}`);
      return EXIT.timeout;
    }
    await sleep(interval);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().then((c) => process.exit(c));
