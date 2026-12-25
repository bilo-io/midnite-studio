import { execFileSync } from 'node:child_process';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { classifyChanges, DOC_READERS, formatGithubOutput, FULL_SUITE_TRIGGERS, shouldRunMacos } from './affected.mjs';
import { readProjects } from './project-graph.mjs';

const projects = readProjects();
const classify = (files, rest = {}) => classifyChanges({ files, branch: 'feature/x', projects, ...rest });

describe('shouldRunMacos', () => {
  it.each(['main', 'refs/heads/main', 'fix/crash', 'hotfix/urgent', 'release/v1.2.3', 'v1.2.3'])('runs on %s', (branch) => {
    expect(shouldRunMacos({ branch })).toBe(true);
  });

  it('stays off on a feature branch until it is labelled or run by hand', () => {
    expect(shouldRunMacos({ branch: 'feature/x' })).toBe(false);
    expect(shouldRunMacos({ branch: 'feature/x', labels: 'docs' })).toBe(false);
    expect(shouldRunMacos({ branch: 'feature/x', labels: 'ci, run-macos' })).toBe(true);
    expect(shouldRunMacos({ branch: 'feature/x', event: 'workflow_dispatch' })).toBe(true);
  });
});

describe('the full suite', () => {
  const everything = { runFull: true, docsOnly: false, runSkillsCheck: true, runRootTests: true, runNode: true, runAppTest: true };

  it('runs on main and by hand, whatever changed', () => {
    expect(classify(['docs/x.md'], { event: 'push', branch: 'refs/heads/main' })).toMatchObject({ ...everything, runNative: true, runE2e: true });
    expect(classify(['docs/x.md'], { event: 'workflow_dispatch' })).toMatchObject({ ...everything, runNative: true, runE2e: true });
  });

  it.each(['packages/shared/src/index.ts', 'pnpm-lock.yaml', '.github/workflows/ci.yml', 'scripts/ci/affected.mjs', 'scripts/test-node.mjs', 'patches/a.patch', 'moon.yml'])(
    'runs for %s, with the macOS lanes still following the branch',
    (file) => {
      expect(classify([file])).toMatchObject({ ...everything, runNative: false, runE2e: false, nativeTypecheck: ['git-engine', 'desktop', 'runtime'] });
      expect(classify([file], { branch: 'fix/x' })).toMatchObject({ ...everything, runNative: true, runE2e: true, nativeTypecheck: [] });
    },
  );

  it('names the file that asked for it', () => {
    expect(classify(['packages/shared/README.md', 'packages/shared/src/a.ts']).reason).toBe('full-suite trigger: packages/shared/src/a.ts');
  });

  it('answers every doubt: an error, an empty diff, a root file nothing claims', () => {
    expect(classify([], { error: new Error('no merge base') })).toMatchObject({ ...everything, reason: 'fallback: no merge base' });
    expect(classify([])).toMatchObject(everything);
    expect(classify(['brand-new.config.js'])).toMatchObject({ ...everything, reason: 'unowned file: brand-new.config.js' });
    // A deleted project's files have no owner any more.
    expect(classify(['packages/features/gone/index.ts'])).toMatchObject(everything);
  });
});

describe('docs and skills', () => {
  it('skip every test lane', () => {
    const r = classify(['docs/TESTING.md', 'README.md', 'packages/shared/README.md'], { branch: 'fix/docs' });
    expect(r).toMatchObject({ docsOnly: true, runNode: false, runAppTest: false, runNative: false, runE2e: false, runRootTests: false, runSkillsCheck: false, lintPaths: [] });
  });

  it('still check the skill mirrors, and test a skill script', () => {
    expect(classify(['.agents/skills/midnite-plan/SKILL.md'])).toMatchObject({ docsOnly: true, runSkillsCheck: true, runRootTests: false });
    expect(classify(['.agents/skills/midnite-git-cleanup/cleanup.sh'])).toMatchObject({ docsOnly: false, runSkillsCheck: true, runRootTests: true, runNode: false });
  });

  it('run the projects that read a doc', () => {
    expect(classify(['docs/PRIVACY.md'])).toMatchObject({ docsOnly: false, runNode: true, affectedProjects: ['shared', 'website'] });
    expect(classify(['docs/APPS.md'])).toMatchObject({ runAppTest: true });
  });

  it('list every doc that source or tests read', () => {
    const root = path.resolve(import.meta.dirname, '../..');
    const grep = execFileSync('git', ['grep', '-hE', '(from |readFileSync|import\\.meta\\.glob|readFile\\().*docs/[A-Za-z_-]+\\.md', '--', 'packages/*.ts', 'packages/*.tsx', 'apps/*.ts', 'apps/*.tsx'], { cwd: root, encoding: 'utf8' });
    const read = new Set([...grep.matchAll(/\.\.\/(docs\/[A-Za-z_-]+\.md)/g)].map((m) => m[1]));
    expect([...read].sort()).toEqual(Object.keys(DOC_READERS).sort());
  });
});

describe('a code change', () => {
  it('reaches everything that depends on it', () => {
    const r = classify(['packages/modules/simulator/renderer/index.ts']);
    expect(r).toMatchObject({ runFull: false, docsOnly: false, runNode: true, runAppTest: true, runRootTests: true, runNative: false, runE2e: false });
    expect(r.affectedProjects).toEqual(['app', 'app-science', 'desktop', 'module-simulator', 'studio']);
    expect(r.nativeTypecheck).toEqual(['desktop']);
    expect(r.lintPaths).toContain('packages/desktop');
  });

  it('that touches only the app still typechecks and lints it', () => {
    const r = classify(['packages/app/src/app.tsx']);
    expect(r).toMatchObject({ runNode: true, runAppTest: true });
    expect(r.lintPaths).toContain('packages/app');
  });

  it('that no app mounts leaves the app suite and macOS alone', () => {
    expect(classify(['packages/website/src/main.tsx'], { branch: 'fix/site' })).toMatchObject({ runNode: true, runAppTest: false, runNative: false, runE2e: false });
    expect(classify(['apps/launcher/src/main/ipc.ts'], { branch: 'fix/launcher' })).toMatchObject({ runAppTest: false, runNative: false, runE2e: false });
  });

  it('runs the native lane where macOS is on, and only typechecks where it is not', () => {
    expect(classify(['packages/desktop/src/main/index.ts'], { branch: 'fix/pty' })).toMatchObject({ runNative: true, nativeTypecheck: [] });
    // The browser suite mocks the bridge and never loads desktop.
    expect(classify(['packages/desktop/src/main/index.ts'], { branch: 'fix/pty' }).runE2e).toBe(false);
    expect(classify(['packages/desktop/src/main/index.ts'], { labels: 'run-macos' })).toMatchObject({ runNative: true });
    expect(classify(['packages/desktop/src/main/index.ts'])).toMatchObject({ runNative: false, nativeTypecheck: ['desktop'] });
  });

  it('to a repo script runs the scripts suite and nothing else', () => {
    expect(classify(['scripts/sbom.mjs', '.github/workflows/release.yml'], { branch: 'fix/sbom' })).toMatchObject({
      docsOnly: false, runRootTests: true, runNode: false, runAppTest: false, runNative: false, runE2e: false, lintPaths: ['scripts'],
    });
  });
});

describe('formatGithubOutput', () => {
  it('writes one key=value line per output', () => {
    const lines = formatGithubOutput(classify(['packages/modules/simulator/a.ts'], { branch: 'fix/x' })).trimEnd().split('\n');
    expect(lines).toContain('run_node=true');
    expect(lines).toContain('affected_projects=app,app-science,desktop,module-simulator,studio');
    expect(lines).toContain('e2e_shards=[1]');
    expect(lines).toContain('e2e_grep=@smoke');
    expect(lines).toContain('native_typecheck=');
    expect(lines.every((l) => /^[a-z0-9_]+=/.test(l) && l === l.trimEnd())).toBe(true);
  });

  it('keeps an error message on one line', () => {
    expect(formatGithubOutput(classify([], { error: 'a\nrun_full=false' }))).toContain('reason=fallback: a run_full=false\n');
  });

  it('names files that exist as triggers', () => {
    const root = path.resolve(import.meta.dirname, '../..');
    for (const t of FULL_SUITE_TRIGGERS) {
      expect(execFileSync('git', ['ls-files', '--', t.replace('/**', '')], { cwd: root, encoding: 'utf8' }), t).not.toBe('');
    }
  });
});
