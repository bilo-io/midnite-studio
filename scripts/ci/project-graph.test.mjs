import { describe, expect, it } from 'vitest';
import { diffGraphs, ownerOf, parseMoonYml, readProjects, withDependents } from './project-graph.mjs';

const P = (id, source, ...dependsOn) => ({ id, source, dependsOn });

describe('parseMoonYml', () => {
  it('reads the id, both dependsOn forms and the projects task deps name', () => {
    const text = [
      "id: 'module-x' # the module",
      'dependsOn:',
      "  - 'shared'",
      '  # why',
      "  - id: 'frame'",
      "    scope: 'development'",
      '  - runtime',
      'tasks:',
      '  build:',
      '    deps:',
      "      - 'root:install'",
      "      - 'feature-report:build'",
      "      - '^:build'",
      '    inputs:',
      "      - 'src/**/*'",
    ].join('\n');
    expect(parseMoonYml(text)).toEqual({ id: 'module-x', dependsOn: ['shared', 'frame', 'runtime', 'root', 'feature-report'] });
  });

  it('refuses a form it does not know rather than dropping an edge', () => {
    expect(() => parseMoonYml("dependsOn: ['shared']")).toThrow(/inline dependsOn/);
    expect(() => parseMoonYml('dependsOn:\n  - "a b"')).toThrow(/unsupported/);
  });
});

describe('the graph', () => {
  const projects = [P('shared', 'packages/shared'), P('feature-a', 'packages/features/a', 'shared'), P('app', 'packages/app', 'feature-a'), P('site', 'packages/website')];

  it('owns a file by the longest folder, and nothing at the root', () => {
    expect(ownerOf('packages/features/a/x.ts', projects)).toBe('feature-a');
    expect(ownerOf('packages/app/src/x.ts', projects)).toBe('app');
    expect(ownerOf('packages/application/x.ts', projects)).toBeNull();
    expect(ownerOf('moon.yml', projects)).toBeNull();
  });

  it('follows dependents all the way up, and never sideways or down', () => {
    expect(withDependents(['shared'], projects)).toEqual(['app', 'feature-a', 'shared']);
    expect(withDependents(['feature-a'], projects)).toEqual(['app', 'feature-a']);
    expect(withDependents(['site'], projects)).toEqual(['site']);
  });

  it('reports every kind of difference from moon', () => {
    const moon = [
      { id: 'root', source: '.', dependencies: [] },
      { id: 'a', source: 'packages/a', dependencies: [{ id: 'root' }, { id: 'b' }] },
      { id: 'c', source: 'packages/c' },
    ];
    expect(diffGraphs([P('a', 'packages/a', 'd'), P('e', 'packages/e')], moon)).toEqual(['a: missing b', 'a: extra d', 'c: only in moon', 'e: not in moon']);
  });
});

describe('this workspace', () => {
  const projects = readProjects();

  it('knows the apps a feature and a module reach', () => {
    expect(withDependents(['feature-notes'], projects)).toEqual(expect.arrayContaining(['module-mind', 'app-mind', 'app', 'desktop', 'studio']));
    expect(withDependents(['module-simulator'], projects)).toEqual(['app', 'app-science', 'desktop', 'module-simulator', 'studio']);
  });

  it('never lets the root install task stand for a code dependency', () => {
    expect(projects.some((p) => p.dependsOn.includes('root'))).toBe(false);
  });
});
