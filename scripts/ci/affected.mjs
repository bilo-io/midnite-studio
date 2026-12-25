#!/usr/bin/env node
// affected: graph-aware affected CI detector (Phase 159 Theme A, #2025).
//
// Determines which CI lanes must run for a PR, push, or manual dispatch:
//   - runFull: true on push to main, full-suite trigger files, empty diff, or moon failure
//   - docsOnly: true when every changed file matches DOCS_SKILLS_ONLY
//   - runMacos: true only on main, fix/*, hotfix/*, release/vX.Y.Z, vX.Y.Z,
//               PR label `run-macos`, or workflow_dispatch
//   - runNode / runAppTest / runNative / runE2e / runSkillsCheck derived from
//     the transitive affected moon projects and the NODE_PROJECTS / NATIVE_PROJECTS
//     source of truth in scripts/gate-projects-check.mjs.
//
// Usage:
//   node scripts/ci/affected.mjs \
//     --base <ref> --head <ref> \
//     --event <pull_request|push|workflow_dispatch> \
//     --branch <name> --labels <csv> \
//     [--json] [--github-output <path>]
//
// Pure ESM, zero extra dependencies, self-contained so it runs before any build.

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NATIVE_PROJECTS, NODE_PROJECTS } from '../gate-projects-check.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const NODE_PROJECT_SET = new Set(NODE_PROJECTS);
const NATIVE_PROJECT_SET = new Set(NATIVE_PROJECTS);

export const FULL_SUITE_TRIGGERS = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.base.json',
  'eslint.config.mjs',
  '.github/workflows/ci.yml',
  '.moon/**',
  'packages/shared/**',
];

export const DOCS_SKILLS_ONLY = [
  'docs/**',
  '**/*.md',
  '.agents/skills/**',
  '.claude/skills/**',
  'templates/midnite/**',
  'templates/midnite-overrides/**',
];

export const SKILLS_CHECK_TRIGGERS = [
  '.agents/skills/**',
  '.claude/skills/**',
  'templates/midnite/**',
  'templates/midnite-overrides/**',
  'scripts/skills/**',
];

function normalizePath(filePath) {
  return String(filePath).replaceAll('\\', '/').replace(/^\.\//, '').trim();
}

function matchesPattern(filePath, pattern) {
  if (pattern.endsWith('/**')) {
    const prefix = pattern.slice(0, -3);
    return filePath === prefix || filePath.startsWith(`${prefix}/`);
  }
  if (pattern.startsWith('**/*')) {
    return filePath.endsWith(pattern.slice(4));
  }
  if (pattern.startsWith('**/')) {
    const suffix = pattern.slice(3);
    return filePath === suffix || filePath.endsWith(`/${suffix}`);
  }
  return filePath === pattern;
}

function findMatchingPattern(files, patterns) {
  for (const file of files) {
    for (const pattern of patterns) {
      if (matchesPattern(file, pattern)) return file;
    }
  }
  return null;
}

function normalizeBranch(branch, ref) {
  const candidate = branch || ref || '';
  return candidate.replace(/^refs\/heads\//, '').replace(/^refs\/tags\//, '');
}

function normalizeLabels(labels) {
  if (Array.isArray(labels)) {
    return labels.map((l) => String(l).trim()).filter(Boolean);
  }
  if (typeof labels === 'string' && labels.trim()) {
    return labels
      .split(',')
      .map((l) => l.trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Determine whether macOS CI lanes (`gate-native`, `e2e`) are allowed to run.
 *
 * @param {{ event?: string, branch?: string, ref?: string, labels?: string[] | string }} input
 * @returns {boolean}
 */
export function shouldRunMacos({ event = 'pull_request', branch = '', ref = '', labels = [] }) {
  if (event === 'workflow_dispatch') return true;
  const resolvedBranch = normalizeBranch(branch, ref);
  if (resolvedBranch === 'main') return true;
  if (/^(fix|hotfix)\//.test(resolvedBranch)) return true;
  if (/^(release\/)?v\d+\.\d+\.\d+/.test(resolvedBranch)) return true;
  return normalizeLabels(labels).includes('run-macos');
}

/**
 * Pure classifier for CI affected lanes — zero git/moon subprocesses.
 *
 * @param {{
 *   files?: string[],
 *   event?: string,
 *   branch?: string,
 *   ref?: string,
 *   labels?: string[] | string,
 *   affectedProjects?: string[],
 *   moonError?: Error | string | null,
 * }} input
 * @returns {{
 *   runFull: boolean,
 *   docsOnly: boolean,
 *   runMacos: boolean,
 *   runSkillsCheck: boolean,
 *   runNode: boolean,
 *   runAppTest: boolean,
 *   runNative: boolean,
 *   runE2e: boolean,
 *   affectedProjects: string[],
 *   reason: string,
 * }}
 */
export function classifyChanges({
  files = [],
  event = 'pull_request',
  branch = '',
  ref = '',
  labels = [],
  affectedProjects = [],
  moonError = null,
} = {}) {
  const normalizedFiles = files.map(normalizePath).filter(Boolean);
  const resolvedBranch = normalizeBranch(branch, ref);
  const runMacos = shouldRunMacos({ event, branch: resolvedBranch, labels });
  const touchesSkills = Boolean(findMatchingPattern(normalizedFiles, SKILLS_CHECK_TRIGGERS));
  const cleanAffected = [...new Set((affectedProjects ?? []).filter(Boolean))].sort();

  const fullResult = (reason) => ({
    runFull: true,
    docsOnly: false,
    runMacos,
    runSkillsCheck: true,
    runNode: true,
    runAppTest: true,
    runNative: runMacos,
    runE2e: runMacos,
    affectedProjects: cleanAffected,
    reason,
  });

  if (event === 'push' && resolvedBranch === 'main') {
    return fullResult('push to main');
  }

  const fullTriggerFile = findMatchingPattern(normalizedFiles, FULL_SUITE_TRIGGERS);
  if (fullTriggerFile) {
    return fullResult(`full-suite trigger: ${fullTriggerFile}`);
  }

  if (normalizedFiles.length === 0) {
    return fullResult('empty diff fallback');
  }

  const isDocsSkillsOnly = normalizedFiles.every((file) =>
    DOCS_SKILLS_ONLY.some((pattern) => matchesPattern(file, pattern)),
  );
  if (isDocsSkillsOnly) {
    return {
      runFull: false,
      docsOnly: true,
      runMacos,
      runSkillsCheck: touchesSkills,
      runNode: false,
      runAppTest: false,
      runNative: false,
      runE2e: false,
      affectedProjects: [],
      reason: touchesSkills ? 'docs/skills-only change' : 'docs-only change',
    };
  }

  if (moonError) {
    const message = typeof moonError === 'string' ? moonError : moonError.message || 'unknown error';
    return fullResult(`moon fallback: ${message}`);
  }

  if (cleanAffected.length === 0) {
    return fullResult('no affected projects reported for non-docs change');
  }

  const hasApp = cleanAffected.includes('app');
  const hasNative = cleanAffected.some((id) => NATIVE_PROJECT_SET.has(id));
  const hasNode =
    cleanAffected.some((id) => NODE_PROJECT_SET.has(id) && id !== 'app') ||
    cleanAffected.includes('root');

  return {
    runFull: false,
    docsOnly: false,
    runMacos,
    runSkillsCheck: touchesSkills,
    runNode: hasNode,
    runAppTest: hasApp,
    runNative: runMacos && hasNative,
    runE2e: runMacos && (hasApp || hasNative || cleanAffected.length > 0),
    affectedProjects: cleanAffected,
    reason: `affected projects: ${cleanAffected.join(', ')}`,
  };
}

/**
 * Format classification output as clean `key=value` lines for `$GITHUB_OUTPUT`.
 *
 * @param {ReturnType<typeof classifyChanges>} result
 * @returns {string}
 */
export function formatGithubOutput(result) {
  const reason = String(result.reason ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
  return (
    [
      `run_full=${result.runFull}`,
      `docs_only=${result.docsOnly}`,
      `run_macos=${result.runMacos}`,
      `run_skills_check=${result.runSkillsCheck}`,
      `run_node=${result.runNode}`,
      `run_app_test=${result.runAppTest}`,
      `run_native=${result.runNative}`,
      `run_e2e=${result.runE2e}`,
      `affected_projects=${(result.affectedProjects ?? []).join(',')}`,
      `reason=${reason}`,
    ].join('\n') + '\n'
  );
}

/**
 * Parse `moon query projects --affected --json` output into project ids.
 *
 * @param {string} raw
 * @returns {string[]}
 */
export function parseAffectedProjects(raw) {
  const parsed = JSON.parse(raw);
  if (!parsed || !Array.isArray(parsed.projects)) {
    throw new Error('moon output missing projects array');
  }
  return parsed.projects.map((p) => p?.id).filter((id) => typeof id === 'string' && id.length > 0);
}

function getChangedFiles(base, head) {
  const output = execFileSync('git', ['diff', '--name-only', `${base}...${head}`], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function queryMoonAffected(base, head) {
  try {
    const raw = execFileSync(
      'pnpm',
      ['exec', 'moon', 'query', 'projects', '--affected', '--base', base, '--head', head, '--json'],
      {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    return { affectedProjects: parseAffectedProjects(raw), moonError: null };
  } catch (err) {
    return { affectedProjects: [], moonError: err instanceof Error ? err.message : String(err) };
  }
}

function readFlag(argv, name, fallback) {
  const idx = argv.indexOf(name);
  if (idx >= 0 && idx + 1 < argv.length) return argv[idx + 1];
  return fallback;
}

function main(argv) {
  const base = readFlag(argv, '--base', 'origin/main');
  const head = readFlag(argv, '--head', 'HEAD');
  const event = readFlag(argv, '--event', process.env.GITHUB_EVENT_NAME || 'pull_request');
  const branch = readFlag(
    argv,
    '--branch',
    process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF_NAME || '',
  );
  const labels = readFlag(argv, '--labels', '');
  const githubOutputPath = readFlag(argv, '--github-output', '');

  let files = [];
  let diffError = null;
  try {
    files = getChangedFiles(base, head);
  } catch (err) {
    diffError = err instanceof Error ? err.message : String(err);
  }

  let affectedProjects = [];
  let moonError = diffError;
  if (!diffError && files.length > 0) {
    const preCheck = classifyChanges({
      files,
      event,
      branch,
      labels,
      affectedProjects: [],
      moonError: null,
    });
    // Skip invoking moon when main push, full-suite trigger, or docs/skills-only already decided.
    if (preCheck.reason === 'no affected projects reported for non-docs change') {
      const queried = queryMoonAffected(base, head);
      affectedProjects = queried.affectedProjects;
      moonError = queried.moonError;
    }
  }

  const result = classifyChanges({
    files,
    event,
    branch,
    labels,
    affectedProjects,
    moonError,
  });

  if (githubOutputPath) {
    appendFileSync(githubOutputPath, formatGithubOutput(result), 'utf8');
  }

  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
