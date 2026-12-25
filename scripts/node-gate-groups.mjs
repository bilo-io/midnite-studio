// node-gate-groups: the node gate's Vitest projects, split into groups that each run in their own process.
//
// Why groups: Vitest keeps every transformed module (code plus its inlined source map) in the module graph of
// the project that loaded it, for the life of the run, in the main process. The node gate's projects alias the
// same sources (`shared`, `frame`, the features) to `src`, so each project transforms and holds its own copy.
// One `vitest run` over all ~66 projects peaked at 5.7 GB RSS in the main process locally, and on the 16 GB
// ubuntu runner (V8 heap limit ~4 GB) it ground through GC for 24 minutes and died "JavaScript heap out of
// memory" on every main run. Measured alone, the features peak at 3.0 GB and the modules at 2.1 GB; split as
// below, no group passes about half the runner's heap limit, and the groups run one after another, so the
// peaks do not add.
//
// Self-contained (no @midnite/* imports), so both `vitest.node-gate.config.ts` and `scripts/test-node.mjs`
// can read it before anything is built.

import { NODE_PROJECTS, projectDir } from './gate-projects-check.mjs';

/** The env var `vitest.node-gate.config.ts` reads to run one group; unset, it runs every project. */
export const NODE_GATE_GROUP_ENV = 'MSTUDIO_NODE_GATE_GROUP';

/** The env var that narrows a run to some projects' tests (comma-separated ids); unset, every project's run. */
export const NODE_GATE_ONLY_ENV = 'MSTUDIO_NODE_GATE_ONLY';

/** Every Vitest config the node gate runs, relative to the repo root. */
export const NODE_GATE_PROJECTS = [
  ...NODE_PROJECTS.filter((id) => id !== 'app').map((id) => `${projectDir(id)}/vitest.config.ts`),
  './vitest.config.ts',
  // Phase 146 B4: apps/* are not scanned by NODE_PROJECTS, so the mobile project is listed explicitly.
  './apps/mobile/vitest.config.ts',
];

/**
 * Splits project config paths into the gate's groups: the modules, the features in two halves (alternating,
 * so a new feature lands in whichever half it falls and the halves stay even), and everything else.
 *
 * @param {string[]} projects
 * @returns {Record<string, string[]>}
 */
export function nodeGateGroups(projects) {
  const features = projects.filter((p) => p.startsWith('packages/features/'));
  return {
    core: projects.filter((p) => !p.startsWith('packages/features/') && !p.startsWith('packages/modules/')),
    'features-a': features.filter((_, i) => i % 2 === 0),
    'features-b': features.filter((_, i) => i % 2 === 1),
    modules: projects.filter((p) => p.startsWith('packages/modules/')),
  };
}

/**
 * The configs an affected-only run needs: those projects' own, plus the repo-wide scripts suite, whose tests read
 * files all over the workspace. `app` never matches: its tests are sharded elsewhere, so no config here is its own.
 *
 * @param {string | undefined} only — comma-separated project ids; unset or empty keeps every config
 * @param {string[]} [projects]
 * @returns {string[]}
 */
export function onlyProjects(only, projects = NODE_GATE_PROJECTS) {
  if (!only) return projects;
  const ids = only.split(',');
  const wanted = new Set(['./vitest.config.ts']);
  if (ids.includes('mobile')) wanted.add('./apps/mobile/vitest.config.ts');
  for (const id of ids) if (NODE_PROJECTS.includes(id)) wanted.add(`${projectDir(id)}/vitest.config.ts`);
  return projects.filter((p) => wanted.has(p));
}

/**
 * The projects one gate process runs: the named group, or every project when no group is named.
 *
 * @param {string | undefined} group
 * @param {string[]} [projects]
 * @returns {string[]}
 */
export function projectsForGroup(group, projects = NODE_GATE_PROJECTS) {
  if (!group) return projects;
  const groups = nodeGateGroups(projects);
  const picked = groups[group];
  if (!picked) throw new Error(`${NODE_GATE_GROUP_ENV}=${group}: unknown group (known: ${Object.keys(groups).join(', ')})`);
  return picked;
}
