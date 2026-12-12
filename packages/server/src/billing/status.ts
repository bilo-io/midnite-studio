import type { InvoiceStatus, SubscriptionStatus } from '@midnite/studio-shared/account';

// Stripe's subscription and invoice states, collapsed onto ours. Pure: the
// webhook calls it, and `status.test.ts` pins every row of the table.

/** What a Stripe subscription status means for `subscriptions`. */
export interface MappedSubscriptionStatus {
  status: SubscriptionStatus;
  statusReason: string | null;
  /** The paid plan is over: the tenant's row falls back to `free`. */
  fallsBackToFree: boolean;
}

const SUBSCRIPTION_STATUS_MAP: Record<string, MappedSubscriptionStatus> = {
  active: { status: 'active', statusReason: null, fallsBackToFree: false },
  trialing: { status: 'trialing', statusReason: null, fallsBackToFree: false },
  past_due: { status: 'past_due', statusReason: 'payment_failed', fallsBackToFree: false },
  unpaid: { status: 'past_due', statusReason: 'payment_failed', fallsBackToFree: false },
  canceled: { status: 'canceled', statusReason: null, fallsBackToFree: true },
  incomplete_expired: { status: 'canceled', statusReason: 'payment_incomplete', fallsBackToFree: true },
  // Not in the issue's table, and neither grants the plan yet (or any more).
  incomplete: { status: 'inactive', statusReason: 'payment_incomplete', fallsBackToFree: false },
  paused: { status: 'inactive', statusReason: 'paused', fallsBackToFree: false },
};

/** An unknown status (Stripe adds them) grants nothing until this table learns it. */
const UNKNOWN_SUBSCRIPTION_STATUS: MappedSubscriptionStatus = { status: 'inactive', statusReason: 'unknown', fallsBackToFree: false };

export function mapSubscriptionStatus(stripeStatus: string): MappedSubscriptionStatus {
  return SUBSCRIPTION_STATUS_MAP[stripeStatus] ?? UNKNOWN_SUBSCRIPTION_STATUS;
}

/** Stripe `paid` → `PAID`, `void` → `VOID`; `open`, `draft`, `uncollectible` (and anything else) → `UNPAID`. */
export function mapInvoiceStatus(stripeStatus: string | null): InvoiceStatus {
  if (stripeStatus === 'paid') return 'PAID';
  if (stripeStatus === 'void') return 'VOID';
  return 'UNPAID';
}

/**
 * Whether an invoice row at `existing` may be rewritten to `incoming`. `PAID` and
 * `VOID` are final at Stripe, so a late `invoice.finalized` (open → `UNPAID`)
 * arriving after `invoice.paid` must not undo it. The Postgres store's guarded
 * upsert (`billing/store.ts`) is the same rule in SQL.
 */
export function invoiceUpdateAllowed(existing: InvoiceStatus | null, incoming: InvoiceStatus): boolean {
  return existing === null || existing === 'UNPAID' || existing === incoming;
}

/** The statuses that unlock the plan's features. `past_due` keeps them while Stripe retries the card. */
export const ENTITLED_STATUSES: readonly SubscriptionStatus[] = ['active', 'trialing', 'past_due'];
