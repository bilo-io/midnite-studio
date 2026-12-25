# `scripts/perf/` — the numbers, and how to get them again

Phase 36. Three principles, in order of how often they are forgotten:

1. **Packaged-equivalent or it did not happen.** Every script here launches the
   built renderer against the esbuild-bundled main. Dev-mode numbers measure Vite's
   module graph and a sourcemap-laden bundle — they are noise, and they are noise
   that flatters. `moon run app:build desktop:bundle` first; the scripts refuse to
   guess if you have not.
2. **A median, never a single run.** `--runs=5` is the phase's official mode. One
   cold start is a coin toss on a laptop.
3. **Instrumentation is dev-side.** `MSTUDIO_PERF=1` gates every seam and each is a
   no-op otherwise; the scripts read `ps` from *outside* rather than having the app
   report on itself. Nothing perf-shaped ships in the product.

## The scripts

```sh
moon run app:build desktop:bundle          # both halves; nothing below works without them

node scripts/perf/startup-report.mjs --runs=5 --rss   # cold start, per-mark medians
node scripts/perf/bundle-report.mjs                   # entry chunk, total JS, top ten
node scripts/perf/bundle-report.mjs --assert          # ...and fail on a budget breach
node scripts/perf/idle-cpu.mjs --seconds=300          # focused idle, % of one core
node scripts/perf/idle-cpu.mjs --seconds=300 --blurred # blurred idle (what the gates key on)
node scripts/perf/idle-cpu.mjs --blurred --loop=armed    # + an armed, waiting loop driver (no agent starts)
node scripts/perf/idle-cpu.mjs --blurred --loop=disarmed # its control
node scripts/perf/guard-sweep.mjs --offline        # Guard sweep wall-clock, cold then warm (no packaged app needed)
node scripts/perf/broker-load.mjs --seconds=10        # broker CPU per MB under `yes`
node scripts/perf/memory-report.mjs --action=terminal # retention: bytes retained per cycle
node scripts/perf/memory-report.mjs --action=terminal --assert # ...and fail on a budget breach
node scripts/perf/memory-report.mjs --idle --assert   # idle floor: sample tree RSS and fail on budget breach
scripts/perf/make-big-repo.sh                        # ~50k-commit graph fixture
MSTUDIO_BUNDLE_STATS=1 moon run app:build            # dist/stats.html treemap
node scripts/perf/knowledge-variants.mjs --runs=5     # Knowledge variants: TTFP / FPS / heap (quiet machine only)
node scripts/perf/knowledge-variants.mjs --runs=5 --write-budgets # ...and record the medians in budgets.json
node scripts/perf/knowledge-variants.mjs --derive-limits --max-ttfp-ms=N --min-fps=N --max-heap-kb=N # maxNodes/maxEdges the numbers support
```

`electron-run.mjs` is the shared launcher, not a script you run. Read its header
before touching a measurement: it documents the two things that make an Electron
startup number mean anything — a throwaway `--user-data-dir` per run (Electron
keys the single-instance lock on it, so a run beside the installed app quits
instantly with every mark missing) and a *seeded* profile (`graph-first-batch`
never happens unless a repo is selected, which is persisted state the app
deliberately does not invent).

## The budget suite

```sh
moon run app:perf
```

Five specs under `packages/app/e2e/perf/`, all reading `budgets.json`:

| Spec | Asserts |
|------|---------|
| `bundle-budget.spec.ts` | entry chunk KB, total JS KB, and the **absence** of `@xterm`, `react-grid-layout`, `react-markdown`, `remark-gfm` from the entry chunk |
| `startup-budget.spec.ts` | `ready-to-show` and `first-view-rendered` medians, every mark present in every run, and `repos-restored` before `create-window` |
| `diff-scroll.spec.ts` | median frame gap over a 60-frame scroll of a 4 000-line diff |
| `graph-scroll.spec.ts` | median frame gap over a 60-frame scroll of a synthetic 5 000-row, 40-lane commit graph (Phase 77 Theme B) |
| `retention.spec.ts` | bytes retained per cycle (main/renderer/broker), median-of-last-5-vs-first-5 — see Phase 45 |

Deliberately **outside** `moon run :test`. A budget failure is a report, and a
report that blocks a green build on a busy laptop gets disabled rather than read.
`retries: 0` is kept: a retried timing assertion measures whichever attempt the
machine happened to be quiet for, which reports green while the regression is
real. The flake mitigations are medians rather than maxima and 2.5× headroom.

The absence assertions are the part worth keeping. The size budgets catch drift;
the absence list catches the one mistake this phase exists because of — a single
static import putting a whole library back on the boot path, which no functional
test would ever notice.

## The CI report

`ci.yml`'s `perf-report` job (Phase 77 Theme D) builds the renderer and writes the bundle table
(`bundle-report.mjs --json` through `bundle-summary.mjs`) to `$GITHUB_STEP_SUMMARY`. It is
`continue-on-error` and runs **without** `--assert`: it reports, it never gates. It stays on
`ubuntu-*` (a Vite build is identical on Linux, and macOS jobs are capped at 5), and on a pull
request it skips itself unless `packages/app/`, `packages/shared/` or `pnpm-lock.yaml` changed.

## Rebaselining

Budgets are floors under a *known* state, so a change to one needs the run that
justifies it. In order:

1. Land the change, and leave `moon run :typecheck :lint :test` green.
2. `moon run app:build desktop:bundle`
3. `node scripts/perf/startup-report.mjs --runs=5 --rss` and
   `node scripts/perf/bundle-report.mjs`. Note the medians.
4. Update `budgets.json`: the `_measured` block gets the raw numbers you just
   read, and each budget gets its multiplier applied — **2.5× for milliseconds,
   ~1.15× for bytes**. The 2.5× rule is a flake allowance and a byte count does
   not flake; at 2.5× the entry budget would be 2 712 KB, which is *above* the
   2 481 KB this phase started from, and a budget that permits undoing the phase
   is not a budget.
5. Say why in the commit message — specifically, whether the number moved because
   the app got slower or because the budget was wrong. Those need different
   responses and only the commit message can tell them apart later.
6. `moon run app:perf` green.

A budget that has been raised twice without step 5 being taken seriously is not
protecting anything. Raising one is a normal thing to do; raising one quietly is
how a performance phase gets undone a year later.

## What is not measured here

`idle %CPU` still needs a human — it wants two untouched five-minute windows
(focused and blurred), and the script does the arithmetic but nobody can touch
the machine while it runs.

Renderer/main/broker retention (Phase 45/85) is automated with budgets:
`memory-report.mjs` drives a real action N times through a CDP connection to
the packaged-equivalent app (never Playwright's `_electron.launch` — see
`electron-run.mjs`'s own docblock) and reports bytes retained per cycle,
per process class. `--heap-diff` takes heap snapshots across cycles and
reports retained constructors, `--soak` runs multi-hour unattended sessions
with RSS time series and linear fit, and `--idle` samples tree RSS with V8-heap
splits across states to assert against `idleRss`.
