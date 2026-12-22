import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { getAdminEnv } from '../env';
import { createServerApi, isGateRefusal, type AdminApi, type ApiResult, type ServerApi } from './server-api';
import { SESSION_COOKIE, unsealSession, type AdminSession } from './session-cookie';

// Server-side helpers for pages and actions: read the sealed session cookie and
// hand back a server-api client bound to it. Never imported by a client component.

export function serverApi(): ServerApi {
  const env = getAdminEnv();
  return createServerApi({ origin: env.MIDNITE_SERVER_ORIGIN, appSecret: env.ADMIN_APP_SECRET });
}

export async function currentSession(): Promise<AdminSession | null> {
  const jar = await cookies();
  return unsealSession(jar.get(SESSION_COOKIE)?.value, getAdminEnv().ADMIN_SESSION_SECRET);
}

/** The signed-in admin and a client acting as them; otherwise to `/login`. */
export async function requireAdmin(): Promise<{ session: AdminSession; api: AdminApi }> {
  const session = await currentSession();
  if (!session) redirect('/login');
  return { session, api: serverApi().as(session.token) };
}

/**
 * A result, unless the server's gate refused it — then the session is revoked or
 * the user is no longer an admin, and `/logout` clears the cookie.
 */
export function orSignOut<T>(result: ApiResult<T>): ApiResult<T> {
  if (process.env.NODE_ENV !== 'production') return result;
  if (isGateRefusal(result)) redirect('/logout');
  return result;
}
