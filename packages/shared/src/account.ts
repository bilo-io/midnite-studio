import { z } from 'zod';

// Midnyte Accounts wire contract (Phase 156). What `packages/server`'s
// `/api/v1` routes answer and what every app parses those answers with. zod
// only: the server, the desktop apps and the admin app all import it.
//
// Dates on the wire are ISO-8601 strings, never `Date`s: JSON has no date type,
// so a schema that expected one would fail on every real response.

/** The plans `plans.id` is seeded with. */
export const PLAN_IDS = ['free', 'pro', 'team'] as const;
export const PlanIdSchema = z.enum(PLAN_IDS);
export type PlanId = z.infer<typeof PlanIdSchema>;

/** A member's role within one tenant (`memberships.role`). */
export const ROLES = ['viewer', 'editor', 'admin'] as const;
export const RoleSchema = z.enum(ROLES);
export type Role = z.infer<typeof RoleSchema>;

/** `subscriptions.status`. */
export const SUBSCRIPTION_STATUSES = ['active', 'inactive', 'trialing', 'past_due', 'canceled'] as const;
export const SubscriptionStatusSchema = z.enum(SUBSCRIPTION_STATUSES);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatusSchema>;

/** `invoices.status`: Stripe's states collapsed to the three a user acts on. */
export const ACCOUNT_INVOICE_STATUSES = ['PAID', 'UNPAID', 'VOID'] as const;
export const InvoiceStatusSchema = z.enum(ACCOUNT_INVOICE_STATUSES);
export type InvoiceStatus = z.infer<typeof InvoiceStatusSchema>;

const isoDateTime = z.iso.datetime({ offset: true });

/** Who is signed in, and in which tenant. */
export const AccountSummarySchema = z.object({
  userId: z.string().min(1),
  email: z.email(),
  name: z.string().nullable(),
  tenantId: z.uuid(),
  tenantName: z.string(),
  role: RoleSchema,
  isPlatformAdmin: z.boolean(),
});
export type AccountSummary = z.infer<typeof AccountSummarySchema>;

/** The tenant's one live subscription. */
export const SubscriptionSummarySchema = z.object({
  planId: PlanIdSchema,
  status: SubscriptionStatusSchema,
  statusReason: z.string().nullable(),
  startDate: isoDateTime,
  endDate: isoDateTime.nullable(),
  cancelAtPeriodEnd: z.boolean(),
});
export type SubscriptionSummary = z.infer<typeof SubscriptionSummarySchema>;

/**
 * What an app may unlock, and until when. An app caches it and re-fetches once
 * `validUntil` passes; `anonymous` is true when nobody is signed in.
 */
export const EntitlementsSchema = z.object({
  planId: PlanIdSchema,
  status: SubscriptionStatusSchema,
  anonymous: z.boolean(),
  features: z.array(z.string()),
  validUntil: isoDateTime,
  fetchedAt: isoDateTime,
});
export type Entitlements = z.infer<typeof EntitlementsSchema>;

/**
 * The entitlements of a signed-out app: the free plan, no features. Both dates
 * are the epoch, so a cached copy is always stale and the next sign-in re-fetches.
 */
export const ANONYMOUS_ENTITLEMENTS: Readonly<Entitlements> = Object.freeze({
  planId: 'free',
  status: 'inactive',
  anonymous: true,
  features: Object.freeze([]) as unknown as string[],
  validUntil: '1970-01-01T00:00:00.000Z',
  fetchedAt: '1970-01-01T00:00:00.000Z',
});

/** One invoice row. Amounts are in the currency's minor units (cents). */
export const InvoiceSummarySchema = z.object({
  id: z.uuid(),
  dueDate: isoDateTime.nullable(),
  amountDue: z.number().int().nonnegative(),
  currency: z.string().length(3),
  status: InvoiceStatusSchema,
  hostedInvoiceUrl: z.url().nullable(),
});
export type InvoiceSummary = z.infer<typeof InvoiceSummarySchema>;

/**
 * Every failure kind an `/api/v1` route answers with. The server's
 * `lib/respond.ts` takes this list from here, so the two cannot drift.
 */
export const API_FAIL_KINDS = [
  'unauthorized',
  'forbidden',
  'not-found',
  'invalid',
  'conflict',
  'rate-limited',
  'error',
] as const;
export const ApiFailKindSchema = z.enum(API_FAIL_KINDS);
export type ApiFailKind = z.infer<typeof ApiFailKindSchema>;

/** `{ ok: false, kind, message }`. */
export const ApiFailSchema = z.object({
  ok: z.literal(false),
  kind: ApiFailKindSchema,
  message: z.string(),
});

/** The `/api/v1` envelope around `data`: `{ ok: true, data }` or `ApiFailSchema`. */
export function ApiResultSchema<T extends z.ZodType>(data: T) {
  return z.discriminatedUnion('ok', [z.object({ ok: z.literal(true), data }), ApiFailSchema]);
}
