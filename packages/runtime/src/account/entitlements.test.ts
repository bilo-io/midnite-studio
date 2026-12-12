import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ANONYMOUS_ENTITLEMENTS, type Entitlements } from '@midnite/studio-shared/account';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createEntitlementsService, createFileEntitlementsStore, FOCUS_REFRESH_MS, type EntitlementsStore } from './entitlements';

const ORIGIN = 'https://account.test';
const T0 = Date.parse('2026-12-12T00:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

const PRO: Entitlements = {
  planId: 'pro',
  status: 'active',
  anonymous: false,
  features: ['pro'],
  validUntil: new Date(T0 + 7 * DAY).toISOString(),
  fetchedAt: new Date(T0).toISOString(),
};
const ANON = { ...ANONYMOUS_ENTITLEMENTS, features: [] };

function memoryStore(initial: string | null = null): EntitlementsStore & { value: string | null } {
  return {
    value: initial,
    async read() {
      return this.value;
    },
    async write(v) {
      this.value = v;
    },
    async clear() {
      this.value = null;
    },
  };
}

function setup(over: { signedIn?: boolean; store?: ReturnType<typeof memoryStore>; answer?: () => Promise<Response> } = {}) {
  let clock = T0;
  const store = over.store ?? memoryStore();
  const fetch = vi.fn(over.answer ?? (async () => Response.json({ ok: true, data: PRO })));
  const onChanged = vi.fn();
  const service = createEntitlementsService({
    origin: ORIGIN,
    fetch,
    authHeader: async () => (over.signedIn === false ? null : { Authorization: 'Bearer tok' }),
    store,
    onChanged,
    now: () => new Date(clock),
  });
  return { service, store, fetch, onChanged, advance: (ms: number) => void (clock += ms) };
}

describe('entitlements service', () => {
  it('fetches with the bearer and persists last-good without the token', async () => {
    const { service, store, fetch } = setup();
    expect(await service.refresh()).toEqual(PRO);
    expect(fetch).toHaveBeenCalledWith(`${ORIGIN}/api/v1/me/entitlements`, expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer tok' }) }));
    expect(JSON.parse(store.value ?? '')).toEqual(PRO);
    expect(store.value).not.toContain('tok');
  });

  it('the anonymous path makes no request at all and drops the previous file', async () => {
    const { service, fetch, store } = setup({ signedIn: false, store: memoryStore(JSON.stringify(PRO)) });
    expect(await service.refresh()).toEqual(ANON);
    expect(fetch).not.toHaveBeenCalled();
    expect(store.value).toBeNull();
  });

  it('offline, uses last-good until validUntil, then anonymous (injected clock)', async () => {
    const offline = async (): Promise<Response> => {
      throw new TypeError('fetch failed');
    };
    const { service, advance, onChanged } = setup({ store: memoryStore(JSON.stringify(PRO)), answer: offline });
    expect(await service.refresh()).toEqual(PRO);
    advance(7 * DAY - 1);
    expect(await service.refresh()).toEqual(PRO);
    advance(1);
    expect(await service.refresh()).toEqual(ANON);
    expect(await service.current()).toEqual(ANON);
    expect(onChanged).toHaveBeenCalledExactlyOnceWith(ANON);
  });

  it('a failure answer keeps last-good', async () => {
    const { service } = setup({
      store: memoryStore(JSON.stringify(PRO)),
      answer: async () => Response.json({ ok: false, kind: 'error', message: 'Internal error' }, { status: 500 }),
    });
    expect(await service.refresh()).toEqual(PRO);
  });

  it('refreshes on focus at most every 15 minutes', async () => {
    const { service, fetch, advance } = setup();
    await service.onFocus();
    advance(FOCUS_REFRESH_MS - 1);
    await service.onFocus();
    expect(fetch).toHaveBeenCalledTimes(1);
    advance(1);
    await service.onFocus();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('pushes a change after sign-out', async () => {
    let signedIn = true;
    const onChanged = vi.fn();
    const service = createEntitlementsService({
      origin: ORIGIN,
      fetch: async () => Response.json({ ok: true, data: PRO }),
      authHeader: async () => (signedIn ? { Authorization: 'Bearer tok' } : null),
      store: memoryStore(),
      onChanged,
      now: () => new Date(T0),
    });
    await service.current();
    await service.refresh();
    signedIn = false;
    await service.refresh();
    expect(onChanged.mock.calls).toEqual([[PRO], [ANON]]);
  });
});

describe('createFileEntitlementsStore', () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('writes, reads and clears the file', async () => {
    dir = await mkdtemp(join(tmpdir(), 'entitlements-'));
    const path = join(dir, 'nested', 'entitlements.json');
    const store = createFileEntitlementsStore(path);
    expect(await store.read()).toBeNull();
    await store.write('{"a":1}');
    expect(await readFile(path, 'utf8')).toBe('{"a":1}');
    await store.clear();
    expect(await store.read()).toBeNull();
  });
});
