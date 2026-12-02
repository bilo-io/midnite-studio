import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Forge, ForgeIssue } from '@midnite/studio-shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FAILOVER_LOSSES, failoverIssueBody, failoverReplayMetadata, type FailoverTarget } from './failover-replay';
import { hashMetaFiles, writeManifest } from './mirror-manifest';

let meta: string;
const forge = { kind: 'forgejo', host: '127.0.0.1:3000', owner: 'me', repo: 'thing' } as unknown as Forge;
const cli = { reason: 'ready' } as never;

const issue = (n: number, extra: Partial<ForgeIssue> = {}): ForgeIssue =>
  ({ id: '', number: n, title: `issue ${n}`, state: 'open', author: 'ana', labels: [{ name: 'bug', color: 'f00' }], assignees: [], updatedAt: '2026-01-02T00:00:00Z', createdAt: '2026-01-01T00:00:00Z', url: `https://github.com/me/thing/issues/${n}`, milestone: null, ...extra }) as ForgeIssue;

async function seed(files: Record<string, unknown[]>, manifest = true): Promise<void> {
  for (const [name, rows] of Object.entries(files)) await writeFile(join(meta, name), rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
  if (manifest) await writeManifest(meta, { fetchedAt: 'x', headRefs: {}, files: await hashMetaFiles(meta), adapter: 'fake', account: 'me' });
}

/** A fake adapter that records every write, numbering from `start` so renumbering shows. */
function fakeTarget(opts: { existing?: number; failCreate?: number[]; start?: number } = {}) {
  const calls: string[] = [];
  let next = opts.start ?? 1;
  const target: FailoverTarget = {
    forge,
    adapter: {
      kind: 'fake',
      listIssues: async () => ({ cli, issues: Array.from({ length: opts.existing ?? 0 }, (_, i) => issue(i + 1)), error: null }) as never,
      createIssue: async (_f, req) => {
        const n = next++;
        if (opts.failCreate?.includes(n)) return { ok: false, cli, error: 'boom' } as never;
        calls.push(`create#${n}:${req.title}\n${req.body}`);
        return { ok: true, cli, issue: issue(n) } as never;
      },
      commentIssue: async (_f, n, body) => (calls.push(`comment#${n}:${body}`), { ok: true, cli, error: null }) as never,
      setIssueState: async (_f, n, state) => (calls.push(`state#${n}:${state}`), { ok: true, cli, error: null }) as never,
    },
  };
  return { target, calls };
}

beforeEach(async () => {
  meta = await mkdtemp(join(tmpdir(), 'forge-host-replay-'));
});
afterEach(async () => {
  await rm(meta, { recursive: true, force: true });
});

describe('failoverReplayMetadata', () => {
  it('re-creates issues in order with comments and state, maps the new numbers, and states the losses', async () => {
    await seed({
      'issues.ndjson': [{ ...issue(7), id: 7, state: 'closed' }, { ...issue(3), id: 3 }],
      'comments.ndjson': [
        { id: 'issue7:2', scope: 'issue', number: 7, kind: 'comment', author: 'bo', body: 'second', createdAt: '2026-02-02T00:00:00Z' },
        { id: 'issue7:1', scope: 'issue', number: 7, kind: 'comment', author: 'cy', body: 'first', createdAt: '2026-02-01T00:00:00Z' },
        { id: 'pull9:1', scope: 'pull', number: 9, kind: 'comment', author: 'x', body: 'pr talk', createdAt: '2026-02-01T00:00:00Z' },
      ],
      'pulls.ndjson': [{ id: 9, number: 9 }],
    });
    const { target, calls } = fakeTarget();
    const report = await failoverReplayMetadata({ key: 'k', metaDir: meta, target });
    expect(report.issues).toEqual({ created: 2, closed: 1, failed: 0 });
    expect(report.comments).toEqual({ created: 2, failed: 0 });
    expect(report.numberMap).toEqual({ '3': 1, '7': 2 });
    expect(calls[0]).toMatch(/^create#1:issue 3\n> Re-created from a Midnite Git mirror\. Originally #3, opened by @ana on 2026-01-01\. Labels: bug\./);
    expect(calls.slice(1)).toEqual([
      expect.stringMatching(/^create#2:issue 7/),
      expect.stringMatching(/^comment#2:> Originally by @cy on 2026-02-01\.\n\nfirst$/),
      expect.stringMatching(/^comment#2:> Originally by @bo.*second$/s),
      'state#2:closed',
    ]);
    expect(calls.join('\n')).not.toContain('pr talk');
    expect(report.losses.slice(1)).toEqual([...FAILOVER_LOSSES]);
    expect(report.losses[0]).toMatch(/1 pull request in this mirror is not re-created/);
    expect(report.losses.join(' ')).toMatch(/Authors.*Timestamps.*Pull requests, reviews/s);
  });

  it('carries the exported issue body under the provenance header', async () => {
    await seed({ 'issues.ndjson': [{ ...issue(4), id: 4, body: 'Steps to reproduce:\n1. run it' }] });
    const { target, calls } = fakeTarget();
    await failoverReplayMetadata({ key: 'k', metaDir: meta, target });
    expect(calls[0]).toMatch(/^create#1:issue 4\n> Re-created from a Midnite Git mirror\..*\n\nSteps to reproduce:\n1\. run it$/s);
  });

  it('keeps a replayed body under the provider cap and leaves an older export (no body) as the header', () => {
    expect(failoverIssueBody(issue(1))).not.toContain('\n\n');
    expect(failoverIssueBody({ ...issue(1), body: '   ' })).not.toContain('\n\n');
    const long = failoverIssueBody({ ...issue(1), body: 'x'.repeat(65_536) });
    expect(long.length).toBeLessThanOrEqual(65_000);
    expect(long).toMatch(/Truncated/);
  });

  it('reports a failed create and carries on with the rest', async () => {
    await seed({ 'issues.ndjson': [{ ...issue(1), id: 1 }, { ...issue(2), id: 2 }] });
    const { target } = fakeTarget({ failCreate: [1] });
    const report = await failoverReplayMetadata({ key: 'k', metaDir: meta, target });
    expect(report.issues).toMatchObject({ created: 1, failed: 1 });
    expect(report.problems).toEqual(['#1 issue 1: boom']);
  });

  it('refuses a target that already has issues, writing nothing', async () => {
    await seed({ 'issues.ndjson': [{ ...issue(1), id: 1 }] });
    const { target, calls } = fakeTarget({ existing: 1 });
    const report = await failoverReplayMetadata({ key: 'k', metaDir: meta, target });
    expect(report.problems[0]).toMatch(/already has issues/);
    expect(report.issues.created).toBe(0);
    expect(calls).toEqual([]);
  });

  it('refuses tampered metadata and a mirror with no metadata', async () => {
    await seed({ 'issues.ndjson': [{ ...issue(1), id: 1 }] });
    await writeFile(join(meta, 'issues.ndjson'), '{"id":2}\n');
    const { target, calls } = fakeTarget();
    expect((await failoverReplayMetadata({ key: 'k', metaDir: meta, target })).problems[0]).toMatch(/no longer matches its manifest/);
    await rm(join(meta, 'manifest.json'));
    expect((await failoverReplayMetadata({ key: 'k', metaDir: meta, target })).problems[0]).toMatch(/no metadata/);
    expect(calls).toEqual([]);
  });
});
