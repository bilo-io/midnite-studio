// @vitest-environment node
import type { Forge, ForgeAccount } from '@midnite/studio-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { adapterFor } from '../registry';
import { __resetForgeHttpBudgetForTests } from '../http';
import { createForgejoAdapter } from './create-forgejo-adapter';
import { isDraftTitle, mapPull, rollupChecks } from './forgejo-map';

/**
 * Phase 119 Theme F — the Forgejo adapter against a mocked `fetch`. Vitest/jsdom-free:
 * every call is an HTTP request to the Gitea-compatible `/api/v1`, so a stubbed global
 * `fetch` is the whole seam.
 */

vi.mock('../forge-accounts', () => ({ forgeAccountToken: vi.fn().mockResolvedValue('fj-pat') }));

const forge: Forge = { host: '127.0.0.1', owner: 'bilo', repo: 'studio', kind: 'forgejo' };
const account: ForgeAccount = {
  id: 'forgejo:127.0.0.1~3000:bilo',
  kind: 'forgejo',
  host: '127.0.0.1:3000',
  login: 'bilo',
  displayName: 'Bilo',
  avatarUrl: null,
  addedAt: 0,
  hasToken: true,
  delegated: null,
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const pr = (n: number, extra: Record<string, unknown> = {}) => ({
  id: 100 + n,
  number: n,
  title: `PR ${n}`,
  state: 'open',
  merged: false,
  head: { ref: `feat-${n}`, sha: `sha${n}` },
  base: { ref: 'main', sha: 'base' },
  user: { login: 'bilo' },
  html_url: `http://127.0.0.1:3000/bilo/studio/pulls/${n}`,
  comments: 2,
  ...extra,
});

let fetchMock: ReturnType<typeof vi.fn>;
const route = (fn: (url: string) => Response): void => {
  fetchMock.mockImplementation(async (input: unknown) => fn(String(input)));
};
const urls = (): string[] => fetchMock.mock.calls.map((c) => String(c[0]));

beforeEach(() => {
  __resetForgeHttpBudgetForTests();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('forgejo adapter wiring', () => {
  it('is what the registry returns for a forgejo forge', () => {
    expect(adapterFor(forge, account)?.kind).toBe('forgejo');
  });

  it('reports its own capability row', () => {
    const caps = createForgejoAdapter(account).capabilities();
    expect(caps.pulls).toBe('full');
    expect(caps.projects).toBe('none');
  });

  it('answers not-authenticated, without a request, when no account is bound', async () => {
    const result = await createForgejoAdapter(null).listPulls(forge, { limit: 5, state: 'open' });
    expect(result.cli.reason).toBe('not-authenticated');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('forgejo reads', () => {
  it('lists pulls over http on the account host with token auth, and rolls up checks', async () => {
    route((url) => {
      if (url.includes('/commits/sha1/status')) return json({ state: 'success', statuses: [{ context: 'ci' }] });
      if (url.includes('/commits/sha2/status')) return json({ state: 'failure', statuses: [{ context: 'ci' }] });
      return json([pr(1), pr(2, { title: 'WIP: later' })]);
    });
    const result = await createForgejoAdapter(account).listPulls(forge, { limit: 10, state: 'open' });

    expect(result.error).toBeNull();
    expect(result.pulls.map((p) => [p.number, p.checks, p.isDraft])).toEqual([
      [1, 'passing', false],
      [2, 'failing', true],
    ]);
    expect(urls()[0]).toContain('http://127.0.0.1:3000/api/v1/repos/bilo/studio/pulls');
    expect(urls()[0]).toContain('state=open');
    const init = fetchMock.mock.calls[0]![1] as { headers: Record<string, string> };
    expect(init.headers['Authorization']).toBe('token fj-pat');
  });

  it('narrows closed pulls to merged ones', async () => {
    route((url) =>
      url.includes('/status') ? json({ state: 'success', statuses: [] }) : json([pr(1, { state: 'closed', merged: true }), pr(2, { state: 'closed' })]),
    );
    const merged = await createForgejoAdapter(account).listPulls(forge, { limit: 10, state: 'merged' });
    expect(merged.pulls.map((p) => p.number)).toEqual([1]);
  });

  it('reads pull detail with its commits and head sha', async () => {
    route((url) => {
      if (url.includes('/commits/sha1/status')) return json({ state: 'pending', statuses: [{ context: 'ci' }] });
      if (url.endsWith('/pulls/1') || url.includes('/pulls/1?')) {
        return json(pr(1, { body: 'hello', additions: 3, deletions: 1, changed_files: 2, mergeable: true }));
      }
      if (url.includes('/pulls/1/commits')) return json([{ sha: 'abc', commit: { message: 'subject\n\nbody' } }]);
      return json({}, 404);
    });
    const { detail } = await createForgejoAdapter(account).pullDetail(forge, 1);
    expect(detail).toMatchObject({ body: 'hello', headSha: 'sha1', baseBranch: 'main', additions: 3, commitCount: 1, mergeable: 'MERGEABLE' });
    expect(detail?.commits).toEqual([{ sha: 'abc', subject: 'subject' }]);
    expect(detail?.pull.checks).toBe('pending');
  });

  it('lists issues with the issues type filter and flags a disabled tracker on 404', async () => {
    fetchMock.mockResolvedValueOnce(
      json([{ id: 1, number: 7, title: 'Bug', state: 'closed', user: { login: 'a' }, labels: [{ name: 'bug', color: 'f00' }], assignees: [{ login: 'b' }], updated_at: 't', html_url: 'u' }]),
    );
    const ok = await createForgejoAdapter(account).listIssues(forge, { limit: 10, state: 'all' });
    expect(urls()[0]).toContain('type=issues');
    expect(ok.issues[0]).toMatchObject({ number: 7, state: 'closed', labels: [{ name: 'bug', color: 'f00' }], assignees: ['b'] });

    fetchMock.mockResolvedValueOnce(json({ message: 'nope' }, 404));
    const off = await createForgejoAdapter(account).listIssues(forge, { limit: 10, state: 'open' });
    expect(off).toMatchObject({ disabled: true, issues: [] });
  });

  it('reads PR and issue comments from the one issues endpoint', async () => {
    fetchMock.mockImplementation(async () => json([{ id: 5, user: { login: 'a' }, body: 'hi', created_at: 't', html_url: 'u' }]));
    const a = createForgejoAdapter(account);
    expect((await a.pullComments(forge, 3)).comments[0]).toMatchObject({ id: '5', body: 'hi', author: 'a', kind: 'comment' });
    expect((await a.issueComments(forge, 3)).comments).toHaveLength(1);
    expect(urls().every((u) => u.includes('/issues/3/comments'))).toBe(true);
  });

  it('maps commit statuses to runs for a commit, and tolerates actions being off', async () => {
    fetchMock.mockResolvedValueOnce(json({ state: 'failure', statuses: [{ id: 9, context: 'build', status: 'failure', target_url: 't', created_at: 'c' }] }));
    const runs = await createForgejoAdapter(account).listRunsForCommit!(forge, 'abc');
    expect(runs.runs[0]).toMatchObject({ name: 'build', status: 'completed', conclusion: 'failure', headSha: 'abc' });

    fetchMock.mockResolvedValueOnce(json({}, 404));
    const none = await createForgejoAdapter(account).listRuns(forge, { limit: 5 });
    expect(none).toMatchObject({ runs: [], error: null });
  });

  it('reports an HTTP failure through the envelope instead of throwing', async () => {
    fetchMock.mockResolvedValue(json({ message: 'boom' }, 500));
    const result = await createForgejoAdapter(account).listIssues(forge, { limit: 5, state: 'open' });
    expect(result.error).toBeTruthy();
    expect(result.issues).toEqual([]);
  });
});

describe('forgejo writes', () => {
  it('posts a comment to the issues endpoint', async () => {
    fetchMock.mockResolvedValue(json({ id: 1 }, 201));
    const result = await createForgejoAdapter(account).commentPull(forge, 4, 'LGTM');
    expect(result.ok).toBe(true);
    expect(urls()[0]).toContain('/repos/bilo/studio/issues/4/comments');
    const init = fetchMock.mock.calls[0]![1] as { method: string; body: string };
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ body: 'LGTM' });
  });

  it('closes an issue with PATCH', async () => {
    fetchMock.mockResolvedValue(json({}));
    await createForgejoAdapter(account).setIssueState(forge, 4, 'closed');
    expect((fetchMock.mock.calls[0]![1] as { method: string }).method).toBe('PATCH');
  });

  it('creates an issue and reads it back', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ number: 12 }, 201))
      .mockResolvedValueOnce(json({ id: 1, number: 12, title: 'T', state: 'open', updated_at: 't', html_url: 'u', body: 'b' }));
    const result = await createForgejoAdapter(account).createIssue(forge, { title: 'T', body: 'b' });
    expect(result).toMatchObject({ ok: true, issue: { number: 12 } });
  });

  it('creates an empty repo under the account, or under an org it names', async () => {
    fetchMock.mockImplementation(async () => json({ id: 1 }, 201));
    const adapter = createForgejoAdapter(account);
    expect(await adapter.createRepo!(forge, { private: true, description: 'restored' })).toMatchObject({ ok: true });
    expect(await adapter.createRepo!({ ...forge, owner: 'team' }, { private: false })).toMatchObject({ ok: true });
    expect(urls()).toEqual(['http://127.0.0.1:3000/api/v1/user/repos', 'http://127.0.0.1:3000/api/v1/orgs/team/repos']);
    const body = JSON.parse((fetchMock.mock.calls[0]![1] as { body: string }).body);
    expect(body).toEqual({ name: 'studio', private: true, auto_init: false, description: 'restored' });
  });

  it('answers unimplemented writes with the error envelope', async () => {
    const adapter = createForgejoAdapter(account);
    expect(await adapter.mergePull(forge, 1, 'squash')).toMatchObject({ ok: false });
    expect(await adapter.rerunChecks(forge, '1', false)).toMatchObject({ ok: false });
    expect(await adapter.createProject(forge, 'x')).toMatchObject({ ok: false, kind: 'error' });
    expect(await adapter.linkIssues(forge, { kind: 'blockedBy', number: 1, targetNumber: 2 })).toMatchObject({ ok: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('forgejo whoami', () => {
  it('resolves identity from /api/v1/user', async () => {
    fetchMock.mockResolvedValue(json({ login: 'bilo', full_name: 'Bilo L', avatar_url: 'https://x/a.png', email: 'b@x' }));
    const me = await createForgejoAdapter(account).whoami(forge);
    expect(me).toMatchObject({ login: 'bilo', displayName: 'Bilo L' });
    expect(urls()[0]).toBe('http://127.0.0.1:3000/api/v1/user');
  });
});

describe('forgejo mappers', () => {
  it('detects draft titles', () => {
    expect(isDraftTitle('WIP: x')).toBe(true);
    expect(isDraftTitle('[Draft] x')).toBe(true);
    expect(isDraftTitle('Wipe the cache')).toBe(false);
  });
  it('maps merged and closed states', () => {
    expect(mapPull(pr(1, { merged: true, state: 'closed' })).state).toBe('merged');
    expect(mapPull(pr(1, { state: 'closed' })).state).toBe('closed');
  });
  it('rolls up no statuses as null', () => {
    expect(rollupChecks({ state: 'pending', statuses: [] })).toBeNull();
  });
});
