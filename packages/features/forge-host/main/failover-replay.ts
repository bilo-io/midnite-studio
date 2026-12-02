import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  FORGE_HOST_REPLAY_LOSSES,
  type Forge,
  type ForgeComment,
  type ForgeHostReplayReport,
  type ForgeIssue,
  type ForgeIssueCreateResult,
  type ForgeIssuesResult,
  type ForgeWriteResult,
} from '@midnite/studio-shared';

import { readManifest, verifyManifest } from './mirror-manifest';

/**
 * Metadata re-creation (Phase 119 Theme G): the issues and comments a mirror exported, written back through
 * a forge adapter's write operations — onto a new remote after a failover, or into the local forge (the
 * "replay metadata into Forgejo" item of Theme B). Best effort, and it says so: {@link FAILOVER_LOSSES} is
 * returned with every report, so no one reads a replay as a restore of the original.
 *
 * The adapter is a structural port (`forge-host` never imports `forge`); the app's composer hands one that
 * acts as an account on the new host. A target that already has issues is refused, which keeps a second
 * replay from duplicating everything.
 */
export type FailoverWriteAdapter = {
  readonly kind: string;
  listIssues(forge: Forge, options: { limit: number; state: 'open' | 'closed' | 'all' }): Promise<ForgeIssuesResult>;
  createIssue(forge: Forge, request: { title: string; body?: string }): Promise<ForgeIssueCreateResult>;
  commentIssue(forge: Forge, number: number, body: string): Promise<ForgeWriteResult>;
  setIssueState(forge: Forge, number: number, state: 'open' | 'closed'): Promise<ForgeWriteResult>;
  /** Create the empty repository a restore pushes into (GitHub, Forgejo). Optional: absent, the user makes it. */
  createRepo?(forge: Forge, options: { private: boolean; description?: string }): Promise<ForgeWriteResult>;
};

export type FailoverTarget = { forge: Forge; adapter: FailoverWriteAdapter };

/** What a re-creation can never carry. Stated, not discovered: shown on the dashboard beside every result. */
export const FAILOVER_LOSSES: readonly string[] = FORGE_HOST_REPLAY_LOSSES;

const MAX_PROBLEMS = 20;
const LIMIT_PROBE = 1;

async function readNdjson<T>(file: string): Promise<T[]> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return [];
  }
  const out: T[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as T);
    } catch {
      // A torn line is skipped; the mirror's next full refresh rewrites it.
    }
  }
  return out;
}

type StoredComment = ForgeComment & { scope?: string; number?: number };

const at = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : 'an unknown date');
const who = (login: string): string => (login ? `@${login}` : 'an unknown author');

const MAX_BODY = 65_000;
const TRUNCATED = '\n\n> (Truncated: the original body did not fit beside this header.)';

/** An exported issue: the listing's row, plus its body when the export read one (older mirrors have none). */
export type StoredIssue = ForgeIssue & { body?: string };

export function failoverIssueBody(issue: StoredIssue): string {
  const meta = [`Re-created from a Midnite Git mirror. Originally #${issue.number}, opened by ${who(issue.author)} on ${at(issue.createdAt)}.`];
  if (issue.labels.length > 0) meta.push(`Labels: ${issue.labels.map((l) => l.name).join(', ')}.`);
  if (issue.milestone) meta.push(`Milestone: ${issue.milestone.title}.`);
  if (issue.assignees.length > 0) meta.push(`Assignees: ${issue.assignees.map(who).join(', ')}.`);
  meta.push(`Original: ${issue.url}`);
  const header = `> ${meta.join(' ')}`;
  if (!issue.body?.trim()) return header;
  // GitHub caps a body at 65,536 characters; the header must not push an original at the cap over it.
  const room = MAX_BODY - header.length - TRUNCATED.length - 2;
  if (issue.body.length <= room) return `${header}\n\n${issue.body}`;
  // Never cut a surrogate pair in half (half an emoji).
  const cut = /[\uD800-\uDBFF]/.test(issue.body.charAt(room - 1)) ? room - 1 : room;
  return `${header}\n\n${issue.body.slice(0, cut)}${TRUNCATED}`;
}

export function failoverCommentBody(comment: ForgeComment): string {
  return `> Originally by ${who(comment.author)} on ${at(comment.createdAt)}.\n\n${comment.body}`;
}

export type FailoverReplayOptions = {
  key: string;
  /** The mirror's `<repo>.meta` folder. */
  metaDir: string;
  target: FailoverTarget;
  signal?: AbortSignal;
};

const empty = (key: string, problems: string[]): ForgeHostReplayReport => ({
  key,
  issues: { created: 0, closed: 0, failed: 0 },
  comments: { created: 0, failed: 0 },
  numberMap: {},
  problems,
  losses: [...FAILOVER_LOSSES],
});

/** Never throws: a refusal or a failed write is in the report. */
export async function failoverReplayMetadata({ key, metaDir, target, signal }: FailoverReplayOptions): Promise<ForgeHostReplayReport> {
  const report = empty(key, []);
  const note = (message: string): void => {
    if (report.problems.length < MAX_PROBLEMS) report.problems.push(message);
  };
  try {
    const manifest = await readManifest(metaDir);
    if (manifest === null) return empty(key, ['This mirror has no metadata (it was mirrored as refs only), so there is nothing to re-create.']);
    const check = await verifyManifest(metaDir, manifest);
    if (!check.ok) return empty(key, [`The mirror’s metadata no longer matches its manifest, so it is not replayed: ${check.problems.slice(0, 3).join('; ')}.`]);

    const { forge, adapter } = target;
    const present = await adapter.listIssues(forge, { limit: LIMIT_PROBE, state: 'all' });
    if (present.error) return empty(key, [`Could not read the target’s issues: ${present.error}`]);
    if (present.issues.length > 0) return empty(key, ['The target already has issues. A replay only goes into a repository with none, so it cannot duplicate.']);

    const issues = (await readNdjson<StoredIssue>(join(metaDir, 'issues.ndjson'))).filter((i) => typeof i.number === 'number').sort((a, b) => a.number - b.number);
    const comments = (await readNdjson<StoredComment>(join(metaDir, 'comments.ndjson'))).filter((c) => c.scope === 'issue');
    const pulls = (await readNdjson<unknown>(join(metaDir, 'pulls.ndjson'))).length;
    if (pulls > 0) report.losses.unshift(`${pulls} pull request${pulls === 1 ? '' : 's'} in this mirror ${pulls === 1 ? 'is' : 'are'} not re-created.`);
    const byIssue = new Map<number, StoredComment[]>();
    for (const c of comments) byIssue.set(c.number ?? -1, [...(byIssue.get(c.number ?? -1) ?? []), c]);

    for (const issue of issues) {
      signal?.throwIfAborted();
      const created = await adapter.createIssue(forge, { title: issue.title, body: failoverIssueBody(issue) });
      if (!created.ok) {
        report.issues.failed += 1;
        note(`#${issue.number} ${issue.title}: ${created.error ?? 'the issue could not be created'}`);
        continue;
      }
      const number = created.issue.number;
      report.issues.created += 1;
      report.numberMap[String(issue.number)] = number;
      const thread = [...(byIssue.get(issue.number) ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      for (const comment of thread) {
        const wrote = await adapter.commentIssue(forge, number, failoverCommentBody(comment));
        if (wrote.ok) report.comments.created += 1;
        else {
          report.comments.failed += 1;
          note(`comment on #${issue.number}: ${wrote.error ?? 'could not be created'}`);
        }
      }
      if (issue.state === 'closed') {
        const closed = await adapter.setIssueState(forge, number, 'closed');
        if (closed.ok) report.issues.closed += 1;
        else note(`closing #${issue.number} as #${number}: ${closed.error ?? 'failed'}`);
      }
    }
    return report;
  } catch (error) {
    note(error instanceof Error ? error.message : String(error));
    return report;
  }
}

