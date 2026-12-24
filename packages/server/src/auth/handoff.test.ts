import type { AccountSummary } from '@midnite/studio-shared/account';
import { describe, expect, it, vi } from 'vitest';

import { DESKTOP_CODE_TTL_MS, makeTokenHandler } from './desktop';
import { createMemoryDesktopAuthStore } from './desktop-store';
import { makeHandoffHandler, makeHandoffRedeemHandler } from './handoff';
import { s256, sha256Hex } from './pkce';
import type { SessionUser } from './session';

const ORIGIN = 'https://account.example.test';
const VERIFIER = 'h'.repeat(20) + '-._~' + 'B2'.repeat(20);
const CHALLENGE = s256(VERIFIER);

const ACCOUNT: AccountSummary = {
  userId: 'user-1',
  email: 'ada@example.test',
  name: 'Ada',
  tenantId: '00000000-0000-4000-8000-000000000001',
  tenantName: "Ada's workspace",
  role: 'admin',
  isPlatformAdmin: false,
};

const LAUNCHER_SESSION: SessionUser = {
  userId: 'user-1',
  email: 'ada@example.test',
  name: 'Ada',
  isPlatformAdmin: false,
  defaultTenantId: ACCOUNT.tenantId,
  audience: 'app',
  sessionToken: 'launcher-session',
  expiresAt: new Date('2027-01-01T00:00:00Z'),
  sessionCreatedAt: new Date('2026-12-12T09:59:00Z'),
};

function harness(signedIn: SessionUser | null = LAUNCHER_SESSION) {
  let clock = new Date('2026-12-12T10:00:00Z');
  const now = () => clock;
  const store = createMemoryDesktopAuthStore();
  const createSession = vi.fn(async () => ({ token: 'studio-session', expiresAt: new Date('2027-01-11T10:00:00Z') }));
  const mint = makeHandoffHandler({ store, resolveSession: async () => signedIn, now });
  const redeem = makeHandoffRedeemHandler({ store, createSession, loadSummary: async () => ACCOUNT, now });
  const token = makeTokenHandler({ store, createSession, loadSummary: async () => ACCOUNT, now });
  const post = (path: string, body?: unknown) =>
    new Request(`${ORIGIN}${path}`, { method: 'POST', ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  async function codeFor(): Promise<string> {
    const response = await mint(post('/api/v1/auth/desktop/handoff', { code_challenge: CHALLENGE }), undefined);
    return ((await response.json()) as { data: { code: string } }).data.code;
  }
  const redeemCode = (code: string, client = 'studio', verifier = VERIFIER) =>
    redeem(post('/api/v1/auth/desktop/handoff/redeem', { code, code_verifier: verifier, client }), undefined);
  const tick = (ms: number) => {
    clock = new Date(clock.getTime() + ms);
  };
  return { store, mint, redeemCode, token, post, codeFor, createSession, tick };
}

describe('POST /api/v1/auth/desktop/handoff', () => {
  it('mints a one-time code for the bearer, uncached', async () => {
    const { mint, post, store } = harness();
    const response = await mint(post('/api/v1/auth/desktop/handoff', { code_challenge: CHALLENGE }), undefined);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = (await response.json()) as { ok: true; data: { code: string } };
    expect(body.data.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(store.sizes().codes).toBe(1);
  });

  it('refuses a signed-out caller, and a missing or malformed challenge', async () => {
    const signedOut = harness(null);
    expect((await signedOut.mint(signedOut.post('/api/v1/auth/desktop/handoff', { code_challenge: CHALLENGE }), undefined)).status).toBe(401);
    const { mint, post, store } = harness();
    expect((await mint(post('/api/v1/auth/desktop/handoff'), undefined)).status).toBe(400);
    expect((await mint(post('/api/v1/auth/desktop/handoff', { code_challenge: 'short' }), undefined)).status).toBe(400);
    expect(store.sizes().codes).toBe(0);
  });
});

describe('POST /api/v1/auth/desktop/handoff/redeem', () => {
  it('exchanges the code for a fresh Studio session and the account', async () => {
    const { codeFor, redeemCode, createSession } = harness();
    const response = await redeemCode(await codeFor());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      data: { token: 'studio-session', expiresAt: '2027-01-11T10:00:00.000Z', account: ACCOUNT },
    });
    expect(createSession).toHaveBeenCalledWith('user-1');
  });

  it('refuses the code without its verifier — a link alone signs nobody in — and burns it', async () => {
    const { codeFor, redeemCode, createSession } = harness();
    const code = await codeFor();
    expect((await redeemCode(code, 'studio', 'w'.repeat(64))).status).toBe(400);
    expect((await redeemCode(code)).status).toBe(400);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('accepts a code once', async () => {
    const { codeFor, redeemCode } = harness();
    const code = await codeFor();
    expect((await redeemCode(code)).status).toBe(200);
    const again = await redeemCode(code);
    expect(again.status).toBe(400);
    expect(await again.json()).toMatchObject({ ok: false, kind: 'invalid', message: 'Invalid or expired code' });
  });

  it('refuses a code older than 60 seconds', async () => {
    const { codeFor, redeemCode, tick, createSession } = harness();
    const code = await codeFor();
    tick(DESKTOP_CODE_TTL_MS);
    expect((await redeemCode(code)).status).toBe(400);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('refuses another client and a malformed body', async () => {
    const { codeFor, redeemCode, post, store, createSession } = harness();
    expect((await redeemCode(await codeFor(), 'launcher')).status).toBe(400);
    const redeem = makeHandoffRedeemHandler({ store, createSession, loadSummary: async () => ACCOUNT });
    expect((await redeem(post('/x', { code: 1, code_verifier: VERIFIER, client: 'studio' }), undefined)).status).toBe(400);
    expect((await redeem(new Request(`${ORIGIN}/x`, { method: 'POST', body: 'nope' }), undefined)).status).toBe(400);
  });

  it('refuses a PKCE sign-in code, which only the token route with its verifier may spend', async () => {
    const { store, redeemCode, createSession } = harness();
    const code = 'p'.repeat(43);
    await store.createCode({
      codeHash: sha256Hex(code),
      userId: 'user-1',
      client: 'studio',
      codeChallenge: s256('v'.repeat(64)),
      expiresAt: new Date('2026-12-12T10:01:00Z'),
    });
    expect((await redeemCode(code)).status).toBe(400);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('a handoff code cannot be spent at the PKCE token route', async () => {
    const { codeFor, token, post, createSession } = harness();
    const code = await codeFor();
    const response = await token(
      post('/api/v1/auth/desktop/token', { code, code_verifier: VERIFIER, client: 'studio' }),
      undefined,
    );
    expect(response.status).toBe(400);
    expect(createSession).not.toHaveBeenCalled();
  });
});
