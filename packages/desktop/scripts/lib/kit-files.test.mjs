// Plain node: the paths verify-dist.mjs requires in the packaged kit exist in the repo's kit today, so a
// kit change that drops one fails the gate rather than a release dry run.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { KIT_DIR, REQUIRED_KIT_FILES } from './kit-files.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

describe('REQUIRED_KIT_FILES', () => {
  it('names the runtime version file and at least one sync-template doc', () => {
    expect(KIT_DIR).toBe('midnite');
    expect(REQUIRED_KIT_FILES).toContain('.template-version');
    expect(REQUIRED_KIT_FILES).toContain('docs/TRACKER.md');
  });
  it.each(REQUIRED_KIT_FILES)('templates/midnite/%s exists in the repo', (rel) => {
    expect(existsSync(path.join(repoRoot, 'templates', KIT_DIR, rel))).toBe(true);
  });
});
