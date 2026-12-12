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
  /** Records the event; false if it was already there (a replay). */
  claimEvent(id: string, type: string): Promise<boolean>;
  /** Forgets a claim whose processing failed, so Stripe's retry is applied. */
  releaseEvent(id: string): Promise<void>;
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

export function createPostgresBillingStore(getDb: () => Db): BillingStore {
  return {
    async claimEvent(id, type) {
      const rows = await getDb().insert(stripeEvents).values({ id, type }).onConflictDoNothing().returning({ id: stripeEvents.id });
      return rows.length > 0;
    },

    async releaseEvent(id) {
      await getDb().delete(stripeEvents).where(eq(stripeEvents.id, id));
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
      const set: Partial<SubscriptionRow> = { ...row };
      delete set.tenantId;
      await getDb()
        .insert(subscriptions)
        .values(row)
        .onConflictDoUpdate({
          target: subscriptions.tenantId,
          set,
          // `mergeSubscription`'s staleness rule, atomically.
          setWhere: or(isNull(subscriptions.stripeSyncedAt), sql`${subscriptions.stripeSyncedAt} <= excluded.stripe_synced_at`),
        });
    },

    async writeInvoice(row) {
      const set: Partial<InvoiceRow> = { ...row };
      delete set.stripeInvoiceId;
      await getDb()
        .insert(invoices)
        .values(row)
        .onConflictDoUpdate({
          target: invoices.stripeInvoiceId,
          set,
          // `invoiceUpdateAllowed`, atomically.
          setWhere: or(eq(invoices.status, 'UNPAID'), sql`${invoices.status} = excluded.status`),
        });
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
        .orderBy(desc(invoices.periodStart), desc(invoices.createdAt))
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
