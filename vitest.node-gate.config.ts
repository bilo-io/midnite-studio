import { readFileSync } from 'node:fs';
import path from 'node:path';

import { defineConfig } from 'vitest/config';

import { NODE_GATE_GROUP_ENV, NODE_GATE_ONLY_ENV, NODE_GATE_PROJECTS, onlyProjects, projectsForGroup } from './scripts/node-gate-groups.mjs';

export { NODE_GATE_PROJECTS };

/**
 * The gate's own timeouts: a busy CI runner needs longer than Vitest's 5s per test and 10s per hook.
 *
 * They are set on every project, not at the root: Vitest gives a project loaded from its own config file none
 * of the root's `test` options, and passes only `testTimeout`, never `hookTimeout`, down from the CLI. A
 * project config that asks for more than this would be lowered, so `scripts/node-gate-groups.test.mjs` fails on one.
 */
export const NODE_GATE_TIMEOUT_MS = 30_000;

function gateProject(configFile: string) {
  const root = path.resolve(import.meta.dirname, path.dirname(configFile));
  const { name } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { name: string };
  return {
    extends: configFile,
    root,
    test: { name, testTimeout: NODE_GATE_TIMEOUT_MS, hookTimeout: NODE_GATE_TIMEOUT_MS },
  };
}

// `moon run root:test-node` runs this config once per group (scripts/test-node.mjs), one process each, because
// a single process over every project ran the main process out of heap; see scripts/node-gate-groups.mjs.
// Run directly with no group set, it still runs every project in one process.
export default defineConfig({
  test: {
    projects: onlyProjects(process.env[NODE_GATE_ONLY_ENV], projectsForGroup(process.env[NODE_GATE_GROUP_ENV])).map(gateProject),
  },
});
