import type { SessionAudience } from '../db/schema';
import { getAuth, type Auth } from './auth';

// Who is calling: the one way a route turns a request into a user. A browser
// sends Better Auth's session cookie; a desktop app sends
// `Authorization: Bearer <session token>`, which the `bearer` plugin reads the
// same way. A session issued for another audience counts as no session at all,
// so a desktop (`app`) token never opens an admin route and vice versa.

export interface SessionUser {
  userId: string;
  email: string;
  name: string | null;
  isPlatformAdmin: boolean;
  defaultTenantId: string | null;
  audience: SessionAudience;
  /** The session's own token — what `DELETE /api/v1/me` and revoke act on. Never log it. */
  sessionToken: string;
  expiresAt: Date;
  /** When this session was issued: `DELETE /api/v1/me` wants a recent one. */
  sessionCreatedAt: Date;
}

/** Resolves a request to its signed-in user, or null. Handlers take one of these, so tests pass a fake. */
export type ResolveSession = (request: Request) => Promise<SessionUser | null>;

export function makeResolveSession(auth: () => Auth, audience: SessionAudience = 'app'): ResolveSession {
  return async (request) => {
    // An admin session is 12 hours and never slides (Theme G). Better Auth's refresh
    // rule (`expiresAt - expiresIn + updateAge <= now`) would otherwise read a 12-hour
    // session against the 30-day `expiresIn` and extend it to 30 days on first use.
    const found = await auth().api.getSession({
      headers: request.headers,
      ...(audience === 'admin' ? { query: { disableRefresh: true } } : {}),
    });
    if (!found) return null;
    const sessionAudience = (found.session as { audience?: string }).audience ?? 'app';
    if (sessionAudience !== audience) return null;
    const u = found.user as typeof found.user & { isPlatformAdmin?: boolean | null; defaultTenantId?: string | null };
    return {
      userId: u.id,
      email: u.email,
      name: u.name || null,
      isPlatformAdmin: u.isPlatformAdmin === true,
      defaultTenantId: u.defaultTenantId ?? null,
      audience,
      sessionToken: found.session.token,
      expiresAt: new Date(found.session.expiresAt),
      sessionCreatedAt: new Date(found.session.createdAt),
    };
  };
}

/** `getSessionUser(request)` — the signed-in `app`-audience user, or null. Theme G passes `'admin'`. */
export function getSessionUser(request: Request, audience: SessionAudience = 'app'): Promise<SessionUser | null> {
  return makeResolveSession(getAuth, audience)(request);
}
