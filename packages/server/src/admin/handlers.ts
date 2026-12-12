import { PlanIdSchema, SubscriptionStatusSchema } from '@midnite/studio-shared/account';
import {
  AdminDeleteUserRequestSchema,
  AdminSignInRequestSchema,
  type AdminIdentity,
  type AdminSignInResponse,
  SubscriptionOverrideRequestSchema,
} from '@midnite/studio-shared/admin';
import { z } from 'zod';

import { adminRoute, notFound, type RequireAdminClient } from '../lib/admin-client';
import type { RateLimitDecision } from '../lib/rate-limit';
import { logError, type Logger } from '../lib/log';
import { fail, ok, route } from '../lib/respond';
import type { LockoutStore } from './lockout';
import { decodeCursor, LIVE_STATUSES, type AdminStore, type Cursor } from './store';

// The `/api/admin/*` handlers (Phase 156 Theme G), as factories over injected
// dependencies so the tests pass fakes. Every one but sign-in is an
// `adminRoute`; sign-in checks the app credential alone (there is no session yet).

const noStore = { headers: { 'cache-control': 'no-store' } };

export interface AdminApiDeps {
  requireAdminClient: RequireAdminClient;
  store: AdminStore;
  /**
   * Cancels a live Stripe subscription before an override replaces it. Theme E
   * owns Stripe; until the orchestrator wires this, `cancelStripe: true` is
   * refused rather than leaving Stripe billing a plan the database no longer shows.
   */
  cancelStripeSubscription?: (stripeSubscriptionId: string) => Promise<void>;
  /** Cancels billing on a deleted user's personal tenants (Theme E's `cancelBilling`). */
  cancelBilling?: (tenantIds: readonly string[]) => Promise<void>;
  now?: () => Date;
  log?: Logger;
}

type IdContext = { params: Promise<{ id: string }> };

/** Better Auth ids are random strings; a tenant id is a uuid. Both are bounded so a junk id is a cheap 404. */
const UserIdSchema = z.string().min(1).max(128);
const TenantIdSchema = z.uuid();

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

/** `?cursor=` → the cursor, `undefined` when absent, or `null` when malformed. */
function cursorParam(url: URL): Cursor | undefined | null {
  const raw = url.searchParams.get('cursor');
  if (!raw) return undefined;
  return decodeCursor(raw);
}

export function makeAdminHandlers(deps: AdminApiDeps) {
  const { requireAdminClient, store } = deps;
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? logError;

  return {
    /** `POST /api/admin/auth/sign-out` — ends the caller's own admin session. */
    signOut: adminRoute(requireAdminClient, async (_request, _context, caller) => {
      await store.endAdminSession(caller.userId, caller.sessionToken);
      return ok(null, noStore);
    }),

    /** `GET /api/admin/overview` */
    overview: adminRoute(requireAdminClient, async () => ok(await store.overview(now()), noStore)),

    /** `GET /api/admin/users?q&cursor` — 50 a page, newest first. */
    listUsers: adminRoute(requireAdminClient, async (request) => {
      const url = new URL(request.url);
      const cursor = cursorParam(url);
      if (cursor === null) return fail('invalid', 'Bad cursor');
      const q = url.searchParams.get('q')?.slice(0, 200) || undefined;
      return ok(await store.listUsers({ q, cursor }), noStore);
    }),

    /** `GET /api/admin/users/:id` */
    getUser: adminRoute<IdContext>(requireAdminClient, async (_request, { params }) => {
      const id = UserIdSchema.safeParse((await params).id);
      if (!id.success) return fail('not-found', 'User not found');
      const found = await store.getUser(id.data, now());
      return found ? ok(found, noStore) : fail('not-found', 'User not found');
    }),

    /** `POST /api/admin/users/:id/revoke-sessions` — every session, app and admin alike. */
    revokeSessions: adminRoute<IdContext>(requireAdminClient, async (_request, { params }, caller) => {
      const id = UserIdSchema.safeParse((await params).id);
      if (!id.success) return fail('not-found', 'User not found');
      if (!(await store.getUser(id.data, now()))) return fail('not-found', 'User not found');
      const revoked = await store.revokeSessions(caller.userId, id.data);
      return ok({ revoked }, noStore);
    }),

    /** `DELETE /api/admin/users/:id { confirmEmail }` */
    deleteUser: adminRoute<IdContext>(requireAdminClient, async (request, { params }, caller) => {
      const id = UserIdSchema.safeParse((await params).id);
      if (!id.success) return fail('not-found', 'User not found');
      const body = AdminDeleteUserRequestSchema.safeParse(await readJson(request));
      if (!body.success) return fail('invalid', 'Type the user’s email to confirm');
      const target = await store.getUser(id.data, now());
      if (!target) return fail('not-found', 'User not found');
      if (body.data.confirmEmail.trim().toLowerCase() !== target.email.toLowerCase()) {
        return fail('invalid', 'The email does not match this user');
      }
      if (target.id === caller.userId) return fail('conflict', 'You cannot delete your own account from the admin console');
      if ((await store.soleAdminTeamIds(target.id)).length > 0) {
        return fail('conflict', 'This user is the only admin of a team. Make another member an admin first.');
      }
      const tenantIds = await store.personalTenantIds(target.id);
      if (!deps.cancelBilling && (await store.liveStripeTenantIds(tenantIds)).length > 0) {
        // Deleting would leave Stripe billing a tenant that no longer exists.
        return fail('conflict', 'This user has a live Stripe subscription, and cancelling at Stripe is not available on this server yet');
      }
      await deps.cancelBilling?.(tenantIds);
      await store.deleteUser(caller.userId, { id: target.id, email: target.email }, tenantIds);
      return ok(null, noStore);
    }),

    /** `GET /api/admin/tenants/:id` */
    getTenant: adminRoute<IdContext>(requireAdminClient, async (_request, { params }) => {
      const id = TenantIdSchema.safeParse((await params).id);
      if (!id.success) return fail('not-found', 'Tenant not found');
      const found = await store.getTenant(id.data);
      return found ? ok(found, noStore) : fail('not-found', 'Tenant not found');
    }),

    /**
     * `POST /api/admin/tenants/:id/subscription-override` — `source: 'admin'`.
     * 409 while a live Stripe subscription exists, unless `cancelStripe: true`.
     */
    overrideSubscription: adminRoute<IdContext>(requireAdminClient, async (request, { params }, caller) => {
      const id = TenantIdSchema.safeParse((await params).id);
      if (!id.success) return fail('not-found', 'Tenant not found');
      const body = SubscriptionOverrideRequestSchema.safeParse(await readJson(request));
      if (!body.success) return fail('invalid', 'A plan, a status and a reason (at least 3 characters) are required');
      if (!(await store.getTenant(id.data))) return fail('not-found', 'Tenant not found');

      const current = await store.getSubscription(id.data);
      const liveStripeId =
        current &&
        current.source === 'stripe' &&
        current.stripeSubscriptionId &&
        (LIVE_STATUSES as readonly string[]).includes(current.status)
          ? current.stripeSubscriptionId
          : null;
      if (liveStripeId && !body.data.cancelStripe) {
        return fail('conflict', 'This tenant has a live Stripe subscription. Tick “cancel at Stripe” to override it.');
      }
      if (liveStripeId) {
        if (!deps.cancelStripeSubscription) {
          return fail('conflict', 'Cancelling at Stripe is not available on this server yet');
        }
        await deps.cancelStripeSubscription(liveStripeId);
      }

      const input = {
        planId: body.data.planId,
        status: body.data.status,
        statusReason: body.data.statusReason,
        endDate: body.data.endDate ? new Date(body.data.endDate) : null,
        cancelledStripeSubscriptionId: liveStripeId,
      };
      try {
        return ok(await store.overrideSubscription(caller.userId, id.data, input, now()), noStore);
      } catch (error) {
        // Stripe is already cancelled but the row was not written: leave the ids in the log to reconcile by hand.
        if (liveStripeId) log('admin override failed after cancelling at Stripe', { tenantId: id.data, stripeSubscriptionId: liveStripeId });
        throw error;
      }
    }),

    /** `GET /api/admin/subscriptions?plan&status` */
    listSubscriptions: adminRoute(requireAdminClient, async (request) => {
      const url = new URL(request.url);
      const plan = url.searchParams.get('plan') || undefined;
      const status = url.searchParams.get('status') || undefined;
      const parsedPlan = plan === undefined ? undefined : PlanIdSchema.safeParse(plan);
      const parsedStatus = status === undefined ? undefined : SubscriptionStatusSchema.safeParse(status);
      if (parsedPlan?.success === false || parsedStatus?.success === false) return fail('invalid', 'Unknown plan or status');
      return ok(await store.listSubscriptions({ plan: parsedPlan?.data, status: parsedStatus?.data }), noStore);
    }),

    /** `GET /api/admin/audit?action&actor&cursor` — 50 a page, newest first. */
    listAudit: adminRoute(requireAdminClient, async (request) => {
      const url = new URL(request.url);
      const cursor = cursorParam(url);
      if (cursor === null) return fail('invalid', 'Bad cursor');
      const action = url.searchParams.get('action')?.slice(0, 100) || undefined;
      const actor = url.searchParams.get('actor')?.slice(0, 128) || undefined;
      return ok(await store.listAudit({ action, actor, cursor }), noStore);
    }),
  };
}

// ── Sign-in ─────────────────────────────────────────────────────────────────

export interface AdminSignInDeps {
  /** The app credential check alone (`makeRequireAdminApp`). */
  requireAdminApp: (request: Request) => boolean;
  /** The per-IP bucket (5/min), checked only once the credential has passed so a stranger never sees a 429. */
  rateLimit: (request: Request) => Promise<RateLimitDecision>;
  lockout: LockoutStore;
  /** The admin, when the email + password are right AND the user is a platform admin; null otherwise. */
  verifyAdminCredentials: (email: string, password: string) => Promise<AdminIdentity | null>;
  createAdminSession: (userId: string) => Promise<{ token: string; expiresAt: Date }>;
  /** Writes the `admin.signed_in` audit row. */
  recordSignIn: (userId: string) => Promise<void>;
  now?: () => Date;
}

/** One message for every wrong answer, so the response never says which part was wrong or whether the user is an admin. */
export const SIGN_IN_FAILED = 'Wrong email or password, or not a platform admin';

/** `POST /api/admin/auth/sign-in { email, password }` → `AdminSignInResponse`. */
export function makeAdminSignInHandler(deps: AdminSignInDeps) {
  const now = deps.now ?? (() => new Date());
  return route(async (request) => {
    if (!deps.requireAdminApp(request)) return notFound();
    const decision = await deps.rateLimit(request);
    if (!decision.allowed) {
      const seconds = Math.max(1, Math.ceil(decision.retryAfterMs / 1000));
      return fail('rate-limited', 'Too many sign-in attempts', 429, { headers: { 'retry-after': String(seconds) } });
    }
    const body = AdminSignInRequestSchema.safeParse(await readJson(request));
    if (!body.success) return fail('invalid', 'Email and password are required');
    const email = body.data.email.trim().toLowerCase();

    if (await deps.lockout.isLocked(email, now())) {
      return fail('rate-limited', 'Admin sign-in for this account is locked for 15 minutes after repeated failures', 429);
    }
    const admin = await deps.verifyAdminCredentials(email, body.data.password);
    if (!admin) {
      await deps.lockout.recordFailure(email, now());
      return fail('unauthorized', SIGN_IN_FAILED);
    }
    await deps.lockout.clear(email);
    const issued = await deps.createAdminSession(admin.userId);
    await deps.recordSignIn(admin.userId);
    return ok({ token: issued.token, expiresAt: issued.expiresAt.toISOString(), admin } satisfies AdminSignInResponse, noStore);
  });
}
