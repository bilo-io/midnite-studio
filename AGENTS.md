# Midnite Studio — working notes for agents

A desktop workspace for the whole loop around a repository: a GitKraken-inspired git client at
its centre, with an integrated terminal and agent roster, an embedded browser, and the forge
(PRs, checks, reviews) in the same window.

**Design source of truth:
[`docs/INITIAL_PLAN.md`](docs/INITIAL_PLAN.md)** — read it before any non-trivial change; it
carries the architecture, IPC contract, data model, and the verified research constraints
(licensing, registry auth, native-module ABI) that every phase assumes.

**Progress tracker: GitHub issues on this repo's forge — never markdown files in git.** A phase is
an issue labelled `phase` (plus `features`, `security` or `issues` for its category), each theme a
sub-issue of it, and deferred scope an issue labelled `deferred`. The issue body's `## Headlines`
section carries the per-theme narrative that used to live in the phase doc; the GitHub Project
board is the index (Status, theme letters), and closed issues are the landed log. Read a phase's
issue only once that phase is picked; when a theme lands, close its sub-issue and update the
parent's Headlines paragraph.

**Local markdown plans are scratch files and stay out of git.** `.midnite/tasks/` and `todo/` are
git-ignored. A session may draft a plan there, but it becomes real only once it is filed as issues;
the pre-2026-11 tracker files remain on disk locally as history and are not updated any more.

## One convention file: `AGENTS.md`

**`AGENTS.md` is the single source of the conventions every coding agent follows here.** Codex,
Antigravity and most other agent CLIs in the roster (opencode, Copilot, Cursor, Cline, Kilo) read
it directly. Claude Code reads only `CLAUDE.md`, so `CLAUDE.md` is a stub that imports this file
(`@AGENTS.md`) and holds only notes that apply to Claude Code alone. There is no `GEMINI.md`:
Antigravity reads `AGENTS.md`, and it used to load both files and see every rule twice.

**Edit the conventions here, never in `CLAUDE.md`.** Keep prose agent-neutral (say "the agent" or
"a session", not a product name) except where the guidance is genuinely specific to one CLI's
behaviour.

**Skills live in two mirrors: `.claude/skills/` (Claude Code) and `.agents/skills/` (Codex,
Antigravity and the other CLIs).** Keep the two in step: `node scripts/skills/sync-skills.mjs`
audits them, and the Claude copy's extra frontmatter (`argument-hint`, `allowed-tools`) is
intentional. There is no `.codex/skills/`: current Codex reads `.agents/skills/`.

## Where to work — default to a worktree

**Always create and work in a fresh worktree by default — do not ask the user.** Only work
directly in the primary checkout (`/Users/bilo-ekko/Dev/midnite/midnite-studio`) if the user
explicitly asks to in this session.

Why: several sessions can be live at once. A session that quietly checks out a branch or
edits files in the primary checkout stomps on whatever the human has open there — and the
damage is invisible until they switch back to a dirty tree on a branch they did not choose.

- **Default: a worktree.** `git worktree add .worktrees/<slug> -b feature/<slug>` for work
  that will become a PR; `git worktree add --detach <path> main` for a throwaway build or
  test, which needs no branch and cannot be left behind on one.
- **Throwaway worktrees go in the session scratchpad**, not `.worktrees/` — they are
  discardable by construction and never clutter the repo.
- **A fresh worktree needs its own install**: `export GITHUB_PACKAGES_TOKEN=$(gh auth token)`
  then `pnpm install --frozen-lockfile`. The pnpm store is shared, so this is seconds, not
  minutes.
- **Clean up on merge — automatically, without asking.** In the same turn a PR merges, remove the
  worktree that held its branch (and any throwaway checkout made for it) and delete the local branch:
  `scripts/skills/worktree-lifecycle.sh remove <slug> --delete-branch` (add `--force` when only
  SCRATCHPAD.md or build output is left), or `git worktree remove --force <path>`, `git worktree
  prune`, `git branch -D <branch>`. The user has authorized this standing; never ask. The merge
  report names what was removed and **how much disk it freed** (the script prints `freed N MB`;
  otherwise `du -sh` before removing). A squash-merged branch looks unmerged to `git branch -d` and
  `git log main..<branch>` — the merged PR is the proof. Keep a worktree only if it holds work the
  merge would lose (uncommitted changes besides SCRATCHPAD.md, or unpushed commits that are not in
  the PR), its PR is still open, or another live session is using it — and say which and why.
  `worktree-lifecycle.sh sweep --apply` clears every landed worktree at once and totals the space
  freed; check `git worktree list` for strays from dead sessions.
- **A worktree keeps a `SCRATCHPAD.md` at its root while the work is in flight — untracked, never
  committed, and never in the primary checkout.** A session dies more often than anyone plans for:
  the terminal closes, context runs out, a swarm subagent is killed. What is lost is never the code
  — that is on disk — it is *why* the half-finished diff looks like it does. So a worktree's first
  file, written before the first edit, is a `SCRATCHPAD.md` recording the task, the decisions
  already taken, what is done, what is next, and what surprised it; keep it current as the work
  moves, because a stale one is worse than none. It is **deliberately not git-ignored** — showing
  up untracked in `git status` is precisely how the next session finds it. The cost of that is a
  `git add -A` swallowing it, so **check before merging** (`git ls-files --error-unmatch
  SCRATCHPAD.md`) and un-track it if it landed; a squash-merge collapses an add plus a remove to
  nothing, so un-tracking on the branch is the whole fix. The file goes when the worktree does. One
  in the primary checkout is a bug, not a note — delete it.
- Only work directly in the primary checkout when the user says so in this session.

## Toolchain

`proto use` installs the pinned node 24.24.0 / pnpm 10.34.10 / moon 2.6.9 (`.prototools`).
Everything runs through moon:

```sh
moon run :typecheck :lint :test    # the gate every phase must leave green
moon run desktop:start             # dev: Vite dev server + Electron main
moon run desktop:dist              # macOS arm64 dmg/zip (Phase 11)
```

`@bilo-io/ui` + `@bilo-io/shell` come from **GitHub Packages**, which requires an
`Authorization` header even for public packages. Export a `read:packages` token before
installing:

```sh
gh auth refresh -s read:packages
export GITHUB_PACKAGES_TOKEN=$(gh auth token)
```

## Package boundaries — enforced by eslint, not convention

```
shared ◀ git-engine ◀ desktop
shared ◀ app
shared ◀ desktop

                 renderer side                                main side
shared ◀ frame ◀ feature/renderer ◀ app          shared ◀ runtime ◀ feature/main ◀ desktop

                 pure cores (no React, no electron, `shared` only)
shared ◀ tasks-core ◀ feature/tasks, mobile       shared ◀ forge-github-core ◀ feature/forge main, mobile
shared + tasks-core + forge-github-core + git-engine/diff ◀ apps/mobile   (off the Studio graph)
```

**The layer rule (Phase 113)** — the suite is built in layers, and eslint holds each to it
(`eslint.config.mjs`, proven case by case in
[`scripts/layer-boundaries.test.mjs`](scripts/layer-boundaries.test.mjs); the layers, the placement
map, the module layer and a guide to extracting the next feature are in [`docs/APPS.md`](docs/APPS.md)):

- **An app** (`apps/<id>`) composes modules + features + the frame + `shared`. It never imports another app.
- **A module** (`packages/modules/<id>`) composes features + the frame + `shared`, never an app and never
  another module (renderer and main halves alike; the main half also takes no `electron`, and neither
  half imports the other). Nothing below an app — a feature, the frame, the runtime — imports a module.
  A host mounts modules side by side; what one module needs from another it takes through a host port.
  A module's `manifest.ts` imports `shared` and nothing else.
- **A feature** (`packages/features/<name>`) imports the frame + `shared`, never an app and never
  another feature — features reach each other through the link router and `shared` ids.
- **The frame** (`packages/frame`) never imports a feature.
- **The runtime** (`packages/runtime`) is main-process only and imports no `electron`, `node-pty`
  or `electron-updater` (the host injects what it needs); the launcher alone updates apps.
- **The launcher** (`apps/launcher`) stays off the graph, as below.

**Studio is the superset app, `apps/studio`** (`moon run studio:start`, `studio:bundle`,
`studio:dist`): it declares every feature and the frame it composes, and `packages/app` (renderer) and
`packages/desktop` (Electron main) are its internals — the tasks delegate to `desktop:start` /
`desktop:bundle` / `desktop:dist`, which keep working. A new feature package must be listed in
`apps/studio/src/composition.ts` (a test fails otherwise).

- **`packages/shared`** — the wire contract. zod only; imports no other workspace package and
  never `electron`. Domain types, IPC channel constants, payload schemas, the preload bridge type.
- **`packages/git-engine`** — everything that touches git, as plain Node/TS. **Never imports
  `electron`**, so parsers/layout/commands stay testable under bare vitest.
- **`packages/app`** — the renderer. Reaches the main process *only* through
  `window.midniteStudio`; may not import git-engine, desktop, electron, or node builtins.
- **`packages/desktop`** — Electron main + preload. The only package allowed to import
  `electron` and `node-pty`.
- **`packages/website`** — the public marketing site, and **off the graph entirely**: a static
  Vite + React build that imports `react`, `react-dom`, `react-icons` and its own files, and
  nothing else in the workspace bar `shared` (zod-only, browser-safe) if it genuinely needs a
  constant. It is not "app, but public" — it shares no runtime, no bridge and no build with the
  app, and an import across that line is what would make it impossible to move out of this repo
  later. See [`docs/WEBSITE.md`](docs/WEBSITE.md); it is served from the *public*
  `bilo-io/midnite-apps` repo's `gh-pages` branch, so **nothing on it may link to this one**.
- **`packages/server`** — Midnyte Accounts (Phase 156): a Next.js App Router project on Vercel + Neon
  via Drizzle, and **off the graph** like the website: it imports `@midnite/studio-shared` and nothing
  else from the workspace, and nothing imports it (eslint, both directions;
  `scripts/layer-boundaries.test.mjs`). Env is parsed lazily per group (`getEnv('db')`…), so `next build`
  and its tests need no secrets; handlers are factories with injected deps and tests never reach Neon.
  `next build` is Vercel's job, not CI's. The system — architecture, env keys, Neon/Vercel and Stripe
  setup, desktop sign-in, the data model, entitlements — is in [`docs/SERVER.md`](docs/SERVER.md); the
  layout is in [`packages/server/README.md`](packages/server/README.md).
- **`packages/admin`** — the Midnyte admin console (Phase 156 Theme G): a separate Next.js app on its own
  Vercel project and domain, **off the graph with no database access** — it imports
  `@midnite/studio-shared` and nothing else from the workspace, never the server, and no drizzle or Neon
  driver (eslint; `scripts/layer-boundaries.test.mjs`). It reaches data only through the server's
  `/api/admin/*`, from its server side, and every call needs **two keys**: the `Admin-App <ADMIN_APP_SECRET>`
  app credential, which no Midnite app or the website holds, and an `admin`-audience session of a platform
  admin — an `app`-audience session from a desktop app gets a 404. Platform admin is granted only by
  `admin:grant` or `MIDNITE_ADMIN_EMAILS`, never by an API. See [`docs/SERVER.md`](docs/SERVER.md).
- **`apps/studio`** — Studio's composition (above); the suite apps are Agents, Media, GameDev, Vanguard, Mind, Money, Browser and the launcher (Science is catalog-only so far). Coder, Creator, Cleaner, Vault, Monitor and Capture are no longer apps: they are modules (`packages/modules/*`) that Agents, Media, GameDev, Vanguard and Mind mount.
- **`apps/mobile`** — Midnite Mobile, the Expo companion app ([`docs/MOBILE.md`](docs/MOBILE.md)). **Expo Go
  only** (no custom native code, no dev client) and, like the launcher and the website, **off the Studio
  graph**: it may import `shared`, the two pure cores (`@midnite/tasks-core`, `@midnite/forge-github-core`),
  exactly one git-engine subpath (`@midnite/studio-git-engine/diff`, the pure diff parser) and
  `@bilo-io/ui-native`, and nothing else in the workspace: no frame, runtime, feature, module, desktop or
  `electron`, no node builtins, no `react-dom` or `react-icons`. A generic component goes to
  `@bilo-io/ui-native` (repo `bilo-io/midnite-ui`) first, then is consumed; `apps/mobile/vendor/ui-native/` is a
  stand-in until 0.5.0 publishes and no call site imports it. The two pure cores sit beside `shared` and take
  nothing but `shared`: no React, no `react-native`, no `electron`, no node builtins, and neither imports the other.
- **`apps/launcher`** — Midnite Apps, the launcher that lists, installs and opens every midnite
  app. **`apps/` holds installable products; `packages/` holds what they are built from.** It is
  its own Electron app (main + preload bundled by esbuild, a Vite + React renderer) and, like the
  website, off the graph: it reaches Studio only through `midnite-studio://` links and the public
  midnite-apps feed, and takes `shared` one file at a time by source path
  (`@midnite/studio-shared/studio-link`), never the barrel. Its one runtime file is the self-contained
  Midnyte Account service (`@midnite/studio-runtime/account/account-service`, Phase 156 Theme C), so
  both apps sign in the same way; eslint allows that path and no other. Every tile resolves to Studio for now
  — `midnite-studio://view?id=<ViewId>[&tab=<MediaTab>|&page=<SettingsPageId>]` lands it on that app's view.

`eslint.config.mjs` encodes these as per-package `no-restricted-imports` groups with
explanatory messages. If a boundary rule fires, the fix is an IPC channel, not an exception.

## Conventions that bite if ignored

- **All git parsing is NUL-delimited.** `-z` + `%x00` field separators everywhere; never split
  on whitespace or newlines (branch names and commit subjects contain both).
- **All git writes go through the per-repo write queue** (`git-engine/src/exec/write-queue.ts`).
  Concurrent writers race on `index.lock`.
- **IPC ops never throw across the boundary.** They return the `GitOpResult` discriminated
  envelope (`{ok:true}` | `{ok:false, kind:'conflict'|'error', …}`) so conflicts are a normal
  outcome the UI renders, not an exception.
- **A loop's cadence is enforced in main, and a run's verdict comes from the repo's own trusted suite —
  never from a model's opinion of its own work.** (Phase 94.) The loop driver
  (`desktop/src/main/loop-driver.ts`, deciding through the pure `nextAction` in `shared/loop-driver.ts`)
  owns the interval, the stop conditions and the failure re-prompt; a prompt may describe the loop but
  never schedules it, because a renderer timer stops when the window hides. A Check runs the suite the
  user trusted, through the tests feature's `verify.ts` and `runTestSuite`; a timeout, a missing suite or an
  untrusted one is `unavailable`, never `fail`, and never `pass`. Run ledgers live in main-owned files,
  never in the renderer's persisted store, and are scrubbed by `redactJsonForDisk` on write.
- **Lane layout runs in main**, inside git-engine. The renderer receives fully laid-out
  `GraphRow` batches — parsing and layout stay off the render thread.
- **Destructive ops need a confirm dialog showing blast radius** (`rev-list --count` of commits
  about to be orphaned).
- **Force-push is `--force-with-lease` only, and only through its own gated entry point — never a
  bare `--force`, and never from the title bar.** Phase 22 Theme F reversed the MVP's original
  "no force-push anywhere" rule; the replacement is narrower than a plain revert, not an
  open door. `PushOptions`/`PushRequest` carry `forceWithLease: {ref, expect}`, never a boolean —
  a bare `--force-with-lease` leases against the local remote-tracking ref, which a background
  fetch can silently refresh into agreement, so only the explicit `ref:expect` form is ever built.
  The entry point is the per-ref badge menu (`ref-sync.ts`/`use-graph-actions.ts`), offered only
  once a plain push has already been rejected as non-fast-forward, behind a default-off
  `Settings ▸ Git Safety ▸ Allow force-push (with lease)` switch, gated by the same blast-radius
  confirm every other destructive op uses. `sync-controls.tsx`'s title-bar sync cluster still has
  no force-push button and never will — one un-modal click is that control's whole design.
- **Every icon comes from `react-icons` — it is the only family.** It fronts ~30 icon sets
  behind one package, so a control can take the glyph that actually reads as its job instead
  of the nearest match within one family. Lucide is one of those sets — `react-icons/lu`,
  e.g. `LuGitBranch` — and it is where the renderer's everyday glyphs live. Import per set
  (`react-icons/lu`, `react-icons/md`), never from the package root: the root barrel pulls
  every set.
- **`lucide-react` is gone, and eslint keeps it out.** Phase 36 Theme D moved all 54 of its
  importers onto `react-icons/lu`, which is the same Lucide glyph set under an `Lu` prefix —
  `ChevronLeft` → `LuChevronLeft` — so nothing changed visually. It does **not** leave
  `node_modules`, though: `@bilo-io/ui` and `@bilo-io/shell` both depend on it, so the 40 MB
  stays whatever our own source does (measured in Phase 36 Theme A; the real win is ~18 KB off
  the entry chunk and one family in our code). A `no-restricted-imports` entry in `eslint.config.mjs` fails
  the build on a fresh import of it, and `components/icons/icon-names.test.ts` asserts every
  `react-icons/lu` name the renderer imports actually resolves to a defined export. The
  shared `IconComponent` type (`components/icon-button.tsx`) stays declared structurally
  rather than as react-icons' `IconType`: it is what let that migration touch no call site,
  and it is what lets the app's own hand-held marks (`components/icons/`) sit beside a set
  glyph in `IconButton`, `Tooltip` and the context menus.
- **macOS (arm64) is the only officially supported platform for now — Linux and Windows are
  deferred, not abandoned.** `moon run desktop:dist` already built for macOS alone; the rest of
  the repo now matches. **Every CI job that exercises platform behaviour runs on a `macos-*`
  runner** — `e2e` (4 shards) and `gate-native` (hostile-locale tests folded in Phase 116 Theme D;
  formerly standalone `gate-locale`). Phase 82 Themes E/H had put them on
  `ubuntu-24.04` purely for the 1x billing rate. **This repo is public**
  (`gh api repos/bilo-io/midnite-studio -q .visibility` returns `public`; an earlier version of
  this file said private, which was wrong), so standard GitHub-hosted runner minutes are free and
  `ci.yml`'s "free on a public repo" comments are right. Cost was never the reason for the macOS
  placement: platform behaviour is only validated on the platform. If the visibility ever
  changes, re-check this paragraph and the billing note below. **When the Actions budget runs out**, every job fails in seconds with
  "The job was not started because an Actions budget is preventing further use" — that is
  billing, not a code failure, and a rerun will not help; the user decides whether to raise the
  budget or merge on the local gate (`moon run :typecheck :lint :test`).
- **CONCURRENCY is the other scarce thing, and it is capped at 5 macOS jobs.** The
  original sweep moved *every* default gate to macOS and tripled wall-clock — 13-14m to 21-42m —
  because it scheduled 15 macOS jobs per run against a hard cap of **5 concurrent macOS jobs**
  (measured: peak simultaneous `macos-14` jobs was exactly 5; in one run 13 of 16 macOS jobs were
  cancelled having never started a step). Jobs drained in 3-4 sequential batches, each paying a
  fresh macOS VM boot, and the wild variance was the tell — queueing, not slower tests. So
  `gate-node` and `gate-node-app-test` (sharded 4 ways, Phase 159 Theme D) are on `ubuntu-*` and
  `e2e` is sharded **4 ways**: with `gate-native` (1 job) and `e2e` (4 shards), a run's macOS
  jobs are at most 5, fitting the 5-job cap with zero queueing. Past the cap, extra shards
  buy no parallelism and cost a VM boot, install and browser download each. **This is not a partial un-deferring of Linux** — those two jobs are zod, React,
  Vite and jsdom, where the runner OS is invisible; nothing the product depends on is validated
  there. The rule is unchanged in the direction that matters: **never move a job that exercises
  platform behaviour off macOS**, and when adding a macOS job, count the total against 5 first.
  The signal is real either way: `ci.yml`'s `e2e` comment records half an hour of runner time burned
  on nine specs pressing a hard-coded `Meta+k` that does nothing on Linux, and the move to macOS
  immediately caught that bug's mirror image in a rail-tooltip spec. **Two lanes cannot run on
  macOS at all and
  are opt-in rather than moved or deleted** — `db-integration` (GitHub `services:` containers are
  Docker-based and Linux-runner-only) and `visual` (a Linux job `container:` diffing committed
  `-linux.png` baselines) — reached by the `cross-platform` PR label or `ci.yml`'s
  `cross_platform` `workflow_dispatch` input. **Nothing in the local loop starts a container**:
  `moon run :typecheck :lint :test` never has, db-engine's driver tests skip themselves with no
  `MSTUDIO_TEST_<PROVIDER>_*` env vars, and the one command that does — regenerating the Linux
  visual baselines — is `MSTUDIO_CROSS_PLATFORM=1 moon run root:visual-regen`, which refuses
  without that variable (`scripts/visual-regen.mjs`). Un-deferring a platform is a decision, not
  a drive-by: do not add a `ubuntu-*`/`windows-*` leg to a default gate without one.
- **CI runs what a change affects, and macOS only where it counts.** (Phase 159.) `ci.yml`'s
  `detect-changes` job runs [`scripts/ci/affected.mjs`](scripts/ci/affected.mjs): changed files → the
  projects that own them → everything that depends on those → lanes. **The macOS jobs (`gate-native`,
  `e2e`) run only on `main`, `fix/*`, `hotfix/*` and release branches**; a feature PR is Linux-only
  unless it carries the `run-macos` label (add it, then "Re-run all jobs"). So a feature branch that
  touches `desktop`, `git-engine` or `runtime` gets them typechecked but **not tested** before it lands:
  run `moon run desktop:test git-engine:test runtime:test` locally, or add the label. Docs and
  skills changes run only the static guards. Every doubt means the full suite: `packages/shared`, the
  gate's own files, a root file nothing claims, any error. `ci-gate` is the verdict: it fails when a lane was
  skipped that `detect-changes` did not rule out. Three things to keep in step, each with a test that
  fails when you forget: a new e2e spec names what it covers in `SPEC_OWNERS`
  (`scripts/ci/e2e-select.mjs`), a doc that a test reads is listed in `DOC_READERS` (`affected.mjs`),
  and a new gating job is added to `ci-gate`'s `needs`.
- **The test pyramid is righted, and the convention stops it inverting again.**
  (Phase 82, [`docs/TESTING.md`](docs/TESTING.md)). Tests live across three distinct layers:
  **vitest/jsdom** is the default for all logic, store transitions, DOM text/roles, and views
  (fast, ~18ms per test); **Playwright visual regression** (`moon run app:visual`) carries
  appearance ("does it look right") using locator-cropped `toHaveScreenshot` capped at ~100
  baselines / 3 MB; **Playwright functional e2e** (`moon run app:e2e`) is strictly reserved for
  flows that genuinely require a real browser (real layout/`getBoundingClientRect`, real CSS,
  pointer drag, xterm, canvas, focus order, or multi-view flows). **The decision rule**: a new
  test is a vitest test unless it needs one of those browser capabilities — name which in the
  spec's own header comment. Unit tests must never assert wall-clock bounds
  (`expect(elapsed).toBeLessThan(...)`), which flakes under CI load. `scripts/e2e-budget.mjs`
  enforces the ratchet on declared e2e tests and visual baselines in CI.
- **PR screenshots are never committed, and `*-shots.spec.ts` is retired.** Phase 116 deleted the
  158 shots specs and ~1,470 PNGs; a verification shot is captured into the session scratchpad
  (or `/tmp/midnite-shots-<slice>/`) and shown in the thread, never added to git. Appearance
  belongs to `app:visual`. `scripts/e2e-budget.mjs` fails the gate on a `*-shots.spec.ts`, on a
  `.screenshot({ path })` in a functional spec, on a force-added (tracked) image under the git-ignored
  `docs/screenshots/` that `README.md`, `docs/*.md` or `packages/website/` does not reference, and on a `waitForTimeout(`
  that is not routed through `settle()` or marked `// allow-timeout: <reason>`.
  `moon run root:test-node` (Vitest `projects` passes over the node-portable packages, in four
  sequential groups so no one process runs out of heap — `scripts/node-gate-groups.mjs`) and
  `moon run root:lint-all` (`eslint . --cache`) are what `gate-node` runs; the per-package
  `<pkg>:test` / `<pkg>:lint` tasks stay for focused local runs.
- **Clean up every spawned agent, terminal, and broker after Playwright runs.** Whenever a
  Playwright test or verification screenshot run spawns or attaches to agent/terminal sessions (or
  starts a pty broker or Electron instance), you MUST explicitly exit every spawned session and
  close/kill the test broker, Electron process, and any throwaway `--user-data-dir` in `finally` /
  `afterEach` / teardown so no orphaned `claude` / `agy` / broker processes are left running.
- **Perf claims come with a number, from `scripts/perf/`.** `startup-report.mjs` (cold-start
  marks, `--runs=5` for the median), `bundle-report.mjs` (entry chunk / total JS, read from
  Vite's `.vite/manifest.json`) and `idle-cpu.mjs` (percent of one core over a chosen window,
  `--blurred` for the state the visibility gates key on). All three launch the
  **packaged-equivalent** app — `moon run app:build desktop:bundle` first; dev-mode numbers
  are noise. Instrumentation is behind `MSTUDIO_PERF=1` and is a no-op otherwise: main marks
  boot stages through the one log seam, the renderer sends three marks over
  `mstudio:perf:mark`. Measurement stays dev-side — no perf UI in the product, and the
  scripts read `ps` from outside rather than having main report on itself. Every run gets a
  throwaway `--user-data-dir`, because Electron keys the single-instance lock on it and a run
  alongside the installed app would otherwise quit instantly; see
  `scripts/perf/electron-run.mjs`, which also explains why the profile is seeded first.
- **The terminal broker outlives the build it was started from — so its socket is keyed by
  one.** The pty broker (`desktop/src/broker/`) is spawned detached so terminals survive
  reloads, window closes and relaunches, which also means a `desktop:dist` + reinstall replaces
  the bundle under a running broker. Its socket name carries a build fingerprint
  (`brokerSocketName` in `runtime/src/broker/socket-name.ts`; the client every app attaches
  with is the runtime's `broker/client.ts` since Phase 113 Theme D), so a new build starts its own broker and
  finds the previous one as a *legacy* peer whose sessions stay reachable until they end. The
  broker also watches its own script and node-pty's `spawn-helper` (`broker/staleness.ts`):
  when either changes on disk it answers `create` with `stale-broker` instead of node-pty's
  errno-less "posix_spawnp failed.", the client asks it to `retire` to a `-retired-<pid>.sock`
  path and spawns a fresh one. Order matters there — Node unlinks a Unix socket's file when the
  server that bound it closes, so a stale broker must step off the path *before* its successor
  binds it.
- **`Ctrl+`` toggles the terminal on every platform.** macOS reserves `Cmd+`` for window
  cycling — do not take it.
- **The command registry is [`shared/src/keybindings.ts`](packages/shared/src/keybindings.ts),
  not `commands.ts`** (that path has never existed). `COMMANDS` is the single source of truth —
  every `CommandId`, label, palette `group` and optional chord — with `COMMAND_IDS`,
  `DEFAULT_KEYMAP` and `GLOBAL_CHORDS` all derived from it. `Mod+k` opens the command palette and
  joins `Ctrl+`` as the second chord that escapes the terminal; `Mod+Shift+p` stays `sync.pull`.
  **`Mod+r`/`Mod+Shift+r` are `app.reload`/`app.hardReload`** — reload the window, and reload it
  bypassing the HTTP cache, exactly as a browser reads them. They have `global` scope and
  escape the terminal via `GLOBAL_CHORDS`, behaving identically when the terminal is focused as in
  the rest of the app. Neither gets a native Electron accelerator in `menu.ts`: keeping
  accelerators off the menu ensures keystrokes stay routed through the renderer's dispatcher
  uniformly. They displaced `view.refresh` and `sync.fetch`, which are now declared with **no chord**
  — and a menu or palette label for a chord-free command has to come from `COMMANDS`, not
  `DEFAULT_KEYMAP` (which drops them), or it renders as the raw id.
  **The "L" pair is `Mod+l` = `fab.toggle` (the quick-access menu) and `Mod+Shift+l` = `app.lock`**
  — the same letter one modifier apart, replacing `Mod+m` and `Mod+Alt+l`. Phase 58 Theme E put a
  menu behind `Mod+l` instead of opening the Loops panel directly — Loops, Notes, and two disabled
  future leaves, each one single-letter mnemonic away (`L`/`N`/`I`/`G`) once the menu is open — so
  Loops is now `Mod+l` then `L`, one keystroke further than before. `fab.toggle` joins
  `panel.back`/`panel.forward` in `TERMINAL_YIELD_COMMANDS` because `Mod` is Ctrl off macOS, and
  `Ctrl+L` is every shell's clear-screen. Notes' own chord-free
  `notes.toggle` is not in that list — a chord-free command has nothing to yield.
  **Each rail item that has a chord shows it on hover, and shows *only* it** —
  [`components/nav-chords.ts`](packages/app/src/components/nav-chords.ts) maps a `ViewId` to a
  `CommandId` (never a chord literal), and `app.tsx`'s `ViewLink` wraps the row in `<Tooltip
  side="right">`. Only the chord, because hover or focus anywhere in the rail expands it — the
  label is already on screen, so a bubble repeating it teaches nothing. The map names the command
  that navigates there *unconditionally*: `Mod+1` is shorter than `view.graph`'s `Mod+Shift+g` but
  becomes `browser.selectTab1` while the browser pane is open.
- **The CLI and the MCP server are both named `midnite`; the old CLI name is a deprecated alias.**
  The bundled command is `midnite` (`resources/bin/midnite`) and the MCP server registers as `midnite`
  (`MCP_SERVER_NAME` in `shared/src/media-model-mcp.ts` — the shim's `Server` and every Claude
  `mcp__midnite__*` allowlist or Codex `mcp_servers.midnite.*` key derive from it, so they cannot drift).
  `midnite-studio` stays as a forwarding alias for one release (removal is tracked as a
  `deferred` issue). The original midnite app ships its own `midnite` CLI, so the installer
  (`runtime/src/cli/cli-installer.ts` since Phase 113 Theme D, bound by `main/ipc/cli-handlers.ts`; the MCP tool list is filtered per installed app by `shared/src/mcp-tool-owners.ts`) only replaces a `midnite` whose symlink resolves into this app's bundle;
  a foreign one is left untouched, only the alias is installed, and the reason comes back in
  `CliStatusResponse.notice`. The app name, the `midnite-studio://` protocol and release tags are unchanged.
- **Public downloads and issues live in
  [`bilo-io/midnite-apps`](https://github.com/bilo-io/midnite-apps), not here.** This repo is
  public, but it is built for contributors, not users — installers, release notes and the
  bug tracker all sit in that repo, which does the same job for every midnite app at once. Two
  consequences bite. **Its release tags are namespaced** — `midnite-studio/v0.3.1`, never a bare
  `v0.3.1`, which would collide with a sibling app's — so `releases/latest` there means "the
  newest release of *any* app in it" and is never what resolves a version. And **the updater feed
  is `generic`, not `github`** ([`electron-builder.yml`](packages/desktop/electron-builder.yml)):
  electron-updater's GitHub provider reads its manifest off that same latest-release endpoint, so
  it would hand Midnite Studio another app's update. `install.sh` reads
  `midnite-studio/version.json`; electron-updater reads `midnite-studio/feed/latest-mac.yml`.
  Both are written per release — see
  [`/midnite-release-complete`](.agents/skills/midnite-release-complete/SKILL.md) §4.
- **The website serves verbatim copies of `install.sh` and `install-studio.sh`, and a guard keeps them honest.**
  Access to Midnite is gated on the website: the site does not link to the download page or display
  any curl command. However, the site hosts the launcher installer `packages/website/public/install.sh`
  (for `curl -fsSL ${SITE_ORIGIN}/install.sh | sh` in the terminal) and Studio's `install-studio.sh` (which
  the app's own "Update Midnite Studio" action curls). Both are byte-for-byte copies of their upstream files in
  `bilo-io/midnite-apps`, and [`scripts/website-sync-install.mjs`](scripts/website-sync-install.mjs) diffs them
  (`moon run website:sync-install`, `-- --write` to re-sync). The check runs **post-merge** in
  `website.yml`, because upstream can change with nothing merged here; **and** `installer-mirror.yml`
  runs it on any PR that edits the copy, so **an installer change lands in midnite-apps first and is
  then re-synced here** — never the other way round. Phase 91 Theme H edited only the copy: upstream
  never got the checksum step, and every main build of the website failed until v0.0.3 surfaced it.
  It is deliberately not a vitest — a networked test fails on a plane and turns an upstream
  outage into a red repo-wide gate. `SITE_ORIGIN` (`packages/website/src/site-origin.ts`, from
  `WEBSITE_ORIGIN`) is `WEBSITE_BASE`'s sibling: it exists for absolute URLs read outside the page
  (and terminal install commands), which `import.meta.env.BASE_URL` cannot serve, and it is the site
  **root** — on the Pages target that includes the path prefix. **Nothing on the website may link to, or print the name of, the
  `bilo-io/midnite-apps` repo** — the early-access form's prefilled-issue URL is the one deliberate exception, and it
  never shows the repo name.
- **Every midnite surface wears one brand face: Damion (SIL OFL).** Studio's `--font-brand` used
  to be **Quick Kiss**, whose own name table reads `Quick Kiss Personal Use` / "All rights
  reserved" (Billy Argel; commercial and webfont licences are sold separately). Studio is a binary
  handed out publicly, so that was never within the licence, and the font is gone from the repo:
  the app (`packages/app/src/fonts/damion/`), the website (`packages/website/src/fonts/damion/`),
  the launcher and the video editor all set "Midnite" in the same 27 KB Latin woff2 subset, with
  upstream's `OFL.txt` verbatim beside each copy, no Google Fonts `<link>` and no third-party
  request. **Quick Kiss never comes back** — not as a file, not as a `@font-face`;
  [`scripts/no-quick-kiss.mjs`](scripts/no-quick-kiss.mjs) fails the release on any built bundle
  (Studio's `.app`, the launcher, every suite app) that carries it. **The binding constraint is
  the licence, not the ranking**: twenty OFL/Apache script faces were once rendered against Quick
  Kiss and Kaushan Script won that sheet, with Damion fourth — Damion was picked directly. The
  comparison sheet is no longer committed (screenshots stay out of git), so a re-pick re-renders it. The wordmark's split lives in the app's `brand.tsx` and
  the site's `packages/website/src/components/wordmark.tsx`; a gradient-clipped "Midnite" needs
  `0.15em` of right padding as clip headroom, measured **per face** (Damion's ink runs 0.104em past
  its advance box over "Midnite"), so a face swap re-measures it.
  [`docs/WEBSITE.md`](docs/WEBSITE.md) carries the licence evidence and the wiring.
- **Commits here are authored as `bilo-io` — `Bilo Lwabona <bilo.lwabona@gmail.com>`.** The
  global `~/.gitconfig` carries the *work* identity, which is correct for every other
  checkout on this machine and wrong for this one. Nothing about a clone announces that
  difference, so the mistake is silent, and the only remedy after the fact is rewriting
  history — which changes every SHA downstream of it. So the repo pins its own identity in
  local config and enforces it with [`.githooks/pre-commit`](.githooks/pre-commit), wired up
  by a repo-local `core.hooksPath`. The hook reads `git var GIT_AUTHOR_IDENT` rather than
  `user.email`, so a `GIT_AUTHOR_EMAIL=…` or `git -c user.email=…` override is caught rather
  than waved through; bypass it deliberately with `git commit --no-verify`. **Neither
  setting survives a fresh clone** — both are local config, not committed state — so re-run
  all three after cloning:

  ```sh
  git config --local user.name "Bilo Lwabona"
  git config --local user.email bilo.lwabona@gmail.com
  git config --local core.hooksPath .githooks
  ```
- **No `Co-Authored-By` trailers, from any agent — a `commit-msg` hook strips them.** Coding
  agents append a co-author trailer to the commits they help write, and GitHub credits each
  such commit to whichever account has claimed the trailer's email. That is how a solo repo
  came to list a stranger with 19 "commits" (Antigravity's `antigravity@google.com`) and the
  `web-flow` bot with one (a mistyped `noreply@github.com`) — none of them ever pushed a byte.
  So the rule is: **never add a `Co-Authored-By`, `Signed-off-by` or any other attribution
  trailer to a commit message in this repo.** Turn it off at the source where the agent has a
  knob — Claude Code reads `attribution.commit`/`attribution.pr` set to `""` in
  `~/.claude/settings.json` — and [`.githooks/commit-msg`](.githooks/commit-msg) is the
  backstop for the agents that have none: it deletes the trailer lines from the message
  git is about to commit and prints a one-line note, rather than rejecting the commit, so an
  agent cannot retry its way past it or `--no-verify` past the identity guard beside it. It
  is wired by the same `core.hooksPath .githooks` as `pre-commit`, so the three commands
  above install both.

- **A forge credential lives in `packages/features/forge/main/forge-account-vault.ts` (the forge
  feature's main half since Phase 113 Theme O), never in renderer `localStorage`.** Phase 90 Theme B gave the app its first logged-in identity — a GitHub, GitLab,
  Bitbucket or Azure DevOps personal access token, encrypted behind Electron `safeStorage` and
  keyed `${provider}:${host}:${login}`, the third binding beside
  `features/database/main/credential-vault.ts` (Phase 113 Theme O) and `secrets-vault.ts` (Phase 76 Theme D) — since Phase 113 Theme D all
  three bind namespaces of the runtime's one vault service (`runtime/src/vault/`, over the same files). `ForgeAccountSchema`'s
  `hasToken` is a boolean on the wire — the renderer is told a credential exists, never what it
  is. A GitHub account discovered from `gh auth status` holds no token at all (`delegated: 'gh'`):
  `gh` remains its credential, unchanged. The one plaintext forge-token slot this app ever had —
  `ui-store.ts`'s `agentApiKeys['github']` — is migrated into the vault on first run and removed
  from the persisted blob; the LLM keys beside it moved into the vault too (Phase 113 Theme J — `agent.<id>.apiKey`,
  write-only from the renderer, which now holds none).

## Sitrep — the standing format when the user asks for status

**"sitrep"** (situation report) is a fixed request, not a free-form one. Whenever the user types it —
or asks for a status update, a progress check, or "where are we" — answer with **one markdown table
and nothing else above it**, one row per agent or workstream.
[`midnite-sitrep`](.agents/skills/midnite-sitrep/SKILL.md) is the router: it gathers the state once and
renders the table ([`midnite-sitrep-table`](.agents/skills/midnite-sitrep-table/SKILL.md)). It adds the merge graph
when rows depend on each other, and any other view named after it — `graph`, `sequence-diagram`,
`histogram`, `timeline`, `ci` — each its own `midnite-sitrep-<view>` skill. The table always comes
first:

| Task | Author | Progress | ETA | Diff | Status | Notes |
|---|---|---|---|---|---|---|
| [refine-73 · #612](https://github.com/bilo-io/midnite-studio/pull/612) | @bilo-io | `███████░░░` 70% | ~40m | 🟩 +210 🟥 -35 📄 6 | 🟡 CI 4/9 · ⛓ #609 | posted `confineAllowlist` to the board |

- **One row per agent**, identified by the thing it owns (phase number, PR, task) — never by an
  internal agent id — and **always a clickable link** to its PR (or issue, before a PR exists).
- **An author column**, always — the PR author as `@login`, so a row that is someone else's to move
  reads as theirs at a glance. `—` before anyone owns it.
- **A completion percentage in its own column**, always, drawn as a 10-cell progress bar before
  the number. An unknown percentage is `?`, never a blank.
- **A diff column, always** — MUST ALWAYS use `🟩 +<added> 🟥 -<deleted> 📄 <files>` (straight from the
  PR, or during local development in worktrees before a PR opens, derived from `git diff --shortstat`,
  or `—` when empty). Plain text or code block formats like `+X/-Y` or `0/0` are forbidden.
- **An emoji status**, always — (🟢 ready, 🟡 CI running, 🔴 failing, ⏳ blocked, 🟣 merged, ✅ done;
  the skill has the full set), followed by any state tags (`⛓ #n` stacked, `⏸ held`, `🔵 audited`,
  `🚀 deployed`). A state goes in Status, never in Notes.
- **A remaining-time estimate (ETA) in its own column**, always — wall-clock time until that row
  merges or completes, derived from *observed* pace (elapsed time against the % so far, how long
  today's CI runs have actually taken, how many stages remain), never from an agent's own claim.
  `?` when there is no basis yet, `done` once merged. When more than one row is live, add one line
  under the table with the ETA for the whole batch, since the user's real question is "when is all
  of it done", and rows finishing in parallel do not add.
- **A notes column**, always, of **six words at most**: news since the last sitrep, the blocker by
  name, or an ask. It never restates the status. An empty note is `—`, and most rows are empty.
- **Succinct.** The table is the report. Add at most one or two lines under it, and only for
  something the table cannot carry — a decision needed from the user, or a failure. A view the
  user named (or the merge graph, when rows depend on each other) follows those lines under its
  own `####` heading, within the size cap its own skill sets.
- The same shape applies to a **recurring** status report (e.g. "every 10 minutes"): each tick is
  the same table plus the same views the schedule was set up with, so the user can diff it against
  the last one at a glance.

When several agents run in parallel, give them a **shared append-only board file** in the session
scratchpad and make every cross-agent contract change go through it *before* it is written into a
doc or a file. Sitrep rows then have something real to report, and the orchestrator — never a
worker — owns the shared state (the phase issue, the project board, the git commit) so parallel writers cannot race.

A multi-phase fan-out is exactly the case this format is for. Agent groups start from
[`midnite-agents`](.agents/skills/midnite-agents/SKILL.md), the umbrella, which asks which mode:
[`midnite-fleet`](.agents/skills/midnite-fleet/SKILL.md) (the default) runs separate tasks, one subagent
per phase or task, each to its own merged PR; [`midnite-swarm`](.agents/skills/midnite-swarm/SKILL.md)
puts one problem through staged subagents (research, plan, design, refine, dev, review, test,
report). Both run on [`midnite-orchestrate`](.agents/skills/midnite-orchestrate/SKILL.md), the shared
core (settings interview, cap, board, sitreps, rotation, unsticking, wrap-up), and drive this same
recurring-table report until the work has landed. [`midnite-agents-handover`](.agents/skills/midnite-agents-handover/SKILL.md) is the clean stop:
every agent finishes its step, commits, writes a `## HANDOFF` above its verbatim brief in
`SCRATCHPAD.md`, frees its servers and stops, ready for a fresh agent to resume.

## Phase workflow

One phase per PR where practical. Work the theme sub-issues of the phase's `phase` issue, leave
`moon run :typecheck :lint :test` green, link the PR to the sub-issue it closes (`Closes #n`),
update the parent issue's `## Headlines` paragraph for each theme that landed, and move the card on
the project board. Nothing about the plan is committed to the repo.

- **The core skill family (`midnite-plan`, `midnite-design`, `midnite-build`, `midnite-test`, `midnite-maintain`, `midnite-deploy`) drives the lifecycle.** Self-review runs through `midnite-check-yourself` before any PR leaves draft.
- **The PR skill family (`midnite-pr-review`, `-pr-feedback`, `-check-yourself`, `-pr-create`, `-pr-description`, `-pr-description-image`) is the repo's own PR workflow, and the midnite menu's review and PR entries invoke it.**

## A PR is ready for review only after a self-review

A PR opens as a **draft** and stays one until at least one self-review has run on its current diff
and the findings worth acting on are fixed and pushed. Only then does it leave draft
(`gh pr ready`), and only after that may anyone be requested as a reviewer. The phase skills
already carry this as their self-review stage before `gh pr ready`; this section makes it the rule
for every PR a session opens, skill or not.

- **A draft never has a reviewer requested on it** — no `--reviewer` on `gh pr create --draft`, no
  `--add-reviewer` while `isDraft` is true.
- **"Request a review now" means self-review, fix, push, ready, then request — now, in that
  order.** It never means skipping the self-review. Say what the self-review found and fixed.
- **A diff that changes after the self-review** gets reviewed again before any re-request.

Why: on 2026-10-21 a session requested a reviewer on two draft PRs in another repo before any
self-review had run, which pinged a colleague to read unfinished work.

## CI fails fast: the first real failure ends the wait

**Never wait for a CI run to finish once a job in it has failed for a reason that needs a fix.** The
fix's push starts a new run, so every minute spent on the old one is wasted, and so are the macOS
runners it holds. As soon as one job fails:

1. **Read that job's log now**, not when the run ends. `gh run view --log-failed` refuses while the
   run is going; `gh api repos/<o>/<r>/actions/jobs/<job-id>/logs` does not.
2. **It needs a fix** → cancel the rest (`gh run cancel <run-id>`), fix it, check it locally, push. Look
   at the jobs that had already failed too, so one push fixes them all.
3. **It is not the code** (a download answered 502, a lost runner, a known flake) → cancel the rest and
   `gh run rerun <run-id> --failed`, once. If it fails the same way again, treat it as real.
4. **A job was cancelled having never got a runner** ("not acquired by Runner") → nothing to fix, so let
   the others finish, then rerun the failed jobs.

`node scripts/skills/ci-watch.mjs <pr> --rerun-flakes-once` does all four: run it in the background
instead of a hand-written loop or `gh pr checks --watch`, both of which sit through the whole run. It
exits 1 with the failing log's tail the moment there is something to fix. Cancel only the run of the PR
you are working on, never another session's or main's. A merge still needs every job green.

## Onboarding another repo

[`templates/midnite/`](templates/midnite/) is the onboarding kit: a repo-agnostic copy of this same
workflow for a *different* repo — nineteen workflow skills (plus the Media set) mirrored into
`.claude/` and `.agents/`, the `scripts/skills/` they call, a generic `docs/TRACKER.md`, an `AGENTS.md`
stub and a `CLAUDE.md` that imports it. The Setup leaf copies it in and keeps a hash manifest in
`.midnite/settings.json`, so a re-run is an upgrade rather than a guess; the kit's own
[README](templates/midnite/README.md) says what ships and why the rest does not.

**The kit is generated from this repo's skills, never edited by hand.**
[`scripts/skills/sync-template.mjs`](scripts/skills/sync-template.mjs) rebuilds it: each kit skill is
this repo's copy with the reviewed generic substitutions in
[`templates/midnite-overrides/`](templates/midnite-overrides/) applied, and each script it calls is
copied byte-identical. So **a change to a shipped skill or script must be followed by
`node scripts/skills/sync-template.mjs --write`** and a read of the diff; anything that names this
repo (its slug, account, board, toolchain, package boundaries) gets an override block instead of
landing in the kit. `--check` runs inside `node scripts/skills/sync-skills.mjs --lint` and the
node gate (`scripts/skills/sync-template.test.mjs`), so forgetting it fails there.

**The skill scripts name no repo.** The repo slug, the gh account, the tracker's project board and
the full gate come from [`.midnite/skills.json`](.midnite/skills.json) (env vars override it;
[`docs/TRACKER.md` › Settings](docs/TRACKER.md#settings-midniteskillsjson)), so the same bytes work in
an onboarded repo. Board 8, `bilo-io` and the moon gate live in that file, not in code.

## graphify

This project has a knowledge graph at graphify-out/ (git-ignored, built locally) with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- For codebase questions, first run `graphify query "<question>"` when `graphify-out/graph.json` exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than `GRAPH_REPORT.md` or raw grep output.
- Dirty `graphify-out/` files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If `graphify-out/wiki/index.md` exists, use it for broad navigation instead of raw source browsing.
- Read `graphify-out/GRAPH_REPORT.md` only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
