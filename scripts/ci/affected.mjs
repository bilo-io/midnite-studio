#!/usr/bin/env node
// affected: decides which CI lanes a push or PR needs (Phase 159). `ci.yml`'s `detect-changes` job runs it
// before anything is installed, so it uses only node, git and files on disk (project-graph.mjs).
//
// Changed files -> the projects that own them -> everything that depends on those -> lanes. The rule in every
// doubtful case (a push to main, a manual run, gate machinery, an unknown root file, an error) is the full suite.
//
//   node scripts/ci/affected.mjs --base <ref> --head <ref> --event <pull_request|push|workflow_dispatch>
//        --branch <name> --labels <csv> [--github-output <path>]

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NATIVE_PROJECTS } from '../gate-projects-check.mjs';
import { selectE2e } from './e2e-select.mjs';
import { ownerOf, readProjects, withDependents } from './project-graph.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** A change here can alter any project's result, or the gate itself. */
export const FULL_SUITE_TRIGGERS = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.npmrc',
  '.prototools',
  'patches/**',
  'tsconfig.base.json',
  'eslint.config.mjs',
  'moon.yml',
  '.moon/**',
  'vitest.config.ts',
  'vitest.node-gate.config.ts',
  '.github/workflows/ci.yml',
  'scripts/ci/**',
  'scripts/gate-projects-check.mjs',
  'scripts/node-gate-groups.mjs',
  'scripts/test-node.mjs',
  'scripts/typecheck-node.mjs',
  'scripts/vitest-isolate-gh.mjs',
  'packages/shared/**',
];

/** Prose, skills and the onboarding kit: no project compiles or tests them. */
export const DOCS_SKILLS_ONLY = [
  'docs/**',
  '**/*.md',
  '.agents/skills/**',
  '.claude/skills/**',
  'templates/midnite/**',
  'templates/midnite-overrides/**',
];

/** The docs a test or a build does read, and the projects that read them. Kept whole by affected.test.mjs. */
export const DOC_READERS = {
  'docs/APPS.md': ['app'],
  'docs/GAME_STANDARD.md': ['shared'],
  'docs/PRIVACY.md': ['shared', 'website'],
};

export const SKILLS_CHECK_TRIGGERS = [
  '.agents/skills/**',
  '.claude/skills/**',
  'templates/midnite/**',
  'templates/midnite-overrides/**',
  'scripts/skills/**',
];

/** Files of the workspace root that only the repo-wide `scripts/**` tests can notice. */
export const ROOT_TEST_ONLY = ['scripts/**', '.github/**', '.githooks/**'];

function normalizePath(filePath) {
  return String(filePath).replaceAll('\\', '/').replace(/^\.\//, '').trim();
}

export function matchesPattern(filePath, pattern) {
  if (pattern.endsWith('/**')) return filePath.startsWith(pattern.slice(0, -2));
  if (pattern.startsWith('**/*')) return filePath.endsWith(pattern.slice(4));
  return filePath === pattern;
}

const matchesAny = (file, patterns) => patterns.some((pattern) => matchesPattern(file, pattern));

function normalizeLabels(labels) {
  const list = Array.isArray(labels) ? labels : String(labels ?? '').split(',');
  return list.map((l) => String(l).trim()).filter(Boolean);
}

const normalizeBranch = (name) => String(name ?? '').replace(/^refs\/(heads|tags)\//, '');

/**
 * Whether the macOS lanes (`gate-native`, `e2e`) may run: on main, fix, hotfix and release branches, a manual
 * run, or a PR labelled `run-macos`. A feature branch leaves the five macOS runners to those.
 */
export function shouldRunMacos({ event = 'pull_request', branch = '', labels = [] }) {
  if (event === 'workflow_dispatch') return true;
  const name = normalizeBranch(branch);
  if (name === 'main' || /^(fix|hotfix)\//.test(name) || /^(release\/)?v\d+\.\d+\.\d+/.test(name)) return true;
  return normalizeLabels(labels).includes('run-macos');
}

/**
 * @param {{ files?: string[], event?: string, branch?: string, labels?: string[] | string,
 *   projects?: import('./project-graph.mjs').Project[], error?: Error | string | null }} input
 */
export function classifyChanges({ files = [], event = 'pull_request', branch = '', labels = [], projects = [], error = null } = {}) {
  const changed = files.map(normalizePath).filter(Boolean);
  const runMacos = shouldRunMacos({ event, branch, labels });
  const runSkillsCheck = changed.some((f) => matchesAny(f, SKILLS_CHECK_TRIGGERS));

  const full = (reason) => ({
    runFull: true,
    docsOnly: false,
    runMacos,
    runSkillsCheck: true,
    runRootTests: true,
    runNode: true,
    runAppTest: true,
    runNative: runMacos,
    runE2e: runMacos,
    affectedProjects: [],
    lintPaths: ['.'],
    nativeTypecheck: runMacos ? [] : [...NATIVE_PROJECTS],
    e2e: selectE2e({ runMacos, runFull: true }),
    reason,
  });

  if (event === 'workflow_dispatch') return full('manual run');
  if (event === 'push' && normalizeBranch(branch) === 'main') return full('push to main');
  if (error) return full(`fallback: ${error instanceof Error ? error.message : error}`);
  if (changed.length === 0) return full('empty diff');
  const trigger = changed.find((f) => matchesAny(f, FULL_SUITE_TRIGGERS));
  // A README inside packages/shared is still prose.
  if (trigger && changed.some((f) => matchesAny(f, FULL_SUITE_TRIGGERS) && !f.endsWith('.md'))) return full(`full-suite trigger: ${trigger}`);

  const direct = new Set();
  const readers = new Set();
  let rootTests = false;
  for (const file of changed) {
    if (matchesAny(file, DOCS_SKILLS_ONLY)) {
      for (const id of DOC_READERS[file] ?? []) readers.add(id);
      // A skill's own shell or node script is tested by the repo-wide suite.
      if (matchesAny(file, SKILLS_CHECK_TRIGGERS) && /\.(sh|mjs|py)$/.test(file)) rootTests = true;
      continue;
    }
    const owner = ownerOf(file, projects);
    if (owner) direct.add(owner);
    else if (matchesAny(file, ROOT_TEST_ONLY)) rootTests = true;
    else return full(`unowned file: ${file}`);
  }

  const affected = [...new Set([...withDependents(direct, projects), ...readers])].sort();
  const code = affected.length > 0 || changed.some((f) => !matchesAny(f, DOCS_SKILLS_ONLY));
  const native = affected.filter((id) => NATIVE_PROJECTS.includes(id));
  const e2e = selectE2e({ runMacos: runMacos && direct.size > 0, files: changed, affectedProjects: withDependents(direct, projects) });
  const sourceOf = new Map(projects.map((p) => [p.id, p.source]));
  return {
    runFull: false,
    docsOnly: !code && !rootTests,
    runMacos,
    runSkillsCheck,
    // These read files all over the workspace (layer boundaries, workflow files), so every code change runs them.
    runRootTests: rootTests || code,
    runNode: affected.length > 0,
    runAppTest: affected.includes('app'),
    runNative: runMacos && native.length > 0,
    runE2e: e2e.mode !== 'skip',
    affectedProjects: affected,
    lintPaths: code ? ['scripts', ...affected.map((id) => sourceOf.get(id)).filter(Boolean)] : [],
    nativeTypecheck: runMacos ? [] : native,
    e2e,
    reason: affected.length > 0 ? `changed: ${[...direct, ...readers].sort().join(', ')}` : code || rootTests ? 'repo scripts only' : 'docs/skills only',
  };
}

/** The result as `key=value` lines for `$GITHUB_OUTPUT`. */
export function formatGithubOutput(r) {
  return `${[
    `run_full=${r.runFull}`,
    `docs_only=${r.docsOnly}`,
    `run_macos=${r.runMacos}`,
    `run_skills_check=${r.runSkillsCheck}`,
    `run_root_tests=${r.runRootTests}`,
    `run_node=${r.runNode}`,
    `run_app_test=${r.runAppTest}`,
    `run_native=${r.runNative}`,
    `run_e2e=${r.runE2e}`,
    `affected_projects=${r.affectedProjects.join(',')}`,
    `lint_paths=${r.lintPaths.join(' ')}`,
    `native_typecheck=${r.nativeTypecheck.map((id) => `${id}:typecheck`).join(' ')}`,
    `e2e_mode=${r.e2e.mode}`,
    `e2e_shards=${JSON.stringify(r.e2e.shards)}`,
    `e2e_grep=${r.e2e.grep}`,
    `reason=${String(r.reason).replace(/[\r\n]+/g, ' ').trim()}`,
  ].join('\n')}\n`;
}

/** The files the head changed since it left the base. Renames count on both sides. */
export function changedFiles(base, head, cwd = repoRoot) {
  const out = execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', `${base}...${head}`], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
  return out.split('\0').filter(Boolean);
}

function main(argv) {
  const flag = (name, fallback) => {
    const at = argv.indexOf(name);
    return at >= 0 && at + 1 < argv.length ? argv[at + 1] : fallback;
  };
  const input = {
    event: flag('--event', process.env.GITHUB_EVENT_NAME || 'pull_request'),
    branch: flag('--branch', process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF_NAME || ''),
    labels: flag('--labels', ''),
  };
  let result;
  try {
    const files = changedFiles(flag('--base', 'origin/main'), flag('--head', 'HEAD'));
    result = classifyChanges({ ...input, files, projects: readProjects(repoRoot) });
  } catch (error) {
    result = classifyChanges({ ...input, error: error instanceof Error ? error : String(error) });
  }
  const outputPath = flag('--github-output', '');
  if (outputPath) appendFileSync(outputPath, formatGithubOutput(result), 'utf8');
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
