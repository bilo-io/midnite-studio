#!/usr/bin/env node
// sbom: write a CycloneDX 1.6 JSON software bill of materials for the Studio build.
//
// What it lists is what the packaged app is built from: the production dependency closure of
// `@midnite/app-studio` (its workspace packages and every registry package they pull in, read
// from `pnpm ls --prod`), plus the Electron runtime electron-builder wraps around it, which is a
// devDependency and so outside `--prod`. Each registry package carries its purl, its declared
// licence and the lockfile's integrity hash; `dependencies` carries the graph.
//
//   node scripts/sbom.mjs                 # -> packages/desktop/release/midnite-studio-<v>-sbom.cdx.json
//   node scripts/sbom.mjs --out <file>    # anywhere else
//
// The output is a build artefact, never committed: release.yml attaches it to the GitHub release
// beside the dmg and zip. Pure logic is exported for scripts/sbom.test.mjs; the CLI is the only
// part that touches pnpm, the lockfile or node_modules. Needs an install, not the registry.

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const APP_PROJECT = '@midnite/app-studio';
// The packages scripts/vendor-game-engines.mjs resolves from packages/desktop and copies in.
const VENDORED_ENGINES = ['phaser', 'three', '@dimforge/rapier3d-compat', 'recast-navigation'];

/** `pkg:npm/%40scope/name@1.2.3` — the scope's `@` is percent-encoded, per the purl spec. */
export function npmPurl(name, version) {
  const encoded = name.startsWith('@') ? `%40${name.slice(1)}` : name;
  return `pkg:npm/${encoded}@${version}`;
}

/** An SRI string (`sha512-<base64>`) as a CycloneDX hash, or undefined for anything else. */
export function sriToHash(integrity) {
  const m = /^(sha512|sha384|sha256|sha1)-([A-Za-z0-9+/=]+)$/.exec(String(integrity ?? '').trim());
  if (!m) return undefined;
  const alg = { sha512: 'SHA-512', sha384: 'SHA-384', sha256: 'SHA-256', sha1: 'SHA-1' }[m[1]];
  return { alg, content: Buffer.from(m[2], 'base64').toString('hex') };
}

/**
 * Map `name@version` -> SRI integrity from a pnpm v9 lockfile's `packages:` section. A line
 * parser, like the guard's lockfile readers: no YAML dependency, and `packages:` keys carry no
 * peer suffix in v9 (that lives under `snapshots:`), so the key is exactly `name@version`.
 */
export function parseLockIntegrity(lockText) {
  const out = new Map();
  let inPackages = false;
  let key;
  for (const line of lockText.split('\n')) {
    if (/^\S/.test(line)) {
      inPackages = line.startsWith('packages:');
      key = undefined;
      continue;
    }
    if (!inPackages) continue;
    const k = /^ {2}'?([^'\s][^']*?)'?:\s*$/.exec(line);
    if (k) {
      key = k[1];
      continue;
    }
    const integ = /^ {4}resolution:\s*\{.*integrity:\s*([^,}\s]+)/.exec(line);
    if (key && integ) out.set(key, integ[1]);
  }
  return out;
}

const SPDX_EXPRESSION = /^\(?[A-Za-z0-9.+-]+\)?(\s+(AND|OR|WITH)\s+\(?[A-Za-z0-9.+-]+\)?)*$/;

/** A package.json `license`/`licenses` value as CycloneDX `licenses`, or undefined. */
export function toLicenses(pkgJson) {
  let raw = pkgJson?.license;
  if (raw && typeof raw === 'object') raw = raw.type;
  if (!raw && Array.isArray(pkgJson?.licenses)) {
    const types = pkgJson.licenses.map((l) => (typeof l === 'string' ? l : l?.type)).filter(Boolean);
    raw = types.length > 1 ? `(${types.join(' OR ')})` : types[0];
  }
  if (!raw || typeof raw !== 'string') return undefined;
  const value = raw.trim();
  return SPDX_EXPRESSION.test(value) ? [{ expression: value }] : [{ license: { name: value } }];
}

const isLink = (version) => typeof version === 'string' && version.startsWith('link:');
const workspaceRef = (name) => `workspace:${name}`;

/**
 * Build the BOM from `pnpm ls -r --prod --json --depth Infinity` output.
 *
 * @param {object} o
 * @param {Array<{name:string,version?:string,dependencies?:object,optionalDependencies?:object}>} o.projects
 * @param {Map<string,string>} o.integrity   `name@version` -> SRI
 * @param {(pkgPath:string|undefined, name:string, version:string) => object|undefined} o.readPackageJson
 * @param {{name:string, version:string}} o.app            the top-level component
 * @param {{name:string, version:string}|undefined} o.runtime  Electron, wrapped around the app
 * @param {string} o.timestamp  ISO time
 * @param {string} o.serial     `urn:uuid:…`
 */
export function buildBom({ projects, integrity, readPackageJson, app, runtime, timestamp, serial }) {
  const components = new Map(); // bom-ref -> component
  const edges = new Map(); // bom-ref -> Set<bom-ref>
  const appRef = workspaceRef(APP_PROJECT);
  const edge = (from, to) => {
    if (!edges.has(from)) edges.set(from, new Set());
    edges.get(from).add(to);
  };

  const visit = (name, node) => {
    if (isLink(node.version)) return workspaceRef(name);
    const ref = npmPurl(name, node.version);
    if (components.has(ref)) return ref;
    const [group, bare] = name.startsWith('@') ? name.split('/') : [undefined, name];
    const component = { type: 'library', 'bom-ref': ref, ...(group ? { group } : {}), name: bare, version: node.version, purl: ref };
    const licenses = toLicenses(readPackageJson(node.path, name, node.version));
    if (licenses) component.licenses = licenses;
    const hash = sriToHash(integrity.get(`${name}@${node.version}`));
    if (hash) component.hashes = [hash];
    components.set(ref, component);
    edges.set(ref, edges.get(ref) ?? new Set());
    for (const [child, sub] of depsOf(node)) edge(ref, visit(child, sub));
    return ref;
  };

  for (const project of projects) {
    const ref = workspaceRef(project.name);
    if (ref !== appRef) {
      components.set(ref, { type: 'library', 'bom-ref': ref, name: project.name, version: project.version ?? '0.0.0' });
    }
    edges.set(ref, edges.get(ref) ?? new Set());
    for (const [child, sub] of depsOf(project)) edge(ref, visit(child, sub));
  }

  if (runtime) {
    const ref = npmPurl(runtime.name, runtime.version);
    const component = { type: 'framework', 'bom-ref': ref, name: runtime.name, version: runtime.version, purl: ref };
    const licenses = toLicenses(readPackageJson(undefined, runtime.name, runtime.version));
    if (licenses) component.licenses = licenses;
    const hash = sriToHash(integrity.get(`${runtime.name}@${runtime.version}`));
    if (hash) component.hashes = [hash];
    components.set(ref, component);
    edge(appRef, ref);
  }

  const byRef = (a, b) => (a['bom-ref'] < b['bom-ref'] ? -1 : a['bom-ref'] > b['bom-ref'] ? 1 : 0);
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.6',
    serialNumber: serial,
    version: 1,
    metadata: {
      timestamp,
      tools: { components: [{ type: 'application', name: 'midnite-sbom', description: 'scripts/sbom.mjs' }] },
      component: { type: 'application', 'bom-ref': appRef, name: app.name, version: app.version },
    },
    components: [...components.values()].sort(byRef),
    dependencies: [...edges]
      .map(([ref, deps]) => ({ ref, dependsOn: [...deps].sort() }))
      .sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0)),
  };
}

function depsOf(node) {
  return [...Object.entries(node.dependencies ?? {}), ...Object.entries(node.optionalDependencies ?? {})];
}

/**
 * Re-derive every registry node's subtree from node_modules. `pnpm ls --json` prints a package's
 * dependencies only the first time it meets it and marks every later sighting `deduped` with no
 * subtree — and the first sighting can sit in a peer variant that the walk never reaches, so trusting
 * its tree lists a fraction of the closure. Node's own resolution (`<ancestor>/node_modules/<dep>`)
 * over pnpm's symlinked layout is exact, so each node is rebuilt from its package.json instead.
 * Nodes are memoised by real path; the result is a DAG that `buildBom` walks once per purl.
 */
export function expandFromDisk(projects, { readPackageJson, resolveDep, realpath }) {
  const memo = new Map();
  const nodeAt = (dir) => {
    const real = realpath(dir);
    if (memo.has(real)) return memo.get(real);
    const pkg = readPackageJson(real) ?? {};
    const node = { version: pkg.version ?? '0.0.0', path: real, dependencies: {}, optionalDependencies: {} };
    memo.set(real, node);
    // A dependency that is not on disk was not installed (an optional one for another platform),
    // so it is not in the build either: skip it.
    for (const field of ['dependencies', 'optionalDependencies']) {
      for (const dep of Object.keys(pkg[field] ?? {})) {
        const found = resolveDep(real, dep);
        if (found) node[field][dep] = nodeAt(found);
      }
    }
    return node;
  };
  const top = (deps) =>
    Object.fromEntries(Object.entries(deps ?? {}).map(([n, v]) => [n, isLink(v.version) || !v.path ? v : nodeAt(v.path)]));
  return projects.map((p) => ({ ...p, dependencies: top(p.dependencies), optionalDependencies: top(p.optionalDependencies) }));
}

function resolveFromDisk(fromDir, dep) {
  let dir = fromDir;
  for (;;) {
    const candidate = path.join(dir, 'node_modules', dep);
    if (existsSync(path.join(candidate, 'package.json'))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

function main(argv) {
  const desktopPkg = readJson(path.join(root, 'packages/desktop/package.json'));
  const version = desktopPkg?.version;
  if (!version) throw new Error('packages/desktop/package.json has no version');
  const outFlag = argv.indexOf('--out');
  const out =
    outFlag >= 0 && argv[outFlag + 1]
      ? path.resolve(argv[outFlag + 1])
      : path.join(root, 'packages/desktop/release', `midnite-studio-${version}-sbom.cdx.json`);

  const ls = execFileSync('pnpm', ['ls', '-r', '--prod', '--json', '--depth', 'Infinity', '--filter', `${APP_PROJECT}...`], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const listed = JSON.parse(ls);
  if (!Array.isArray(listed) || !listed.some((p) => p.name === APP_PROJECT)) {
    throw new Error(`pnpm ls did not return ${APP_PROJECT} — is the workspace installed?`);
  }
  // The game engines `vendor-game-engines.mjs` copies into resources/game-engines ship in the app
  // but are desktop devDependencies, so `--prod` never sees them: add them as roots of the app.
  const desktopDir = path.join(root, 'packages/desktop');
  const app = listed.find((p) => p.name === APP_PROJECT);
  app.dependencies = { ...app.dependencies };
  for (const name of VENDORED_ENGINES) {
    const dir = resolveFromDisk(desktopDir, name);
    if (dir) app.dependencies[name] = { version: readJson(path.join(dir, 'package.json'))?.version, path: dir };
    else console.warn(`sbom: vendored engine ${name} is not installed under packages/desktop — not listed`);
  }
  const projects = expandFromDisk(listed, {
    readPackageJson: (dir) => readJson(path.join(dir, 'package.json')),
    resolveDep: resolveFromDisk,
    realpath: (p) => realpathSync(p),
  });
  const integrity = parseLockIntegrity(readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8'));

  const electronDir = path.join(root, 'packages/desktop/node_modules/electron');
  const electronPkg = readJson(path.join(electronDir, 'package.json'));
  const readPackageJson = (pkgPath, name) =>
    readJson(path.join(pkgPath ?? (name === 'electron' ? electronDir : path.join(root, 'node_modules', name)), 'package.json'));

  const bom = buildBom({
    projects,
    integrity,
    readPackageJson,
    app: { name: 'Midnite Studio', version },
    runtime: electronPkg ? { name: 'electron', version: electronPkg.version } : undefined,
    timestamp: new Date().toISOString(),
    serial: `urn:uuid:${randomUUID()}`,
  });
  if (!electronPkg) console.warn('sbom: packages/desktop/node_modules/electron not found — the Electron runtime is not listed');

  if (!existsSync(path.dirname(out))) mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(bom, null, 2)}\n`);
  const libs = bom.components.filter((c) => c.purl).length;
  console.log(`sbom: ${libs} packages, ${bom.components.length - libs} workspace packages -> ${path.relative(root, out)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`sbom: ${err.message}`);
    process.exit(1);
  }
}
