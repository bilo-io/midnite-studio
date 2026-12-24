# Changelog — Midnite Studio

All notable, user-facing changes to Midnite Studio are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versioning is **lockstep**: at any moment every package under `packages/*` shares
one `MAJOR.MINOR`, while `PATCH` advances independently per package — enforced by
[`scripts/version-check.mjs`](scripts/version-check.mjs) in `moon ci`. Release
sections are curated from conventional commits via the
[`/midnite-release-prep`](.claude/skills/midnite-release-prep/SKILL.md) →
[`/midnite-release-complete`](.claude/skills/midnite-release-complete/SKILL.md)
flow, and are kept separate from the phase tracker in
[`.midnite/tasks/done.md`](.midnite/tasks/done.md), which logs build progress
rather than release notes.

This repo is private, so once a section here is released it is also mirrored
into the public `bilo-io/midnite-apps` repo's `midnite-studio/CHANGELOG.md` —
that mirror is what the in-app release-notes popover actually reads (see
[`RELEASE_CHANGELOG_RAW_URL`](packages/shared/src/release.ts)), not this file.

## [Unreleased]

## [0.0.7] - 2026-12-08

### Added
- **Midnyte.** The suite now wears its new name: the wordmark in Studio's rail (in the animated brand gradient), the title bar, setup and settings, the launcher, the website at midnyte.studio and its Open Graph card.
- **A new Studio sidebar, grouped by app** (#1894). A collapsible **Core** group (Dashboard, Sessions) sits on top, then Workspace, Mind, Agents, Git, Coder, Media, Money, Startup and GameDev. Drag a group header (or press Alt+↑/↓ on it) to reorder the groups; the order is remembered. Prompt Lab is now **Prompts** and Midnyte Git is **Self-Hosted**.
- **Midnyte Git and the forge host** (Phase 119). Run your own Forgejo on this Mac: mirrors and backups of your repositories on a schedule or on push, Git LFS without a quota, local runners (including macOS jobs on a trust-gated host runner), workflows run with act, per-repository egress allowlists, storage on your own drives, a failover runbook with restore, and access from other machines over Tailscale or LAN TLS. Studio shows the forge's issues and runs, with artefact download.
- **Custom agents** (Phase 154). An Agents page with a Builder tab. Your agents can sit on a council, run in workflows and loops, and take a hand-off from the companion or a chat.
- **Councils** (Phases 133–134): threads, follow-ups, a synthesis that finishes, synthesizer presets and a member cap.
- **Prompts** (Phase 110): prompt templates, repository context assembly, a tokenizer and budget simulator, a context-window visualizer and multi-model comparison runs.
- **A full level editor for games** (Phases 132–145): 2D and 3D views, multi-select, clipboard, align and distribute, prefabs, a scatter brush, a shared asset library, terrain-aware editing, wangsets and animated tiles, floors and sections, sky, sun and fog, entity types and links, gameplay rules with reachability, a Problems panel, history with visual diff, comment pins, a minimap and a measure tool. Play from here with hot reload, a game doctor, and level tools agents can use over the midnite MCP server.
- **Media**: an Animations library (Sketchfab search, a retargeted preview, import into a game), local sound effects in a new **SFX** tab (Stable Audio Open Small), and more control over SF3D image-to-3D models.
- **New apps in the suite**: **Startup** (roadmap, costs and runway, vendors and contracts, invoicing posted to the books, fleet projections and investor updates; also inside Studio), **Science** (notebooks with maths, compute, plot and molecule cells, plus the Simulator), **Health** (body metrics, meals, workouts and progress, kept on this Mac) and **Money** with the Books module (accounts, a journal, bank CSV import with rules, reports and UK tax estimates).
- **Guard** (Phase 122): findings with copyable fixes and agent prompts, checks for the Mac itself and for visited sites, unusual agent behaviour from the audit trail, lockfile changes with no pull request, and one-click actions (move a secret to the vault, redact a line, update or remove a package on a branch).
- **Privacy** (Phase 115): more network clients behind the outbound host registry, per-launch tokens for the MCP server and terminal broker, signed expiring LAN stream URLs, and a privacy page.
- **Settings** (Phase 114): one settings registry behind the palette (Set and Toggle rows), voice, and agent tools that need your permission; a Permissions page with live macOS checks; and switching whole features off in Settings ▸ Features.
- **Sessions and terminal**: chats and terminal sessions as one list with a Chat | Terminal toggle, hand-offs, sessions grouped by folder with drag-to-reorder, a Runs view over every run ledger, and loops whose checks come from your own trusted test suite.
- **Monitor recovery** (Phase 148): Free RAM, Clean system and Full recovery actions, and an inventory of lost processes.
- **Knowledge**: four more graph renderers and `knowledge.find` / `knowledge.neighbours` agent tools.
- **Release notes everywhere** (Phase 131): a version pill with a What's new drop-up in every app, and a Changelog tab in the launcher.
- **A software bill of materials** (CycloneDX) for Studio and the launcher, attached to the release and listed in `SHA256SUMS`.

### Changed
- **Gamer is now GameDev** and **Vanguard shows as Guardian**.
- The Agents header and its tabs share one row.
- Faster editor and commit graph: Monaco loads only its editor API, graph lanes run through, and busy stores are debounced.

### Fixed
- **Terminal**: scrollback replays at the right width, true colour is on, a host agent's environment no longer leaks into Studio's terminals, and sessions from a previous build's broker can be recovered or ended.
- **Privacy and permissions**: no protected-folder access you didn't ask for, and no Keychain access while the app starts.
- **Installs**: installing a local build quits the running app first, a bundle with no renderer is refused, and the MCP server's path exists in packaged builds.
- **Security**: dependency audit refreshed (10 advisories fixed, the rest re-justified), plus zod 4, KaTeX, mathjs and tar updates.
- The Maps tab no longer flashes, SF3D image-to-3D no longer crashes, and the Browser's download scan runs again.
- Many smaller fixes across sessions, chats, games, Startup and Vault.

### Removed
- The game showreel projects in Media.

## [0.0.6] - 2026-10-31

> **Using the 0.0.5 launcher?** It cannot update itself and its Studio install can fail with `ditto: Couldn't read pkzip signature`. Reinstall it once from a terminal: `curl -fsSL https://midnite-apps.vercel.app/install.sh | sh`.

### Added
- **One shell for every suite app** (Phase 123): every app now wears the same frameless window, title-bar cluster, nav rail, status bar with a system monitor, settings pages, chords, terminal panel, companion panel and the FAB / Loops menu. Studio runs on the same shell.
- **Modules** (Phase 124): Coder, Creator, Vault, Cleaner, Monitor and Capture are now modules mounted by their host apps — Agents (Coder, Creator), Media and Gamer (Creator), Vanguard (Vault, Cleaner, Monitor) and Mind (Capture) — each with its own nav group.
- **Midnite Apps catalog**: 11 apps with module chips and a grouped detail sheet, plus an **Update launcher** button.
- **Supply-chain guard** (Phase 122): a scheduled sweep of lockfiles against OSV and CISA KEV, installed-software and Electron-freshness checks, and a signed threat feed for poisoned packages, MCP servers and slopsquats.
- **Privacy controls** (Phase 115): an outbound host registry with a master switch, history retention and clear-all, owner-only history files, secrets scrubbed on write, and session-only API keys that never touch the Keychain.
- **Forge host** (Phase 119): a mirror and backup engine for your repos, scheduled at boot.
- **Midnite PR skills** in the midnite menu: self-review, PR description and PR create.
- An ink-morph explainer template for video, and gradient sliders throughout (loop hue, auto-rotate).

### Changed
- **Retired apps resolve to their hosts.** Links and launcher tiles for Coder, Creator, Cleaner, Vault, Monitor and Capture open the host app on the right module and view; the launcher offers to swap an installed retired app for its host and imports its data.
- **Electron 45** (Chromium 156, Node 24.22) across Studio, the launcher and every app, so the Browser ships on a supported Chromium again.

### Fixed
- **Launcher installs verify the file on disk.** A download corrupted on its way to disk is caught, deleted and reported as "The download was corrupted — try again" instead of a raw `ditto` error.
- Loops no longer drop the first character of a launched command (`laude` for `claude`).
- Egress safelists headers across redirects, refuses downgrades and re-validates every hop.
- Vanguard's login-item scan is opt-in, so it no longer triggers macOS password prompts.
- Capture, Vault, Monitor and Vanguard views scroll their own content.
- Links clicked inside Browser tabs open in the tab, not the system browser.
- A stopped terminal pane is no longer revived by hovering it.
- maplibre-gl 6 (security) and Remotion 4.0.538.

### Removed
- **Coder, Creator, Cleaner, Vault, Monitor and Capture as standalone apps.** They leave the catalog; their features live on as modules (above).

## [0.0.5] - 2026-10-26

### Added
- **Midnite Vanguard** (Phase 120): Antivirus and agentic self-defense app and feature suite. Includes a tamper-evident findings ledger, bundle and repo integrity verification, process and persistence sensors, network egress and malware sensors, automated containment and quarantine, and rogue agent detection. Vanguard is now live as an enabled suite app tile in Midnite Apps launcher.
- **Agents Security Hardening** (Phase 121): Comprehensive protection against prompt injection and unauthorized execution. Includes untrusted content tagging, tool-call policy enforcement with chat review gating, CLI policy hook, MCP server trust pinned by SHA-256 hash, prompt secret leakage scrubbing, confined agent sessions with OS isolation, execution rate limits and circuit breakers, durable append-only agent audit trail, package install verification, and key/model residency controls.
- **Vault Security Hardening** (Phase 118): Tamper detection and memory hygiene for secret zeroing, secret scanning across repositories and clipboard history, zero-trace reveal and copy, password-protected encrypted vault export and import, auto-lock timeouts, detailed security audit log, and breach checking.
- **Browser Security** (Phase 117): Chromium floor and isolation with single-session policy, origin permission prompts remembered per site, security verdicts (TLS status, mixed content, vulnerable libraries, lookalike domains), quarantined downloads, tracker and fingerprinting protection, credential-phishing detection, and page-to-agent boundary defense.
- **Report an Issue**: Dedicated `@midnite/feature-report` dialog wired across all suite apps (Gamer, Media, Mind, Money, Monitor, Vault, Agents, Browser, Capture, Cleaner, Coder, Creator), standardizing issue creation and diagnostics copying.
- **Custom Loops & Management**: Create and configure custom loops with a `+` tab, "Start from" template picker, inline edit mode, and per-loop color coding. Routine approvals moved to the run group with policy prompt configuration, and loops confirmation modal now overlays directly within the loops panel.
- **Visuals & Audio Experience**: 3D Jarvis volumetric spherical orb companion visualizer with time-of-day greetings and status summaries, 5-layer 3D fractal & sacred-geometry visualizer across all audio players, thread width display modes (default / wider / full) in chat threads, and 3D knowledge graph styling with Zen mode.

### Changed
- Consolidated CI pipelines: folded gate-locale into gate-native, rebalanced Playwright e2e runs into 4 shards, and consolidated node gates.
- Updated dock alignment toggle icons to `react-icons/tb` (`TbBoxAlign`).
- Commit highlight tiers span the last hour instead of 30 minutes.

### Fixed
- Graph commit diff stats now accurately match per-file numstats.
- Companion orb visualizer glow is no longer clipped, with brighter core rendering.
- Circlepack layout in knowledge visualization no longer crashes when encountering empty node identifiers.
- Delete confirmation dialog for custom loops now appears reliably.
- Addressed security audit advisories with DOMPurify 3.4.17 bump and transitive Next.js advisory suppressions.

## [0.0.4] - 2026-10-21

### Added
- **Move all apps to Trash** from Midnite Apps' top bar. One confirm lists every app it will remove. An app that is still running is skipped, and the toast says why. The launcher itself stays.
- Loops can run every 1, 2, 5 or 10 minutes.
- Every Loops option is a switch with a tooltip and a preview of the prompt it adds. Options that run a skill have a field for choosing a different one.
- Patrol has a **Routine** task, on by default. It reviews open PRs labelled `routine` and approves the ones with no critical issues.
- Patrol can be limited to chosen users' PRs, and has an auto-rotate setting for subagents' context.

### Changed
- Patrol's "Answer feedback" task is now called **Reply to PRs**.
- **Triage only** runs `/midnite-sitrep` instead of `/midnite-triage`.

### Fixed
- `install.sh` and `install-studio.sh` warn when Gatekeeper rejects an ad hoc signed release, instead of refusing it. That rejection turned away every 0.0.3 install. Both still check the zip's SHA-256 checksum, a broken code signature is still refused, and a successful install no longer exits with status 1.
- Midnite Apps is properly ad hoc signed. The 0.0.3 launcher download had an invalid signature, so `install.sh` could not install it. Releases now check both downloads the same way the installers do before they are published.
- The Loop switch under the Loops tab bar now controls whether a command repeats (`/loop`) or runs once, and is on by default. The duplicate switch in the Run section is gone.
- Patrol's Routine task no longer limits a pass to PRs labelled `routine`. Other PRs still get the rest of the pass.

## [0.0.3] - 2026-10-21

Covers everything since 0.0.1; the 0.0.2 test release shipped without notes.

### Added
- **Report an Issue** from the new Help menu or the command palette. A "Copy report" button puts the title and body on the clipboard.
- Media ▸ Video lists its templates in the explorer, and a new project can start from one.
- Midnite Apps shows the upcoming apps as "coming soon" tiles in one consistent icon style.

### Changed
- **Security hardening (Phase 91):**
  - Git arguments are guarded against option injection, and a remote can only be one you have configured.
  - The interactive-rebase helper no longer generates a shell script.
  - DevTools are off in release builds, and every window follows the Electron security checklist.
  - Logs redact more kinds of secret, including PEM keys and AWS, Google, Stripe, npm and Slack tokens.
  - `install.sh` and the launcher check each download's SHA-256 checksum and its code signature before installing it.
- Browser and Vanguard sit in the launcher's suite applications group.

### Fixed
- Agents and Studio find `claude`, `codex` and other agent CLIs when opened from Finder or the launcher. They no longer report that the command "is no longer on disk".
- Issues filed in-app keep their `app: midnite-studio` label instead of falling to `needs-triage`.
- Without the GitHub CLI, Report an Issue opens a prefilled midnite-apps issue form.
- Each suite app's Dock icon matches its launcher tile.
- Installing or updating an app from the launcher no longer fails with "quit it first" after the app has quit. Studio's background terminal process was being mistaken for the app.

## [0.0.1] - 2026-09-15

### Added
- GitKraken-inspired git graph with lanes, commit inspector, ref badges, and interactive graph actions.
- Integrated terminal broker with session persistence across window reloads and detached execution.
- Agent roster with automated execution, real-time activity feeds, and model/session configuration.
- Embedded web browser with multi-tab browsing, split view, and devtools integration.
- Forge integration for GitHub pull requests, checks, reviews, and status tracking.
- System health and doctor setup with automatic toolchain detection for Homebrew, Node.js, pnpm, and Moon.
- Disk usage and system resource monitor with RAG status indicators and flyout telemetry.
- User-level skills management option accessible via the Midnite menu.
- Full two-pane Notes manager with Monaco code editor, Markdown preview, and persistent disk storage.

[Unreleased]: https://github.com/bilo-io/midnite-studio/compare/v0.0.7...HEAD
[0.0.7]: https://github.com/bilo-io/midnite-studio/releases/tag/v0.0.7
[0.0.6]: https://github.com/bilo-io/midnite-studio/releases/tag/v0.0.6
[0.0.5]: https://github.com/bilo-io/midnite-studio/releases/tag/v0.0.5
[0.0.4]: https://github.com/bilo-io/midnite-studio/releases/tag/v0.0.4
[0.0.3]: https://github.com/bilo-io/midnite-studio/releases/tag/v0.0.3
[0.0.1]: https://github.com/bilo-io/midnite-studio/releases/tag/v0.0.1

