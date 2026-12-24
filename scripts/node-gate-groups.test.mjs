import { describe, expect, it } from 'vitest';

import { NODE_GATE_PROJECTS, nodeGateGroups, projectsForGroup } from './node-gate-groups.mjs';

describe('node gate groups', () => {
  it('put every gate project in exactly one non-empty group', () => {
    const groups = nodeGateGroups(NODE_GATE_PROJECTS);
    const all = Object.values(groups).flat();
    expect(all.toSorted()).toEqual([...NODE_GATE_PROJECTS].toSorted());
    expect(new Set(all).size).toBe(all.length);
    for (const [name, projects] of Object.entries(groups)) expect(projects.length, name).toBeGreaterThan(0);
  });

  it('keep the modules together, halve the features evenly, and leave the rest in core', () => {
    const groups = nodeGateGroups(['./vitest.config.ts', 'packages/shared/vitest.config.ts', 'packages/features/a/vitest.config.ts', 'packages/features/b/vitest.config.ts', 'packages/features/c/vitest.config.ts', 'packages/modules/m/vitest.config.ts']);
    expect(groups).toEqual({
      core: ['./vitest.config.ts', 'packages/shared/vitest.config.ts'],
      'features-a': ['packages/features/a/vitest.config.ts', 'packages/features/c/vitest.config.ts'],
      'features-b': ['packages/features/b/vitest.config.ts'],
      modules: ['packages/modules/m/vitest.config.ts'],
    });
  });

  it('run every project with no group named, and refuse an unknown one', () => {
    expect(projectsForGroup(undefined)).toEqual(NODE_GATE_PROJECTS);
    expect(projectsForGroup('modules').every((p) => p.startsWith('packages/modules/'))).toBe(true);
    expect(() => projectsForGroup('nope')).toThrow(/unknown group/);
  });
});
