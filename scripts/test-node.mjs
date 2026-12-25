// test-node: the node gate's Vitest run (`moon run root:test-node`), one process per group, one after another.
// Why it is split, with the numbers, is in node-gate-groups.mjs. Every group runs even after one fails, so a
// red gate reports every failure at once; the exit code is non-zero if any group failed or was killed.
// `--only=<ids>` (comma-separated project ids) runs those projects and the repo-wide scripts suite; CI passes the
// affected ones (scripts/ci/affected.mjs). Other extra arguments are passed through to every `vitest run` (e.g. `-- --reporter=dot`).

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { NODE_GATE_GROUP_ENV, NODE_GATE_ONLY_ENV, NODE_GATE_PROJECTS, nodeGateGroups, onlyProjects } from './node-gate-groups.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vitestBin = path.join(repoRoot, 'node_modules', 'vitest', 'vitest.mjs');

const args = process.argv.slice(2);
const onlyArg = args.find((a) => a.startsWith('--only='));
const only = onlyArg?.slice('--only='.length) ?? process.env[NODE_GATE_ONLY_ENV] ?? '';
const passThrough = args.filter((a) => a !== onlyArg);

const groups = nodeGateGroups(NODE_GATE_PROJECTS);
const results = [];
for (const [name, all] of Object.entries(groups)) {
  const projects = onlyProjects(only, all);
  if (projects.length === 0) continue;
  console.log(`\n▶ node gate group ${name} (${projects.length} projects)\n`);
  const started = Date.now();
  const run = spawnSync(process.execPath, [vitestBin, 'run', '--config', 'vitest.node-gate.config.ts', ...passThrough], {
    cwd: repoRoot,
    stdio: 'inherit',
    env: { ...process.env, [NODE_GATE_GROUP_ENV]: name, [NODE_GATE_ONLY_ENV]: only },
  });
  const outcome = run.error ? `error: ${run.error.message}` : run.signal ? `killed by ${run.signal}` : run.status === 0 ? 'passed' : `failed (exit ${run.status})`;
  results.push({ name, projects: projects.length, outcome, ok: outcome === 'passed', secs: Math.round((Date.now() - started) / 1000) });
  // Interrupted (Ctrl-C, a cancelled job): stop rather than start the next group.
  if (run.signal === 'SIGINT' || run.signal === 'SIGTERM') break;
}

console.log('\nnode gate groups:');
for (const r of results) console.log(`  ${r.ok ? '✓' : '✗'} ${r.name.padEnd(11)} ${String(r.projects).padStart(3)} projects  ${String(r.secs).padStart(4)}s  ${r.outcome}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
