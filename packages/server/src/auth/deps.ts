import { makeLoadAccountSummary } from '../account/summary';
import { getDb } from '../db/client';
import { getEnv } from '../env';
import { getAuth } from './auth';
import { createPostgresDesktopAuthStore } from './desktop-store';
import type { IssuedSession } from './desktop';
import { makeResolveSession } from './session';

// The real dependencies the auth and account routes are built from. Every one is
// lazy — nothing here reads the environment or opens the database at import —
// so `next build` and the handler tests (which pass fakes instead) need neither.

export const desktopStore = createPostgresDesktopAuthStore(getDb);

export const resolveAppSession = makeResolveSession(getAuth, 'app');

export const loadAccountSummary = makeLoadAccountSummary(getDb, () => getEnv('auth').MIDNITE_ADMIN_EMAILS);

/** A fresh `app`-audience session for `userId` (the desktop's bearer token). */
export async function createAppSession(userId: string): Promise<IssuedSession> {
  const ctx = await getAuth().$context;
  const created = await ctx.internalAdapter.createSession(userId, false, { audience: 'app' });
  if (!created) throw new Error('session not created');
  return { token: created.token, expiresAt: new Date(created.expiresAt) };
}

export async function deleteSessionByToken(token: string): Promise<void> {
  const ctx = await getAuth().$context;
  await ctx.internalAdapter.deleteSession(token);
}
