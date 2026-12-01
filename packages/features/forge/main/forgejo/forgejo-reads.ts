import { parseMultiFileDiff } from '@midnite/studio-git-engine';
import {
  DIFF_DEFAULT_CONTEXT,
  PULL_COMMIT_SAMPLE,
  PULL_PATCH_BYTE_CAP,
  type Forge,
  type ForgeAccount,
  type ForgeIssueCommentsResult,
  type ForgeIssueDetailResult,
  type ForgeIssuesResult,
  type ForgePullCommentsResult,
  type ForgePullDetailResult,
  type ForgePullFilesResult,
  type ForgePullScope,
  type ForgePullsResult,
  type ForgePullThreadsResult,
  type ForgeRunDetailResult,
  type ForgeRunLogResult,
  type ForgeRunsResult,
  type ForgeWorkflowsResult,
} from '@midnite/studio-shared';

import { capPatch, stripPatchPreamble } from '../github/gh-cli';
import { forgejoCliStatus, forgejoPaginate, forgejoRequest, repoPath } from './forgejo-client';
import { mapActionTask, mapComment, mapCommitStatus, mapIssue, mapPull, rollupChecks } from './forgejo-map';

/**
 * The read half of the Forgejo adapter. Each function resolves through
 * `forgejoRequest`, so a missing or rejected account reports the honest
 * `not-authenticated` rather than a raw 401.
 */

type Json = Record<string, unknown>;

const unsupported = (what: string): string => `${what} is not supported for Forgejo yet.`;

// --- checks -------------------------------------------------------------------

/** `GET /commits/{sha}/status` — the combined status and its per-context rows. */
async function commitStatus(forge: Forge, account: ForgeAccount | null, sha: string) {
  return forgejoRequest<Json>(forge, account, 'GET', repoPath(forge, `/commits/${encodeURIComponent(sha)}/status`));
}

export async function listRuns(
  forge: Forge,
  account: ForgeAccount | null,
  options: { limit: number; branch?: string; workflow?: string },
): Promise<ForgeRunsResult> {
  const result = await forgejoPaginate<Json>(forge, account, repoPath(forge, '/actions/tasks'), {}, options.limit);
  if (!result.ok) {
    // Forgejo Actions off, or an older instance: no runs, not an error the UI must shout about.
    if (result.status === 404) return { cli: result.cli, runs: [], error: null };
    return { cli: result.cli, runs: [], error: result.error };
  }
  let runs = result.data.map(mapActionTask);
  if (options.branch) runs = runs.filter((r) => r.headBranch === options.branch);
  return { cli: result.cli, runs, error: null };
}

export async function listRunsForCommit(
  forge: Forge,
  account: ForgeAccount | null,
  sha: string,
): Promise<ForgeRunsResult> {
  const result = await commitStatus(forge, account, sha);
  if (!result.ok) return { cli: result.cli, runs: [], error: result.error };
  const statuses = Array.isArray(result.data['statuses']) ? (result.data['statuses'] as Json[]) : [];
  return { cli: result.cli, runs: statuses.map((s) => mapCommitStatus(s, sha)), error: null };
}

export async function runDetail(forge: Forge, account: ForgeAccount | null): Promise<ForgeRunDetailResult> {
  void forge;
  return { cli: await forgejoCliStatus(account), detail: null, error: unsupported('Run detail') };
}

export async function runLog(forge: Forge, account: ForgeAccount | null): Promise<ForgeRunLogResult> {
  void forge;
  return { cli: await forgejoCliStatus(account), log: null, pending: false, error: unsupported('Run logs') };
}

export async function listWorkflows(forge: Forge, account: ForgeAccount | null): Promise<ForgeWorkflowsResult> {
  void forge;
  return { cli: await forgejoCliStatus(account), workflows: [], error: null };
}

// --- pull requests --------------------------------------------------------------

export async function listPulls(
  forge: Forge,
  account: ForgeAccount | null,
  options: { limit: number; state: 'open' | 'closed' | 'merged' | 'all'; scope?: ForgePullScope },
): Promise<ForgePullsResult> {
  // Gitea knows `open`/`closed`/`all`; a merged PR is a closed one, so `merged` and `closed`
  // both over-fetch `closed` and are narrowed here, as the other HTTP adapters do.
  const apiState = options.state === 'open' ? 'open' : options.state === 'all' ? 'all' : 'closed';
  const result = await forgejoPaginate<Json>(
    forge,
    account,
    repoPath(forge, '/pulls'),
    { state: apiState, sort: 'recentupdate' },
    options.state === 'open' || options.state === 'all' ? options.limit : options.limit * 2,
  );
  if (!result.ok) return { cli: result.cli, pulls: [], error: result.error };

  let rows = result.data;
  if (options.scope === 'mine' && account) rows = rows.filter((r) => mapPull(r).author === account.login);
  if (options.scope === 'review-requested' && account) {
    rows = rows.filter((r) =>
      (Array.isArray(r['requested_reviewers']) ? (r['requested_reviewers'] as Json[]) : []).some(
        (u) => u['login'] === account.login,
      ),
    );
  }
  let pulls = await Promise.all(
    rows.map(async (row) => {
      const sha = typeof (row['head'] as Json | undefined)?.['sha'] === 'string' ? ((row['head'] as Json)['sha'] as string) : '';
      const status = sha ? await commitStatus(forge, account, sha) : null;
      return mapPull(row, status && status.ok ? rollupChecks(status.data) : null);
    }),
  );
  if (options.state === 'merged') pulls = pulls.filter((p) => p.state === 'merged');
  if (options.state === 'closed') pulls = pulls.filter((p) => p.state === 'closed');
  return { cli: result.cli, pulls: pulls.slice(0, options.limit), error: null };
}

export async function pullDetail(
  forge: Forge,
  account: ForgeAccount | null,
  number: number,
): Promise<ForgePullDetailResult> {
  const result = await forgejoRequest<Json>(forge, account, 'GET', repoPath(forge, `/pulls/${number}`));
  if (!result.ok) return { cli: result.cli, detail: null, error: result.error };
  const raw = result.data;
  const head = (raw['head'] ?? {}) as Json;
  const base = (raw['base'] ?? {}) as Json;
  const headSha = typeof head['sha'] === 'string' ? head['sha'] : null;

  const status = headSha ? await commitStatus(forge, account, headSha) : null;
  const commits = await forgejoRequest<Json[]>(forge, account, 'GET', repoPath(forge, `/pulls/${number}/commits`), {
    query: { limit: PULL_COMMIT_SAMPLE },
  });
  const commitRows = commits.ok && Array.isArray(commits.data) ? commits.data : [];

  const count = (key: string): number | null => (typeof raw[key] === 'number' ? (raw[key] as number) : null);
  const reviewers = Array.isArray(raw['requested_reviewers']) ? (raw['requested_reviewers'] as Json[]) : [];
  return {
    cli: result.cli,
    detail: {
      pull: mapPull(raw, status && status.ok ? rollupChecks(status.data) : null),
      body: typeof raw['body'] === 'string' ? raw['body'] : '',
      headSha,
      baseSha: typeof base['sha'] === 'string' ? base['sha'] : null,
      baseBranch: typeof base['ref'] === 'string' ? base['ref'] : '',
      additions: count('additions'),
      deletions: count('deletions'),
      changedFiles: count('changed_files'),
      createdAt: typeof raw['created_at'] === 'string' ? raw['created_at'] : null,
      updatedAt: typeof raw['updated_at'] === 'string' ? raw['updated_at'] : null,
      mergeable: typeof raw['mergeable'] === 'boolean' ? (raw['mergeable'] ? 'MERGEABLE' : 'CONFLICTING') : null,
      // The sampled page's length, not the total: Merge is unsupported here, so no blast-radius
      // dialog reads it yet. Read `X-Total-Count` before wiring `mergePull`.
      commitCount: commitRows.length,
      commits: commitRows.slice(0, PULL_COMMIT_SAMPLE).map((c) => ({
        sha: typeof c['sha'] === 'string' ? c['sha'] : '',
        subject: String(((c['commit'] as Json | undefined)?.['message'] as string | undefined) ?? '').split('\n')[0] ?? '',
      })),
      reviewRequests: reviewers.map((u) => (typeof u['login'] === 'string' ? u['login'] : '')).filter(Boolean),
    },
    error: null,
  };
}

/** `GET /pulls/{n}.diff` is a raw unified diff — the same parser Bitbucket's `/diff` feeds. */
export async function pullFiles(
  forge: Forge,
  account: ForgeAccount | null,
  number: number,
): Promise<ForgePullFilesResult> {
  const result = await forgejoRequest<string>(forge, account, 'GET', repoPath(forge, `/pulls/${number}.diff`), {
    responseType: 'text',
  });
  if (!result.ok) return { cli: result.cli, files: null, error: result.error };
  const capped = capPatch(stripPatchPreamble(result.data), PULL_PATCH_BYTE_CAP);
  const files = parseMultiFileDiff(capped.patch, { contextLines: DIFF_DEFAULT_CONTEXT, fallbackPath: `pull-${number}` });
  return {
    cli: result.cli,
    files: { files, truncated: capped.truncated, omittedFiles: capped.omittedFiles, totalBytes: capped.totalBytes },
    error: null,
  };
}

/** A PR's conversation is its issue's comments on Gitea — one endpoint serves both. */
export async function pullComments(
  forge: Forge,
  account: ForgeAccount | null,
  number: number,
): Promise<ForgePullCommentsResult> {
  const result = await forgejoPaginate<Json>(forge, account, repoPath(forge, `/issues/${number}/comments`), {}, 500);
  if (!result.ok) return { cli: result.cli, comments: [], error: result.error };
  return { cli: result.cli, comments: result.data.map(mapComment), error: null };
}

/** Inline review threads are not read yet — an honest empty list, not an error. */
export async function pullThreads(forge: Forge, account: ForgeAccount | null): Promise<ForgePullThreadsResult> {
  void forge;
  return { cli: await forgejoCliStatus(account), threads: [], error: null };
}

// --- issues ------------------------------------------------------------------------

export async function listIssues(
  forge: Forge,
  account: ForgeAccount | null,
  options: { limit: number; state: 'open' | 'closed' | 'all' },
): Promise<ForgeIssuesResult> {
  const result = await forgejoPaginate<Json>(
    forge,
    account,
    repoPath(forge, '/issues'),
    { type: 'issues', state: options.state },
    options.limit,
  );
  if (!result.ok) {
    // A repo with its tracker turned off 404s.
    if (result.status === 404) return { cli: result.cli, issues: [], disabled: true, error: null };
    return { cli: result.cli, issues: [], disabled: false, error: result.error };
  }
  return { cli: result.cli, issues: result.data.map(mapIssue), disabled: false, error: null };
}

export async function issueDetail(
  forge: Forge,
  account: ForgeAccount | null,
  number: number,
): Promise<ForgeIssueDetailResult> {
  const result = await forgejoRequest<Json>(forge, account, 'GET', repoPath(forge, `/issues/${number}`));
  if (!result.ok) return { cli: result.cli, issue: null, error: result.error };
  return {
    cli: result.cli,
    issue: { issue: mapIssue(result.data), body: typeof result.data['body'] === 'string' ? result.data['body'] : '' },
    error: null,
  };
}

export async function issueComments(
  forge: Forge,
  account: ForgeAccount | null,
  number: number,
): Promise<ForgeIssueCommentsResult> {
  const result = await forgejoPaginate<Json>(forge, account, repoPath(forge, `/issues/${number}/comments`), {}, 500);
  if (!result.ok) return { cli: result.cli, comments: [], error: result.error };
  return { cli: result.cli, comments: result.data.map(mapComment), error: null };
}
