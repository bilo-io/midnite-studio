import type {
  ForgeChecksRollup,
  ForgeComment,
  ForgeIssue,
  ForgePull,
  ForgeRun,
  ForgeRunConclusion,
  ForgeRunStatus,
} from '@midnite/studio-shared';

/**
 * Pure mappers from Forgejo's Gitea-compatible `/api/v1` payloads onto this app's
 * GitHub-shaped schemas (Phase 90's rule: GitHub's vocabulary stays canonical).
 * The input is attacker-shaped JSON, so every field is read defensively.
 */
type Json = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const nstr = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Json | null => (typeof v === 'object' && v !== null ? (v as Json) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const login = (v: unknown): string => str(obj(v)?.['login']);
const idString = (v: unknown): string => (typeof v === 'number' || typeof v === 'string' ? String(v) : '');

/** Gitea has no draft flag on the wire; the convention is a `WIP:`/`[WIP]`/`Draft:` title prefix. */
export function isDraftTitle(title: string): boolean {
  return /^\s*(\[?(wip|draft)\]?\s*:?\s)/i.test(title);
}

export function mapPull(raw: Json, checks: ForgeChecksRollup | null = null): ForgePull {
  const title = str(raw['title']);
  const merged = raw['merged'] === true || nstr(raw['merged_at']) !== null;
  const state = merged ? 'merged' : str(raw['state']) === 'closed' ? 'closed' : 'open';
  return {
    id: idString(raw['id']),
    number: num(raw['number']) ?? 1,
    title,
    state,
    isDraft: raw['draft'] === true || isDraftTitle(title),
    reviewDecision: null,
    checks,
    headBranch: str(obj(raw['head'])?.['ref']),
    author: login(raw['user']),
    url: str(raw['html_url']),
    mergedAt: nstr(raw['merged_at']),
    closedAt: nstr(raw['closed_at']),
    commentCount: Math.max(0, num(raw['comments']) ?? 0),
  };
}

export function mapIssue(raw: Json): ForgeIssue {
  const milestone = obj(raw['milestone']);
  return {
    id: idString(raw['id']),
    number: num(raw['number']) ?? 1,
    title: str(raw['title']),
    state: str(raw['state']) === 'closed' ? 'closed' : 'open',
    author: login(raw['user']),
    labels: arr(raw['labels']).map((l) => ({ name: str(obj(l)?.['name']), color: str(obj(l)?.['color']) })),
    assignees: arr(raw['assignees']).map(login).filter((l) => l.length > 0),
    updatedAt: str(raw['updated_at']),
    createdAt: nstr(raw['created_at']),
    url: str(raw['html_url']),
    milestone: milestone ? { title: str(milestone['title']) } : null,
  };
}

export function mapComment(raw: Json): ForgeComment {
  return {
    id: idString(raw['id']),
    kind: 'comment',
    author: login(raw['user']),
    body: str(raw['body']),
    createdAt: str(raw['created_at']),
    url: str(raw['html_url']),
    reviewState: null,
  };
}

// --- checks -----------------------------------------------------------------

/** A commit status' `state` onto a run's status/conclusion pair. */
export function mapStatusState(state: unknown): { status: ForgeRunStatus; conclusion: ForgeRunConclusion | null } {
  switch (state) {
    case 'success':
      return { status: 'completed', conclusion: 'success' };
    case 'failure':
    case 'error':
      return { status: 'completed', conclusion: 'failure' };
    case 'warning':
      return { status: 'completed', conclusion: 'neutral' };
    default:
      return { status: 'pending', conclusion: null };
  }
}

/** One commit status becomes one run, so a repo's CI shows up in the same list GitHub's does. */
export function mapCommitStatus(raw: Json, sha: string): ForgeRun {
  const { status, conclusion } = mapStatusState(raw['status'] ?? raw['state']);
  const context = str(raw['context']) || 'status';
  return {
    id: `status:${sha}:${idString(raw['id']) || context}`,
    name: context,
    status,
    conclusion,
    headBranch: null,
    headSha: sha,
    createdAt: str(raw['created_at']),
    url: str(raw['target_url']),
    event: null,
    workflowId: null,
    workflowName: context,
    startedAt: nstr(raw['created_at']),
    updatedAt: nstr(raw['updated_at']),
    displayTitle: nstr(raw['description']),
    number: null,
    attempt: null,
  };
}

/** A Forgejo Actions task (`/actions/tasks`) onto a run. */
export function mapActionTask(raw: Json): ForgeRun {
  let status: ForgeRunStatus = 'completed';
  let conclusion: ForgeRunConclusion | null = null;
  switch (raw['status']) {
    case 'success':
      conclusion = 'success';
      break;
    case 'failure':
      conclusion = 'failure';
      break;
    case 'cancelled':
      conclusion = 'cancelled';
      break;
    case 'skipped':
      conclusion = 'skipped';
      break;
    case 'running':
      status = 'in_progress';
      break;
    case 'waiting':
      status = 'queued';
      break;
    default:
      status = 'waiting';
  }
  return {
    id: idString(raw['id']),
    name: str(raw['name']),
    status,
    conclusion,
    headBranch: nstr(raw['head_branch']),
    headSha: nstr(raw['head_sha']),
    createdAt: str(raw['created_at']),
    url: str(raw['url']),
    event: nstr(raw['event']),
    workflowId: null,
    workflowName: nstr(raw['name']),
    startedAt: nstr(raw['run_started_at']),
    updatedAt: nstr(raw['updated_at']),
    displayTitle: nstr(raw['display_title']),
    number: num(raw['run_number']),
    attempt: null,
  };
}

/** The combined-status `state` onto a PR's checks rollup. No statuses at all is `null`, not passing. */
export function rollupChecks(combined: Json | null): ForgeChecksRollup | null {
  if (!combined || arr(combined['statuses']).length === 0) return null;
  switch (combined['state']) {
    case 'success':
      return 'passing';
    case 'failure':
    case 'error':
      return 'failing';
    default:
      return 'pending';
  }
}
