import { z } from 'zod';

import { FileDiffSchema } from './diff';
import { ForgeKindSchema } from './remote';

/**
 * What a forge's CI and review surfaces have to say about a repository.
 *
 * Read through the user's own `gh` CLI rather than an HTTP client with a token
 * of ours: `gh` already holds a credential, refreshes it, respects enterprise
 * hosts and honours `GH_*` env overrides. The app owning a second copy of that
 * story would mean a settings page for a PAT, a keychain decision, and a token
 * that silently expires — for data that is decoration on a git client.
 *
 * **That argument was written about one forge, and does not survive four.**
 * Phase 90 pays all three of the costs this paragraph names — GitLab,
 * Bitbucket and Azure DevOps have no equivalent of `gh`, so each needs a
 * settings page for a PAT, a keychain decision (`forge-account-vault.ts`) and
 * a credential the app itself now holds. GitHub is the one exception this
 * paragraph stays true for: its account is `delegated: 'gh'`, holds no
 * token, and reads through this same subprocess path unchanged — see
 * `forge-account.ts`'s `ForgeAccountSchema` docblock.
 *
 * Every field that the forge can legitimately withhold is nullable, and each
 * `null` has a distinct meaning spelled out below. A run that has not finished
 * has no conclusion; a pull request nobody has reviewed has no decision. Those
 * are answers, not gaps, and collapsing either into a falsy default is how a
 * queued run ends up rendering as a failure.
 */

/**
 * Where a run, job or step is in its lifecycle.
 *
 * `completed` is the only state with a conclusion. The other five are all
 * "not finished", and they are all here because GitHub sends all of them:
 * `waiting` is a job held by an environment protection rule, `requested` and
 * `pending` are its neighbours in the queue. Leaving them out does not make
 * them not happen — it makes a run held for a deployment approval fail to
 * parse, and a job blocked on a human is exactly the one worth seeing.
 */
export const ForgeRunStatusSchema = z.enum([
  'queued',
  'in_progress',
  'completed',
  'waiting',
  'requested',
  'pending',
]);
export type ForgeRunStatus = z.infer<typeof ForgeRunStatusSchema>;

/**
 * How a completed run ended.
 *
 * The full GitHub set, including the three that are neither success nor
 * failure: `skipped` and `neutral` are non-events, and `action_required` is a
 * run waiting on a human. Folding those into "failure" would put a red dot on
 * a branch whose tests all passed.
 */
export const ForgeRunConclusionSchema = z.enum([
  'success',
  'failure',
  'cancelled',
  'skipped',
  'neutral',
  'timed_out',
  'action_required',
  'stale',
  'startup_failure',
]);
export type ForgeRunConclusion = z.infer<typeof ForgeRunConclusionSchema>;

/**
 * Which forge a listed item lives on (Phase 119 Theme F). Set by the main process only when a
 * repository has more than one forge (an `origin` on GitHub and a `midnite` remote on the local one);
 * absent — so every older payload and fixture parses and compares unchanged — means "the repository's
 * one forge". `host` is also what a follow-up request sends back as `forgeHost` to reach that forge.
 */
export const ForgeOriginSchema = z.object({ kind: ForgeKindSchema, host: z.string().min(1) });
export type ForgeOrigin = z.infer<typeof ForgeOriginSchema>;

/** One workflow run. */
export const ForgeRunSchema = z.object({
  /** The forge's own id, as a string — GitHub's run ids exceed 2^53 on busy orgs. */
  id: z.string(),
  /** The workflow's display name, e.g. "CI". */
  name: z.string(),
  status: ForgeRunStatusSchema,
  /** null while `status !== 'completed'` — an unfinished run has no verdict. */
  conclusion: ForgeRunConclusionSchema.nullable().default(null),
  /** The branch the run was triggered on; null for a detached or tag trigger. */
  headBranch: z.string().nullable().default(null),
  /** Full 40-char sha, so a run can be matched to a branch tip exactly. */
  headSha: z.string().nullable().default(null),
  /** ISO 8601. Ordering only — never parsed for display arithmetic. */
  createdAt: z.string(),
  /** The run's page on the forge. Always https; opened through `shell.openExternal`. */
  url: z.string(),

  /*
    Everything below arrived with Phase 19 Theme C, and every one of them is
    nullable with a default so that Phase 17's fixtures, its parser tests and
    any cached payload still parse unchanged. A field the forge did not send is
    a field the row does not draw — never a reason to drop the run.
  */

  /** What triggered it: `push`, `pull_request`, `schedule`, `workflow_dispatch`… */
  event: z.string().nullable().default(null),
  /**
   * The workflow's own id, and the only stable thing to group runs by.
   *
   * `workflowName` is a display string that changes the moment someone edits
   * `name:` in the yaml, which would silently split one workflow's history into
   * two groups. `gh run list --json` does not expose the file path at all — see
   * `ForgeWorkflow` for the lazy lookup that resolves one when a link needs it.
   */
  workflowId: z.string().nullable().default(null),
  /** The workflow's display name. Grouping label, never the grouping key. */
  workflowName: z.string().nullable().default(null),
  /** ISO 8601, or null for a run still queued. */
  startedAt: z.string().nullable().default(null),
  /** ISO 8601 of the last state change — the end of a completed run. */
  updatedAt: z.string().nullable().default(null),
  /** The commit subject or PR title the run is showing against itself. */
  displayTitle: z.string().nullable().default(null),
  /** The run's number within its workflow, and the attempt within the run. */
  number: z.number().int().nullable().default(null),
  attempt: z.number().int().nullable().default(null),
  /** Which forge it ran on, when the repository has two. */
  forge: ForgeOriginSchema.optional(),
});
export type ForgeRun = z.infer<typeof ForgeRunSchema>;

/**
 * One workflow definition, fetched lazily and only to resolve a file path.
 *
 * Grouping never needs this — `ForgeRun.workflowId` is enough, and comes free
 * with the run list. What needs it is a link: "open the workflow file on
 * GitHub" has to name `.github/workflows/ci.yml`, and no run-list field carries
 * it. So the path costs a second subprocess, paid only when something asks for
 * a link, rather than on every sidebar expand.
 */
export const ForgeWorkflowSchema = z.object({
  /** Matches `ForgeRun.workflowId`. A string for the same 2^53 reason. */
  id: z.string(),
  name: z.string(),
  /** Repo-relative, e.g. `.github/workflows/ci.yml`. */
  path: z.string(),
  /** `active`, `disabled_manually`, `disabled_inactivity`… kept as sent. */
  state: z.string().nullable().default(null),
});
export type ForgeWorkflow = z.infer<typeof ForgeWorkflowSchema>;

/** Whether a pull request is open, and how it closed if it isn't. */
export const ForgePullStateSchema = z.enum(['open', 'closed', 'merged']);
export type ForgePullState = z.infer<typeof ForgePullStateSchema>;

/**
 * The aggregate review verdict.
 *
 * `null` is "nobody has reviewed and none is required" — distinct from
 * `REVIEW_REQUIRED`, which is "the branch protection rule is unsatisfied".
 * Rendering both as "pending" loses the difference between a PR waiting on a
 * person and one waiting on nothing at all.
 */
export const ForgeReviewDecisionSchema = z.enum([
  'APPROVED',
  'CHANGES_REQUESTED',
  'REVIEW_REQUIRED',
]);
export type ForgeReviewDecision = z.infer<typeof ForgeReviewDecisionSchema>;

/** The rollup of a PR's status checks — the same traffic light, one level up. */
export const ForgeChecksRollupSchema = z.enum(['passing', 'failing', 'pending']);
export type ForgeChecksRollup = z.infer<typeof ForgeChecksRollupSchema>;

/** One pull request. */
export const ForgePullSchema = z.object({
  /** Which forge it lives on, when the repository has two (see `ForgeOriginSchema`). */
  forge: ForgeOriginSchema.optional(),
  /**
   * The GraphQL global node id — `gh pr list/view --json id` — never the
   * plain `number` above. `addItemToProject`'s `contentId` (Phase 50 Theme E)
   * needs exactly this, and nothing else in this schema carries it.
   *
   * Defaulted like every other field here rather than required: this schema's
   * own convention is that no withheld field rejects the row (`url` gets the
   * same treatment at the parse layer in `gh-parse.ts`), and an empty id
   * still renders every read-only surface — it just cannot be added to a
   * project, which `review-action-bar.tsx`'s write already reports as an
   * ordinary refusal rather than a crash.
   */
  id: z.string().default(''),
  number: z.number().int().positive(),
  title: z.string(),
  state: ForgePullStateSchema,
  isDraft: z.boolean().default(false),
  /** null when no review has been submitted and none is required. */
  reviewDecision: ForgeReviewDecisionSchema.nullable().default(null),
  /** null when the PR has no checks at all — not the same as "pending". */
  checks: ForgeChecksRollupSchema.nullable().default(null),
  headBranch: z.string(),
  /** Login of whoever opened it. Empty string when the forge withholds it. */
  author: z.string().default(''),
  url: z.string(),
  /** ISO 8601, or null — an open or closed-without-merging PR has no merge date. */
  mergedAt: z.string().nullable().default(null),
  /** ISO 8601, or null for a PR that is still open. Set on both closed and merged. */
  closedAt: z.string().nullable().default(null),
  /**
   * Conversation comments on the PR, shown on the list row (hidden at 0).
   * GitHub: issue comments (`gh pr list --json comments`) plus inline review
   * comments, which that payload omits and one batched GraphQL query per page
   * adds (`gh-graphql.ts`'s `listPullsWithReviewComments`). Other forges: 0
   * unless the list API carries a count for free.
   */
  commentCount: z.number().int().nonnegative().default(0),
});
export type ForgePull = z.infer<typeof ForgePullSchema>;

/**
 * Which slice of a repository's pull requests a listing is asking for.
 *
 * A server-side filter rather than a predicate the renderer applies afterwards,
 * and that is the whole point of the enum existing: `--limit` counts the PRs
 * `gh` matched, so a page of twenty narrowed to "mine" after the fact is twenty
 * minus everyone else's, not twenty of mine. The same argument `state` already
 * makes for itself one field up.
 *
 * `review-requested` is the only one with no dedicated `gh pr list` flag — it
 * goes through `--search review-requested:@me`, the query `gh pr status` uses
 * for its own "Requesting a code review from you" block. GitHub resolves that
 * to direct requests only; a review requested from a *team* you belong to does
 * not match it, and there is no search qualifier that widens it.
 */
export const ForgePullScopeSchema = z.enum(['all', 'mine', 'review-requested']);
export type ForgePullScope = z.infer<typeof ForgePullScopeSchema>;

/**
 * Whether this account can currently reach its forge, and why not when it can't.
 *
 * Written when `gh` was the only credential path this app had; that stopped
 * being true once Phase 90 gave GitLab, Bitbucket and Azure DevOps their own
 * HTTP adapters (all three built over `main/forge/http.ts`'s
 * `forgeHttpRequest`/`ForgeHttpAuth`) authenticated with a vaulted personal
 * access token rather than a local binary. Only GitHub still delegates to the
 * `gh` CLI (`delegated: 'gh'`); the other three never shell out at all, so
 * `not-installed` is unreachable for them — there is nothing to install — and
 * each adapter's own `*CliStatus` (`gitlabCliStatus`, `bitbucketCliStatus`,
 * `azureCliStatus`) collapses straight to `ready`/`not-authenticated`, the
 * same overload `noForgeStatus()` already makes for a forge kind with no
 * adapter at all. `not-authenticated` covers two cases for every provider —
 * "no account is active" and "the stored credential was rejected" — a
 * single `available: false` would collapse all of this into an unactionable
 * "unavailable". `binPath` stays `gh`'s alone: always `null` for the three
 * HTTP adapters, populated only when GitHub's own probe (`ghStatus` in
 * `gh-shell.ts`) resolves the binary.
 */
export const ForgeCliReasonSchema = z.enum(['ready', 'not-installed', 'not-authenticated']);
export type ForgeCliReason = z.infer<typeof ForgeCliReasonSchema>;

export const ForgeCliStatusSchema = z.object({
  reason: ForgeCliReasonSchema,
  /** Resolved binary path when installed; null otherwise. */
  binPath: z.string().nullable().default(null),
  /** The hint shown to the user — the command that would fix it. */
  hint: z.string().default(''),
});
export type ForgeCliStatus = z.infer<typeof ForgeCliStatusSchema>;

/**
 * A forge listing that is allowed to come back empty-handed.
 *
 * The envelope exists so "no runs yet" and "gh could not be reached" stay
 * different answers at every layer. Without it the renderer would have to
 * infer failure from an empty array, and a brand-new repository with no CI
 * would render the same error card as a machine with no `gh` installed.
 */
export const ForgeRunsResultSchema = z.object({
  cli: ForgeCliStatusSchema,
  runs: z.array(ForgeRunSchema).default([]),
  /** Present when the listing itself failed despite a ready CLI. */
  error: z.string().nullable().default(null),
});
export type ForgeRunsResult = z.infer<typeof ForgeRunsResultSchema>;

export const ForgePullsResultSchema = z.object({
  cli: ForgeCliStatusSchema,
  pulls: z.array(ForgePullSchema).default([]),
  error: z.string().nullable().default(null),
});
export type ForgePullsResult = z.infer<typeof ForgePullsResultSchema>;

/**
 * Whether an issue is open, and nothing more.
 *
 * Deliberately not `ForgePullState`'s three arms: an issue cannot merge, and a
 * union that offers `merged` for a shape that can never hold it is a state the
 * UI has to write a dead branch for.
 */
export const ForgeIssueStateSchema = z.enum(['open', 'closed']);
export type ForgeIssueState = z.infer<typeof ForgeIssueStateSchema>;

/** A label, with the colour the forge assigned it. */
export const ForgeLabelSchema = z.object({
  name: z.string(),
  /** Six hex digits, no leading `#`, as GitHub sends it. Empty when withheld. */
  color: z.string().default(''),
});
export type ForgeLabel = z.infer<typeof ForgeLabelSchema>;

/**
 * Just enough to show a chip on the detail pane — a title. `gh issue
 * list/view --json milestone` also returns `number`/`state`/`dueOn`, but
 * nothing in this app reads them yet, and this schema's own convention (see
 * `ForgeLabelSchema`, `ForgeIssue` below) is to carry what a consumer
 * actually needs, not everything the forge is willing to hand over.
 */
export const ForgeMilestoneSchema = z.object({
  title: z.string(),
});
export type ForgeMilestone = z.infer<typeof ForgeMilestoneSchema>;

/**
 * A dependency-graph reference to one issue — either a board item or a
 * `foreign` one the board never fetched directly (Phase 75 Theme B derives
 * `foreign` from whether a node key resolves to a real item).
 *
 * `.default(…)` on every field, matching this file's existing convention, so
 * a board fetched by an older build still parses.
 */
export const ForgeIssueLinkSchema = z.object({
  number: z.number().int().positive(),
  title: z.string().default(''),
  state: ForgeIssueStateSchema.nullable().default(null),
  /** `owner/name`; `''` means "same repo as the board". */
  repo: z.string().default(''),
});
export type ForgeIssueLink = z.infer<typeof ForgeIssueLinkSchema>;

/**
 * The three dependency connections GitHub's `Issue` type carries —
 * `blockedBy`/`parent`/`subIssues` — plus whether either paginated connection
 * was truncated. `blocking` (the inverse of `blockedBy`) is deliberately not
 * here: Phase 75 Theme B never consumes it (see that phase doc's own
 * Decisions).
 */
export const ForgeIssueLinkSetSchema = z.object({
  blockedBy: z.array(ForgeIssueLinkSchema).default([]),
  parent: ForgeIssueLinkSchema.nullable().default(null),
  subIssues: z.array(ForgeIssueLinkSchema).default([]),
  blockedByTruncated: z.boolean().default(false),
  subIssuesTruncated: z.boolean().default(false),
});
export type ForgeIssueLinkSet = z.infer<typeof ForgeIssueLinkSetSchema>;

/**
 * An issue with no dependency links at all — the shape `.prefault({})` parses to.
 * Exported because the field is required on the *output* type, so every fixture
 * and every hand-built `issue` content literal needs one; spelling it out five
 * times is how the five drift apart.
 */
export const EMPTY_ISSUE_LINK_SET: ForgeIssueLinkSet = Object.freeze({
  blockedBy: [],
  parent: null,
  subIssues: [],
  blockedByTruncated: false,
  subIssuesTruncated: false,
});

/** One issue. */
export const ForgeIssueSchema = z.object({
  /** Which forge it lives on, when the repository has two (see `ForgeOriginSchema`). */
  forge: ForgeOriginSchema.optional(),
  /**
   * The GraphQL global node id — `gh issue list/view --json id` — never the
   * plain `number` below. Same shape and same reason as `ForgePullSchema.id`:
   * a future "Add to project ▸" for issues (Phase 54 Theme F) needs exactly
   * this, and defaulting rather than requiring it means a withheld id still
   * renders every read-only surface; it only cannot be added to a project.
   */
  id: z.string().default(''),
  number: z.number().int().positive(),
  title: z.string(),
  state: ForgeIssueStateSchema,
  /** Login of whoever opened it. Empty string when the forge withholds it. */
  author: z.string().default(''),
  labels: z.array(ForgeLabelSchema).default([]),
  /** Logins, in the order the forge listed them. Empty means unassigned. */
  assignees: z.array(z.string()).default([]),
  /** ISO 8601. Ordering and relative-age display. */
  updatedAt: z.string(),
  createdAt: z.string().nullable().default(null),
  url: z.string(),
  /** `null` when the issue is not attached to one. */
  milestone: ForgeMilestoneSchema.nullable().default(null),
  /**
   * Markdown. Present only on a listing asked for `links` (`ForgeIssuesRequest`), the read Tasks'
   * Repo issues source makes so its Graph mode can parse body references; every other listing omits it.
   */
  body: z.string().optional(),
  /**
   * GitHub's native `blockedBy`/`parent`/`subIssues`, on a listing asked for `links` — what lets
   * Tasks ▸ Graph rank the Repo issues source. Absent means "not asked for", never "has none".
   */
  dependencies: ForgeIssueLinkSetSchema.optional(),
});
export type ForgeIssue = z.infer<typeof ForgeIssueSchema>;

/**
 * One step inside a job.
 *
 * `status` reuses `ForgeRunStatus` because GitHub uses the same three words at
 * every level of the tree, and `conclusion` reuses `ForgeRunConclusion` for the
 * same reason — a skipped step and a skipped run mean the same thing and should
 * not be two enums that drift.
 */
export const ForgeStepSchema = z.object({
  /** 1-based, and the order the step ran in. */
  number: z.number().int(),
  name: z.string(),
  status: ForgeRunStatusSchema,
  conclusion: ForgeRunConclusionSchema.nullable().default(null),
  startedAt: z.string().nullable().default(null),
  completedAt: z.string().nullable().default(null),
});
export type ForgeStep = z.infer<typeof ForgeStepSchema>;

/**
 * One job within a run.
 *
 * `steps` is routinely empty and that is normal, not a parse failure: a job
 * that was skipped by an `if:` never had steps, and GitHub sends `[]`. Rendering
 * "no steps" for it is correct; treating it as an error is not.
 */
export const ForgeJobSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: ForgeRunStatusSchema,
  conclusion: ForgeRunConclusionSchema.nullable().default(null),
  startedAt: z.string().nullable().default(null),
  completedAt: z.string().nullable().default(null),
  /** The job's own page on the forge — its log, in the browser. */
  url: z.string().default(''),
  steps: z.array(ForgeStepSchema).default([]),
});
export type ForgeJob = z.infer<typeof ForgeJobSchema>;

/** A run, plus the job/step tree underneath it. */
export const ForgeRunDetailSchema = z.object({
  run: ForgeRunSchema,
  jobs: z.array(ForgeJobSchema).default([]),
});
export type ForgeRunDetail = z.infer<typeof ForgeRunDetailSchema>;

/**
 * A job log, capped and split.
 *
 * **Lines, not one string.** The renderer virtualises this through
 * `@tanstack/react-virtual`, which needs an indexable array; splitting an
 * 800KB string on mount is work done on the render thread that main can do once
 * while it already holds the bytes.
 *
 * **Head and tail, with the middle named.** A failed matrix job's log is
 * routinely tens of megabytes. The failure is at the end and the setup context
 * is at the start, so both windows are kept and `omittedLines` says exactly how
 * much fell out of the middle — a silently short log is the one outcome this
 * shape refuses to produce. `totalBytes` is the whole log's size regardless of
 * what was kept, so the UI can offer the un-truncated fetch and say what it
 * would cost.
 */
export const ForgeRunLogSchema = z.object({
  lines: z.array(z.string()).default([]),
  /** True when `lines` is a window onto a larger log. */
  truncated: z.boolean().default(false),
  /** How many lines the head/tail split dropped. 0 when `truncated` is false. */
  omittedLines: z.number().int().nonnegative().default(0),
  /** The full log's size in bytes, even when truncated. */
  totalBytes: z.number().int().nonnegative().default(0),
  /** Set when the request asked for, and got, the whole thing. */
  complete: z.boolean().default(false),
});
export type ForgeRunLog = z.infer<typeof ForgeRunLogSchema>;

/**
 * The line spliced in where a truncated log's middle was removed.
 *
 * Contract, not cosmetics, and it lives here for a reason: main writes this
 * line and the renderer has to *recognise* it, because it is the boundary
 * between two windows that were never adjacent. A group opened in the head
 * window and never closed would otherwise swallow every line of the tail —
 * including the failure the log was opened for — under the wrong header.
 *
 * Two regexes in two packages agreeing by luck is how that breaks silently, so
 * the writer and the reader share one definition.
 */
export const logGapMarker = (omittedLines: number): string =>
  `··· ${omittedLines.toLocaleString('en-US')} lines omitted — open the run on GitHub for the full log ···`;

/**
 * Whether a log line is that marker.
 *
 * Matched on the sentinel rule rather than the exact sentence: the marker is
 * the only line in a log that carries no `job<TAB>step<TAB>` prefix *and*
 * opens with the ellipsis run, so the wording can change without the reader
 * losing the boundary.
 */
export const isLogGapMarker = (line: string): boolean =>
  line.startsWith('··· ') && line.endsWith(' ···') && !line.includes('\t');

/**
 * An issue listing.
 *
 * `disabled` is its own field rather than an `error` string because "this
 * repository has issues turned off" is a permanent, correct answer that the
 * sidebar should state calmly and the dashboard should use to drop its Issues
 * widget entirely — while `error` means "something went wrong, try again".
 * Collapsing the two would put a red failure card on a repo that is behaving
 * exactly as its owner configured it.
 */
export const ForgeIssuesResultSchema = z.object({
  cli: ForgeCliStatusSchema,
  issues: z.array(ForgeIssueSchema).default([]),
  disabled: z.boolean().default(false),
  error: z.string().nullable().default(null),
});
export type ForgeIssuesResult = z.infer<typeof ForgeIssuesResultSchema>;

/**
 * One issue's detail — the row the list already renders, plus the body a list
 * of a hundred issues never carries. Mirrors `ForgePullDetailSchema`'s own
 * `{ pull, body, … }` shape; an issue's detail needs nothing else `gh issue
 * view` offers (no head/base shas, no mergeability, no commit sample — those
 * are pull-request-only concepts).
 */
export const ForgeIssueDetailSchema = z.object({
  issue: ForgeIssueSchema,
  /** Markdown. Empty when the author left it blank. */
  body: z.string().default(''),
});
export type ForgeIssueDetail = z.infer<typeof ForgeIssueDetailSchema>;

/**
 * One issue's metadata. `issue` is null whenever `error` is set, and vice
 * versa — named `issue`, not `detail`, per this phase's own recorded
 * envelope shape: `gh issue view` has no ProjectV2-style scope-failure mode
 * to distinguish, so this stays the plain two-outcome result every other
 * `gh <noun> view` call in this contract uses.
 */
export const ForgeIssueDetailResultSchema = z.object({
  cli: ForgeCliStatusSchema,
  issue: ForgeIssueDetailSchema.nullable().default(null),
  error: z.string().nullable().default(null),
});
export type ForgeIssueDetailResult = z.infer<typeof ForgeIssueDetailResultSchema>;

/** A run's job tree. `detail` is null whenever `error` is set, and vice versa. */
export const ForgeRunDetailResultSchema = z.object({
  cli: ForgeCliStatusSchema,
  detail: ForgeRunDetailSchema.nullable().default(null),
  error: z.string().nullable().default(null),
});
export type ForgeRunDetailResult = z.infer<typeof ForgeRunDetailResultSchema>;

/**
 * A run's log.
 *
 * `log` is null for the honest and common case of a run that has not finished:
 * GitHub does not serve logs for an in-flight run, and `gh` says so on stderr.
 * That is a "not yet", not a failure, so it arrives as a null log with a null
 * error and a `pending` flag rather than as a red card.
 */
export const ForgeRunLogResultSchema = z.object({
  cli: ForgeCliStatusSchema,
  log: ForgeRunLogSchema.nullable().default(null),
  /** The run is still going, so there is no log to serve yet. */
  pending: z.boolean().default(false),
  error: z.string().nullable().default(null),
});
export type ForgeRunLogResult = z.infer<typeof ForgeRunLogResultSchema>;

/** The repo's workflow definitions — fetched only to resolve a file path. */
export const ForgeWorkflowsResultSchema = z.object({
  cli: ForgeCliStatusSchema,
  workflows: z.array(ForgeWorkflowSchema).default([]),
  error: z.string().nullable().default(null),
});
export type ForgeWorkflowsResult = z.infer<typeof ForgeWorkflowsResultSchema>;

/*
  ─── Pull-request detail (Phase 20 Theme C) ────────────────────────────────

  Everything below serves ONE opened pull request, and none of it is on the
  path that renders the sidebar's list. That separation is the whole design:
  a PR's body, its diff and its conversation are three payloads that dwarf the
  listing row they hang off, and folding any of them into `ForgePull` would
  make expanding the Reviews section fetch every open PR's patch.
*/

/**
 * What a submitted review said.
 *
 * `PENDING` is deliberately absent: a pending review is an unsubmitted draft
 * visible only to its author, and giving the renderer an arm for it would mean
 * drawing a verdict nobody has published.
 */
export const ForgeReviewStateSchema = z.enum([
  'APPROVED',
  'CHANGES_REQUESTED',
  'COMMENTED',
  'DISMISSED',
]);
export type ForgeReviewState = z.infer<typeof ForgeReviewStateSchema>;

/**
 * One entry in a pull request's top-level conversation.
 *
 * Two sources, one shape. GitHub keeps discussion comments and review
 * submissions in different collections — `issues/{n}/comments` and
 * `pulls/{n}/reviews` — but they interleave in one chronological thread on the
 * PR page, and the reasoning attached to an "approved" is the half a reader
 * most wants. Merging them here rather than in the renderer means the
 * Conversation tab sorts one list instead of reconciling two.
 *
 * `kind` is what keeps them distinguishable: a review carries a verdict pill
 * and a comment does not, and a discriminator is cheaper than inferring it
 * from whether `reviewState` happens to be set.
 */
export const ForgeCommentKindSchema = z.enum(['comment', 'review']);
export type ForgeCommentKind = z.infer<typeof ForgeCommentKindSchema>;

export const ForgeCommentSchema = z.object({
  /** The forge's own id, as a string — the same 2^53 caution as run ids. */
  id: z.string(),
  kind: ForgeCommentKindSchema,
  /** Login of whoever wrote it. Empty string when the forge withholds it. */
  author: z.string().default(''),
  /** Markdown, as authored. Rendered, never trusted as HTML. */
  body: z.string().default(''),
  /** ISO 8601, and the only thing the merged thread sorts on. */
  createdAt: z.string(),
  url: z.string().default(''),
  /** Set only when `kind` is `review` — a discussion comment has no verdict. */
  reviewState: ForgeReviewStateSchema.nullable().default(null),
});
export type ForgeComment = z.infer<typeof ForgeCommentSchema>;

/**
 * One pull request, opened.
 *
 * Wraps `ForgePull` rather than extending it so the listing shape stays the
 * single definition of what a row knows: a field that belongs on both would
 * otherwise have to be added twice and could drift once.
 */
export const ForgePullDetailSchema = z.object({
  /** The same row the list renders, so the detail header needs no second parse. */
  pull: ForgePullSchema,
  /** The PR description, as markdown. Empty when the author left it blank. */
  body: z.string().default(''),
  /**
   * Full 40-char sha of the PR's head.
   *
   * Load-bearing for the Checks tab: a PR's runs are found by matching this
   * against `ForgeRun.headSha` in the run listing the app already caches,
   * which is why the tab costs no third subprocess.
   */
  headSha: z.string().nullable().default(null),
  /**
   * Full 40-char sha of the PR's base commit.
   * Required for image diffs and base-relative comparisons.
   */
  baseSha: z.string().nullable().default(null),
  /** The branch being merged into. */

  baseBranch: z.string().default(''),
  /**
   * The PR's size. `null` is "this forge did not say" — Azure DevOps and
   * Bitbucket leave line counts off the PR resource, and GitLab's come from a
   * diff fetch that can fail — which the header leaves out rather than print
   * as `+0 −0`, a PR that changed nothing.
   */
  additions: z.number().int().nonnegative().nullable().default(null),
  deletions: z.number().int().nonnegative().nullable().default(null),
  changedFiles: z.number().int().nonnegative().nullable().default(null),
  createdAt: z.string().nullable().default(null),
  updatedAt: z.string().nullable().default(null),
  /**
   * GitHub's mergeability word — `MERGEABLE`, `CONFLICTING`, `UNKNOWN` — kept
   * as sent rather than narrowed to a boolean. `UNKNOWN` means GitHub has not
   * finished computing it, which is a third answer and not a `false`.
   */
  mergeable: z.string().nullable().default(null),
  /**
   * How many commits the PR would bring in — the merge confirm's blast radius.
   *
   * Read from `gh pr view --json commits` rather than a local
   * `rev-list --count base..head`, which is what the destructive-op confirms
   * elsewhere in the app use. The difference is that those count commits in the
   * local object store; a pull request's head ref usually is not there at all —
   * nothing fetches a contributor's branch just because it opened a PR — and
   * `rev-list` against a missing ref reads as zero, which is the one number a
   * blast radius must never be wrong about.
   */
  commitCount: z.number().int().nonnegative().default(0),
  /**
   * The newest few of those commits, for the confirm dialog's sample list.
   *
   * Capped in main (see `PULL_COMMIT_SAMPLE`), not here: the full array `gh`
   * returns carries every commit's message and author, and shipping a
   * 200-commit PR's worth of that across IPC to render three lines would be the
   * whole payload for none of the value.
   */
  commits: z.array(z.object({ sha: z.string(), subject: z.string().default('') })).default([]),
  /**
   * Logins whose review has been requested and not yet given.
   *
   * Here rather than behind its own fetch because `gh pr view --json
   * reviewRequests` is one more field on a call the detail header already makes
   * — which is what lets Theme G's re-request picker offer real names without
   * spending a subprocess on a collaborator listing.
   */
  reviewRequests: z.array(z.string()).default([]),
});
export type ForgePullDetail = z.infer<typeof ForgePullDetailSchema>;

/**
 * A pull request's diff, already parsed into per-file hunks.
 *
 * Parsed in main by the same `diff-parser.ts` a `git diff` goes through — a PR
 * patch and a local one are the same unified format, and a second parser would
 * be a second set of edge cases to get the combined-diff and rename headers
 * wrong in.
 *
 * **Capped by bytes, and it says so.** `gh pr diff --patch` on a PR that
 * regenerated a lockfile is tens of megabytes; parsing that on the main
 * process would stall the window and shipping it would stall the renderer.
 * `truncated` plus `omittedFiles` is the same contract `ForgeRunLog` makes for
 * logs: a silently short answer is the one outcome this shape refuses to
 * produce.
 */
export const ForgePullFilesSchema = z.object({
  files: z.array(FileDiffSchema).default([]),
  /** True when the byte ceiling stopped the parse short of the whole patch. */
  truncated: z.boolean().default(false),
  /** How many files fell out. 0 when `truncated` is false. */
  omittedFiles: z.number().int().nonnegative().default(0),
  /** The whole patch's size in bytes, whatever was kept of it. */
  totalBytes: z.number().int().nonnegative().default(0),
});
export type ForgePullFiles = z.infer<typeof ForgePullFilesSchema>;

/** One PR's metadata. `detail` is null whenever `error` is set, and vice versa. */
export const ForgePullDetailResultSchema = z.object({
  cli: ForgeCliStatusSchema,
  detail: ForgePullDetailSchema.nullable().default(null),
  error: z.string().nullable().default(null),
});
export type ForgePullDetailResult = z.infer<typeof ForgePullDetailResultSchema>;

/** One PR's parsed diff. */
export const ForgePullFilesResultSchema = z.object({
  cli: ForgeCliStatusSchema,
  files: ForgePullFilesSchema.nullable().default(null),
  error: z.string().nullable().default(null),
});
export type ForgePullFilesResult = z.infer<typeof ForgePullFilesResultSchema>;

/**
 * One PR's conversation, newest last.
 *
 * An empty list is a normal answer — most pull requests are merged without a
 * word — so there is no `disabled`-style third state here to distinguish.
 */
export const ForgePullCommentsResultSchema = z.object({
  cli: ForgeCliStatusSchema,
  comments: z.array(ForgeCommentSchema).default([]),
  error: z.string().nullable().default(null),
});
export type ForgePullCommentsResult = z.infer<typeof ForgePullCommentsResultSchema>;

/**
 * One issue's conversation, newest last — `ForgeComment`, the exact shape
 * `ForgePullCommentsResultSchema` above uses, because GitHub models a PR's
 * conversation comments as issue comments on the issue-numbered REST route.
 * No `reviews` half here: reviews are a pull-request-only concept, which is
 * also why `issueComments` (`gh-cli.ts`) makes one API call where
 * `pullComments` makes two.
 */
export const ForgeIssueCommentsResultSchema = z.object({
  cli: ForgeCliStatusSchema,
  comments: z.array(ForgeCommentSchema).default([]),
  error: z.string().nullable().default(null),
});
export type ForgeIssueCommentsResult = z.infer<typeof ForgeIssueCommentsResultSchema>;

/**
 * The byte ceiling main applies to a PR patch before parsing it.
 *
 * Two megabytes is roughly a 25k-line patch — larger than any review a person
 * reads in one sitting, and small enough that parsing it is a few tens of
 * milliseconds rather than a stalled window.
 */
export const PULL_PATCH_BYTE_CAP = 2 * 1024 * 1024;

/**
 * How many of a PR's commits travel to the renderer for the merge confirm.
 *
 * Five, because the dialog lists a sample and then says "and N more" — the count
 * is the number that matters, and the sample only has to make the count
 * concrete enough to recognise.
 */
export const PULL_COMMIT_SAMPLE = 5;

/*
  ─── Inline review threads (Phase 20 Theme E) ──────────────────────────────

  A pull request's *inline* discussion — the comments hanging off a line of the
  diff, as opposed to the top-level conversation `ForgeComment` models. They are
  a separate contract because they answer a different question: a
  `ForgeComment` asks "what has been said about this PR", a thread asks "what
  has been said about THIS LINE", and only the second one needs an anchor,
  a resolved flag and a stable id to resolve against.

  **Read through GraphQL, not REST.** The REST `pulls/{n}/comments` collection
  returns review comments as a flat list chained by `in_reply_to_id`, with no
  thread object and — the decisive gap — no resolved state at all. GitHub
  exposes `isResolved` only on `PullRequestReviewThread`, and resolving one
  takes that thread's node id. So the source has to be `reviewThreads`, which
  also arrives already grouped and saves reconstructing the reply chains here.
*/

/**
 * Which side of the diff a thread hangs off.
 *
 * `LEFT` is in the contract but not in this version's write path: commenting on
 * a deleted line needs a second position mapping, and v1 is scoped to
 * right-side (added/context) lines. It is still *read*, because a thread
 * somebody else left on a deleted line exists whether this app can create one
 * or not, and dropping it would hide real discussion.
 */
export const ForgeThreadSideSchema = z.enum(['RIGHT', 'LEFT']);
export type ForgeThreadSide = z.infer<typeof ForgeThreadSideSchema>;

/**
 * One comment inside an inline thread.
 *
 * Two ids, and both are load-bearing. `id` is the GraphQL node id, which is
 * what the resolve mutation and any future GraphQL write take. `databaseId` is
 * the REST integer, and it is the *only* thing that can be used to reply: the
 * reply endpoint is `POST pulls/{n}/comments/{comment_id}/replies`, which takes
 * the REST id, and there is no GraphQL mutation for adding a reply to a thread.
 * A shape carrying only one of them can either resolve or reply, never both.
 */
export const ForgeReviewCommentSchema = z.object({
  /** GraphQL node id, e.g. `PRRC_kwDO…`. */
  id: z.string(),
  /** The REST integer id as a string — null when the forge withheld it. */
  databaseId: z.string().nullable().default(null),
  /** Login of whoever wrote it. Empty string when the forge withholds it. */
  author: z.string().default(''),
  /** Markdown, as authored. Rendered, never trusted as HTML. */
  body: z.string().default(''),
  createdAt: z.string(),
  url: z.string().default(''),
  /**
   * The unified-diff excerpt the comment was written against — GitHub's
   * `diffHunk`: an `@@ -a,b +c,d @@` header followed by the hunk's lines, ending
   * at the commented line. It is what lets the Conversation tab show the code a
   * thread is about without fetching the patch, and it survives the rewrite
   * that makes a thread outdated. Empty when the forge does not provide one.
   */
  diffHunk: z.string().default(''),
  /**
   * The REST id of the review submission this comment was posted in, as a
   * string — the same id a `kind: 'review'` `ForgeComment` carries, so the
   * Conversation tab can nest a review's threads under its verdict the way
   * github.com does. Null when the forge has no review object to point at.
   */
  reviewId: z.string().nullable().default(null),
});
export type ForgeReviewComment = z.infer<typeof ForgeReviewCommentSchema>;

/**
 * One inline thread: an anchor into the diff, plus its comments in order.
 *
 * **Three fields for one position, because a thread can lose its anchor.**
 * `line` is where the thread sits in the diff *as it stands now*, and GitHub
 * returns it as null once the line no longer exists there — after a force-push,
 * or once a later commit rewrote the hunk. `originalLine` is where it was
 * written and survives that. `startLine` is set only on a multi-line thread.
 * Collapsing the three into one number is how a comment ends up pinned to
 * unrelated code: confidently wrong, and in the direction that looks normal.
 *
 * `outdated` and `fileLevel` are the two reasons a thread has no line to render
 * against, and they are separate flags because they are separate facts — an
 * outdated thread had an anchor and lost it, a file-level thread never had one.
 * Both route to the same collapsed group above the diff, which states the path
 * and the original line as text rather than anchoring to a row it no longer
 * describes.
 */
export const ForgeReviewThreadSchema = z.object({
  /**
   * The thread's GraphQL node id.
   *
   * Not decoration: `resolveReviewThread` / `unresolveReviewThread` take
   * exactly this, and it is the reason the whole payload comes from GraphQL.
   */
  id: z.string(),
  /** Repo-relative path of the file the thread hangs off. */
  path: z.string(),
  /** Where the thread sits in the current diff, or null once it no longer does. */
  line: z.number().int().positive().nullable().default(null),
  /** Where it was written. Survives the rewrite that nulls `line`. */
  originalLine: z.number().int().positive().nullable().default(null),
  /** First line of a multi-line thread; null for the single-line case. */
  startLine: z.number().int().positive().nullable().default(null),
  side: ForgeThreadSideSchema.default('RIGHT'),
  resolved: z.boolean().default(false),
  /** The anchor no longer exists in the diff — see the note above. */
  outdated: z.boolean().default(false),
  /** GitHub's `subjectType: FILE` — a comment on the file, not on any line. */
  fileLevel: z.boolean().default(false),
  /** Oldest first, as GraphQL returns them. An empty thread is dropped in main. */
  comments: z.array(ForgeReviewCommentSchema).default([]),
});
export type ForgeReviewThread = z.infer<typeof ForgeReviewThreadSchema>;

/**
 * One PR's inline threads.
 *
 * Its own envelope on its own channel rather than a widening of
 * `ForgePullCommentsResult`, for the reason Theme C gave when it split
 * `pull-detail` out instead of growing `listPulls`: the conversation is read on
 * the Conversation tab and the threads on the Files tab, and a combined channel
 * would make each tab fetch the other's payload. An empty list is a normal
 * answer — most pull requests carry no inline discussion at all.
 */
export const ForgePullThreadsResultSchema = z.object({
  cli: ForgeCliStatusSchema,
  threads: z.array(ForgeReviewThreadSchema).default([]),
  error: z.string().nullable().default(null),
});
export type ForgePullThreadsResult = z.infer<typeof ForgePullThreadsResultSchema>;

/*
  ─── Review write actions (Phase 20 Themes F and G) ────────────────────────

  The one deliberate write surface in this contract, and the reason `gh-cli.ts`
  has a sibling: everything above is a listing that a stale cache can only
  render wrongly, while everything below changes state on someone else's
  server. Keeping the two apart in the contract is what makes the write surface
  auditable in one place — six actions, all of them about reviewing a pull
  request, none of them about creating, labelling or configuring one.
*/

/**
 * What submitting a review says.
 *
 * GitHub's own three verbs, spelled as its API spells them. `PENDING` is absent
 * for the same reason `ForgeReviewState` omits it: an unsubmitted draft is not
 * an outcome this app can produce, since `gh pr review` submits.
 */
export const ForgeReviewEventSchema = z.enum(['APPROVE', 'REQUEST_CHANGES', 'COMMENT']);
export type ForgeReviewEvent = z.infer<typeof ForgeReviewEventSchema>;

/** The three shapes a merge can take, as `gh pr merge`'s own flags name them. */
export const ForgeMergeMethodSchema = z.enum(['merge', 'squash', 'rebase']);
export type ForgeMergeMethod = z.infer<typeof ForgeMergeMethodSchema>;

/**
 * What a forge *write* answers with.
 *
 * A result, never a rejection — the same rule every read envelope in this file
 * follows, and the same one `GitOpResult` follows for git writes: a failed
 * approve is a sentence the UI renders, not an exception that unmounts the
 * pane. `error` carries `gh`'s own text via `describeFailure`, because "the
 * head sha is out of date" is actionable and "something went wrong" is not.
 *
 * `cli` rides along so a signed-out machine reports "run gh auth login"
 * rather than a write that silently did nothing.
 */
export const ForgeWriteResultSchema = z.object({
  ok: z.boolean(),
  cli: ForgeCliStatusSchema,
  error: z.string().nullable().default(null),
});
export type ForgeWriteResult = z.infer<typeof ForgeWriteResultSchema>;

// --- issue and dependency-link CRUD (Phase 95 Theme D) ----------------------

/**
 * What `createIssue` answers with — `ForgeWriteResult`'s own shape is not
 * enough here, the same reason `ForgeProjectWriteResultSchema` is not reused
 * for a project *create*: a create has a resource to hand back (the number, id
 * and url the caller needs to navigate to or link against), and folding that
 * onto a boolean-`ok` envelope would mean a second round trip just to read
 * back what this call already produced. `ForgeAdapter.createIssue` is
 * implemented by reading the issue back through the adapter's own
 * `issueDetail` immediately after a successful write, so every provider
 * returns the exact same `ForgeIssue` shape a listing would.
 */
export const ForgeIssueCreateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), cli: ForgeCliStatusSchema, issue: ForgeIssueSchema }),
  z.object({ ok: z.literal(false), cli: ForgeCliStatusSchema, error: z.string().nullable().default(null) }),
]);
export type ForgeIssueCreateResult = z.infer<typeof ForgeIssueCreateResultSchema>;

/** A field edit on an existing issue. Every field is optional — an absent one
 *  is left unchanged, matching `gh api --method PATCH`'s own partial-update
 *  semantics rather than requiring the caller to resend the whole issue.
 *  `milestone: null` (present, explicitly null) clears it; `undefined`
 *  (absent) leaves it alone — the same three-state convention
 *  `ForgeProjectItemContentSchema`'s siblings use for "unset" vs "empty". */
export const ForgeIssueEditInputSchema = z.object({
  title: z.string().min(1).optional(),
  body: z.string().optional(),
  labels: z.array(z.string()).optional(),
  assignees: z.array(z.string()).optional(),
  milestone: z.string().min(1).nullable().optional(),
});
export type ForgeIssueEditInput = z.infer<typeof ForgeIssueEditInputSchema>;

/**
 * The two dependency relations Phase 75 already reads (`blockedBy`,
 * `subIssues` — see `forge-graph.ts`) and Theme D is the first to write.
 * `blocks`/`parent` are deliberately absent, matching `resolveForgeGraph`'s
 * own note that the inverse relation is never consumed.
 */
export const ForgeLinkKindSchema = z.enum(['blockedBy', 'subIssue']);
export type ForgeLinkKind = z.infer<typeof ForgeLinkKindSchema>;

/**
 * What `linkIssues`/`unlinkIssues` answer with — `ForgeWriteResult` plus one
 * field: which mechanism actually carried the edge. `via: 'api'` is a real
 * provider-native relation (GitHub's `addSubIssue`/blocked-by mutations);
 * `via: 'body'` is the text-fallback `Blocked by #N` line
 * `parseBlockerRefs` (`forge-graph.ts`) already parses on every provider that
 * has no native dependency link. Optional, and absent on a failed write —
 * nothing was written, so nothing carried it.
 */
export const ForgeLinkWriteResultSchema = ForgeWriteResultSchema.extend({
  via: z.enum(['api', 'body']).optional(),
});
export type ForgeLinkWriteResult = z.infer<typeof ForgeLinkWriteResultSchema>;
