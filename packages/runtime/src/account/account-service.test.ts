import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { get } from 'node:http';
import { join } from 'node:path';

import type { AccountSummary } from '@midnite/studio-shared/account';
import { describe, expect, it, vi } from 'vitest';

import {
  createAccountService,
  handoffVerifierPath,
  takeHandoffVerifier,
  writeHandoffVerifier,
  type AccountSessionStore,
} from './account-service';

const ORIGIN = 'https://account.example.test';
const ACCOUNT: AccountSummary = {
  userId: 'u1',
  email: 'ada@example.test',
  name: 'Ada',
  tenantId: '00000000-0000-4000-8000-000000000001',
  tenantName: "Ada's workspace",
  role: 'admin',
  isPlatformAdmin: false,
};
const EXPIRES = '2027-01-11T10:00:00.000Z';

function memoryStore(initial: string | null = null): AccountSessionStore & { value: string | null } {
  const store = {
    value: initial,
    read: async () => store.value,
    write: async (v: string) => {
      store.value = v;
    },
    clear: async () => {
      store.value = null;
    },
  };
  return store;
}

/** GET a loopback URL the way the browser would follow the server's redirect. */
function visit(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    get(url, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    }).on('error', reject);
  });
}

/** A fake server: `/desktop/authorize` is "opened", the browser lands on the loopback with a code. */
function fakeServer(options: { tamperState?: boolean; neverCallBack?: boolean } = {}) {
  const exchanges: unknown[] = [];
  let authorizeUrl: URL | null = null;
  let page: Promise<{ status: number; body: string }> | null = null;
  const openExternal = vi.fn(async (url: string) => {
    authorizeUrl = new URL(url);
    if (options.neverCallBack) return;
    const redirect = authorizeUrl.searchParams.get('redirect_uri')!;
    const state = authorizeUrl.searchParams.get('state')!;
    // Flip the first character: a fixed `'x' + rest` matched the real state whenever it began with `x` (1 in 64).
    const tampered = (state.startsWith('x') ? 'y' : 'x') + state.slice(1);
    page = visit(`${redirect}?code=one-time-code&state=${options.tamperState ? tampered : state}`);
  });
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === `${ORIGIN}/api/v1/auth/desktop/token`) {
      const body = JSON.parse(String(init?.body)) as { code: string; code_verifier: string };
      exchanges.push(body);
      return Response.json({ ok: true, data: { token: 'session-token', expiresAt: EXPIRES, account: ACCOUNT } });
    }
    if (url === `${ORIGIN}/api/v1/auth/desktop/revoke`) return Response.json({ ok: true, data: null });
    return new Response('not found', { status: 404 });
  });
  return { openExternal, fetch, exchanges, authorizeUrl: () => authorizeUrl, page: () => page };
}

const at = () => new Date('2026-12-12T10:00:00Z');

describe('account service', () => {
  it('signs in through the loopback with PKCE and stores the session', async () => {
    const server = fakeServer();
    const store = memoryStore();
    const onChanged = vi.fn();
    const service = createAccountService({ client: 'studio', origin: ORIGIN, store, onChanged, now: at, ...server });

    expect(await service.signIn()).toEqual({ ok: true, value: ACCOUNT });

    const url = server.authorizeUrl()!;
    expect(`${url.origin}${url.pathname}`).toBe(`${ORIGIN}/desktop/authorize`);
    expect(url.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get('client')).toBe('studio');
    expect(url.searchParams.get('state')).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const [exchange] = server.exchanges as { code: string; code_verifier: string }[];
    expect(exchange!.code).toBe('one-time-code');
    expect(exchange!.code_verifier).toMatch(/^[A-Za-z0-9_-]{86}$/);

    const page = await server.page()!;
    expect(page.status).toBe(200);
    expect(page.body).toContain('You can close this tab');

    expect(JSON.parse(store.value!)).toEqual({ token: 'session-token', expiresAt: EXPIRES, account: ACCOUNT });
    expect(onChanged).toHaveBeenCalledWith(ACCOUNT);
    expect(await service.current()).toEqual(ACCOUNT);
    expect(await service.authHeader()).toEqual({ Authorization: 'Bearer session-token' });
  });

  it('lands sign-up on /signup', async () => {
    const server = fakeServer();
    const service = createAccountService({ client: 'launcher', origin: ORIGIN, store: memoryStore(), now: at, ...server });
    await service.signUp();
    expect(server.authorizeUrl()!.searchParams.get('screen')).toBe('signup');
    expect(server.authorizeUrl()!.searchParams.get('client')).toBe('launcher');
  });

  it('refuses a callback whose state does not match, exchanges nothing, and keeps waiting for the real one', async () => {
    const server = fakeServer({ tamperState: true });
    const store = memoryStore();
    const service = createAccountService({ client: 'studio', origin: ORIGIN, store, timeoutMs: 2_000, now: at, ...server });
    const pending = service.signIn();
    await vi.waitFor(() => expect(server.page()).not.toBeNull());
    const wrong = await server.page()!;
    expect(wrong.status).toBe(400);
    expect(wrong.body).toContain('did not match');
    expect(server.exchanges).toEqual([]);

    // The forged hit did not end the flow: the browser's real redirect still lands.
    const url = server.authorizeUrl()!;
    const real = await visit(`${url.searchParams.get('redirect_uri')}?code=one-time-code&state=${url.searchParams.get('state')}`);
    expect(real.status).toBe(200);
    expect(await pending).toEqual({ ok: true, value: ACCOUNT });
  });

  it('a wrong state alone ends in a timeout, with nothing stored', async () => {
    const server = fakeServer({ tamperState: true });
    const store = memoryStore();
    const service = createAccountService({ client: 'studio', origin: ORIGIN, store, timeoutMs: 100, now: at, ...server });
    expect(await service.signIn()).toEqual({ ok: false, kind: 'error', message: 'timed out' });
    expect(server.exchanges).toEqual([]);
    expect(store.value).toBeNull();
  });

  it('sends its client with the code exchange', async () => {
    const server = fakeServer();
    const service = createAccountService({ client: 'launcher', origin: ORIGIN, store: memoryStore(), now: at, ...server });
    await service.signIn();
    expect(server.exchanges[0]).toMatchObject({ client: 'launcher' });
  });

  it('a newer sign-in cancels the one in flight', async () => {
    const server = fakeServer({ neverCallBack: true });
    const service = createAccountService({ client: 'studio', origin: ORIGIN, store: memoryStore(), timeoutMs: 2_000, now: at, ...server });
    const first = service.signIn();
    await vi.waitFor(() => expect(server.openExternal).toHaveBeenCalledTimes(1));
    const second = service.signIn();
    expect(await first).toEqual({ ok: false, kind: 'error', message: 'cancelled' });
    await vi.waitFor(() => expect(server.openExternal).toHaveBeenCalledTimes(2));
    await service.signOut();
    expect(await second).toEqual({ ok: false, kind: 'error', message: 'cancelled' });
  });

  it('times out when the browser never comes back, and stops listening', async () => {
    const server = fakeServer({ neverCallBack: true });
    const service = createAccountService({ client: 'studio', origin: ORIGIN, store: memoryStore(), timeoutMs: 50, now: at, ...server });
    expect(await service.signIn()).toEqual({ ok: false, kind: 'error', message: 'timed out' });
    const redirect = server.authorizeUrl()!.searchParams.get('redirect_uri')!;
    await expect(visit(`${redirect}?code=x&state=y`)).rejects.toThrow();
  });

  it('signs out: revokes on the server and clears the vault', async () => {
    const server = fakeServer();
    const store = memoryStore(JSON.stringify({ token: 'session-token', expiresAt: EXPIRES, account: ACCOUNT }));
    const onChanged = vi.fn();
    const service = createAccountService({ client: 'studio', origin: ORIGIN, store, onChanged, now: at, ...server });
    expect(await service.signOut()).toEqual({ ok: true });
    expect(server.fetch).toHaveBeenCalledWith(
      `${ORIGIN}/api/v1/auth/desktop/revoke`,
      expect.objectContaining({ method: 'POST', headers: { authorization: 'Bearer session-token' } }),
    );
    expect(store.value).toBeNull();
    expect(onChanged).toHaveBeenCalledWith(null);
    expect(await service.current()).toBeNull();
  });

  it('still clears the vault when the server cannot be reached', async () => {
    const store = memoryStore(JSON.stringify({ token: 't', expiresAt: EXPIRES, account: ACCOUNT }));
    const service = createAccountService({
      client: 'studio',
      origin: ORIGIN,
      store,
      now: at,
      openExternal: async () => {},
      fetch: async () => {
        throw new Error('offline');
      },
    });
    expect(await service.signOut()).toEqual({ ok: true });
    expect(store.value).toBeNull();
  });

  it('treats an expired or corrupt session as signed out', async () => {
    const expired = memoryStore(JSON.stringify({ token: 't', expiresAt: '2026-01-01T00:00:00.000Z', account: ACCOUNT }));
    const service = createAccountService({ client: 'studio', origin: ORIGIN, store: expired, now: at, openExternal: async () => {}, fetch: async () => new Response() });
    expect(await service.current()).toBeNull();
    expect(expired.value).toBeNull();
    const corrupt = memoryStore('{not json');
    const other = createAccountService({ client: 'studio', origin: ORIGIN, store: corrupt, now: at, openExternal: async () => {}, fetch: async () => new Response() });
    expect(await other.authHeader()).toBeNull();
  });

  it('mints a handoff code with the bearer, and refuses when signed out (Phase 156 D)', async () => {
    const session = JSON.stringify({ token: 'launcher-token', expiresAt: EXPIRES, account: ACCOUNT });
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ ok: true, data: { code: 'c'.repeat(43) } }));
    const deps = { client: 'launcher' as const, origin: ORIGIN, openExternal: vi.fn(), fetch, now: at };
    const signedIn = createAccountService({ ...deps, store: memoryStore(session) });
    const minted = await signedIn.createHandoff();
    if (!minted.ok) throw new Error('expected a code');
    expect(minted.value.code).toBe('c'.repeat(43));
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`${ORIGIN}/api/v1/auth/desktop/handoff`);
    expect(init).toMatchObject({ method: 'POST', headers: { authorization: 'Bearer launcher-token' } });
    // The challenge goes to the server; the verifier stays with the caller.
    const { code_challenge } = JSON.parse(String(init?.body)) as { code_challenge: string };
    expect(code_challenge).toBe(createHash('sha256').update(minted.value.verifier).digest('base64url'));
    const signedOut = createAccountService({ ...deps, store: memoryStore() });
    expect(await signedOut.createHandoff()).toMatchObject({ ok: false, message: 'Not signed in' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('redeems a handoff code into its own session, only while signed out', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({ ok: true, data: { token: 'studio-token', expiresAt: EXPIRES, account: ACCOUNT } }),
    );
    const store = memoryStore();
    const onChanged = vi.fn();
    const service = createAccountService({ client: 'studio', origin: ORIGIN, openExternal: vi.fn(), fetch, store, onChanged, now: at });
    expect(await service.redeemHandoff('h'.repeat(43), 'v'.repeat(64))).toEqual({ ok: true, value: ACCOUNT });
    expect(JSON.parse(String(fetch.mock.calls[0]![1]?.body))).toEqual({
      code: 'h'.repeat(43),
      code_verifier: 'v'.repeat(64),
      client: 'studio',
    });
    expect(JSON.parse(store.value!)).toMatchObject({ token: 'studio-token' });
    expect(onChanged).toHaveBeenCalledWith(ACCOUNT);
    // Already signed in: no request, no swap.
    expect(await service.redeemHandoff('i'.repeat(43), 'v'.repeat(64))).toMatchObject({ ok: false, message: 'Already signed in' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reports a refused handoff code without storing anything', async () => {
    const fetch = vi.fn(async () => Response.json({ ok: false, kind: 'invalid', message: 'Invalid or expired code' }, { status: 400 }));
    const store = memoryStore();
    const service = createAccountService({ client: 'studio', origin: ORIGIN, openExternal: vi.fn(), fetch, store, now: at });
    expect(await service.redeemHandoff('h'.repeat(43), 'v'.repeat(64))).toEqual({ ok: false, kind: 'error', message: 'Invalid or expired code' });
    expect(store.value).toBeNull();
  });

  it('passes the handoff verifier through a user-only file, read once', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'handoff-'));
    await writeHandoffVerifier(dir, 'code-1', 'secret-verifier');
    expect(statSync(handoffVerifierPath(dir, 'code-1')).mode & 0o777).toBe(0o600);
    expect(handoffVerifierPath(dir, 'code-1')).not.toContain('code-1');
    expect(await takeHandoffVerifier(dir, 'code-1')).toBe('secret-verifier');
    expect(await takeHandoffVerifier(dir, 'code-1')).toBeNull();
    expect(await takeHandoffVerifier(dir, 'other')).toBeNull();
  });

  it('cancel abandons a pending sign-in without touching the session', async () => {
    const server = fakeServer({ neverCallBack: true });
    const store = memoryStore('kept');
    const service = createAccountService({ client: 'launcher', origin: ORIGIN, store, now: at, ...server });
    const pending = service.signIn();
    await vi.waitFor(() => expect(server.openExternal).toHaveBeenCalled());
    service.cancel();
    expect(await pending).toEqual({ ok: false, kind: 'error', message: 'cancelled' });
    expect(store.value).toBe('kept');
  });

  it('imports nothing from the runtime, so the launcher can bundle it by path', () => {
    const source = readFileSync(join(__dirname, 'account-service.ts'), 'utf8');
    const imports = [...source.matchAll(/^import[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    expect(imports.sort()).toEqual([
      '@midnite/studio-shared/account',
      'node:crypto',
      'node:fs/promises',
      'node:http',
      'node:net',
      'node:path',
    ]);
  });
});
