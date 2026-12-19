import { defaultRemoteConfigDraft, publishedBody, type RemoteConfigDraft } from '@midnite/studio-shared/admin-config';
import { MIDNITE_SERVER_ORIGIN } from '@midnite/studio-shared/server-origin';
import { drizzle } from 'drizzle-orm/neon-http';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';

import * as schema from '../db/schema';
import { makeRequireAdminClient } from '../lib/admin-client';
import { makeConfigHandlers, UploadNotConfiguredError, type ConfigApiDeps } from './config-handlers';
import { CONFIG_AUDIT, createPostgresConfigStore, type ConfigStore, type StoredDraft, type StoredVersion } from './config-store';
import { adminHeaders, SECRET, sessionUser } from './test-support';

const NOW = new Date('2026-12-19T12:00:00.000Z');

/** An in-memory store that behaves like the Postgres one (versions + 1, an audit list). */
function memoryStore(seed: { draft?: StoredDraft; versions?: StoredVersion[] } = {}) {
  let draft = seed.draft ?? null;
  const versions = [...(seed.versions ?? [])];
  const audit: { actor: string; action: string; meta: Record<string, unknown> }[] = [];
  const store: ConfigStore = {
    getDraft: vi.fn(async () => draft),
    latestPublished: vi.fn(async () => versions.at(-1) ?? null),
    getVersion: vi.fn(async (v: number) => versions.find((r) => r.version === v) ?? null),
    listVersions: vi.fn(async () =>
      [...versions].reverse().map((r) => ({ version: r.version, publishedBy: 'admin-1', publishedByEmail: 'root@example.test', publishedAt: NOW.toISOString() })),
    ),
    saveDraft: vi.fn(async (actor, body, entry, at) => {
      draft = { body, updatedBy: actor, updatedAt: at };
      audit.push({ actor, action: entry.action, meta: entry.meta });
    }),
    publish: vi.fn(async (actor, body, meta) => {
      const version = (versions.at(-1)?.version ?? 0) + 1;
      versions.push({ version, body: { ...body, version } });
      audit.push({ actor, action: CONFIG_AUDIT.publish, meta: { ...meta, version } });
      return version;
    }),
    recordUpload: vi.fn(async (actor, meta) => {
      audit.push({ actor, action: CONFIG_AUDIT.upload, meta });
    }),
  };
  return { store, audit, versions, current: () => draft };
}

function handlers(over: Partial<ConfigApiDeps> & { store: ConfigStore }) {
  const requireAdminClient = makeRequireAdminClient({ appSecret: () => SECRET, resolveAdminSession: async () => sessionUser() });
  return makeConfigHandlers({ requireAdminClient, now: () => NOW, ...over });
}

const req = (method: string, body?: unknown, headers: Headers = adminHeaders()) => {
  if (body !== undefined) headers.set('content-type', 'application/json');
  return new Request('http://srv.test/api/admin/config/x', { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
};

type Answer = { ok: boolean; data?: any; kind?: string; message?: string }; // eslint-disable-line @typescript-eslint/no-explicit-any -- answers are read loosely in tests
const json = async (response: Response) => (await response.json()) as Answer;

function edited(): RemoteConfigDraft {
  const draft = defaultRemoteConfigDraft();
  draft.flags['module:capture'] = { enabled: false, minTier: 'free' };
  return draft;
}

describe('config handlers — the gate', () => {
  const { store } = memoryStore();
  const appSession = makeRequireAdminClient({ appSecret: () => SECRET, resolveAdminSession: async () => sessionUser({ audience: 'app' }) });
  const gated = makeConfigHandlers({ requireAdminClient: appSession, store });
  const cases: [string, (r: Request, c: unknown) => Promise<Response>][] = Object.entries(gated) as never;

  it.each(cases)('%s refuses an app-audience session with a 404', async (_name, handler) => {
    const response = await handler(req('POST', {}), {});
    expect(response.status).toBe(404);
  });

  type Handler = (r: Request, c: unknown) => Promise<Response>;
  it.each(cases.map(([name]) => [name]))('%s refuses a request without the app credential', async (name) => {
    const real = handlers({ store }) as unknown as Record<string, Handler>;
    const response = await real[name]!(req('GET', undefined, adminHeaders({ authorization: undefined })), {});
    expect(response.status).toBe(404);
    expect(store.saveDraft).not.toHaveBeenCalled();
  });
});

describe('GET /api/admin/config/draft', () => {
  it('seeds from the defaults when nothing is saved or published', async () => {
    const { store } = memoryStore();
    const body = await json(await handlers({ store }).getConfigDraft(req('GET'), {}));
    expect(body.data).toMatchObject({ updatedBy: null, updatedAt: null, publishedVersion: 0, unpublished: false });
    expect(body.data.draft.flags['app:studio']).toEqual({ enabled: true, minTier: 'free' });
  });

  it('answers the saved draft and says it is unpublished', async () => {
    const { store } = memoryStore({ draft: { body: edited(), updatedBy: 'admin-1', updatedAt: NOW } });
    const body = await json(await handlers({ store }).getConfigDraft(req('GET'), {}));
    expect(body.data).toMatchObject({ updatedBy: 'admin-1', updatedAt: NOW.toISOString(), unpublished: true });
  });
});

describe('PUT /api/admin/config/draft', () => {
  it('saves a valid draft and audits the diff', async () => {
    const { store, audit } = memoryStore();
    const response = await handlers({ store }).saveConfigDraft(req('PUT', { draft: edited() }), {});
    expect(response.status).toBe(200);
    expect(audit).toEqual([{ actor: 'admin-1', action: 'config.draft_saved', meta: expect.objectContaining({ flagsChanged: ['module:capture'] }) }]);
  });

  it('refuses an invalid draft with the first field error, saving nothing', async () => {
    const { store } = memoryStore();
    const draft = { ...defaultRemoteConfigDraft(), ads: { ...defaultRemoteConfigDraft().ads, everyActiveMinutes: 1 } };
    const response = await handlers({ store }).saveConfigDraft(req('PUT', { draft }), {});
    expect(response.status).toBe(400);
    expect((await json(response)).message).toMatch(/^ads\.everyActiveMinutes:/);
    expect(store.saveDraft).not.toHaveBeenCalled();
  });

  it('refuses a body without a draft', async () => {
    const { store } = memoryStore();
    expect((await handlers({ store }).saveConfigDraft(req('PUT', {}), {})).status).toBe(400);
  });
});

describe('POST /api/admin/config/publish', () => {
  it('publishes the draft as version + 1, audits and revalidates', async () => {
    const { store, audit, versions } = memoryStore({
      versions: [{ version: 1, body: publishedBody(defaultRemoteConfigDraft(), 1, NOW) }],
      draft: { body: edited(), updatedBy: 'admin-1', updatedAt: NOW },
    });
    const revalidateConfig = vi.fn();
    const body = await json(await handlers({ store, revalidateConfig }).publishConfig(req('POST'), {}));
    expect(body.data).toEqual({ version: 2, publishedAt: NOW.toISOString() });
    expect(versions.at(-1)!.body).toMatchObject({ schemaVersion: 1, version: 2, publishedAt: NOW.toISOString() });
    expect(audit.at(-1)).toEqual({ actor: 'admin-1', action: 'config.publish', meta: expect.objectContaining({ from: 1, version: 2, flagsChanged: ['module:capture'] }) });
    expect(revalidateConfig).toHaveBeenCalledOnce();
  });

  it('refuses with no saved draft, and when nothing changed', async () => {
    const none = memoryStore();
    expect((await json(await handlers({ store: none.store }).publishConfig(req('POST'), {}))).kind).toBe('conflict');
    const same = memoryStore({
      versions: [{ version: 3, body: publishedBody(defaultRemoteConfigDraft(), 3, NOW) }],
      draft: { body: defaultRemoteConfigDraft(), updatedBy: 'admin-1', updatedAt: NOW },
    });
    const response = await handlers({ store: same.store }).publishConfig(req('POST'), {});
    expect(response.status).toBe(409);
    expect(same.store.publish).not.toHaveBeenCalled();
  });

  it('is a conflict when a concurrent publish won the version', async () => {
    const { store } = memoryStore({ draft: { body: edited(), updatedBy: 'admin-1', updatedAt: NOW } });
    store.publish = vi.fn(async () => null);
    const revalidateConfig = vi.fn();
    expect((await handlers({ store, revalidateConfig }).publishConfig(req('POST'), {})).status).toBe(409);
    expect(revalidateConfig).not.toHaveBeenCalled();
  });
});

describe('versions and rollback', () => {
  it('lists versions newest first with the publisher', async () => {
    const { store } = memoryStore({ versions: [1, 2].map((v) => ({ version: v, body: publishedBody(defaultRemoteConfigDraft(), v, NOW) })) });
    const body = await json(await handlers({ store }).listConfigVersions(req('GET'), {}));
    expect(body.data.items.map((r: { version: number }) => r.version)).toEqual([2, 1]);
    expect(body.data.items[0].publishedByEmail).toBe('root@example.test');
  });

  it('copies a version into the draft and audits config.rollback', async () => {
    const old = edited();
    const { store, audit, current } = memoryStore({ versions: [{ version: 1, body: publishedBody(old, 1, NOW) }] });
    expect((await handlers({ store }).rollbackConfig(req('POST', { version: 1 }), {})).status).toBe(200);
    expect(current()!.body).toEqual(old);
    expect(audit).toEqual([{ actor: 'admin-1', action: 'config.rollback', meta: { version: 1 } }]);
  });

  it('404s an unknown version and 400s a bad body', async () => {
    const { store } = memoryStore();
    expect((await handlers({ store }).rollbackConfig(req('POST', { version: 9 }), {})).status).toBe(404);
    expect((await handlers({ store }).rollbackConfig(req('POST', { version: 'x' }), {})).status).toBe(400);
  });
});

describe('POST /api/admin/config/upload', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const upload = (bytes: Uint8Array, name = 'a.png', type = 'image/png') => {
    const form = new FormData();
    form.set('file', new File([bytes as Uint8Array<ArrayBuffer>], name, { type }));
    return new Request('http://srv.test/api/admin/config/upload', { method: 'POST', headers: adminHeaders(), body: form });
  };

  it('stores a png in Blob under config/ and answers a URL on the server origin', async () => {
    const { store, audit } = memoryStore();
    const putImage = vi.fn(async () => {});
    const body = await json(await handlers({ store, putImage }).uploadConfigImage(upload(PNG), {}));
    expect(body.ok).toBe(true);
    expect(body.data.url).toMatch(new RegExp(`^${MIDNITE_SERVER_ORIGIN}/media/config/[0-9a-f-]{36}\\.png$`));
    expect(putImage).toHaveBeenCalledWith(expect.stringMatching(/^config\/[0-9a-f-]{36}\.png$/), PNG, 'image/png');
    expect(audit[0]).toMatchObject({ action: 'config.upload', meta: { contentType: 'image/png', size: PNG.length } });
  });

  it('refuses by magic bytes, not by the declared type', async () => {
    const { store } = memoryStore();
    const putImage = vi.fn(async () => {});
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const response = await handlers({ store, putImage }).uploadConfigImage(upload(svg, 'x.png', 'image/png'), {});
    expect(response.status).toBe(400);
    expect(putImage).not.toHaveBeenCalled();
  });

  it('refuses a file over 512 KB', async () => {
    const { store } = memoryStore();
    const big = new Uint8Array(512 * 1024 + 1);
    big.set(PNG);
    const putImage = vi.fn(async () => {});
    expect((await handlers({ store, putImage }).uploadConfigImage(upload(big), {})).status).toBe(400);
    expect(putImage).not.toHaveBeenCalled();
  });

  it('is a conflict when Blob is not configured', async () => {
    const { store } = memoryStore();
    expect((await handlers({ store }).uploadConfigImage(upload(PNG), {})).status).toBe(409);
    const unconfigured = vi.fn(async () => {
      throw new UploadNotConfiguredError();
    });
    const response = await handlers({ store, putImage: unconfigured }).uploadConfigImage(upload(PNG), {});
    expect(response.status).toBe(409);
    expect(store.recordUpload).not.toHaveBeenCalled();
  });
});

describe('Postgres config store — publish', () => {
  it('stamps the version, inserts the audit row only when the insert wins, in one statement', async () => {
    const execute = vi.fn(async () => ({ rows: [{ version: '4' }] }));
    const db = drizzle({ connection: 'postgres://u:p@localhost/db', schema });
    (db as unknown as { execute: typeof execute }).execute = execute;
    const store = createPostgresConfigStore(() => db);
    expect(await store.publish('admin-1', { flags: {} }, { from: 3 }, NOW)).toBe(4);
    const query = (execute.mock.calls[0] as unknown[])[0] as Parameters<PgDialect['sqlToQuery']>[0];
    const { sql: text, params } = new PgDialect().sqlToQuery(query);
    expect(params).toContain('admin-1');
    expect(text).toMatch(/on conflict \(version\) do nothing/);
    expect(text).toMatch(/from inserted/);
    expect(text).toMatch(/jsonb_set/);
  });
});
