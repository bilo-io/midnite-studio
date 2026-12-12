import type { InvoiceSummary } from '@midnite/studio-shared/account';

import { invoiceUpdateAllowed } from './status';
import type { BillingStore } from './store';
import type { InvoiceRow, PaymentMethodRow, SubscriptionRow } from './sync';

// An in-memory `BillingStore` for tests: the same guards as the Postgres store's
// upserts, over plain maps a test can inspect.

export interface MemoryBillingState {
  events: Map<string, string>;
  customers: Map<string, string | null>;
  subscriptions: Map<string, SubscriptionRow>;
  invoices: Map<string, InvoiceRow & { id: string; seq: number }>;
  paymentMethods: Map<string, PaymentMethodRow & { isDefault: boolean }>;
}

export function createMemoryBillingStore(tenantIds: readonly string[] = []): BillingStore & { state: MemoryBillingState } {
  const state: MemoryBillingState = {
    events: new Map(),
    customers: new Map(tenantIds.map((id) => [id, null])),
    subscriptions: new Map(),
    invoices: new Map(),
    paymentMethods: new Map(),
  };
  let invoiceSeq = 0;
  return {
    state,
    async hasEvent(id) {
      return state.events.has(id);
    },
    async recordEvent(id, type) {
      if (!state.events.has(id)) state.events.set(id, type);
    },
    async tenantForCustomer(customerId) {
      for (const [tenantId, c] of state.customers) if (c === customerId) return tenantId;
      return null;
    },
    async customerForTenant(tenantId) {
      return state.customers.get(tenantId) ?? null;
    },
    async linkCustomer(tenantId, customerId) {
      if (!state.customers.has(tenantId)) return null;
      if (!state.customers.get(tenantId)) state.customers.set(tenantId, customerId);
      return state.customers.get(tenantId) ?? null;
    },
    async readSubscription(tenantId) {
      return state.subscriptions.get(tenantId) ?? null;
    },
    async writeSubscription(row) {
      const existing = state.subscriptions.get(row.tenantId);
      if (existing?.stripeSyncedAt && row.stripeSyncedAt && existing.stripeSyncedAt > row.stripeSyncedAt) return;
      const keepEnd =
        existing?.stripeSubscriptionId && existing.stripeSubscriptionId === row.stripeSubscriptionId && existing.endDate &&
        (!row.endDate || row.endDate < existing.endDate);
      state.subscriptions.set(row.tenantId, keepEnd ? { ...row, endDate: existing.endDate } : row);
    },
    async writeInvoice(row) {
      const existing = state.invoices.get(row.stripeInvoiceId);
      if (!invoiceUpdateAllowed(existing?.status ?? null, row.status)) return;
      const seq = existing?.seq ?? ++invoiceSeq;
      state.invoices.set(row.stripeInvoiceId, { ...row, seq, id: existing?.id ?? `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}` });
    },
    async writePaymentMethod(row) {
      const existing = state.paymentMethods.get(row.stripePaymentMethodId);
      state.paymentMethods.set(row.stripePaymentMethodId, { ...row, isDefault: existing?.isDefault ?? false });
    },
    async removePaymentMethod(id) {
      state.paymentMethods.delete(id);
    },
    async setDefaultPaymentMethod(tenantId, pmId) {
      for (const pm of state.paymentMethods.values()) if (pm.tenantId === tenantId) pm.isDefault = pm.stripePaymentMethodId === pmId;
    },
    async listInvoices(tenantId, limit): Promise<InvoiceSummary[]> {
      return [...state.invoices.values()]
        .filter((i) => i.tenantId === tenantId)
        .sort((a, b) => b.seq - a.seq)
        .slice(0, limit)
        .map((i) => ({ id: i.id, dueDate: i.dueDate?.toISOString() ?? null, amountDue: i.amountDue, currency: i.currency, status: i.status, hostedInvoiceUrl: i.hostedInvoiceUrl }));
    },
    async billingFor(ids) {
      return ids
        .filter((id) => state.customers.has(id))
        .map((tenantId) => {
          const sub = state.subscriptions.get(tenantId);
          return {
            tenantId,
            customerId: state.customers.get(tenantId) ?? null,
            subscriptionId: sub && sub.status !== 'canceled' ? sub.stripeSubscriptionId : null,
          };
        });
    },
  };
}
