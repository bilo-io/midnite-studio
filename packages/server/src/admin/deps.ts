import { ADMIN_SESSION_TTL_MS, type AdminIdentity } from '@midnite/studio-shared/admin';
import { put } from '@vercel/blob';
import { and, eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

import { getAuth } from '../auth/auth';
import { makeResolveSession } from '../auth/session';
import { billingStripe, cancelBilling } from '../billing/deps';
import { getDb } from '../db/client';
import { account, auditLog, user } from '../db/schema';
import { EnvError, getEnv } from '../env';
import { bearerRequest, makeRequireAdminApp, makeRequireAdminClient } from '../lib/admin-client';
import { limiter } from '../lib/limiter';
import { makeConfigHandlers, UploadNotConfiguredError, type PutImage } from './config-handlers';
import { createPostgresConfigStore } from './config-store';
import { makeAdminHandlers, makeAdminSignInHandler } from './handlers';
import { createPostgresLockoutStore } from './lockout';
import { createPostgresAdminStore } from './store';

// The real dependencies behind `/api/admin/*`. Lazy like `auth/deps.ts`: nothing
// here reads the environment or opens the database at import.

const resolveAdmin = makeResolveSession(getAuth, 'admin');

export const requireAdminClient = makeRequireAdminClient({
  appSecret: () => getEnv('admin').ADMIN_APP_SECRET,
  resolveAdminSession: (token) => resolveAdmin(bearerRequest(token)),
});

/** Vercel Blob, with the token read on first upload (a deploy without the `blob` group answers that upload with a conflict). */
const putImage: PutImage = async (pathname, bytes, contentType) => {
  let token: string;
  try {
    token = getEnv('blob').BLOB_READ_WRITE_TOKEN;
  } catch (error) {
    if (error instanceof EnvError) throw new UploadNotConfiguredError();
    throw error;
  }
  await put(pathname, Buffer.from(bytes), {
    access: 'public',
    token,
    contentType,
    addRandomSuffix: false,
    cacheControlMaxAge: 60 * 60 * 24 * 365,
  });
};

/**
 * Stripe comes from Theme E's billing module: an override with `cancelStripe: true`
 * cancels the live subscription, and deleting a user cancels billing on their
 * personal tenants first. Both are lazy, so no Stripe key is read at import.
 */
export const adminHandlers = {
  ...makeAdminHandlers({
    requireAdminClient,
    store: createPostgresAdminStore(getDb),
    cancelStripeSubscription: (stripeSubscriptionId) => billingStripe.cancelSubscription(stripeSubscriptionId),
    cancelBilling,
  }),
  // Phase 157 Theme F — the remote-config editor's API, every member an adminRoute too.
  ...makeConfigHandlers({
    requireAdminClient,
    store: createPostgresConfigStore(getDb),
    putImage,
    revalidateConfig: () => revalidatePath('/api/v1/config'),
  }),
};

/** An `admin`-audience session: 12 hours, fixed (`overrideAll` lets `expiresAt` through; refresh is off in `getSessionUser`). */
export async function createAdminSession(userId: string, now = new Date()): Promise<{ token: string; expiresAt: Date }> {
  const ctx = await getAuth().$context;
  const expiresAt = new Date(now.getTime() + ADMIN_SESSION_TTL_MS);
  const created = await ctx.internalAdapter.createSession(userId, false, { audience: 'admin', expiresAt }, true);
  if (!created) throw new Error('admin session not created');
  return { token: created.token, expiresAt: new Date(created.expiresAt) };
}

let dummyHash: Promise<string> | undefined;

/**
 * Email + password against the user's `credential` account, and only for a
 * platform admin. A missing user or account still verifies against a dummy hash,
 * so the response time does not say whether the email exists.
 */
export async function verifyAdminCredentials(email: string, password: string): Promise<AdminIdentity | null> {
  const ctx = await getAuth().$context;
  const [row] = await getDb()
    .select({ id: user.id, email: user.email, name: user.name, isPlatformAdmin: user.isPlatformAdmin, hash: account.password })
    .from(user)
    .leftJoin(account, and(eq(account.userId, user.id), eq(account.providerId, 'credential')))
    .where(eq(user.email, email));
  if (!row?.hash) {
    dummyHash ??= ctx.password.hash('midnite-admin-timing-pad');
    await ctx.password.verify({ hash: await dummyHash, password });
    return null;
  }
  const valid = await ctx.password.verify({ hash: row.hash, password });
  if (!valid || !row.isPlatformAdmin) return null;
  return { userId: row.id, email: row.email, name: row.name || null };
}

export const adminSignInHandler = makeAdminSignInHandler({
  requireAdminApp: makeRequireAdminApp({ appSecret: () => getEnv('admin').ADMIN_APP_SECRET }),
  rateLimit: (request) => limiter.check(request, { scope: 'adminSignIn', route: 'admin-sign-in' }),
  lockout: createPostgresLockoutStore(getDb),
  verifyAdminCredentials,
  createAdminSession: (userId) => createAdminSession(userId),
  recordSignIn: async (userId) => {
    await getDb().insert(auditLog).values({ actorUserId: userId, action: 'admin.signed_in', target: `user:${userId}`, meta: {} });
  },
});
