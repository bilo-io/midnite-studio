import type {
  Forge,
  ForgeAccount,
  ForgeCliStatus,
  ForgeIssueCreateResult,
  ForgeIssueEditInput,
  ForgeLinkWriteResult,
  ForgeProjectCreateResult,
  ForgeProjectWriteResult,
  ForgeWriteResult,
} from '@midnite/studio-shared';

import { forgejoCliStatus, forgejoRequest, repoPath } from './forgejo-client';
import { issueDetail } from './forgejo-reads';

/**
 * The write half of the Forgejo adapter — first slice: comments and the issue
 * CRUD every tracker has. Every other write the interface requires answers with
 * the normal error envelope (`ok: false` + a message), never a throw, and never a
 * guess at an endpoint this slice has not exercised.
 */

type Json = Record<string, unknown>;

function writeResult(
  result: { ok: true; cli: ForgeCliStatus } | { ok: false; cli: ForgeCliStatus; error: string | null },
): ForgeWriteResult {
  return result.ok ? { ok: true, cli: result.cli, error: null } : { ok: false, cli: result.cli, error: result.error };
}

export async function unsupportedWrite(account: ForgeAccount | null, what: string): Promise<ForgeWriteResult> {
  const cli = await forgejoCliStatus(account);
  if (cli.reason !== 'ready') return { ok: false, cli, error: null };
  return { ok: false, cli, error: `${what} is not supported for Forgejo yet.` };
}

export async function unsupportedProjectWrite(
  account: ForgeAccount | null,
  what = 'Project boards',
): Promise<ForgeProjectWriteResult & ForgeProjectCreateResult> {
  const cli = await forgejoCliStatus(account);
  return {
    ok: false,
    kind: 'error',
    message: cli.reason !== 'ready' ? 'Not authenticated.' : `${what} are not supported for Forgejo yet.`,
  };
}

/** A PR's conversation and an issue's comments share one endpoint on Gitea. */
export async function commentOn(
  forge: Forge,
  account: ForgeAccount | null,
  number: number,
  body: string,
): Promise<ForgeWriteResult> {
  return writeResult(
    await forgejoRequest(forge, account, 'POST', repoPath(forge, `/issues/${number}/comments`), { json: { body } }),
  );
}

export async function setIssueState(
  forge: Forge,
  account: ForgeAccount | null,
  number: number,
  state: 'open' | 'closed',
): Promise<ForgeWriteResult> {
  return writeResult(
    await forgejoRequest(forge, account, 'PATCH', repoPath(forge, `/issues/${number}`), { json: { state } }),
  );
}

export async function createIssue(
  forge: Forge,
  account: ForgeAccount | null,
  request: { title: string; body?: string; labels?: string[]; assignees?: string[]; milestone?: string },
): Promise<ForgeIssueCreateResult> {
  // Labels and milestones are addressed by id on Gitea, not by name; resolving them is a
  // follow-up, so they are not sent rather than sent wrong.
  const json: Json = { title: request.title, body: request.body ?? '' };
  if (request.assignees?.length) json['assignees'] = request.assignees;

  const created = await forgejoRequest<Json>(forge, account, 'POST', repoPath(forge, '/issues'), { json });
  if (!created.ok) return { ok: false, cli: created.cli, error: created.error };
  const number = created.data['number'];
  if (typeof number !== 'number') {
    return { ok: false, cli: created.cli, error: 'Issue created, but its number could not be read.' };
  }
  const detail = await issueDetail(forge, account, number);
  if (!detail.issue) {
    return { ok: false, cli: detail.cli, error: detail.error ?? 'Issue created, but could not be read back.' };
  }
  return { ok: true, cli: detail.cli, issue: detail.issue.issue };
}

export async function editIssue(
  forge: Forge,
  account: ForgeAccount | null,
  number: number,
  request: ForgeIssueEditInput,
): Promise<ForgeWriteResult> {
  const json: Json = {};
  if (request.title !== undefined) json['title'] = request.title;
  if (request.body !== undefined) json['body'] = request.body;
  if (request.assignees !== undefined) json['assignees'] = request.assignees;
  if (Object.keys(json).length === 0) return { ok: true, cli: await forgejoCliStatus(account), error: null };
  return writeResult(await forgejoRequest(forge, account, 'PATCH', repoPath(forge, `/issues/${number}`), { json }));
}

export async function deleteIssue(forge: Forge, account: ForgeAccount | null, number: number): Promise<ForgeWriteResult> {
  return writeResult(await forgejoRequest(forge, account, 'DELETE', repoPath(forge, `/issues/${number}`)));
}

export async function unsupportedLink(account: ForgeAccount | null): Promise<ForgeLinkWriteResult> {
  const cli = await forgejoCliStatus(account);
  if (cli.reason !== 'ready') return { ok: false, cli, error: null };
  return { ok: false, cli, error: 'Issue links are not supported for Forgejo yet.' };
}

/**
 * Create the empty repository `forge` names (Phase 119 Theme G's failover restore): under the account's own
 * user when the owner is that login, otherwise under the organisation the owner names (which must exist and
 * let the account create repos). Never `auto_init`: a restore only pushes into an empty repository.
 */
export async function createRepo(
  forge: Forge,
  account: ForgeAccount | null,
  options: { private: boolean; description?: string },
): Promise<ForgeWriteResult> {
  const own = account !== null && account.login.toLowerCase() === forge.owner.toLowerCase();
  const path = own ? '/user/repos' : `/orgs/${encodeURIComponent(forge.owner)}/repos`;
  const json: Json = { name: forge.repo, private: options.private, auto_init: false };
  if (options.description) json['description'] = options.description;
  return writeResult(await forgejoRequest(forge, account, 'POST', path, { json }));
}
