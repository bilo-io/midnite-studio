# AGENTS.md — working notes for agents

<!-- TODO: one or two sentences on what this project is. -->

**Progress tracker: GitHub issues on this repo's forge — never markdown files in git**
([`docs/TRACKER.md`](docs/TRACKER.md)). A phase is an issue labelled `phase` (plus `features`,
`security` or `issues` for its category), each theme a sub-issue of it, and deferred scope an issue
labelled `deferred`. The issue body's `## Headlines` section carries the per-theme narrative; the
GitHub Project board is the index (Status field), and closed issues are the landed log. Read a
phase's issue only once that phase is picked; when a theme lands, close its sub-issue and update the
parent's Headlines paragraph. The skills drive all of it through `node scripts/skills/tracker.mjs`.

**The skill scripts read their per-repo settings from `.midnite/skills.json`** — the repo slug, the
gh account to act as, the project board and the full gate, every key optional
([`docs/TRACKER.md` › Settings](docs/TRACKER.md#settings-midniteskillsjson)). With no board set,
issues are filed without a card.

**Local markdown plans are scratch files and stay out of git.** Add `.midnite/tasks/` to
`.gitignore`; a session may draft a plan there, but it becomes real only once it is filed as issues.

## One convention file: `AGENTS.md`

**`AGENTS.md` is the single source of the conventions every coding agent follows here.** Codex,
Antigravity and most other agent CLIs read it directly. Claude Code reads only `CLAUDE.md`, so `CLAUDE.md` is a stub that imports this file
(`@AGENTS.md`) and holds only notes that apply to Claude Code alone. There is no `GEMINI.md`:
Antigravity reads `AGENTS.md`.

**Edit the conventions here, never in `CLAUDE.md`.** Keep prose agent-neutral (say "the agent" or
"a session", not a product name) except where the guidance is genuinely specific to one CLI's
behaviour.

**Skills live in two mirrors: `.claude/skills/` (Claude Code) and `.agents/skills/` (Codex,
Antigravity and the other CLIs).** Keep the two in step; the Claude copy may carry extra
Claude-only frontmatter (`argument-hint`, `allowed-tools`). There is no `.codex/skills/`: current
Codex reads `.agents/skills/`.

## Where to work — ask before the first edit

**At the start of every session, and again at the start of every new task, ask whether to work in
the primary checkout or in a worktree — and say that a worktree is the default.** Ask before the
first file edit or branch switch, not after.

Why: several sessions can be live at once. A session that quietly checks out a branch or edits
files in the primary checkout stomps on whatever is open there — and the damage is invisible until
someone switches back to a dirty tree on a branch they did not choose.

- **Default: a worktree.** `git worktree add .worktrees/<slug> -b feature/<slug>` for work that
  will become a PR; `git worktree add --detach <path> main` for a throwaway build or test, which
  needs no branch and cannot be left behind on one.
- **Clean up on merge — automatically, without asking.** In the same turn a PR merges, remove the
  worktree that held its branch (and any throwaway checkout made for it) and delete the local branch:
  `scripts/skills/worktree-lifecycle.sh remove <slug> --delete-branch` (add `--force` when only
  SCRATCHPAD.md or build output is left). Never ask. The merge report names what was removed and
  **how much disk it freed** (the script prints `freed N MB`). A squash-merged branch looks unmerged to `git branch -d` — the merged PR is the proof.
  Keep a worktree only if it holds work the merge would lose (uncommitted changes besides
  SCRATCHPAD.md, or unpushed commits not in the PR), its PR is still open, or another live session
  is using it — and say which and why. Check `git worktree list` for strays from dead sessions.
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
- Only work directly in the primary checkout when explicitly told to in that session.

## Toolchain

<!--
  TODO: describe how to install dependencies and how to run the project's
  test/lint/typecheck gate — the one command (or short sequence) every
  phase must leave green before a PR. Example shape:

  ```sh
  <install command>
  <the one gate command, e.g. `npm test`, `pnpm run check`, `make verify`>
  ```
-->

## Package boundaries

<!--
  TODO, if this project has enforced module/package boundaries (a monorepo
  dependency direction, a layering rule, etc.) — document them here the way
  this comment block should be replaced: state the rule, then how it's
  enforced (a lint rule, a CI check), so a violation has an obvious fix
  rather than reading as "the reviewer said so."
-->

## Conventions that bite if ignored

<!--
  TODO: the handful of non-obvious rules a new contributor (or a fresh
  agent session) would otherwise get wrong — a parsing convention, a
  required write path, a naming rule enforced by tooling rather than by
  code review. Each existing here should read: what the rule is, why it
  exists (usually a past incident), and how it's enforced.
-->

## Phase workflow

One phase per PR where practical. Work the theme sub-issues of the phase's `phase` issue, leave the
project's own test/lint/typecheck gate green, link the PR to the sub-issue it closes (`Closes #n`),
update the parent issue's `## Headlines` paragraph for each theme that landed, and move the card on
the project board. Nothing about the plan is committed to the repo.
