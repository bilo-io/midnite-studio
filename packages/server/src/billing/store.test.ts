import { drizzle } from 'drizzle-orm/neon-http';
import { neon } from '@neondatabase/serverless';
import { describe, expect, it } from 'vitest';

import * as schema from '../db/schema';
import { invoiceUpsert, subscriptionUpsert } from './store';

// The Postgres store's guards are SQL the memory store cannot exercise; this
// reads the statements drizzle builds (nothing connects — the URL is never dialled).
const db = drizzle({ client: neon('postgres://u:p@db.invalid/x'), schema });

describe('billing upserts', () => {
  it('a subscription write never applies an older event and never moves end_date backwards', () => {
    const { sql } = subscriptionUpsert(db, {
      tenantId: '00000000-0000-4000-8000-0000000000aa', planId: 'pro', status: 'active', statusReason: null,
      startDate: new Date(0), endDate: new Date(1000), cancelAtPeriodEnd: false, seats: 1,
      stripeSubscriptionId: 'sub_1', stripeSyncedAt: new Date(500), source: 'stripe',
    }).toSQL();
    expect(sql).toContain('on conflict ("tenant_id") do update set');
    expect(sql).toMatch(/"end_date" = case when "subscriptions"\."stripe_subscription_id" = excluded\.stripe_subscription_id\s+then greatest\("subscriptions"\."end_date", excluded\.end_date\) else excluded\.end_date end/);
    expect(sql).toMatch(/where \("subscriptions"\."stripe_synced_at" is null or "subscriptions"\."stripe_synced_at" <= excluded\.stripe_synced_at\)$/);
    expect(sql).not.toMatch(/set[^]*"tenant_id" =/);
  });

  it('an invoice write never moves PAID or VOID back to UNPAID', () => {
    const { sql } = invoiceUpsert(db, {
      tenantId: '00000000-0000-4000-8000-0000000000aa', stripeInvoiceId: 'in_1', dueDate: null, amountDue: 1, amountPaid: 0,
      currency: 'usd', status: 'UNPAID', hostedInvoiceUrl: null, periodStart: new Date(0), periodEnd: new Date(1),
    }).toSQL();
    expect(sql).toContain('on conflict ("stripe_invoice_id") do update set');
    expect(sql).toMatch(/where \("invoices"\."status" = \$\d+ or "invoices"\."status" = excluded\.status\)$/);
  });
});
