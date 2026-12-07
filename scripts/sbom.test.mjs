import { describe, expect, it } from 'vitest';
import { buildBom, expandFromDisk, flagValue, npmPurl, parseLockIntegrity, SBOM_TARGETS, sriToHash, targetFor, toLicenses } from './sbom.mjs';
import { ENGINE_PACKAGES } from './vendor-game-engines.mjs';

const LOCK = `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      react:
        specifier: ^19.0.0
        version: 19.2.8

packages:

  '@scope/pkg@1.0.0':
    resolution: {integrity: sha512-AAAA}
    engines: {node: '>=18'}

  react@19.2.8:
    resolution: {integrity: sha512-3q2+7w==}

  tarball@1.0.0:
    resolution: {tarball: https://example.test/t.tgz}

snapshots:

  react@19.2.8:
    resolution: {integrity: sha512-WRONG}
`;

describe('npmPurl', () => {
  it('percent-encodes the scope', () => {
    expect(npmPurl('@bilo-io/ui', '1.2.3')).toBe('pkg:npm/%40bilo-io/ui@1.2.3');
    expect(npmPurl('react', '19.2.8')).toBe('pkg:npm/react@19.2.8');
  });
});

describe('sriToHash', () => {
  it('turns base64 SRI into a hex CycloneDX hash', () => {
    expect(sriToHash('sha512-3q2+7w==')).toEqual({ alg: 'SHA-512', content: 'deadbeef' });
    expect(sriToHash('sha1-3q2+7w==')).toEqual({ alg: 'SHA-1', content: 'deadbeef' });
  });
  it('ignores anything that is not SRI', () => {
    expect(sriToHash(undefined)).toBeUndefined();
    expect(sriToHash('md5-xyz')).toBeUndefined();
  });
});

describe('parseLockIntegrity', () => {
  it('reads integrity from packages: only, keyed name@version', () => {
    const m = parseLockIntegrity(LOCK);
    expect(m.get('@scope/pkg@1.0.0')).toBe('sha512-AAAA');
    expect(m.get('react@19.2.8')).toBe('sha512-3q2+7w==');
    expect(m.has('tarball@1.0.0')).toBe(false);
    expect(m.size).toBe(2);
  });
});

describe('toLicenses', () => {
  it('keeps an SPDX id or expression as an expression', () => {
    expect(toLicenses({ license: 'MIT' })).toEqual([{ expression: 'MIT' }]);
    expect(toLicenses({ license: '(MIT OR Apache-2.0)' })).toEqual([{ expression: '(MIT OR Apache-2.0)' }]);
  });
  it('reads the legacy object and array forms', () => {
    expect(toLicenses({ license: { type: 'ISC' } })).toEqual([{ expression: 'ISC' }]);
    expect(toLicenses({ licenses: [{ type: 'MIT' }, { type: 'GPL-2.0' }] })).toEqual([{ expression: '(MIT OR GPL-2.0)' }]);
  });
  it('falls back to a name for free text, and nothing for none', () => {
    expect(toLicenses({ license: 'SEE LICENSE IN LICENSE.md' })).toEqual([{ license: { name: 'SEE LICENSE IN LICENSE.md' } }]);
    expect(toLicenses({})).toBeUndefined();
    expect(toLicenses(undefined)).toBeUndefined();
  });
});

describe('buildBom', () => {
  const projects = [
    {
      name: '@midnite/app-studio',
      version: '0.1.0',
      dependencies: { '@midnite/studio-app': { version: 'link:../../packages/app' } },
    },
    {
      name: '@midnite/studio-app',
      version: '0.1.0',
      dependencies: {
        react: { version: '19.2.8', path: '/nm/react', dependencies: { 'loose-envify': { version: '1.4.0', path: '/nm/le' } } },
        '@scope/pkg': { version: '1.0.0', path: '/nm/scope-pkg', dependencies: { react: { version: '19.2.8', path: '/nm/react' } } },
      },
      optionalDependencies: { fsevents: { version: '2.3.3', path: '/nm/fsevents' } },
    },
  ];
  const licenses = { '/nm/react': { license: 'MIT' }, '/nm/scope-pkg': { license: 'Apache-2.0' } };
  const bom = buildBom({
    projects,
    integrity: parseLockIntegrity(LOCK),
    readPackageJson: (p, name) => (p ? licenses[p] : name === 'electron' ? { license: 'MIT' } : undefined),
    app: { name: 'Midnite Studio', version: '0.1.0' },
    runtime: { name: 'electron', version: '40.0.0' },
    timestamp: '2026-12-07T00:00:00.000Z',
    serial: 'urn:uuid:00000000-0000-4000-8000-000000000000',
  });

  it('is a CycloneDX 1.6 document with the app as the top component', () => {
    expect(bom).toMatchObject({ bomFormat: 'CycloneDX', specVersion: '1.6', version: 1 });
    expect(bom.metadata.component).toEqual({
      type: 'application',
      'bom-ref': 'workspace:@midnite/app-studio',
      name: 'Midnite Studio',
      version: '0.1.0',
    });
  });

  it('lists each registry package once, with purl, licence and hash', () => {
    const refs = bom.components.map((c) => c['bom-ref']);
    expect(refs.filter((r) => r === 'pkg:npm/react@19.2.8')).toHaveLength(1);
    expect(bom.components.find((c) => c.name === 'react')).toEqual({
      type: 'library',
      'bom-ref': 'pkg:npm/react@19.2.8',
      name: 'react',
      version: '19.2.8',
      purl: 'pkg:npm/react@19.2.8',
      licenses: [{ expression: 'MIT' }],
      hashes: [{ alg: 'SHA-512', content: 'deadbeef' }],
    });
    expect(bom.components.find((c) => c.name === 'pkg')).toMatchObject({ group: '@scope', purl: 'pkg:npm/%40scope/pkg@1.0.0' });
    expect(refs).toContain('pkg:npm/fsevents@2.3.3');
    expect(refs).toContain('pkg:npm/loose-envify@1.4.0');
  });

  it('lists workspace packages but not the app itself, and Electron as the framework', () => {
    const refs = bom.components.map((c) => c['bom-ref']);
    expect(refs).toContain('workspace:@midnite/studio-app');
    expect(refs).not.toContain('workspace:@midnite/app-studio');
    expect(bom.components.find((c) => c.name === 'electron')).toMatchObject({ type: 'framework', licenses: [{ expression: 'MIT' }] });
  });

  it('carries the dependency graph, with every ref resolvable', () => {
    const deps = Object.fromEntries(bom.dependencies.map((d) => [d.ref, d.dependsOn]));
    expect(deps['workspace:@midnite/app-studio']).toEqual(['pkg:npm/electron@40.0.0', 'workspace:@midnite/studio-app']);
    expect(deps['pkg:npm/%40scope/pkg@1.0.0']).toEqual(['pkg:npm/react@19.2.8']);
    expect(deps['pkg:npm/react@19.2.8']).toEqual(['pkg:npm/loose-envify@1.4.0']);
    const known = new Set([bom.metadata.component['bom-ref'], ...bom.components.map((c) => c['bom-ref'])]);
    for (const d of bom.dependencies) {
      expect(known.has(d.ref)).toBe(true);
      for (const to of d.dependsOn) expect(known.has(to)).toBe(true);
    }
  });

  it('is deterministic for the same input', () => {
    const again = buildBom({
      projects,
      integrity: parseLockIntegrity(LOCK),
      readPackageJson: (p, name) => (p ? licenses[p] : name === 'electron' ? { license: 'MIT' } : undefined),
      app: { name: 'Midnite Studio', version: '0.1.0' },
      runtime: { name: 'electron', version: '40.0.0' },
      timestamp: '2026-12-07T00:00:00.000Z',
      serial: 'urn:uuid:00000000-0000-4000-8000-000000000000',
    });
    expect(JSON.stringify(again)).toBe(JSON.stringify(bom));
  });
});

describe('expandFromDisk', () => {
  // A pnpm-shaped tree: `pnpm ls` reported b as deduped (no subtree); the disk says b -> c.
  const disk = {
    '/s/a': { version: '1.0.0', dependencies: { b: '^1' } },
    '/s/b': { version: '1.0.0', dependencies: { c: '^1' }, optionalDependencies: { fsevents: '^2', present: '^1' } },
    '/s/c': { version: '2.0.0', dependencies: { a: '^1' } }, // a cycle back to a
    '/s/present': { version: '1.0.0' },
  };
  const at = { b: '/s/b', c: '/s/c', a: '/s/a', present: '/s/present' };
  const expanded = expandFromDisk(
    [{ name: 'ws', version: '0.0.0', dependencies: { a: { version: '1.0.0', path: '/link/a' }, w: { version: 'link:../w' } } }],
    {
      readPackageJson: (dir) => disk[dir],
      resolveDep: (_from, dep) => at[dep],
      realpath: (p) => (p === '/link/a' ? '/s/a' : p),
    },
  );

  it('rebuilds each subtree from package.json, keeping links as they are', () => {
    const a = expanded[0].dependencies.a;
    expect(a.path).toBe('/s/a');
    expect(a.dependencies.b.dependencies.c.version).toBe('2.0.0');
    expect(expanded[0].dependencies.w).toEqual({ version: 'link:../w' });
  });

  it('keeps installed optional deps and skips ones not on disk', () => {
    const b = expanded[0].dependencies.a.dependencies.b;
    expect(Object.keys(b.optionalDependencies)).toEqual(['present']);
  });

  it('memoises by real path, so a cycle terminates and buildBom lists each package once', () => {
    const c = expanded[0].dependencies.a.dependencies.b.dependencies.c;
    expect(c.dependencies.a).toBe(expanded[0].dependencies.a);
    const bom = buildBom({
      projects: [{ ...expanded[0], name: '@midnite/app-studio' }],
      integrity: new Map(),
      readPackageJson: () => undefined,
      app: { name: 'Midnite Studio', version: '0.0.0' },
      runtime: undefined,
      timestamp: 't',
      serial: 's',
    });
    expect(bom.components.map((x) => x.name).sort()).toEqual(['a', 'b', 'c', 'present']);
  });
});

describe('targets', () => {
  it('defaults to Studio and takes --app launcher', () => {
    expect(targetFor([]).project).toBe('@midnite/app-studio');
    expect(targetFor(['--app', 'studio'])).toBe(SBOM_TARGETS.studio);
    expect(targetFor(['--app', 'launcher'])).toBe(SBOM_TARGETS.launcher);
  });

  it('refuses an unknown app or a flag with no value', () => {
    expect(() => targetFor(['--app', 'gamer'])).toThrow(/unknown --app gamer/);
    expect(() => targetFor(['--app'])).toThrow(/--app needs a value/);
    expect(() => flagValue(['--out', '--app', 'studio'], '--out')).toThrow(/--out needs a value/);
    expect(flagValue(['--out', 'x.json'], '--out')).toBe('x.json');
  });

  it('takes --flag=value too, and refuses anything it does not read instead of ignoring it', () => {
    expect(targetFor(['--app=launcher'])).toBe(SBOM_TARGETS.launcher);
    expect(flagValue(['--app', 'launcher', '--out=x.json'], '--out')).toBe('x.json');
    expect(() => flagValue(['--app=launcher', '--outt', 'x.json'], '--out')).toThrow(/unknown argument --outt/);
    expect(() => targetFor(['launcher'])).toThrow(/unknown argument launcher/);
    expect(() => targetFor(['--app='])).toThrow(/--app needs a value/);
  });

  it("names each file after its app's electron-builder artifact, in that app's release dir", () => {
    expect(SBOM_TARGETS.studio).toMatchObject({ dir: 'packages/desktop', release: 'packages/desktop/release', file: 'midnite-studio' });
    expect(SBOM_TARGETS.launcher).toMatchObject({ dir: 'apps/launcher', release: 'apps/launcher/release', file: 'midnite-launcher' });
  });

  it('lists exactly the engines vendor-game-engines.mjs copies into Studio, and none for the launcher', () => {
    expect(SBOM_TARGETS.studio.vendored).toEqual(Object.values(ENGINE_PACKAGES));
    expect(SBOM_TARGETS.studio.vendored).toEqual(['phaser', 'three', '@dimforge/rapier3d-compat', 'recast-navigation']);
    expect(SBOM_TARGETS.launcher.vendored).toEqual([]);
  });

  it('makes the given project the top component', () => {
    const bom = buildBom({
      projects: [{ name: '@midnite/launcher', version: '0.0.6', dependencies: {} }, { name: '@midnite/other', version: '1.0.0' }],
      integrity: new Map(),
      readPackageJson: () => undefined,
      app: { name: 'Midnite Apps', version: '0.0.6' },
      runtime: undefined,
      timestamp: '2026-01-01T00:00:00.000Z',
      serial: 'urn:uuid:0',
      appProject: '@midnite/launcher',
    });
    expect(bom.metadata.component).toMatchObject({ 'bom-ref': 'workspace:@midnite/launcher', name: 'Midnite Apps' });
    expect(bom.components.map((c) => c['bom-ref'])).toEqual(['workspace:@midnite/other']);
  });
});
