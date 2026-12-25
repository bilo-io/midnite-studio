import { describe, expect, it } from 'vitest';
import {
  DOCS_SKILLS_ONLY,
  FULL_SUITE_TRIGGERS,
  classifyChanges,
  formatGithubOutput,
  parseAffectedProjects,
  shouldRunMacos,
} from './affected.mjs';

describe('shouldRunMacos', () => {
  it('enables macOS on main, fix/*, hotfix/*, release/vX.Y.Z, vX.Y.Z, run-macos label, and workflow_dispatch', () => {
    expect(shouldRunMacos({ branch: 'main' })).toBe(true);
    expect(shouldRunMacos({ ref: 'refs/heads/main' })).toBe(true);
    expect(shouldRunMacos({ branch: 'fix/crash-on-quit' })).toBe(true);
    expect(shouldRunMacos({ branch: 'hotfix/urgent-patch' })).toBe(true);
    expect(shouldRunMacos({ branch: 'release/v1.2.3' })).toBe(true);
    expect(shouldRunMacos({ branch: 'v1.2.3' })).toBe(true);
    expect(shouldRunMacos({ branch: 'feature/p159-ci-a', labels: ['run-macos'] })).toBe(true);
    expect(shouldRunMacos({ branch: 'feature/p159-ci-a', labels: 'ci, run-macos' })).toBe(true);
    expect(shouldRunMacos({ branch: 'feature/p159-ci-a', event: 'workflow_dispatch' })).toBe(true);
  });

  it('disables macOS on feature branches without run-macos', () => {
    expect(shouldRunMacos({ branch: 'feature/p159-ci-a', event: 'pull_request' })).toBe(false);
    expect(shouldRunMacos({ branch: 'feature/ui-tweak', labels: ['docs'] })).toBe(false);
    expect(shouldRunMacos({ ref: 'refs/heads/feature/x' })).toBe(false);
  });
});

describe('classifyChanges', () => {
  it('marks docs-only changes as docsOnly with no test/native/e2e lanes', () => {
    const result = classifyChanges({
      files: ['docs/TESTING.md', 'README.md'],
      event: 'pull_request',
      branch: 'feature/docs-update',
    });
    expect(result).toEqual({
      runFull: false,
      docsOnly: true,
      runMacos: false,
      runSkillsCheck: false,
      runNode: false,
      runAppTest: false,
      runNative: false,
      runE2e: false,
      affectedProjects: [],
      reason: 'docs-only change',
    });
  });

  it('marks skills-only changes as docsOnly with runSkillsCheck enabled', () => {
    const result = classifyChanges({
      files: ['.agents/skills/midnite-plan/SKILL.md', 'templates/midnite/SKILL.md'],
      event: 'pull_request',
      branch: 'feature/skills-tweak',
    });
    expect(result).toEqual({
      runFull: false,
      docsOnly: true,
      runMacos: false,
      runSkillsCheck: true,
      runNode: false,
      runAppTest: false,
      runNative: false,
      runE2e: false,
      affectedProjects: [],
      reason: 'docs/skills-only change',
    });
  });

  it('routes a single module change on feature/* with macOS disabled', () => {
    const result = classifyChanges({
      files: ['packages/modules/science/src/index.ts'],
      event: 'pull_request',
      branch: 'feature/science-tweaks',
      affectedProjects: ['module-science'],
    });
    expect(result).toEqual({
      runFull: false,
      docsOnly: false,
      runMacos: false,
      runSkillsCheck: false,
      runNode: true,
      runAppTest: false,
      runNative: false,
      runE2e: false,
      affectedProjects: ['module-science'],
      reason: 'affected projects: module-science',
    });
  });

  it('routes a single module change on fix/* with runMacos and runE2e enabled', () => {
    const result = classifyChanges({
      files: ['packages/modules/science/src/index.ts'],
      event: 'pull_request',
      branch: 'fix/science-bug',
      affectedProjects: ['module-science'],
    });
    expect(result.runMacos).toBe(true);
    expect(result.runNode).toBe(true);
    expect(result.runAppTest).toBe(false);
    expect(result.runNative).toBe(false);
    expect(result.runE2e).toBe(true);
  });

  it('routes an app change to runAppTest without runNode when only app is affected', () => {
    const result = classifyChanges({
      files: ['packages/app/src/main.tsx'],
      event: 'pull_request',
      branch: 'feature/app-ui',
      affectedProjects: ['app'],
    });
    expect(result.runFull).toBe(false);
    expect(result.runNode).toBe(false);
    expect(result.runAppTest).toBe(true);
    expect(result.runNative).toBe(false);
    expect(result.runE2e).toBe(false);
  });

  it('gates desktop and git-engine native lanes behind runMacos', () => {
    const onFeature = classifyChanges({
      files: ['packages/desktop/src/main/index.ts', 'packages/git-engine/src/index.ts'],
      event: 'pull_request',
      branch: 'feature/desktop-refactor',
      affectedProjects: ['desktop', 'git-engine'],
    });
    expect(onFeature.runMacos).toBe(false);
    expect(onFeature.runNative).toBe(false);
    expect(onFeature.runE2e).toBe(false);

    const onFix = classifyChanges({
      files: ['packages/desktop/src/main/index.ts'],
      event: 'pull_request',
      branch: 'fix/pty-leak',
      affectedProjects: ['desktop'],
    });
    expect(onFix.runMacos).toBe(true);
    expect(onFix.runNative).toBe(true);
    expect(onFix.runE2e).toBe(true);

    const withLabel = classifyChanges({
      files: ['packages/git-engine/src/index.ts'],
      event: 'pull_request',
      branch: 'feature/git-perf',
      labels: ['run-macos'],
      affectedProjects: ['git-engine'],
    });
    expect(withLabel.runMacos).toBe(true);
    expect(withLabel.runNative).toBe(true);
    expect(withLabel.runE2e).toBe(true);
  });

  it('triggers full suite on packages/shared/** changes', () => {
    const result = classifyChanges({
      files: ['packages/shared/src/index.ts'],
      event: 'pull_request',
      branch: 'feature/shared-schema',
      affectedProjects: ['shared', 'app'],
    });
    expect(result.runFull).toBe(true);
    expect(result.runNode).toBe(true);
    expect(result.runAppTest).toBe(true);
    expect(result.runSkillsCheck).toBe(true);
    // feature/* without run-macos still keeps macOS off
    expect(result.runMacos).toBe(false);
    expect(result.runNative).toBe(false);
    expect(result.runE2e).toBe(false);
    expect(result.reason).toContain('full-suite trigger: packages/shared/src/index.ts');
  });

  it('triggers full suite on pnpm-lock.yaml changes', () => {
    const result = classifyChanges({
      files: ['pnpm-lock.yaml'],
      event: 'pull_request',
      branch: 'release/v1.2.3',
    });
    expect(result.runFull).toBe(true);
    expect(result.runMacos).toBe(true);
    expect(result.runNative).toBe(true);
    expect(result.runE2e).toBe(true);
    expect(result.reason).toBe('full-suite trigger: pnpm-lock.yaml');
  });

  it('triggers full suite on push to main', () => {
    const result = classifyChanges({
      files: ['docs/README.md'],
      event: 'push',
      ref: 'refs/heads/main',
    });
    expect(result.runFull).toBe(true);
    expect(result.docsOnly).toBe(false);
    expect(result.runMacos).toBe(true);
    expect(result.runNode).toBe(true);
    expect(result.runAppTest).toBe(true);
    expect(result.runNative).toBe(true);
    expect(result.runE2e).toBe(true);
    expect(result.reason).toBe('push to main');
  });

  it('falls back to full suite when moon errors', () => {
    const result = classifyChanges({
      files: ['packages/modules/science/src/index.ts'],
      event: 'pull_request',
      branch: 'fix/moon-broken',
      moonError: new Error('moon crashed'),
    });
    expect(result.runFull).toBe(true);
    expect(result.runNode).toBe(true);
    expect(result.runAppTest).toBe(true);
    expect(result.runNative).toBe(true);
    expect(result.runE2e).toBe(true);
    expect(result.reason).toBe('moon fallback: moon crashed');
  });

  it('falls back to full suite on empty diff', () => {
    const result = classifyChanges({
      files: [],
      event: 'pull_request',
      branch: 'feature/empty',
    });
    expect(result.runFull).toBe(true);
    expect(result.reason).toBe('empty diff fallback');
  });

  it('exports the documented trigger lists', () => {
    expect(FULL_SUITE_TRIGGERS).toContain('packages/shared/**');
    expect(FULL_SUITE_TRIGGERS).toContain('pnpm-lock.yaml');
    expect(DOCS_SKILLS_ONLY).toContain('docs/**');
    expect(DOCS_SKILLS_ONLY).toContain('.agents/skills/**');
  });
});

describe('formatGithubOutput', () => {
  it('writes clean snake_case key=value lines', () => {
    const result = classifyChanges({
      files: ['packages/modules/science/src/index.ts'],
      event: 'pull_request',
      branch: 'feature/science',
      affectedProjects: ['module-science'],
    });
    const output = formatGithubOutput(result);
    expect(output).toBe(
      [
        'run_full=false',
        'docs_only=false',
        'run_macos=false',
        'run_skills_check=false',
        'run_node=true',
        'run_app_test=false',
        'run_native=false',
        'run_e2e=false',
        'affected_projects=module-science',
        'reason=affected projects: module-science',
        '',
      ].join('\n'),
    );
  });
});

describe('parseAffectedProjects', () => {
  it('extracts project ids and rejects invalid payloads', () => {
    expect(parseAffectedProjects(JSON.stringify({ projects: [{ id: 'app' }, { id: 'module-science' }] }))).toEqual([
      'app',
      'module-science',
    ]);
    expect(() => parseAffectedProjects('not json')).toThrow();
    expect(() => parseAffectedProjects(JSON.stringify({ ok: true }))).toThrow(/projects/);
  });
});
