import type { SessionAudience } from '../db/schema';
import { logError, type Logger } from '../lib/log';
import { getAuth, SESSION_EXPIRES_IN_S, SESSION_UPDATE_AGE_S, type Auth } from './auth';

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

/**
 * Better Auth's sliding rule for an `app` session: once `updateAge` has passed since
 * the session was (re)issued, extend it to a fresh `expiresIn`.
 */
export function shouldSlide(expiresAt: Date, now: Date): boolean {
  return expiresAt.getTime() - SESSION_EXPIRES_IN_S * 1000 + SESSION_UPDATE_AGE_S * 1000 <= now.getTime();
}

export function makeResolveSession(
  auth: () => Auth,
  audience: SessionAudience = 'app',
  options: { now?: () => Date; log?: Logger } = {},
): ResolveSession {
  const now = options.now ?? (() => new Date());
  const log = options.log ?? logError;
  return async (request) => {
    // Better Auth's own refresh is ALWAYS off here, and the audience is checked
    // before anything is written. Its rule (`expiresAt - expiresIn + updateAge <=
    // now`) reads a 12-hour admin session (Theme G) against the 30-day `expiresIn`
    // and would extend it to 30 days on first sight — even on an app route that
    // then refuses it. So only a session of THIS resolver's audience is touched,
    // and only an `app` session slides.
    const found = await auth().api.getSession({ headers: request.headers, query: { disableRefresh: true } });
    if (!found) return null;
    const sessionAudience = (found.session as { audience?: string }).audience ?? 'app';
    if (sessionAudience !== audience) return null;
    let expiresAt = new Date(found.session.expiresAt);
    if (audience === 'app' && shouldSlide(expiresAt, now())) {
      const next = new Date(now().getTime() + SESSION_EXPIRES_IN_S * 1000);
      try {
        const ctx = await auth().$context;
        await ctx.internalAdapter.updateSession(found.session.token, { expiresAt: next });
        expiresAt = next;
      } catch (error) {
        // A failed slide leaves a still-valid session as it was; it is not worth failing the request.
        log('session slide failed', { error: error instanceof Error ? error.name : typeof error });
      }
    }
    const u = found.user as typeof found.user & { isPlatformAdmin?: boolean | null; defaultTenantId?: string | null };
    return {
      userId: u.id,
      email: u.email,
      name: u.name || null,
      isPlatformAdmin: u.isPlatformAdmin === true,
      defaultTenantId: u.defaultTenantId ?? null,
      audience,
      sessionToken: found.session.token,
      expiresAt,
      sessionCreatedAt: new Date(found.session.createdAt),
    };
  };
}

/** `getSessionUser(request)` — the signed-in `app`-audience user, or null. Theme G passes `'admin'`. */
export function getSessionUser(request: Request, audience: SessionAudience = 'app'): Promise<SessionUser | null> {
  return makeResolveSession(getAuth, audience)(request);
}
