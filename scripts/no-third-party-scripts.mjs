// Phase 157 Theme F — no window loads a script from a third-party origin.
//
// Remote config narrows or widens what the built-in defaults say; it never ships code, and adverts
// are house ads from our own config, never a third-party network's tag. So no renderer HTML may
// carry `<script src>` pointing off the bundle: only relative, root-relative, `file:`, `data:`
// and `blob:` sources pass (a dev server's own `localhost` origin too, for Vite's client).
//
// `findThirdPartyScripts(html)` is pure; `scanDir(dir)` walks a BUILT renderer directory for every
// `.html` file. The CLI exits 1 on a hit: `node scripts/no-third-party-scripts.mjs <dist-dir>…`.
// `no-third-party-scripts.test.mjs` runs it over every renderer's source HTML always, and over each
// built `dist` when one is on disk; ci.yml's `perf-report` job runs the CLI over the built Studio
// renderer. The tag regex is deliberately conservative: `<script src=` text inside an inline script
// or a comment counts too.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Every `<script …>` opening tag's `src`, if it has one. */
const SCRIPT_TAG = /<script\b([^>]*)>/gi;
const SRC_ATTR = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** True when `src` stays inside the bundle (or the local dev server). */
export function isFirstPartySrc(src) {
  const value = src.trim();
  if (value === '') return true;
  // Protocol-relative is a remote host in disguise.
  if (value.startsWith('//')) return false;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) return true; // relative or root-relative
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol === 'file:' || url.protocol === 'data:' || url.protocol === 'blob:') return true;
  if ((url.protocol === 'http:' || url.protocol === 'https:') && LOCAL_HOSTS.has(url.hostname)) return true;
  return false;
}

/** The `src` of every script tag in `html` that loads from a third-party origin. */
export function findThirdPartyScripts(html) {
  const hits = [];
  for (const [, attrs] of html.matchAll(SCRIPT_TAG)) {
    const m = SRC_ATTR.exec(attrs);
    if (!m) continue;
    const src = m[1] ?? m[2] ?? m[3] ?? '';
    if (!isFirstPartySrc(src)) hits.push(src);
  }
  return hits;
}

/** `[{ file, src }]` for every third-party script in every `.html` under `dir`. */
export async function scanDir(dir) {
  const hits = [];
  async function walk(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') await walk(full);
      } else if (entry.name.endsWith('.html')) {
        for (const src of findThirdPartyScripts(await readFile(full, 'utf8'))) hits.push({ file: full, src });
      }
    }
  }
  await walk(dir);
  return hits;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dirs = process.argv.slice(2);
  if (dirs.length === 0) {
    console.error('usage: node scripts/no-third-party-scripts.mjs <built-renderer-dir>…');
    process.exit(2);
  }
  const hits = (await Promise.all(dirs.map(scanDir))).flat();
  if (hits.length > 0) {
    console.error(`third-party <script src> in a renderer bundle:\n${hits.map((h) => `  ${h.file}: ${h.src}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`no third-party <script src> under ${dirs.join(', ')}`);
}
