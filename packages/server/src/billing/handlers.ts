import { ANONYMOUS_ENTITLEMENTS, type Entitlements, type PlanId } from '@midnite/studio-shared/account';
import { z } from 'zod';

import type { ResolveSession, SessionUser } from '../auth/session';
import type { Authz } from '../lib/authz';
import { fail, ok, route } from '../lib/respond';
import { ensureStripeCustomer } from './customer';
import { PLAN_FEATURES } from './plan-features';
import { ENTITLED_STATUSES } from './status';
import type { BillingStore } from './store';
import type { StripePort } from './stripe-port';

// The `/api/v1` billing routes and `GET /api/v1/me/entitlements`, as factories
// over injected dependencies (`billing/deps.ts` holds the real ones).

const noStore = { headers: { 'cache-control': 'no-store' } };

/** How long an app may use entitlements offline before it falls back to anonymous. */
export const ENTITLEMENTS_VALID_MS = 7 * 24 * 60 * 60 * 1000;
/** Most invoices `GET /api/v1/billing/invoices` answers with. */
export const INVOICE_LIMIT = 24;

export interface BillingDeps {
  /** Theme F's gate (`tenants/deps.ts`): who is calling, and whether their role may `billing.manage`. */
  authz: Pick<Authz, 'requireUser' | 'memberOf'>;
  store: BillingStore;
}

/** The caller's default tenant, if their role there may `billing.manage`; otherwise the failure to answer with. */
async function billingTenant(deps: BillingDeps, request: Request): Promise<{ user: SessionUser; tenantId: string } | Response> {
  const user = await deps.authz.requireUser(request);
  if (user instanceof Response) return user;
  const tenantId = user.defaultTenantId;
  if (!tenantId) return fail('not-found', 'No workspace');
  const gate = await deps.authz.memberOf(user, tenantId, 'billing.manage');
  if (gate instanceof Response) return gate;
  return { user, tenantId };
}

export const CheckoutRequestSchema = z.object({
  planId: z.enum(['pro', 'team']),
  seats: z.number().int().min(1).max(1000).optional(),
});

/** `POST /api/v1/billing/checkout { planId, seats? }` → `{ url }` of a Stripe Checkout session. */
export function makeCheckoutHandler(
  deps: BillingDeps & {
    stripe: Pick<StripePort, 'createCustomer' | 'deleteCustomer' | 'createCheckoutSession'>;
    priceForPlan: (planId: PlanId) => Promise<string | null>;
    origin: () => string;
  },
) {
  return route(async (request) => {
    const caller = await billingTenant(deps, request);
    if (caller instanceof Response) return caller;
    const parsed = CheckoutRequestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail('invalid', 'Expected { planId: "pro" | "team", seats?: number }');
    const { planId, seats } = parsed.data;
    if (planId === 'team' && (seats === undefined || seats < 2)) return fail('invalid', 'The team plan needs at least 2 seats');
    const current = await deps.store.readSubscription(caller.tenantId);
    if (current?.source === 'stripe' && current.planId !== 'free' && ENTITLED_STATUSES.includes(current.status)) {
      return fail('conflict', 'Already subscribed: change the plan in the billing portal');
    }
    const priceId = await deps.priceForPlan(planId);
    if (!priceId) throw new Error(`no Stripe price configured for ${planId}`);
    const customerId = await ensureStripeCustomer(deps, { tenantId: caller.tenantId, email: caller.user.email, name: caller.user.name });
    const origin = deps.origin();
    const url = await deps.stripe.createCheckoutSession({
      customerId,
      tenantId: caller.tenantId,
      priceId,
      quantity: planId === 'team' ? (seats as number) : 1,
      successUrl: `${origin}/account?checkout=success`,
      cancelUrl: `${origin}/account`,
    });
    return ok({ url }, noStore);
  });
}

/** `POST /api/v1/billing/portal` → `{ url }` of a Customer Portal session. */
export function makePortalHandler(
  deps: BillingDeps & { stripe: Pick<StripePort, 'createCustomer' | 'deleteCustomer' | 'createPortalSession'>; origin: () => string },
) {
  return route(async (request) => {
    const caller = await billingTenant(deps, request);
    if (caller instanceof Response) return caller;
    const customerId = await ensureStripeCustomer(deps, { tenantId: caller.tenantId, email: caller.user.email, name: caller.user.name });
    const url = await deps.stripe.createPortalSession({ customerId, returnUrl: `${deps.origin()}/account` });
    return ok({ url }, noStore);
  });
}

/** `GET /api/v1/billing/invoices` → `InvoiceSummary[]`, newest first. */
export function makeInvoicesHandler(deps: BillingDeps) {
  return route(async (request) => {
    const caller = await billingTenant(deps, request);
    if (caller instanceof Response) return caller;
    return ok(await deps.store.listInvoices(caller.tenantId, INVOICE_LIMIT), noStore);
  });
}

/**
 * `GET /api/v1/me/entitlements` — the one answer every app asks. Bearer optional:
 * signed out (or a token that resolves to nobody) is `ANONYMOUS_ENTITLEMENTS`.
 * A plan's features apply while its status is entitled (`ENTITLED_STATUSES`);
 * otherwise the tenant gets `free`'s.
 */
export function makeEntitlementsHandler(deps: {
  resolveSession: ResolveSession;
  store: Pick<BillingStore, 'readSubscription'>;
  now?: () => Date;
}) {
  const now = deps.now ?? (() => new Date());
  const headers = { 'cache-control': 'private, max-age=60', vary: 'authorization, cookie' };
  return route(async (request) => {
    const user = await deps.resolveSession(request);
    if (!user) return ok(ANONYMOUS_ENTITLEMENTS, { headers });
    const at = now();
    const sub = user.defaultTenantId ? await deps.store.readSubscription(user.defaultTenantId) : null;
    const planId: PlanId = sub?.planId ?? 'free';
    const status = sub?.status ?? 'inactive';
    const entitled = ENTITLED_STATUSES.includes(status);
    const entitlements: Entitlements = {
      planId,
      status,
      anonymous: false,
      features: [...(entitled ? PLAN_FEATURES[planId] : PLAN_FEATURES.free)],
      validUntil: new Date(at.getTime() + ENTITLEMENTS_VALID_MS).toISOString(),
      fetchedAt: at.toISOString(),
    };
    return ok(entitlements, { headers });
  });
}
