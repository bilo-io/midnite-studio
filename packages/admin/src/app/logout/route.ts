import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { SESSION_COOKIE } from '../../lib/session-cookie';

// Clears the session cookie. Reached from the nav (POST) and when the server's
// gate refuses a call (GET redirect): the session is revoked or the user lost admin.
export const dynamic = 'force-dynamic';

async function signOut(): Promise<never> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/login');
}

export const GET = signOut;
export const POST = signOut;
