import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { getAdminEnv } from '../../env';
import { serverApi } from '../../lib/session';
import { SESSION_COOKIE, unsealSession } from '../../lib/session-cookie';

// Signing out. POST (the nav's Sign out button) ends the admin session on the
// server first, then clears the cookie. GET is where a page lands when the
// server's gate refused its call — that session is already dead server-side —
// so it only clears the cookie. A cross-site GET can do no more than sign the
// admin out of a session the server no longer honours.
export const dynamic = 'force-dynamic';

async function clearAndLeave(): Promise<never> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/login');
}

export async function GET(): Promise<never> {
  return clearAndLeave();
}

export async function POST(): Promise<never> {
  const jar = await cookies();
  const session = await unsealSession(jar.get(SESSION_COOKIE)?.value, getAdminEnv().ADMIN_SESSION_SECRET);
  // Best effort: a failure here still clears the cookie, and the session ends by itself within 12 hours.
  if (session) await serverApi().as(session.token).signOut();
  return clearAndLeave();
}
