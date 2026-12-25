// project-graph: the workspace's projects and who depends on whom, read straight off disk (Phase 159).
//
// The affected detector (affected.mjs) runs before anything is installed, so it cannot ask moon. The CLI
// would not answer anyway: `moon query projects` takes no `--base`/`--head`, and `--affected` leaves the
// dependents out unless told otherwise. This reads the same two sources moon builds its graph from: the
// workspace dependencies in each package.json, and `dependsOn` plus the cross-project task deps
// (`shared:build`) in each moon.yml. `scripts/ci/project-graph.mjs --compare-moon` checks one against the
// other. `root` is never an edge: every project depends on `root:install`, which says nothing about code.
//
// Anything unexpected throws, and the detector answers a throw with the full suite.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The folders whose children are projects; mirrors `.moon/workspace.yml`. */
const PROJECT_PARENTS = ['packages', 'packages/features', 'packages/modules', 'apps'];

/**
 * @typedef {{ id: string, source: string, dependsOn: string[] }} Project
 */

const unquote = (value) => value.replace(/\s+#.*$/, '').trim().replace(/^(['"])(.*)\1$/, '$2');

/** The top-level `id:` and `dependsOn:` of a moon.yml, plus the projects its tasks' deps name. */
export function parseMoonYml(text, file = 'moon.yml') {
  let id = null;
  const dependsOn = [];
  let block = null; // 'dependsOn' | 'deps'
  let blockIndent = 0;
  for (const raw of text.split('\n')) {
    if (/^\s*(#|$)/.test(raw)) continue;
    const indent = raw.length - raw.trimStart().length;
    const line = raw.trim();
    if (block && line.startsWith('- ') && indent >= blockIndent) {
      const item = unquote(line.slice(2).replace(/^(id|target):\s*/, ''));
      if (block === 'dependsOn') {
        if (!/^[\w-]+$/.test(item)) throw new Error(`${file}: unsupported dependsOn entry "${item}"`);
        dependsOn.push(item);
      } else {
        const target = /^([\w-]+):[\w-]+$/.exec(item);
        if (target) dependsOn.push(target[1]);
      }
      continue;
    }
    // The rest of an object entry (`- id: x` / `scope: y`), not a new key.
    if (block && indent > blockIndent) continue;
    block = null;
    const key = /^(['"]?)([\w-]+)\1:\s*(.*)$/.exec(line);
    if (!key) continue;
    const value = unquote(key[3]);
    if (indent === 0 && key[2] === 'id') id = value;
    if ((indent === 0 && key[2] === 'dependsOn') || (indent > 0 && key[2] === 'deps')) {
      if (value === '[]') continue;
      if (value !== '') throw new Error(`${file}: unsupported inline ${key[2]}: ${value}`);
      block = key[2];
      blockIndent = indent;
    }
  }
  return { id, dependsOn };
}

/** Reads every project under {@link PROJECT_PARENTS}. */
export function readProjects(repoRoot = defaultRoot) {
  const found = [];
  for (const parent of PROJECT_PARENTS) {
    const dir = path.join(repoRoot, parent);
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const source = `${parent}/${entry.name}`;
      if (!entry.isDirectory()) continue;
      const moonFile = path.join(repoRoot, source, 'moon.yml');
      if (!existsSync(moonFile)) {
        // `packages/features` itself, a template folder. An app without a moon.yml is still a project.
        if (parent !== 'apps' || !existsSync(path.join(repoRoot, source, 'package.json'))) continue;
      }
      const moon = existsSync(moonFile)
        ? parseMoonYml(readFileSync(moonFile, 'utf8'), `${source}/moon.yml`)
        : { id: null, dependsOn: [] };
      const pkgFile = path.join(repoRoot, source, 'package.json');
      const pkg = existsSync(pkgFile) ? JSON.parse(readFileSync(pkgFile, 'utf8')) : {};
      const packageDeps = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap((k) =>
        Object.keys(pkg[k] ?? {}),
      );
      found.push({ id: moon.id ?? entry.name, source, name: pkg.name ?? null, moonDeps: moon.dependsOn, packageDeps });
    }
  }
  const ids = new Set(found.map((p) => p.id));
  if (ids.size !== found.length) throw new Error('two projects share an id');
  const byName = new Map(found.filter((p) => p.name).map((p) => [p.name, p.id]));
  return found.map((p) => {
    const deps = new Set(p.packageDeps.map((name) => byName.get(name)).filter(Boolean));
    for (const id of p.moonDeps) {
      if (id === 'root') continue;
      if (!ids.has(id)) throw new Error(`${p.source}/moon.yml: unknown project "${id}"`);
      deps.add(id);
    }
    deps.delete(p.id);
    return { id: p.id, source: p.source, dependsOn: [...deps].sort() };
  });
}

/** The project whose folder holds `file`, or null for a file of the workspace root. */
export function ownerOf(file, projects) {
  let best = null;
  for (const p of projects) {
    if (file.startsWith(`${p.source}/`) && (!best || p.source.length > best.source.length)) best = p;
  }
  return best?.id ?? null;
}

/** `ids` plus everything that depends on them, directly or not. Sorted. */
export function withDependents(ids, projects) {
  const seen = new Set(ids);
  const queue = [...seen];
  while (queue.length > 0) {
    const id = queue.pop();
    for (const p of projects) {
      if (!seen.has(p.id) && p.dependsOn.includes(id)) {
        seen.add(p.id);
        queue.push(p.id);
      }
    }
  }
  return [...seen].sort();
}

/** Differences between this graph and moon's own, as printable lines. Empty means they agree. */
export function diffGraphs(projects, moonProjects) {
  const mine = new Map(projects.map((p) => [p.id, p]));
  const out = [];
  for (const m of moonProjects) {
    if (m.id === 'root') continue;
    const p = mine.get(m.id);
    if (!p) {
      out.push(`${m.id}: only in moon`);
      continue;
    }
    mine.delete(m.id);
    if (p.source !== m.source) out.push(`${m.id}: source ${p.source} vs ${m.source}`);
    const theirs = new Set((m.dependencies ?? []).map((d) => d.id).filter((id) => id !== 'root'));
    for (const id of theirs) if (!p.dependsOn.includes(id)) out.push(`${m.id}: missing ${id}`);
    for (const id of p.dependsOn) if (!theirs.has(id)) out.push(`${m.id}: extra ${id}`);
  }
  for (const id of mine.keys()) out.push(`${id}: not in moon`);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const projects = readProjects();
  if (process.argv.includes('--compare-moon')) {
    const raw = execFileSync('pnpm', ['exec', 'moon', 'query', 'projects', '--json'], {
      cwd: defaultRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 256 * 1024 * 1024,
    });
    const diff = diffGraphs(projects, JSON.parse(raw).projects);
    console.log(diff.length === 0 ? `project-graph OK: ${projects.length} projects match moon.` : diff.join('\n'));
    process.exitCode = diff.length === 0 ? 0 : 1;
  } else {
    console.log(JSON.stringify(projects, null, 2));
  }
}
