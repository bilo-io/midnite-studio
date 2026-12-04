#!/usr/bin/env node
/**
 * Knowledge graph variant bake-off — Phase 89 Theme J.
 *
 * For each renderer variant: time to first paint, frame rate and JS heap on the packaged-equivalent
 * app, measured by the renderer's own `MSTUDIO_PERF=1` marks (`knowledge-variant-perf.ts`) and read
 * from main's log. Prints a table and a JSON report; `--write-budgets` folds the medians into
 * `budgets.json` beside the other perf budgets, and `--derive-limits` prints the `maxNodes` /
 * `maxEdges` the numbers support against thresholds YOU pass. It edits no variant registry entry.
 *
 * Run it on a QUIET machine. Numbers taken while other work is running are noise, and a median of
 * noise is still noise.
 *
 *   moon run app:build desktop:bundle
 *   node scripts/perf/knowledge-variants.mjs --runs=5
 *   node scripts/perf/knowledge-variants.mjs --runs=5 --write-budgets
 *   node scripts/perf/knowledge-variants.mjs --derive-limits --max-ttfp-ms=… --min-fps=… --max-heap-kb=…
 *
 * Other flags: `--variants=atlas,orbit` (default: every registered variant), `--repo=<path>` (the
 * repository whose graph is opened; it must have a built knowledge graph), `--out=<file>` (write the
 * report JSON), `--json` (print JSON instead of the table). `--derive-limits` alone reads the
 * numbers already in `budgets.json` and launches nothing.
 *
 * How a variant is chosen: the preference is persisted, so for each variant one throwaway launch
 * opens Knowledge and clicks that variant's pill (the stored preference), then the measured launch
 * opens straight into it. Every measured launch is a fresh process, so one variant's heap never
 * leaks into the next one's number. Exits non-zero when any run misses a mark.
 *
 * Not run in CI and not part of the default gate: it needs a built app, a display and a quiet
 * machine. The pure parts (medians, report shape, budgets merge, limit derivation) are in
 * ./knowledge-variants-report.mjs and unit-tested.
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  REPO_ROOT,
  cli,
  discardProfile,
  launch,
  mainWorktree,
  requireBuilt,
  seedProfile,
  sendLink,
  sharedMarks,
  sleep,
  stop,
} from './electron-run.mjs';
import { buildReport, collectSample, deriveLimits, formatTable, writeBudgetsText } from './knowledge-variants-report.mjs';

const BUDGETS = join(REPO_ROOT, 'scripts', 'perf', 'budgets.json');
const DEVTOOLS_LINE = /^DevTools listening on (ws:\/\/\S+)$/;
const KNOWLEDGE_LINK = 'midnite-studio://view?id=knowledge';

/** Same resolution trick as memory-report.mjs: the one package that already depends on Playwright. */
function chromium() {
  const require = createRequire(join(REPO_ROOT, 'packages', 'app', 'package.json'));
  return require('@playwright/test').chromium;
}

/** The registry's ids and labels. The registry lives in the renderer (React icons, lazy imports), so it is read as text. */
function registeredVariants() {
  const src = readFileSync(join(REPO_ROOT, 'packages', 'frame', 'src', 'knowledge', 'renderer-contract.ts'), 'utf8');
  const block = src.slice(src.indexOf('export const VARIANTS'));
  const out = [];
  for (const m of block.matchAll(/id: '([\w-]+)',\s*label: '([^']+)'/g)) out.push({ id: m[1], label: m[2] });
  return out;
}

function numberFlag(args, name) {
  const raw = args.value(name, undefined);
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    console.error(`--${name} must be a number, got '${raw}'`);
    process.exit(2);
  }
  return n;
}

/** Open Knowledge in the running app and press `variant`'s pill, in the bar or in its overflow menu. */
async function chooseVariant(page, variant) {
  await page.getByRole('group', { name: 'Knowledge canvas renderer' }).waitFor({ timeout: 30_000 });
  // A first-run profile shows the setup overlay, which intercepts the pill click until it is skipped.
  const overlay = page.getByTestId('setup-overlay');
  if (await overlay.waitFor({ state: 'visible', timeout: 8_000 }).then(() => true, () => false)) {
    await overlay.getByRole('button', { name: 'Skip' }).click();
    await overlay.waitFor({ state: 'detached' });
  }
  const pill = page.getByRole('button', { name: variant.label, exact: true });
  if (await pill.count()) {
    await pill.first().click();
  } else {
    await page.getByRole('button', { name: 'More renderers' }).click();
    await page.getByRole('menuitemradio', { name: variant.label, exact: true }).click();
  }
}

/**
 * A launch with a DevTools endpoint, handed to `fn(page, marks)`; always stopped afterwards.
 *
 * The Knowledge link is re-sent every few seconds from the first rendered view until `fn` returns,
 * not sent once: a link that lands before the renderer has subscribed is dropped without an ack
 * (`electron-run.mjs`'s seed does the same), and the marks `until` waits for only exist once the
 * view is open, so the link has to go out DURING the launch.
 */
async function withApp({ profile, repo, until }, fn) {
  let devtoolsUrl = null;
  let nudger = null;
  const run = await launch({
    profile,
    repo,
    // precise-memory-info: without it performance.memory (heapKb) is bucketed.
    extraArgs: ['--remote-debugging-port=0', '--enable-precise-memory-info'],
    until: (marks) => devtoolsUrl !== null && until(marks),
    onMark: (name) => {
      if (name !== 'first-view-rendered' || nudger) return;
      sendLink(profile, repo, KNOWLEDGE_LINK);
      nudger = setInterval(() => sendLink(profile, repo, KNOWLEDGE_LINK), 3_000);
    },
    onLine: (line) => {
      const m = DEVTOOLS_LINE.exec(line.trim());
      if (m) devtoolsUrl = m[1];
    },
  });
  try {
    if (!devtoolsUrl) throw new Error('the app never printed a DevTools endpoint');
    const browser = await chromium().connectOverCDP(devtoolsUrl);
    try {
      const page = browser.contexts()[0]?.pages().find((p) => !p.url().startsWith('devtools://'));
      if (!page) throw new Error('CDP connected but no app page was found');
      return await fn(page, run.marks);
    } finally {
      await browser.close().catch(() => {});
    }
  } finally {
    if (nudger) clearInterval(nudger);
    await stop(run.child, profile);
  }
}

async function main() {
  const args = cli(process.argv.slice(2));

  const thresholds = {
    maxTtfpMs: numberFlag(args, 'max-ttfp-ms'),
    minFps: numberFlag(args, 'min-fps'),
    maxHeapKb: numberFlag(args, 'max-heap-kb'),
  };
  if (args.flag('derive-limits') && !args.flag('write-budgets') && args.value('runs', undefined) === undefined) {
    // Derivation alone: no launch, just the numbers already recorded.
    const section = JSON.parse(readFileSync(BUDGETS, 'utf8')).knowledgeVariants;
    if (!section) {
      console.error('budgets.json has no knowledgeVariants section yet: run the measurement with --write-budgets first.');
      process.exit(2);
    }
    console.log(JSON.stringify(deriveLimits(section, thresholds), null, 2));
    return;
  }

  requireBuilt();
  // `sharedMarks()` exits with the fix-it command when the shared build is missing.
  const { BOOT_MARKS, RENDERER_MARKS } = sharedMarks();
  const { KNOWLEDGE_GRAPH_MARKS, knowledgeVariantMarkName } = createRequire(import.meta.url)(
    join(REPO_ROOT, 'packages', 'shared', 'dist', 'index.js'),
  );
  if (!KNOWLEDGE_GRAPH_MARKS || !knowledgeVariantMarkName) {
    console.error('packages/shared/dist predates the Knowledge marks → moon run shared:build');
    process.exit(2);
  }

  const runs = Number(args.value('runs', '3'));
  const repo = mainWorktree(resolve(args.value('repo', REPO_ROOT)));
  const all = registeredVariants();
  const wanted = args.value('variants', undefined)?.split(',');
  const variants = wanted ? all.filter((v) => wanted.includes(v.id)) : all;
  if (variants.length === 0) {
    console.error(`no such variant. registered: ${all.map((v) => v.id).join(', ')}`);
    process.exit(2);
  }

  const baseline = [...BOOT_MARKS, ...RENDERER_MARKS];
  const profile = await seedProfile(repo, baseline);
  const results = [];
  let anyMissing = false;
  try {
    for (const variant of variants) {
      process.stderr.write(`\n${variant.id}: storing the preference…\n`);
      await withApp({ profile, repo, until: (m) => m.has('first-view-rendered') }, async (page) => {
        await chooseVariant(page, variant);
        await sleep(2_000); // let the preference reach the host's settings file
      });

      const entry = { id: variant.id, samples: [], failedRuns: 0 };
      for (let i = 1; i <= runs; i++) {
        process.stderr.write(`${variant.id}: run ${i}/${runs}…\n`);
        const wantNames = [
          knowledgeVariantMarkName(variant.id, 'ttfp'),
          knowledgeVariantMarkName(variant.id, 'fps'),
          knowledgeVariantMarkName(variant.id, 'heap'),
        ];
        let sample = null;
        try {
          await withApp({ profile, repo, until: (m) => wantNames.every((n) => m.has(n)) }, async (_page, marks) => {
            // The fps window is seconds long; wait for the last mark, not for a guess.
            const deadline = Date.now() + 45_000;
            while (!wantNames.every((n) => marks.has(n)) && Date.now() < deadline) await sleep(500);
            const collected = collectSample(marks, variant.id, knowledgeVariantMarkName, KNOWLEDGE_GRAPH_MARKS);
            if (collected.missing.length > 0) {
              process.stderr.write(`  missing: ${collected.missing.join(', ')}\n`);
            } else {
              sample = collected.sample;
            }
          });
        } catch (err) {
          process.stderr.write(`  run failed: ${err.message}\n`);
        }
        if (sample) entry.samples.push(sample);
        else {
          entry.failedRuns += 1;
          anyMissing = true;
        }
      }
      results.push(entry);
    }
  } finally {
    discardProfile(profile);
  }

  const report = buildReport({
    variants: results,
    runs,
    generatedAt: new Date().toISOString(),
    windowMs: 2_000,
  });

  console.log(args.flag('json') ? JSON.stringify(report, null, 2) : formatTable(report));
  const out = args.value('out', undefined);
  if (out) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  if (args.flag('write-budgets')) {
    writeFileSync(BUDGETS, writeBudgetsText(readFileSync(BUDGETS, 'utf8'), report));
    process.stderr.write('wrote knowledgeVariants into scripts/perf/budgets.json\n');
  }
  if (args.flag('derive-limits')) {
    const section = JSON.parse(readFileSync(BUDGETS, 'utf8')).knowledgeVariants ?? {};
    console.log(JSON.stringify(deriveLimits(section, thresholds), null, 2));
  }
  if (anyMissing) process.exit(1);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(2);
  });
}
