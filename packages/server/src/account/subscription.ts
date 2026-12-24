import type { SubscriptionSummary } from '@midnite/studio-shared/account';
import { eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { subscriptions } from '../db/schema';

/** A tenant's one subscription row as `SubscriptionSummary`, or null when it has none. */
export type ReadSubscriptionSummary = (tenantId: string) => Promise<SubscriptionSummary | null>;

export function makeReadSubscriptionSummary(db: () => Db): ReadSubscriptionSummary {
  return async (tenantId) => {
    const [row] = await db()
      .select({
        planId: subscriptions.planId,
        status: subscriptions.status,
        statusReason: subscriptions.statusReason,
        startDate: subscriptions.startDate,
        endDate: subscriptions.endDate,
        cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
      })
      .from(subscriptions)
      .where(eq(subscriptions.tenantId, tenantId))
      .limit(1);
    if (!row) return null;
    return {
      ...row,
      startDate: row.startDate.toISOString(),
      endDate: row.endDate?.toISOString() ?? null,
    };
  };
}
