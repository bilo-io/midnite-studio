import { createHash, timingSafeEqual } from 'node:crypto';

import { ADMIN_APP_SCHEME, ADMIN_CLIENT_ID, ADMIN_GATE_REFUSAL, ADMIN_HEADERS } from '@midnite/studio-shared/admin';

import type { SessionUser } from '../auth/session';
import { fail, route } from './respond';

// Who may call `/api/admin/*` (Phase 156 Theme G): the admin app's own server
// side, acting for a platform admin. Three checks, in order:
//
//   1. the app credential — `Authorization: Admin-App <ADMIN_APP_SECRET>` (plus
//      `X-Midnite-Client: admin`), compared in constant time;
//   2. an `admin`-audience session token, in `X-Midnite-Admin-Session` (the
//      `Authorization` header is taken by the credential). A desktop or hosted
//      page session is `app`-audience and resolves to nothing here;
//   3. that the session's user is STILL a platform admin — `admin:revoke` takes
//      effect on the next request, not when the 12-hour session ends.
//
// Every failure is the same `404 not-found`: a caller without all three learns
// nothing, not even that the route exists.

export interface AdminClientDeps {
  /** `ADMIN_APP_SECRET`, read lazily. If it throws (unset), every admin call is a 404. */
  appSecret: () => string;
  /** Resolves a raw `admin`-audience session token to its user, or null. */
  resolveAdminSession: (token: string) => Promise<SessionUser | null>;
}

/** The caller is a platform admin, through the admin app. */
export type AdminCaller = SessionUser;

export const notFound = () => fail('not-found', ADMIN_GATE_REFUSAL);

/**
 * Constant-time string equality. Both sides are hashed first, so the buffers
 * `timingSafeEqual` compares are always 32 bytes and neither the secret's
 * length nor its prefix leaks through timing.
 */
export function safeEqual(given: string, expected: string): boolean {
  const a = createHash('sha256').update(given, 'utf8').digest();
  const b = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(a, b) && given.length === expected.length;
}

/** A session token as Better Auth issues it (optionally signed `token.sig`); anything else is refused before it reaches a header. */
const SESSION_TOKEN = /^[A-Za-z0-9._~+/=-]{16,512}$/;

/** True when the request carries the admin app's credential and client header. */
export function hasAdminAppCredential(request: Request, secret: string): boolean {
  if (!secret) return false;
  if (request.headers.get(ADMIN_HEADERS.client) !== ADMIN_CLIENT_ID) return false;
  const header = request.headers.get('authorization') ?? '';
  const prefix = `${ADMIN_APP_SCHEME} `;
  if (!header.startsWith(prefix)) return false;
  return safeEqual(header.slice(prefix.length), secret);
}

/** A request whose only credential is `Authorization: Bearer <token>` — what Better Auth's `getSession` reads. */
export function bearerRequest(token: string): Request {
  return new Request('http://admin.internal/', { headers: { authorization: `Bearer ${token}` } });
}

/** The secret, or '' when it is unset (so a misconfigured deploy answers 404, never 500). */
function readSecret(deps: Pick<AdminClientDeps, 'appSecret'>): string {
  try {
    return deps.appSecret();
  } catch {
    return '';
  }
}

/** Checks 1 only — for `POST /api/admin/auth/sign-in`, which has no session yet. */
export function makeRequireAdminApp(deps: Pick<AdminClientDeps, 'appSecret'>) {
  return (request: Request): boolean => hasAdminAppCredential(request, readSecret(deps));
}

/** Checks 1–3. Answers the caller, or the 404 to return. */
export function makeRequireAdminClient(deps: AdminClientDeps) {
  return async (request: Request): Promise<AdminCaller | Response> => {
    if (!hasAdminAppCredential(request, readSecret(deps))) return notFound();
    const token = request.headers.get(ADMIN_HEADERS.session)?.trim();
    if (!token || !SESSION_TOKEN.test(token)) return notFound();
    const caller = await deps.resolveAdminSession(token);
    if (!caller || caller.audience !== 'admin' || !caller.isPlatformAdmin) return notFound();
    return caller;
  };
}

export type RequireAdminClient = ReturnType<typeof makeRequireAdminClient>;

/**
 * The one way an `/api/admin/*` handler is built: `requireAdminClient` first,
 * then the handler with the caller, inside `route` (nothing thrown crosses the
 * wire). `admin-routes.test.ts` fails on a route file that skips it.
 */
export function adminRoute<C = unknown>(
  requireAdminClient: RequireAdminClient,
  handler: (request: Request, context: C, caller: AdminCaller) => Response | Promise<Response>,
) {
  return route<C>(async (request, context) => {
    const caller = await requireAdminClient(request);
    if (caller instanceof Response) return caller;
    return handler(request, context, caller);
  });
}
