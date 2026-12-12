import type { AccountSummary } from '@midnite/studio-shared/account';
import { z } from 'zod';

import { DESKTOP_CLIENTS } from '../db/schema';
import { fail, ok, route } from '../lib/respond';
import type { DesktopAuthStore } from './desktop-store';
import {
  CODE_CHALLENGE,
  OPAQUE_ID,
  randomOpaqueId,
  sha256Hex,
  STATE,
  validLoopbackRedirect,
  verifierMatches,
} from './pkce';
import type { ResolveSession } from './session';

// Desktop sign-in: RFC 8252 loopback redirect + RFC 7636 PKCE (S256 only).
//
//   app ─▶ GET /desktop/authorize?redirect_uri&state&code_challenge&code_challenge_method=S256&client
//          stores a pending request (10 min) ─▶ 302 /login?desktop=<id>   (or /signup?desktop=<id>)
//   browser signs in ─▶ GET /desktop/complete?request=<id>
//          consumes the request, mints a one-time code (60 s) ─▶ 302 redirect_uri?code&state
//   app ─▶ POST /api/v1/auth/desktop/token { code, code_verifier }
//          deletes the code, checks the verifier ─▶ { token, expiresAt, account }
//
// The desktop session is a fresh Better Auth session for the user (audience
// `app`), separate from the browser's cookie session.

export const DESKTOP_REQUEST_TTL_MS = 10 * 60 * 1000;
export const DESKTOP_CODE_TTL_MS = 60 * 1000;

const noStore = { 'cache-control': 'no-store' };

/** A plain-text page for the browser: these routes are visited, not fetched. */
function browserError(message: string, status = 400): Response {
  return new Response(`${message}\n`, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...noStore } });
}

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { location, ...noStore } });
}

export interface AuthorizeDeps {
  store: DesktopAuthStore;
  now?: () => Date;
}

/** `GET /desktop/authorize`. */
export function makeAuthorizeHandler({ store, now = () => new Date() }: AuthorizeDeps) {
  return route(async (request) => {
    const params = new URL(request.url).searchParams;
    const redirectUri = validLoopbackRedirect(params.get('redirect_uri'));
    if (!redirectUri) return browserError('redirect_uri must be http://127.0.0.1:<port>/callback.');
    const state = params.get('state') ?? '';
    if (!STATE.test(state)) return browserError('state is missing or malformed.');
    const challenge = params.get('code_challenge') ?? '';
    if (!CODE_CHALLENGE.test(challenge)) return browserError('code_challenge is missing or malformed.');
    if (params.get('code_challenge_method') !== 'S256') return browserError('code_challenge_method must be S256.');
    const client = z.enum(DESKTOP_CLIENTS).safeParse(params.get('client'));
    if (!client.success) return browserError('client must be studio or launcher.');
    const screen = params.get('screen') === 'signup' ? 'signup' : 'login';

    const at = now();
    await store.prune(at);
    const id = randomOpaqueId();
    await store.createRequest({
      id,
      client: client.data,
      redirectUri,
      state,
      codeChallenge: challenge,
      expiresAt: new Date(at.getTime() + DESKTOP_REQUEST_TTL_MS),
    });
    return redirect(new URL(`/${screen}?desktop=${id}`, request.url).toString());
  });
}

export interface CompleteDeps {
  store: DesktopAuthStore;
  resolveSession: ResolveSession;
  now?: () => Date;
}

/** `GET /desktop/complete?request=<id>` — the browser lands here once signed in. */
export function makeCompleteHandler({ store, resolveSession, now = () => new Date() }: CompleteDeps) {
  return route(async (request) => {
    const id = new URL(request.url).searchParams.get('request') ?? '';
    if (!OPAQUE_ID.test(id)) return browserError('This sign-in link is not valid. Start again from the app.');
    const signedIn = await resolveSession(request);
    if (!signedIn) return redirect(new URL(`/login?desktop=${id}`, request.url).toString());

    const at = now();
    const pending = await store.consumeRequest(id, at);
    if (!pending) return browserError('This sign-in link has expired or was already used. Start again from the app.');

    const code = randomOpaqueId();
    await store.createCode({
      codeHash: sha256Hex(code),
      userId: signedIn.userId,
      client: pending.client,
      codeChallenge: pending.codeChallenge,
      expiresAt: new Date(at.getTime() + DESKTOP_CODE_TTL_MS),
    });
    const target = new URL(pending.redirectUri);
    target.searchParams.set('code', code);
    target.searchParams.set('state', pending.state);
    return redirect(target.toString());
  });
}

export const DesktopTokenRequestSchema = z.object({
  code: z.string().regex(OPAQUE_ID),
  code_verifier: z.string().min(1).max(256),
});

export interface IssuedSession {
  token: string;
  expiresAt: Date;
}

export interface TokenDeps {
  store: DesktopAuthStore;
  /** A new `app`-audience session for the user. */
  createSession: (userId: string) => Promise<IssuedSession>;
  loadSummary: (userId: string) => Promise<AccountSummary | null>;
  now?: () => Date;
}

const INVALID_CODE = 'Invalid or expired code';

/** `POST /api/v1/auth/desktop/token`. */
export function makeTokenHandler({ store, createSession, loadSummary, now = () => new Date() }: TokenDeps) {
  return route(async (request) => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return fail('invalid', 'Expected a JSON body');
    }
    const parsed = DesktopTokenRequestSchema.safeParse(body);
    if (!parsed.success) return fail('invalid', 'Expected { code, code_verifier }');

    // Taken (deleted) before any check, so a wrong verifier burns the code too.
    const code = await store.takeCode(sha256Hex(parsed.data.code));
    if (!code || code.expiresAt <= now()) return fail('invalid', INVALID_CODE);
    if (!verifierMatches(parsed.data.code_verifier, code.codeChallenge)) return fail('invalid', INVALID_CODE);

    const account = await loadSummary(code.userId);
    if (!account) return fail('not-found', 'Account not found');
    const issued = await createSession(code.userId);
    return ok({ token: issued.token, expiresAt: issued.expiresAt.toISOString(), account }, { headers: noStore });
  });
}

export interface RevokeDeps {
  resolveSession: ResolveSession;
  deleteSession: (token: string) => Promise<void>;
}

/** `POST /api/v1/auth/desktop/revoke` — ends the bearer's own session (desktop sign-out). */
export function makeRevokeHandler({ resolveSession, deleteSession }: RevokeDeps) {
  return route(async (request) => {
    const signedIn = await resolveSession(request);
    if (!signedIn) return fail('unauthorized', 'Not signed in');
    await deleteSession(signedIn.sessionToken);
    return ok(null);
  });
}
