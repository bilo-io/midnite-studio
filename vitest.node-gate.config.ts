import { defineConfig } from 'vitest/config';
import { NODE_GATE_GROUP_ENV, NODE_GATE_PROJECTS, projectsForGroup } from './scripts/node-gate-groups.mjs';

export { NODE_GATE_PROJECTS };

// `moon run root:test-node` runs this config once per group (scripts/test-node.mjs), one process each, because
// a single process over every project ran the main process out of heap; see scripts/node-gate-groups.mjs.
// Run directly with no group set, it still runs every project in one process.
export default defineConfig({
  test: {
    projects: projectsForGroup(process.env[NODE_GATE_GROUP_ENV]),
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
