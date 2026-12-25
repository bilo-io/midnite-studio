import { globSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { FULL_SHARDS, grepFor, MAX_TARGETED_SPECS, selectE2e, SPEC_OWNERS } from './e2e-select.mjs';
import { readProjects } from './project-graph.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const e2eDir = path.join(root, 'packages/app/e2e');
const specsOnDisk = globSync('**/*.spec.ts', { cwd: e2eDir }).filter((f) => !/^(perf|visual)\//.test(f)).sort();
const select = (files, affectedProjects = ['app']) => selectE2e({ runMacos: true, files, affectedProjects });

describe('the spec map', () => {
  it('lists every spec, so a new one has to say what it covers', () => {
    expect(Object.keys(SPEC_OWNERS).sort()).toEqual(specsOnDisk);
  });

  it('names projects and app folders that exist', () => {
    const ids = new Set(readProjects(root).map((p) => p.id));
    const folders = new Set(
      ['features', 'compose'].flatMap((d) => readdirSync(path.join(root, 'packages/app/src', d)).map((n) => n.replace(/-host\.tsx?$/, ''))),
    );
    for (const owner of new Set(Object.values(SPEC_OWNERS).flat())) {
      expect(owner.startsWith('app:') ? folders.has(owner.slice(4)) : ids.has(owner), owner).toBe(true);
    }
  });

  it('keeps a small smoke set', () => {
    const tagged = specsOnDisk.filter((f) => readFileSync(path.join(e2eDir, f), 'utf8').includes("tag: '@smoke'"));
    expect(tagged.length).toBeGreaterThanOrEqual(8);
    expect(tagged.length).toBeLessThanOrEqual(12);
  });
});

describe('selectE2e', () => {
  it('skips where macOS is off, with a matrix GitHub still accepts', () => {
    expect(selectE2e({ runMacos: false, runFull: true })).toEqual({ mode: 'skip', shards: [1], specs: [], grep: '' });
  });

  it('runs all four shards for the full suite, a spec helper, the shell and the frame', () => {
    expect(selectE2e({ runMacos: true, runFull: true })).toMatchObject({ mode: 'full', shards: FULL_SHARDS, grep: '' });
    for (const file of ['packages/app/e2e/shots-helper.ts', 'packages/app/test-support/mock-bridge.ts', 'packages/app/playwright.config.ts', 'packages/app/src/app.tsx', 'packages/frame/src/index.ts']) {
      expect(select([file]).mode, file).toBe('full');
    }
  });

  it('maps a feature package and its app folder to the same specs', () => {
    const byPackage = select(['packages/features/notes/renderer/x.tsx'], ['app', 'feature-notes']);
    expect(byPackage).toMatchObject({ mode: 'targeted', shards: [1], specs: ['knowledge-canvas.spec.ts', 'notes.spec.ts'] });
    expect(select(['packages/app/src/compose/notes-host.tsx']).specs).toEqual(byPackage.specs);
    expect(select(['packages/app/src/compose/notes/a.tsx']).specs).toEqual(byPackage.specs);
  });

  it('runs an edited spec, and only smoke when nothing maps', () => {
    expect(select(['packages/app/e2e/csp.spec.ts']).specs).toEqual(['csp.spec.ts']);
    expect(select(['packages/modules/simulator/a.ts'], ['app', 'module-simulator'])).toMatchObject({ mode: 'targeted', specs: [], grep: '@smoke' });
    expect(select(['packages/app/src/lib/a.test.ts'])).toMatchObject({ mode: 'targeted', specs: [] });
  });

  it('gives up on targeting past the cap, and skips what no served app loads', () => {
    const many = Object.values(SPEC_OWNERS).flat();
    expect(Object.keys(SPEC_OWNERS).length).toBeGreaterThan(MAX_TARGETED_SPECS);
    expect(select(['packages/runtime/src/a.ts'], ['app', ...many]).mode).toBe('full');
    expect(select(['packages/website/src/a.ts'], ['website']).mode).toBe('skip');
  });
});

describe('grepFor', () => {
  const matches = (specs, title) => new RegExp(grepFor(specs)).test(title);

  it('takes smoke tests and whole files, and not a longer name that ends the same', () => {
    expect(matches(['terminal.spec.ts'], 'chromium terminal.spec.ts panel opens')).toBe(true);
    expect(matches(['terminal.spec.ts'], 'chromium sessions-live-terminal.spec.ts streams')).toBe(false);
    expect(matches(['terminal.spec.ts'], 'chromium landing.spec.ts brand mark @smoke')).toBe(true);
    expect(matches([], 'chromium landing.spec.ts it is a view')).toBe(false);
  });
});
