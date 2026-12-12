import { and, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';

import type { InvoiceSummary } from '@midnite/studio-shared/account';

import type { Db } from '../db/client';
import { invoices, paymentMethods, stripeEvents, subscriptions, tenants } from '../db/schema';
import type { InvoiceRow, PaymentMethodRow, SubscriptionRow } from './sync';

// Every read and write billing makes, behind one interface so the webhook and
// route handlers take a fake in tests (`billing/memory-store.ts`) and never reach
// Neon. Neon's HTTP driver has no interactive transactions, so each write here is
// a single statement whose guard makes it safe to race (see each method).

export interface BillingStore {
  /** Whether this event id has already been applied. */
  hasEvent(id: string): Promise<boolean>;
  /** Records an applied event (a no-op if a concurrent delivery recorded it first). */
  recordEvent(id: string, type: string): Promise<void>;
  tenantForCustomer(customerId: string): Promise<string | null>;
  customerForTenant(tenantId: string): Promise<string | null>;
  /** Sets the tenant's customer id if it has none; answers whichever id the tenant ends up with (null: no such tenant). */
  linkCustomer(tenantId: string, customerId: string): Promise<string | null>;
  readSubscription(tenantId: string): Promise<SubscriptionRow | null>;
  /** Upserts, unless the stored row was synced from a newer event than `row.stripeSyncedAt`. */
  writeSubscription(row: SubscriptionRow): Promise<void>;
  /** Upserts, unless the stored invoice is already `PAID`/`VOID` and `row` says otherwise. */
  writeInvoice(row: InvoiceRow): Promise<void>;
  writePaymentMethod(row: PaymentMethodRow): Promise<void>;
  removePaymentMethod(stripePaymentMethodId: string): Promise<void>;
  setDefaultPaymentMethod(tenantId: string, stripePaymentMethodId: string | null): Promise<void>;
  listInvoices(tenantId: string, limit: number): Promise<InvoiceSummary[]>;
  /** The live Stripe subscription ids of these tenants, and their customer ids (what account deletion cancels). */
  billingFor(tenantIds: readonly string[]): Promise<{ tenantId: string; customerId: string | null; subscriptionId: string | null }[]>;
}

/**
 * The subscription upsert, unexecuted (`store.test.ts` reads its SQL). Atomically:
 * a row synced from a newer event is left alone (`mergeSubscription`'s staleness
 * rule), and for the same Stripe subscription `end_date` never moves backwards.
 */
export function subscriptionUpsert(db: Db, row: SubscriptionRow) {
  const { tenantId: _tenantId, ...rest } = row;
  const set = {
    ...rest,
    endDate: sql`case when ${subscriptions.stripeSubscriptionId} = excluded.stripe_subscription_id
    then greatest(${subscriptions.endDate}, excluded.end_date) else excluded.end_date end`,
  };
  return db
    .insert(subscriptions)
    .values(row)
    .onConflictDoUpdate({
      target: subscriptions.tenantId,
      set,
      setWhere: or(isNull(subscriptions.stripeSyncedAt), sql`${subscriptions.stripeSyncedAt} <= excluded.stripe_synced_at`),
    });
}

/** The invoice upsert, unexecuted: `invoiceUpdateAllowed` in SQL — `PAID`/`VOID` never go back to `UNPAID`. */
export function invoiceUpsert(db: Db, row: InvoiceRow) {
  const set: Partial<InvoiceRow> = { ...row };
  delete set.stripeInvoiceId;
  return db
    .insert(invoices)
    .values(row)
    .onConflictDoUpdate({
      target: invoices.stripeInvoiceId,
      set,
      setWhere: or(eq(invoices.status, 'UNPAID'), sql`${invoices.status} = excluded.status`),
    });
}

export function createPostgresBillingStore(getDb: () => Db): BillingStore {
  return {
    async hasEvent(id) {
      const rows = await getDb().select({ id: stripeEvents.id }).from(stripeEvents).where(eq(stripeEvents.id, id)).limit(1);
      return rows.length > 0;
    },

    async recordEvent(id, type) {
      await getDb().insert(stripeEvents).values({ id, type }).onConflictDoNothing();
    },

    async tenantForCustomer(customerId) {
      const [row] = await getDb().select({ id: tenants.id }).from(tenants).where(eq(tenants.stripeCustomerId, customerId)).limit(1);
      return row?.id ?? null;
    },

    async customerForTenant(tenantId) {
      const [row] = await getDb().select({ customerId: tenants.stripeCustomerId }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
      return row?.customerId ?? null;
    },

    // The `is null` guard plus the column's unique constraint stand in for
    // `select … for update`: of two racing writers exactly one sets it.
    async linkCustomer(tenantId, customerId) {
      const db = getDb();
      const updated = await db
        .update(tenants)
        .set({ stripeCustomerId: customerId })
        .where(and(eq(tenants.id, tenantId), isNull(tenants.stripeCustomerId)))
        .returning({ customerId: tenants.stripeCustomerId });
      if (updated[0]?.customerId) return updated[0].customerId;
      const [row] = await db.select({ customerId: tenants.stripeCustomerId }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
      return row?.customerId ?? null;
    },

    async readSubscription(tenantId) {
      const [row] = await getDb().select().from(subscriptions).where(eq(subscriptions.tenantId, tenantId)).limit(1);
      if (!row) return null;
      return {
        tenantId: row.tenantId,
        planId: row.planId,
        status: row.status,
        statusReason: row.statusReason,
        startDate: row.startDate,
        endDate: row.endDate,
        cancelAtPeriodEnd: row.cancelAtPeriodEnd,
        seats: row.seats,
        stripeSubscriptionId: row.stripeSubscriptionId,
        stripeSyncedAt: row.stripeSyncedAt,
        source: row.source,
      };
    },

    async writeSubscription(row) {
      await subscriptionUpsert(getDb(), row);
    },

    async writeInvoice(row) {
      await invoiceUpsert(getDb(), row);
    },

    async writePaymentMethod(row) {
      const set: Partial<PaymentMethodRow> = { ...row };
      delete set.stripePaymentMethodId;
      await getDb().insert(paymentMethods).values(row).onConflictDoUpdate({ target: paymentMethods.stripePaymentMethodId, set });
    },

    async removePaymentMethod(stripePaymentMethodId) {
      await getDb().delete(paymentMethods).where(eq(paymentMethods.stripePaymentMethodId, stripePaymentMethodId));
    },

    async setDefaultPaymentMethod(tenantId, stripePaymentMethodId) {
      await getDb()
        .update(paymentMethods)
        .set({
          isDefault: stripePaymentMethodId
            ? sql`${paymentMethods.stripePaymentMethodId} = ${stripePaymentMethodId}`
            : false,
        })
        .where(eq(paymentMethods.tenantId, tenantId));
    },

    async listInvoices(tenantId, limit) {
      const rows = await getDb()
        .select()
        .from(invoices)
        .where(eq(invoices.tenantId, tenantId))
        // Insert order is Stripe's creation order; a subscription invoice's period is the window it bills for.
        .orderBy(desc(invoices.createdAt), desc(invoices.periodEnd))
        .limit(limit);
      return rows.map((r) => ({
        id: r.id,
        dueDate: r.dueDate?.toISOString() ?? null,
        amountDue: r.amountDue,
        currency: r.currency,
        status: r.status,
        hostedInvoiceUrl: r.hostedInvoiceUrl,
      }));
    },

    async billingFor(tenantIds) {
      if (tenantIds.length === 0) return [];
      const rows = await getDb()
        .select({ tenantId: tenants.id, customerId: tenants.stripeCustomerId, subscriptionId: subscriptions.stripeSubscriptionId })
        .from(tenants)
        .leftJoin(
          subscriptions,
          and(eq(subscriptions.tenantId, tenants.id), isNotNull(subscriptions.stripeSubscriptionId), ne(subscriptions.status, 'canceled')),
        )
        .where(inArray(tenants.id, [...tenantIds]));
      return rows;
    },
  };
}
