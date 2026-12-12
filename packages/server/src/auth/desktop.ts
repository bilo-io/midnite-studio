import type { AccountSummary } from '@midnite/studio-shared/account';
import { z } from 'zod';

import { DESKTOP_CLIENTS, type DesktopClient } from '../db/schema';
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
//   browser signs in ─▶ GET /desktop/complete?request=<id>   (a consent page naming the app)
//   user confirms   ─▶ POST /desktop/complete (same-origin only)
//          consumes the request, mints a one-time code (60 s) ─▶ 303 redirect_uri?code&state
//   app ─▶ POST /api/v1/auth/desktop/token { code, code_verifier, client }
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

const CLIENT_LABEL: Record<DesktopClient, string> = { studio: 'Midnyte Studio', launcher: 'Midnyte Apps' };

/** The consent page. Every interpolated value is a fixed label, an email (escaped) or a checked opaque id. */
function consentPage(client: DesktopClient, email: string, id: string): Response {
  const escape = (value: string) =>
    value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
  const app = CLIENT_LABEL[client];
  const html =
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>Sign in to ${app}</title>` +
    `<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem">` +
    `<h1>Sign in to ${app} on this Mac?</h1>` +
    `<p>${app} is asking to use your Midnyte Account, <strong>${escape(email)}</strong>. Continue only if you just started this sign-in from the app.</p>` +
    `<form method="post" action="/desktop/complete"><input type="hidden" name="request" value="${id}">` +
    `<button type="submit">Continue to ${app}</button></form>` +
    `<p><a href="/">Cancel</a></p></body></html>`;
  return new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      // The page carries a request id: no caching, no framing (a framed consent button is a clickjack).
      'x-frame-options': 'DENY',
      'content-security-policy': "frame-ancestors 'none'; form-action 'self'",
      ...noStore,
    },
  });
}

/** Whether a POST came from our own page: the browser's `Origin`, else `Sec-Fetch-Site`. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (origin) return origin === new URL(request.url).origin;
  return request.headers.get('sec-fetch-site') === 'same-origin';
}

/**
 * `GET /desktop/complete?request=<id>` — the browser lands here once signed in,
 * and is asked to confirm. Nothing is minted on a GET: a browser that is already
 * signed in must not hand a code to whoever made the request just because it
 * followed a link.
 */
export function makeCompletePageHandler({ store, resolveSession, now = () => new Date() }: CompleteDeps) {
  return route(async (request) => {
    const id = new URL(request.url).searchParams.get('request') ?? '';
    if (!OPAQUE_ID.test(id)) return browserError('This sign-in link is not valid. Start again from the app.');
    const signedIn = await resolveSession(request);
    if (!signedIn) return redirect(new URL(`/login?desktop=${id}`, request.url).toString());
    const pending = await store.peekRequest(id, now());
    if (!pending) return browserError('This sign-in link has expired or was already used. Start again from the app.');
    return consentPage(pending.client, signedIn.email, id);
  });
}

/** `POST /desktop/complete` (form: `request=<id>`) — the consent button: consumes the request, mints the code. */
export function makeCompleteHandler({ store, resolveSession, now = () => new Date() }: CompleteDeps) {
  return route(async (request) => {
    if (!sameOrigin(request)) return browserError('This confirmation did not come from the sign-in page.', 403);
    let id = '';
    try {
      id = String((await request.formData()).get('request') ?? '');
    } catch {
      return browserError('This sign-in link is not valid. Start again from the app.');
    }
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
    // 303: the browser follows a POST's answer with a GET to the loopback.
    return new Response(null, { status: 303, headers: { location: target.toString(), ...noStore } });
  });
}

export const DesktopTokenRequestSchema = z.object({
  code: z.string().regex(OPAQUE_ID),
  code_verifier: z.string().min(1).max(256),
  client: z.enum(DESKTOP_CLIENTS),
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
    if (!parsed.success) return fail('invalid', 'Expected { code, code_verifier, client }');

    // Taken (deleted) before any check, so a wrong verifier burns the code too.
    const code = await store.takeCode(sha256Hex(parsed.data.code));
    if (!code || code.expiresAt <= now()) return fail('invalid', INVALID_CODE);
    if (!verifierMatches(parsed.data.code_verifier, code.codeChallenge)) return fail('invalid', INVALID_CODE);
    // The code was minted for the app that started the flow; another app cannot redeem it.
    if (code.client !== parsed.data.client) return fail('invalid', INVALID_CODE);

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
    return ok(null, { headers: noStore });
  });
}
