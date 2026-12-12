import type { AccountSummary } from '@midnite/studio-shared/account';
import { describe, expect, it, vi } from 'vitest';

import { DESKTOP_CODE_TTL_MS, makeAuthorizeHandler, makeCompleteHandler, makeRevokeHandler, makeTokenHandler } from './desktop';
import { createMemoryDesktopAuthStore } from './desktop-store';
import { s256 } from './pkce';
import type { SessionUser } from './session';

const ORIGIN = 'https://account.example.test';
const VERIFIER = 'v'.repeat(20) + '-._~' + 'A1'.repeat(20);
const CHALLENGE = s256(VERIFIER);
const STATE = 'state-0123456789abcdef';
const REDIRECT = 'http://127.0.0.1:49152/callback';

const ACCOUNT: AccountSummary = {
  userId: 'user-1',
  email: 'ada@example.test',
  name: 'Ada',
  tenantId: '00000000-0000-4000-8000-000000000001',
  tenantName: "Ada's workspace",
  role: 'admin',
  isPlatformAdmin: false,
};

const SIGNED_IN: SessionUser = {
  userId: 'user-1',
  email: 'ada@example.test',
  name: 'Ada',
  isPlatformAdmin: false,
  defaultTenantId: ACCOUNT.tenantId,
  audience: 'app',
  sessionToken: 'browser-session',
  expiresAt: new Date('2027-01-01T00:00:00Z'),
};

function authorizeUrl(overrides: Record<string, string | null> = {}) {
  const params: Record<string, string | null> = {
    redirect_uri: REDIRECT,
    state: STATE,
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    client: 'studio',
    ...overrides,
  };
  const url = new URL('/desktop/authorize', ORIGIN);
  for (const [k, v] of Object.entries(params)) if (v !== null) url.searchParams.set(k, v);
  return url.toString();
}

function harness() {
  let clock = new Date('2026-12-12T10:00:00Z');
  const store = createMemoryDesktopAuthStore();
  const now = () => clock;
  const createSession = vi.fn(async () => ({ token: 'desktop-session', expiresAt: new Date('2027-01-11T10:00:00Z') }));
  const authorize = makeAuthorizeHandler({ store, now });
  const complete = makeCompleteHandler({ store, resolveSession: async () => SIGNED_IN, now });
  const token = makeTokenHandler({ store, createSession, loadSummary: async () => ACCOUNT, now });
  const tick = (ms: number) => {
    clock = new Date(clock.getTime() + ms);
  };
  /** authorize → complete, returning the code the app's loopback would receive. */
  async function codeFor(): Promise<string> {
    const started = await authorize(new Request(authorizeUrl()), undefined);
    const id = new URL(started.headers.get('location')!).searchParams.get('desktop')!;
    const done = await complete(new Request(`${ORIGIN}/desktop/complete?request=${id}`), undefined);
    return new URL(done.headers.get('location')!).searchParams.get('code')!;
  }
  const exchange = (code: string, verifier = VERIFIER) =>
    token(
      new Request(`${ORIGIN}/api/v1/auth/desktop/token`, {
        method: 'POST',
        body: JSON.stringify({ code, code_verifier: verifier }),
      }),
      undefined,
    );
  return { store, authorize, complete, token, createSession, tick, codeFor, exchange };
}

describe('GET /desktop/authorize', () => {
  it('stores a pending request and sends the browser to /login?desktop=<id>', async () => {
    const { authorize, store } = harness();
    const response = await authorize(new Request(authorizeUrl()), undefined);
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get('location')!);
    expect(location.origin).toBe(ORIGIN);
    expect(location.pathname).toBe('/login');
    expect(location.searchParams.get('desktop')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(store.sizes().requests).toBe(1);
  });

  it('lands on /signup when asked', async () => {
    const { authorize } = harness();
    const response = await authorize(new Request(authorizeUrl({ screen: 'signup' })), undefined);
    expect(new URL(response.headers.get('location')!).pathname).toBe('/signup');
  });

  it.each([
    ['http://localhost', { redirect_uri: 'http://localhost:49152/callback' }],
    ['https://127.0.0.1', { redirect_uri: 'https://127.0.0.1:49152/callback' }],
    ['a non-/callback path', { redirect_uri: 'http://127.0.0.1:49152/done' }],
    ['a missing challenge', { code_challenge: null }],
    ['a plain challenge method', { code_challenge_method: 'plain' }],
    ['a missing state', { state: null }],
    ['an unknown client', { client: 'browser' }],
  ])('rejects %s', async (_label, overrides) => {
    const { authorize, store } = harness();
    const response = await authorize(new Request(authorizeUrl(overrides)), undefined);
    expect(response.status).toBe(400);
    expect(response.headers.get('location')).toBeNull();
    expect(store.sizes().requests).toBe(0);
  });
});

describe('GET /desktop/complete', () => {
  it('sends a signed-out browser to log in first, keeping the request', async () => {
    const store = createMemoryDesktopAuthStore();
    const authorize = makeAuthorizeHandler({ store });
    const complete = makeCompleteHandler({ store, resolveSession: async () => null });
    const id = new URL((await authorize(new Request(authorizeUrl()), undefined)).headers.get('location')!).searchParams.get('desktop');
    const response = await complete(new Request(`${ORIGIN}/desktop/complete?request=${id}`), undefined);
    expect(new URL(response.headers.get('location')!).pathname).toBe('/login');
    expect(store.sizes()).toEqual({ requests: 1, codes: 0 });
  });

  it('redirects to the loopback with a one-time code and the same state, once', async () => {
    const { authorize, complete } = harness();
    const id = new URL((await authorize(new Request(authorizeUrl()), undefined)).headers.get('location')!).searchParams.get('desktop');
    const first = await complete(new Request(`${ORIGIN}/desktop/complete?request=${id}`), undefined);
    const target = new URL(first.headers.get('location')!);
    expect(`${target.origin}${target.pathname}`).toBe(REDIRECT);
    expect(target.searchParams.get('state')).toBe(STATE);
    expect(target.searchParams.get('code')).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const again = await complete(new Request(`${ORIGIN}/desktop/complete?request=${id}`), undefined);
    expect(again.status).toBe(400);
  });

  it('refuses an expired request', async () => {
    const { authorize, complete, tick } = harness();
    const id = new URL((await authorize(new Request(authorizeUrl()), undefined)).headers.get('location')!).searchParams.get('desktop');
    tick(10 * 60 * 1000 + 1);
    const response = await complete(new Request(`${ORIGIN}/desktop/complete?request=${id}`), undefined);
    expect(response.status).toBe(400);
  });
});

describe('POST /api/v1/auth/desktop/token', () => {
  it('exchanges a code and the right verifier for a session and the account', async () => {
    const { codeFor, exchange, createSession } = harness();
    const response = await exchange(await codeFor());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      data: { token: 'desktop-session', expiresAt: '2027-01-11T10:00:00.000Z', account: ACCOUNT },
    });
    expect(createSession).toHaveBeenCalledWith('user-1');
  });

  it('rejects a wrong verifier, and the code is burned by the attempt', async () => {
    const { codeFor, exchange, createSession } = harness();
    const code = await codeFor();
    const wrong = await exchange(code, 'w'.repeat(64));
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toMatchObject({ ok: false, kind: 'invalid' });
    expect((await exchange(code)).status).toBe(400);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('rejects a reused code', async () => {
    const { codeFor, exchange } = harness();
    const code = await codeFor();
    expect((await exchange(code)).status).toBe(200);
    const reused = await exchange(code);
    expect(reused.status).toBe(400);
    expect(await reused.json()).toMatchObject({ ok: false, kind: 'invalid', message: 'Invalid or expired code' });
  });

  it('rejects a code older than 60 seconds', async () => {
    const { codeFor, exchange, tick } = harness();
    const code = await codeFor();
    tick(DESKTOP_CODE_TTL_MS);
    expect((await exchange(code)).status).toBe(400);
  });

  it('rejects a malformed body', async () => {
    const { token } = harness();
    const response = await token(new Request(`${ORIGIN}/x`, { method: 'POST', body: '{"code":1}' }), undefined);
    expect(response.status).toBe(400);
  });
});

describe('POST /api/v1/auth/desktop/revoke', () => {
  it('deletes the bearer session, and refuses without one', async () => {
    const deleteSession = vi.fn(async () => {});
    const signedIn = makeRevokeHandler({ resolveSession: async () => SIGNED_IN, deleteSession });
    expect((await signedIn(new Request(`${ORIGIN}/x`, { method: 'POST' }), undefined)).status).toBe(200);
    expect(deleteSession).toHaveBeenCalledWith('browser-session');
    const anonymous = makeRevokeHandler({ resolveSession: async () => null, deleteSession });
    expect((await anonymous(new Request(`${ORIGIN}/x`, { method: 'POST' }), undefined)).status).toBe(401);
  });
});
