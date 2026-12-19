import type { IconType } from 'react-icons';
import {
  LuBadgeCheck,
  LuBug,
  LuChartLine,
  LuCheckCheck,
  LuClipboardCheck,
  LuFilePen,
  LuFileText,
  LuGauge,
  LuGitBranch,
  LuGitPullRequest,
  LuGitPullRequestCreate,
  LuInfinity,
  LuLightbulb,
  LuListChecks,
  LuListTodo,
  LuMessageSquare,
  LuMessageSquareReply,
  LuNetwork,
  LuPackage,
  LuPackageCheck,
  LuPlay,
  LuRadar,
  LuRepeat,
  LuRepeat2,
  LuRocket,
  LuRotateCw,
  LuScanEye,
  LuFileSearch,
  LuScanSearch,
  LuScissors,
  LuShieldAlert,
  LuShieldCheck,
  LuZap,
} from 'react-icons/lu';

import type { AgentCommandId } from '@midnite/studio-shared';

/**
 * The midnite menu's five groups, in render order.
 *
 * Every entry lives in exactly one of them and the menu shows nothing else at
 * its top level: five submenu rows, no loose verbs beside them. The flat list
 * this replaced put eleven rows and one submenu on the same plane, which made
 * "Loops" read as a twelfth verb rather than as the other four groups' mirror.
 *
 * A sixth, "Project", held Setup and Update for one phase and is gone. Every
 * group here is a set of *skills* handed to an agent — that is what makes the
 * Agent settings page able to render this same list as a form of skill fields
 * — and those two hand over no skill at all: Setup opens a dialog, Update
 * types one fixed shell command. Forcing either into `AGENT_COMMANDS` would
 * have given that page a skill field with nothing sensible to put in it, so
 * they now sit with the repo's own tooling instead — the lifecycle ellipsis
 * and the title bar's cluster; see `project-actions.tsx`.
 *
 * `hint` is the sub-text under the label — one line, in every place the group
 * is drawn.
 */
export type AgentCommandCategory = 'tasks' | 'reviews' | 'releases' | 'git' | 'loops';

export type AgentCommandGroup = {
  id: AgentCommandCategory;
  label: string;
  icon: IconType;
  /** One line under the group's label, saying what the group is for. */
  hint: string;
};

export const AGENT_COMMAND_GROUPS: readonly AgentCommandGroup[] = [
  {
    id: 'tasks',
    label: 'Tasks',
    icon: LuListChecks,
    hint: 'Plan and build work in this repository.',
  },
  {
    id: 'reviews',
    label: 'Reviews',
    icon: LuClipboardCheck,
    hint: 'Review pull requests, and answer the ones you own.',
  },
  {
    id: 'releases',
    label: 'Releases',
    icon: LuPackage,
    hint: 'Prepare and ship a version.',
  },
  {
    id: 'git',
    label: 'Git',
    icon: LuGitBranch,
    hint: 'Report on and tidy up branches and worktrees.',
  },
  {
    id: 'loops',
    label: 'Loops',
    icon: LuInfinity,
    hint: 'The same verbs, repeating until you stop them.',
  },
];

/**
 * The midnite menu's entries — what they are called, what glyph they take,
 * which group they fall in, and the one line of sub-text each carries.
 *
 * The ids and their default skills live on `ui-store` instead, and the split is
 * the one `SETTINGS_PAGES` / `PAGE_ICON` already draws: the store stays a plain
 * data module, so nothing that merely reads a persisted preference pulls an icon
 * package in behind it.
 *
 * Labels are a display layer over the ids, and deliberately not the ids
 * themselves. Rewording one costs nothing, because the persisted key is the id
 * and nothing anywhere keys off the label.
 *
 * `hint` is one string serving two renderers — the menu row's description and
 * the settings field's caption — rather than two that drift. It is written
 * short enough for a menu and complete enough for a form.
 *
 * Order is render order, in both places that render it — the menu and the Agent
 * settings page — so the two cannot disagree about which verb comes first, or
 * about where a group boundary falls.
 */
export type AgentCommand = {
  id: AgentCommandId;
  label: string;
  icon: IconType;
  category: AgentCommandCategory;
  /** One line under the entry, saying what it is for. */
  hint: string;
};

export const AGENT_COMMANDS: readonly AgentCommand[] = [
  {
    id: 'execBacklog',
    label: 'Build Task',
    icon: LuPlay,
    category: 'tasks',
    hint: 'Pick up unblocked tasks across category indexes and build them.',
  },
  {
    id: 'execAdhoc',
    label: 'Adhoc Task',
    icon: LuZap,
    category: 'tasks',
    hint: 'Build a one-off task described up front.',
  },
  {
    id: 'addressIssue',
    label: 'Address Issue',
    icon: LuBug,
    category: 'tasks',
    hint: 'Triage the issue board and fix the top one.',
  },
  {
    id: 'brainstorm',
    label: 'Plan',
    icon: LuLightbulb,
    category: 'tasks',
    hint: 'Plan and refine a new phase doc for simpler models.',
  },
  {
    id: 'refine',
    label: 'Design & Refine',
    icon: LuFilePen,
    category: 'tasks',
    hint: 'Extend a phase doc with visual design and component architecture.',
  },
  {
    id: 'verifyPhase',
    label: 'Verify Phase',
    icon: LuCheckCheck,
    category: 'tasks',
    hint: 'Run phase verification checks and prepare human sign-off to mark done.',
  },
  {
    id: 'execSwarm',
    label: 'Swarm',
    icon: LuNetwork,
    category: 'tasks',
    hint: 'Fan work out across parallel agents, one per phase or task, at once.',
  },
  {
    id: 'prCreate',
    label: 'Create PR',
    icon: LuGitPullRequestCreate,
    category: 'tasks',
    hint: 'Open a draft PR for this branch with a house-template body.',
  },
  {
    id: 'prReview',
    label: 'PR Review',
    icon: LuScanEye,
    category: 'reviews',
    hint: 'Review the pull requests waiting on you.',
  },
  {
    id: 'prFeedback',
    label: 'PR Feedback',
    icon: LuMessageSquareReply,
    category: 'reviews',
    hint: 'Address review feedback on your own pull requests.',
  },
  {
    id: 'prAudit',
    label: 'PR Audit',
    icon: LuFileSearch,
    category: 'reviews',
    hint: 'Audit a pull request against its request, plan and issue.',
  },
  {
    id: 'checkYourself',
    label: 'Check Yourself',
    icon: LuBadgeCheck,
    category: 'reviews',
    hint: 'Self-review your latest PR and fix the findings before asking anyone.',
  },
  {
    id: 'prDescription',
    label: 'PR Description',
    icon: LuFileText,
    category: 'reviews',
    hint: 'Write or rewrite a PR body in the house template.',
  },
  {
    id: 'triage',
    label: 'Triage',
    // The phase doc names `LuRadar` (already imported here), but
    // `loopPatrol` already carries it — every entry needs a distinct glyph
    // (`agent-commands.test.ts`), so this uses `LuScanSearch` instead: the
    // same "scanning the board" read, one glyph over.
    icon: LuScanSearch,
    category: 'reviews',
    hint: 'Read-only table of the open PRs and issues — checks, reviews, mergeability, age.',
  },
  {
    id: 'sanitize',
    label: 'Sanitize',
    icon: LuShieldAlert,
    category: 'reviews',
    hint: 'Security-audit a skill, plugin, app or repo before you install, build or run it: hidden prompts, malicious code, tampered deps.',
  },
  {
    id: 'releasePrep',
    label: 'Release Prep',
    icon: LuRocket,
    category: 'releases',
    hint: 'Draft the next release branch, stopping before the tag.',
  },
  {
    id: 'releaseComplete',
    label: 'Release Complete',
    icon: LuPackageCheck,
    category: 'releases',
    hint: 'Tag, push and cut the GitHub Release from a prepped branch.',
  },
  {
    id: 'gitReport',
    label: 'Git Report',
    icon: LuChartLine,
    category: 'git',
    hint: 'Report merged PRs and phase progress over a day, week or month.',
  },
  {
    id: 'gitCleanup',
    label: 'Git Cleanup',
    icon: LuScissors,
    category: 'git',
    hint: 'Prune branches and worktrees that have fully landed. Dry-run first.',
  },
  {
    id: 'loopGuard',
    label: 'Loop: Guard',
    icon: LuShieldCheck,
    category: 'loops',
    hint: 'Run security sweeps — secrets, dependency audits, vulnerability review — on a loop.',
  },
  {
    id: 'loopPatrol',
    label: 'Loop: Patrol',
    icon: LuRadar,
    category: 'loops',
    hint: "The FAB's Patrol tab — its checkboxes append the PR skills to this line.",
  },
  {
    id: 'loopPrReview',
    label: 'Loop: PR Review',
    icon: LuGitPullRequest,
    category: 'loops',
    hint: 'Review the ready pull requests, on a loop.',
  },
  {
    id: 'loopPrFeedback',
    label: 'Loop: PR Feedback',
    icon: LuMessageSquare,
    category: 'loops',
    hint: 'Address review feedback on your own pull requests, on a loop.',
  },
  {
    id: 'loopExecBacklog',
    label: 'Loop: Build',
    icon: LuRepeat,
    category: 'loops',
    hint: 'Pick up and build unblocked tasks across category indexes, on a loop.',
  },
  {
    id: 'loopExecAdhoc',
    label: 'Loop: Adhoc Task',
    icon: LuRepeat2,
    category: 'loops',
    hint: 'Execute adhoc tasks, on a loop.',
  },
  {
    id: 'loopAddressIssue',
    label: 'Loop: Address Issue',
    icon: LuRotateCw,
    category: 'loops',
    hint: 'Address issues, on a loop.',
  },
  {
    id: 'loopBrainstorm',
    label: 'Loop: Plan',
    icon: LuListTodo,
    category: 'loops',
    hint: 'Plan and refine a new phase doc for simpler models, on a loop.',
  },
  {
    id: 'loopOverhaul',
    label: 'Loop: Maintain',
    icon: LuGauge,
    category: 'loops',
    hint: 'Address issues, performance quick wins, and security CVEs, on a loop.',
  },
];

/**
 * What each entry invokes out of the box — the skills this repo and its author
 * actually have. Settings → Agent can point any of them somewhere else (Studio's
 * `agentSkills`, seeded with this).
 */
export const DEFAULT_AGENT_SKILLS: Record<AgentCommandId, string> = {
  execBacklog: '/midnite-build',
  execAdhoc: '/midnite-build-adhoc',
  addressIssue: '/midnite-address-issue',
  brainstorm: '/midnite-plan',
  refine: '/midnite-design',
  verifyPhase: '/midnite-verify',
  execSwarm: '/midnite-fleet',
  prCreate: '/midnite-pr-create',
  prReview: '/midnite-pr-review',
  prFeedback: '/midnite-pr-feedback',
  prAudit: '/midnite-pr-audit',
  checkYourself: '/midnite-check-yourself',
  prDescription: '/midnite-pr-description',
  triage: '/midnite-triage',
  sanitize: '/midnite-sanitize',
  releasePrep: '/midnite-release-prep',
  releaseComplete: '/midnite-release-complete',
  gitReport: '/midnite-git-report',
  gitCleanup: '/midnite-git-cleanup',
  // Guard: security sweeps — secret scanning, dep audit, vuln review. No trailing
  // skill: the modifiers themselves name what runs (same pattern as loopPatrol).
  loopGuard: '/loop /midnite-address-issue',
  // Bare on purpose: the FAB's Patrol tab appends `/midnite-pr-review`, `/midnite-pr-feedback`
  // or `/midnite-triage` from its own checkboxes, so a skill named here would
  // be a fifth one every run carried whether or not a box was ticked.
  loopPatrol: '/loop',
  loopPrReview: '/loop /midnite-pr-review',
  loopPrFeedback: '/loop /midnite-pr-feedback',
  loopExecBacklog: '/loop /midnite-build',
  loopExecAdhoc: '/loop /midnite-build-adhoc',
  loopAddressIssue: '/loop /midnite-address-issue',
  loopBrainstorm: '/loop /midnite-plan',
  loopOverhaul: '/loop /midnite-maintain',
};
