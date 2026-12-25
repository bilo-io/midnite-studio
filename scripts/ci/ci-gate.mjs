// ci-gate: the one verdict over every gating job (Phase 159). A skipped job is green on GitHub, so a mistake in
// an `if:` would pass for a lane that never ran. This fails when a job failed or was cancelled, and when one was
// skipped although `detect-changes` asked for it.
//
//   NEEDS='${{ toJSON(needs) }}' node scripts/ci/ci-gate.mjs

import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The detector output that lets each job be skipped. A job not named here may never be. */
export const SKIPPABLE = {
  'gate-node-app-test': 'run_app_test',
  'gate-native': 'run_native',
  e2e: 'run_e2e',
};

/** @param {Record<string, { result: string, outputs?: Record<string, string> }>} needs */
export function verdict(needs) {
  const detect = needs['detect-changes'];
  if (detect?.result !== 'success') return [`detect-changes: ${detect?.result ?? 'missing'}, so nothing says which lanes were needed`];
  const problems = [];
  for (const [job, { result }] of Object.entries(needs)) {
    if (result === 'success') continue;
    if (result !== 'skipped') problems.push(`${job}: ${result}`);
    else if (detect.outputs?.[SKIPPABLE[job]] !== 'false') problems.push(`${job}: skipped, but detect-changes did not rule it out`);
  }
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const needs = JSON.parse(process.env.NEEDS ?? '{}');
  for (const [job, { result }] of Object.entries(needs)) console.log(`${job}: ${result}`);
  const problems = verdict(needs);
  console.log(problems.length === 0 ? `\nci-gate OK (${needs['detect-changes'].outputs?.reason ?? ''})` : `\nci-gate FAILED\n  ${problems.join('\n  ')}`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}
