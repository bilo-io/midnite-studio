#!/usr/bin/env node
/**
 * Bundle the main process and preload into single files for packaging.
 *
 * The alternative — shipping `dist/` plus a pnpm `node_modules` — does not
 * survive electron-builder. pnpm links workspace packages as symlinks into
 * sibling directories, electron-builder follows them into the asar, and the
 * build dies on paths outside the app root. Inlining `@midnite/studio-shared` and
 * `@midnite/studio-git-engine` (both plain TypeScript) removes the problem at the
 * source and shrinks the asar to two files.
 *
 * Eight things stay external:
 *   electron              provided by the runtime; bundling it is meaningless
 *   node-pty               a native module — a .node binary cannot be inlined
 *   dugite                 locates its bundled git relative to its own __dirname, so it has
 *                          to remain a real directory on disk (see electron-builder.yml)
 *   better-sqlite3         a native module too (Phase 61 Theme C) — same reason as node-pty
 *   kokoro-js              the local voice engine (this app's own top-level `require`) — not
 *                          itself native, but it and its dependency tree (below) are several
 *                          MB of JS plus a multi-MB WASM blob (`phonemizer`'s embedded
 *                          espeak-ng); inlining that into the single always-parsed main
 *                          bundle would cost every boot, not just the ones that speak, and
 *                          this app's own lazy `require('kokoro-js')` (`tts.ts`) already
 *                          defers it to first use only when it stays a real directory Node
 *                          resolves normally, same as `dugite`
 *   @huggingface/transformers  kokoro-js's own TTS runtime — this app's second top-level
 *                          `require` into that tree (for `env.cacheDir`), so it needs its own
 *                          external entry too; everything *underneath* it (`phonemizer`,
 *                          `onnxruntime-node`, `sharp`) is resolved by Node from the packaged
 *                          `node_modules` without esbuild ever seeing those requires, exactly
 *                          as `dugite`'s own nested dependencies are today
 *   sherpa-onnx-node       the local *speech-in* engine (Ad Hoc: the microphone must work with
 *                          no API key) — a native module too, and it also `require()`s a
 *                          per-platform sibling package (`sherpa-onnx-darwin-arm64`) by name at
 *                          runtime, which esbuild cannot resolve statically either
 */
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { vendorGameEngines } from '../../../scripts/vendor-game-engines.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

// Phase 107 Theme C: vendor game engines into resources/game-engines at bundle time.
await vendorGameEngines();

/**
 * Sourcemaps are opt-in (Phase 36 Theme C). `dist/` was 70 MB, ~54 MB of it
 * maps that nothing reads unless someone is actually debugging a packaged
 * build — which is now a deliberate rebuild with the flag rather than a cost
 * every build and every artifact pays. The renderer's `vite.config.ts` reads the
 * same variable, so one switch covers both halves of the app.
 */
const wantSourcemap = process.env['MSTUDIO_SOURCEMAP'] === '1';

/*
  `main` is built from Studio's entry, `apps/studio/entry/main.ts` (Phase 113
  Theme G): the app that composes Studio is what starts this package's main
  (`src/main/index.ts`'s `startStudioMain`). The output path and name are
  unchanged — `package.json`'s `main`, the asar and the perf scripts read them.
*/
const entryOf = (name) => {
  if (name === 'main') return resolve(root, '../../apps/studio/entry/main.ts');
  return resolve(root, `src/${name}/index.ts`);
};

/*
  `jsonc-parser` (workspace-store.ts) is pinned to its ESM build. With
  `platform: 'node'` esbuild takes the package's `main`, `lib/umd/main.js`, whose
  UMD wrapper `require()`s its siblings (`./impl/format`, …) through a factory
  argument esbuild cannot follow — so they were left out of the bundle and the
  packaged app died at launch with "Cannot find module './impl/format'".
*/
const requireFromDesktop = createRequire(resolve(root, 'package.json'));
const jsoncParserEsm = resolve(
  dirname(requireFromDesktop.resolve('jsonc-parser/package.json')),
  'lib/esm/main.js',
);

/**
 * The entry's one import, resolved to this package's source (it has no `exports`), plus the two
 * source-only subpaths a module's `bridge.ts` imports. Neither is in its package's `exports`: each suite
 * app's `bundle-main.mjs` aliases them the same way, and Studio's preload imports the Science and Health
 * bridges, so without these `desktop:bundle` (and so `desktop:dist` / `install-local`) cannot resolve them.
 */
const alias = {
  '@midnite/studio-desktop/main': resolve(root, 'src/main/index.ts'),
  'jsonc-parser': jsoncParserEsm,
  '@midnite/studio-shared/ipc/channels': resolve(root, '../shared/src/ipc/channels.ts'),
  '@midnite/studio-runtime/app-main/bridge-slice': resolve(root, '../runtime/src/app-main/bridge-slice.ts'),
  // Phase 156 Theme C: the account service and the one shared file it takes (the launcher bundles both by path too).
  '@midnite/studio-runtime/account/account-service': resolve(root, '../runtime/src/account/account-service.ts'),
  // Phase 156 Theme E: the entitlements cache and the billing client, source-only like the account service.
  '@midnite/studio-runtime/account/entitlements': resolve(root, '../runtime/src/account/entitlements.ts'),
  '@midnite/studio-runtime/account/billing-client': resolve(root, '../runtime/src/account/billing-client.ts'),
  '@midnite/studio-shared/account': resolve(root, '../shared/src/account.ts'),
  '@midnite/studio-shared/server-origin': resolve(root, '../shared/src/server-origin.ts'),
  // Phase 156 Theme F: the tenants client and its shared contract.
  '@midnite/studio-runtime/account/tenants-client': resolve(root, '../runtime/src/account/tenants-client.ts'),
  '@midnite/studio-shared/tenants': resolve(root, '../shared/src/tenants.ts'),
  // Phase 157 Theme E: house-ad cadence service and provider seam.
  '@midnite/studio-runtime/ads/ad-cadence-service': resolve(root, '../runtime/src/ads/ad-cadence-service.ts'),
  '@midnite/studio-runtime/ads/provider': resolve(root, '../runtime/src/ads/provider.ts'),
};

const common = {
  bundle: true,
  platform: 'node',
  // Electron 45 runs Node 24.22 (Chromium 156).
  target: 'node24',
  format: 'cjs',
  sourcemap: wantSourcemap,
  /*
    Minified (Theme B). Main is not read by a human in a shipped build, and the
    parse it saves is on the boot path — the one place in this app where a smaller
    file is directly a faster start.

    `keepNames` because a stack trace IS read by a human: main's and the broker's
    traces go through `defaultLogger` and surface in the diagnostics view, and with
    sourcemaps now opt-in a mangled trace would be the only thing left. Preserving
    function names costs a few KB and keeps every frame in those traces nameable.
  */
  minify: true,
  keepNames: true,
  external: [
    'electron',
    'node-pty',
    'dugite',
    'better-sqlite3',
    'kokoro-js',
    '@huggingface/transformers',
    'sherpa-onnx-node',
  ],
  logLevel: 'info',
  alias,
};

/*
  The bundles share nothing and were awaited one after another purely
  because that is how the file was written. esbuild is happy to run them
  concurrently and does its own work off-thread.

  `script-runner-worker` (Phase 70 Theme B) is the `utilityProcess` entry
  point `script-runner-broker.ts` forks — its own bundle for the same reason
  `broker`/`mcp-shim` are: `utilityProcess.fork`/`child_process.spawn` both
  need a single on-disk module path, not an import reachable only through
  `main.js`'s own closure. `companion-tts-worker` (Ad Hoc "TTS synthesis
  blocks the UI") is `tts-broker.ts`'s own fork target, the identical shape.
*/
const outfiles = [
  'main',
  'preload',
  'broker',
  'mcp-shim',
  'policy-hook',
  'script-runner-worker',
  'companion-tts-worker',
  'music-worker',
  'sf3d-worker',
  'sfx-worker',
  'terrain-worker',
  'map-capture-worker',
  'knowledge-layout-worker',
  // Phase 113 Theme K slice 2: the desktop region overlay's own preload — three calls, nothing else.
  'capture-overlay-preload',
].map((name) => ({
  name,
  entry: entryOf(name),
  out: resolve(root, `dist/bundle/${name}.js`),
}));

/*
  Stale maps, removed before the build rather than left behind.

  esbuild writes `dist/bundle/` but never prunes it, so a build with
  `MSTUDIO_SOURCEMAP=1` followed by one without leaves the previous run's
  `.map` files sitting beside a freshly minified bundle they no longer describe.
  A debugger then maps a trace through the wrong file — worse than having no map,
  because it looks like it worked.
*/
if (!wantSourcemap) {
  for (const { out } of outfiles) rmSync(`${out}.map`, { force: true });
}

/*
  The desktop region overlay's page (Phase 113 Theme K slice 2): the capture feature's tiny DOM script,
  built for the browser as a classic iife, next to its static page with its own strict CSP. Both land in
  `dist/bundle/`, which the asar already carries, and main loads the page off disk beside `main.js`.
*/
const featureCapture = createRequire(import.meta.url);
const overlayEntry = featureCapture.resolve('@midnite/studio-feature-capture/overlay-page');
const overlayHtml = featureCapture.resolve('@midnite/studio-feature-capture/overlay-page.html');
const overlayOut = resolve(root, 'dist/bundle/capture-overlay.js');
if (!wantSourcemap) rmSync(`${overlayOut}.map`, { force: true });

await Promise.all([
  ...outfiles.map(({ name, entry, out }) =>
    build({
      ...common,
      // The MCP stdio shim and the CLI policy hook are spawned under the host Node, not Electron's
      // bundled Node — keep their syntax floor at node20.
      target: name === 'mcp-shim' || name === 'policy-hook' ? 'node20' : common.target,
      entryPoints: [entry],
      outfile: out,
    }),
  ),
  build({
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome130',
    sourcemap: wantSourcemap,
    minify: true,
    logLevel: 'info',
    entryPoints: [overlayEntry],
    outfile: overlayOut,
  }),
]);
mkdirSync(resolve(root, 'dist/bundle'), { recursive: true });
copyFileSync(overlayHtml, resolve(root, 'dist/bundle/capture-overlay.html'));

/*
  A UMD dependency esbuild took through its `main` leaves its factory's sibling `require()`s
  unbundled, and the packaged app dies at launch with "Cannot find module './…'" (jsonc-parser did,
  above). The minified bundle still carries the wrapper's `define(["require","exports"` signature, so
  fail the build here, where it is cheap, rather than in an installed app. Fix: alias that package
  to its ESM build.
*/
const UMD_SIGNATURE = 'define(["require","exports"';
const umdHits = outfiles.filter(({ out }) => readFileSync(out, 'utf8').includes(UMD_SIGNATURE));
if (umdHits.length > 0) {
  console.error(
    `bundle: UMD wrapper found in ${umdHits.map(({ name }) => `${name}.js`).join(', ')} — its relative requires ` +
      'are not bundled and will throw at launch. Alias the package to its ESM build (see `alias` above).',
  );
  process.exit(1);
}

