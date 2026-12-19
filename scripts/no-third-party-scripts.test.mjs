// Phase 157 Theme F — no renderer window loads `<script src>` from a third-party origin. Plain
// vitest: it reads HTML files, no browser capability needed.
//
// Always: every renderer's source HTML (`git ls-files`), which is what Vite builds from. When a
// built `dist` is on disk (after a local `moon run app:build`), its HTML is scanned as well. In CI
// this test runs in gate-node, which builds nothing; the built Studio renderer is checked by the
// CLI in ci.yml's `perf-report` job instead. Script tags only: a runtime `createElement('script')`
// in bundled JS is not detected here.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { findThirdPartyScripts, isFirstPartySrc, scanDir } from './no-third-party-scripts.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Renderer HTML: Studio's, the launcher's and every suite app's (not the website, not test fixtures). */
const RENDERER_HTML = execFileSync('git', ['ls-files', 'packages/app/*.html', 'apps/*/src/*.html', 'apps/*/src/renderer/*.html', 'packages/features/*/renderer/**/*.html'], {
  cwd: repoRoot,
  encoding: 'utf8',
})
  .split('\n')
  .filter(Boolean);

const BUILT_DIRS = ['packages/app/dist', 'apps/launcher/dist/renderer', ...['agents', 'browser', 'gamedev', 'git', 'health', 'media', 'mind', 'money', 'science', 'startup', 'vanguard'].map((a) => `apps/${a}/dist`)]
  .map((d) => path.join(repoRoot, d))
  .filter((d) => existsSync(d));

describe('isFirstPartySrc / findThirdPartyScripts', () => {
  it('passes bundle-relative, file:, data:, blob: and the local dev server', () => {
    for (const src of ['./assets/index.js', '/src/main.tsx', 'assets/x.js', 'file:///Applications/x.js', 'data:text/javascript,1', 'blob:abc', 'http://localhost:5173/@vite/client', 'http://127.0.0.1:5173/x.js']) {
      expect(isFirstPartySrc(src), src).toBe(true);
    }
  });

  it('flags any remote origin, protocol-relative included', () => {
    for (const src of ['https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js', '//cdn.example.com/x.js', 'http://evil.test/x.js', 'https://account.midnyte.studio/x.js']) {
      expect(isFirstPartySrc(src), src).toBe(false);
    }
  });

  it('reads every quoting style and ignores inline scripts', () => {
    const html = `<script type="module" src="/a.js"></script>
      <script src='https://cdn.test/b.js'></script>
      <SCRIPT async src=https://ads.test/c.js></SCRIPT>
      <script>window.x = "<script src=https://not-a-tag.test>"</script>`;
    expect(findThirdPartyScripts(html)).toEqual(['https://cdn.test/b.js', 'https://ads.test/c.js', 'https://not-a-tag.test']);
  });

  it('scanDir walks a built tree', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'no-3p-'));
    try {
      await mkdir(path.join(dir, 'nested'));
      await writeFile(path.join(dir, 'index.html'), '<script type="module" src="./assets/index.js"></script>');
      await writeFile(path.join(dir, 'nested', 'ad.html'), '<script src="https://ads.test/tag.js"></script>');
      expect(await scanDir(dir)).toEqual([{ file: path.join(dir, 'nested', 'ad.html'), src: 'https://ads.test/tag.js' }]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('no renderer loads a third-party script', () => {
  it('finds the renderer entries', () => {
    expect(RENDERER_HTML).toContain('packages/app/index.html');
    expect(RENDERER_HTML).toContain('apps/launcher/src/renderer/index.html');
    expect(RENDERER_HTML.length).toBeGreaterThanOrEqual(10);
  });

  it.each(RENDERER_HTML)('%s', async (file) => {
    expect(findThirdPartyScripts(await readFile(path.join(repoRoot, file), 'utf8'))).toEqual([]);
  });

  it.runIf(BUILT_DIRS.length > 0).each(BUILT_DIRS.map((d) => [path.relative(repoRoot, d), d]))('built %s', async (_rel, dir) => {
    expect(await scanDir(dir)).toEqual([]);
  });
});
