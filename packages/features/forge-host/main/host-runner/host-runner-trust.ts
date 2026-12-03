/**
 * The host runner's trust gate (Phase 119 Theme L.3). A host job runs as a real macOS account on this Mac with no
 * container around it, so who may run code there is decided before a job is handed over, and the rule fails closed.
 *
 * Three layers, outermost first:
 *  1. Registration scope: the host runner is registered per trusted repository (a repo-scoped, ephemeral
 *     registration per job), so Forgejo never offers it a job from any other repository.
 *  2. Forgejo's own rule: a pull request from a fork (or an AGit one) by someone without write access waits for a
 *     maintainer's approval before any runner sees it.
 *  3. This decision, made by the dispatcher for every waiting macOS job before it is handed to the host runner. It
 *     is stricter than (2): a fork pull request is refused even once approved, because "Approve once" lets a
 *     stranger's code onto a non-container runner.
 *
 * Pure. The facts arrive from the forge's API through {@link parseHostRunFacts} and {@link parseCollaboratorPermission},
 * which turn anything they cannot read into `null`, and a `null` fact refuses the job.
 */

export type HostJobRefusal =
  | 'untrusted-repo'
  | 'not-a-host-job'
  | 'fork-pr'
  | 'not-collaborator'
  | 'awaiting-approval'
  | 'unverifiable';

export type HostJobFacts = {
  /** `owner/name` of the repository the run belongs to. */
  repo: string;
  /** The job's `runs-on` labels. */
  runsOn: readonly string[];
  /** The run's event (`push`, `pull_request`, …); `null` when the forge did not say. */
  event: string | null;
  /** Forgejo's `is_fork_pull_request` (AGit pull requests count as forks); `null` when absent. */
  forkPullRequest: boolean | null;
  /** The run still waits for a maintainer's approval (`need_approval` with no `approved_by`); `null` when absent. */
  awaitingApproval: boolean | null;
  /** The user whose action triggered the run; `null` when absent. */
  triggerUser: string | null;
  /** That user's permission on the repository; `null` when it could not be read. */
  triggerPermission: CollaboratorPermission | null;
};

export type CollaboratorPermission = 'owner' | 'admin' | 'write' | 'read' | 'none';

export type HostJobDecision = { run: true } | { run: false; reason: HostJobRefusal; message: string };

/** The repositories the admin marked trusted, compared case-insensitively as Forgejo does. */
export type HostTrustPolicy = { trustedRepos: readonly string[] };

/** Events whose code can come from a pull request's head, so the fork flag must be read, never assumed. */
const PULL_REQUEST_EVENTS = new Set(['pull_request', 'pull_request_target', 'pull_request_review', 'pull_request_review_comment']);
const WRITERS: ReadonlySet<CollaboratorPermission> = new Set(['owner', 'admin', 'write']);

const refuse = (reason: HostJobRefusal, message: string): HostJobDecision => ({ run: false, reason, message });

export function hostJobDecision(facts: HostJobFacts, policy: HostTrustPolicy, isHostJob: (runsOn: readonly string[]) => boolean): HostJobDecision {
  const repo = facts.repo.toLowerCase();
  if (!policy.trustedRepos.some((r) => r.toLowerCase() === repo))
    return refuse('untrusted-repo', `${facts.repo} is not trusted for host jobs: an admin marks a repository trusted before its macOS jobs run on this Mac.`);
  if (!isHostJob(facts.runsOn)) return refuse('not-a-host-job', `runs-on ${facts.runsOn.join(', ') || '(none)'} is not a host runner label.`);
  if (facts.event === null || facts.forkPullRequest === null || facts.awaitingApproval === null || facts.triggerUser === null)
    return refuse('unverifiable', 'The forge did not say who triggered this run or where its code came from, so it does not run on the host.');
  // A fork pull request never runs here, approved or not: its code is a stranger's.
  if (facts.forkPullRequest) return refuse('fork-pr', `A pull request from a fork does not run on the host runner, even once approved.`);
  if (facts.awaitingApproval) return refuse('awaiting-approval', 'The run is waiting for a maintainer’s approval on the forge.');
  if (facts.triggerPermission === null)
    return refuse('unverifiable', `Could not read ${facts.triggerUser}’s permission on ${facts.repo}.`);
  if (!WRITERS.has(facts.triggerPermission))
    return refuse('not-collaborator', `${facts.triggerUser} has ${facts.triggerPermission} access to ${facts.repo}; host jobs run only for collaborators with write access.`);
  // A same-repository pull request that got here is by someone who can push to the repository anyway.
  return { run: true };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/**
 * The trust facts of a run, from Forgejo's `GET /repos/{owner}/{repo}/actions/runs/{run_id}` (`ActionRun`: `event`,
 * `is_fork_pull_request`, `need_approval`, `approved_by`, `trigger_user.login`). A field that is missing or of the
 * wrong type reads as `null`, which refuses the job.
 */
export function parseHostRunFacts(body: unknown): Pick<HostJobFacts, 'event' | 'forkPullRequest' | 'awaitingApproval' | 'triggerUser'> {
  if (!isRecord(body)) return { event: null, forkPullRequest: null, awaitingApproval: null, triggerUser: null };
  const event = typeof body['event'] === 'string' && body['event'] !== '' ? body['event'] : null;
  const fork = typeof body['is_fork_pull_request'] === 'boolean' ? body['is_fork_pull_request'] : null;
  const need = typeof body['need_approval'] === 'boolean' ? body['need_approval'] : null;
  // `approved_by` is the approver's user id; 0 (or absent) means nobody has approved.
  const approvedBy = typeof body['approved_by'] === 'number' ? body['approved_by'] : 0;
  const user = isRecord(body['trigger_user']) && typeof body['trigger_user']['login'] === 'string' && body['trigger_user']['login'] !== '' ? body['trigger_user']['login'] : null;
  return {
    event,
    // A pull request event whose fork flag is missing cannot be cleared; any other event is not a pull request at all.
    forkPullRequest: fork ?? (event !== null && !PULL_REQUEST_EVENTS.has(event) ? false : null),
    awaitingApproval: need === null ? null : need && approvedBy <= 0,
    triggerUser: user,
  };
}

/**
 * A user's permission from `GET /repos/{owner}/{repo}/collaborators/{user}/permission` (`{ permission }`). A 404
 * (not a collaborator) is `none`; anything unreadable is `null`.
 */
export function parseCollaboratorPermission(status: number, body: unknown): CollaboratorPermission | null {
  if (status === 404) return 'none';
  if (status !== 200 || !isRecord(body)) return null;
  const p = body['permission'];
  return p === 'owner' || p === 'admin' || p === 'write' || p === 'read' || p === 'none' ? p : null;
}
