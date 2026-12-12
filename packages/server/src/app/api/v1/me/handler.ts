import type { AccountSummary } from '@midnite/studio-shared/account';

import type { ResolveSession } from '../../../../auth/session';
import { fail, ok, route } from '../../../../lib/respond';

export interface MeDeps {
  resolveSession: ResolveSession;
  loadSummary: (userId: string) => Promise<AccountSummary | null>;
  /** The user's personal tenant ids (what billing cancels and the delete removes). */
  personalTenantIds: (userId: string) => Promise<string[]>;
  /**
   * Cancels any Stripe subscription on those tenants before they are deleted.
   * Theme E supplies it; until then there is nothing at Stripe to cancel.
   */
  cancelBilling?: (tenantIds: readonly string[]) => Promise<void>;
  deleteAccount: (userId: string, tenantIds: readonly string[]) => Promise<void>;
}

const noStore = { headers: { 'cache-control': 'no-store' } };

/** `GET /api/v1/me` → `AccountSummary`. */
export function makeGetMeHandler({ resolveSession, loadSummary }: Pick<MeDeps, 'resolveSession' | 'loadSummary'>) {
  return route(async (request) => {
    const signedIn = await resolveSession(request);
    if (!signedIn) return fail('unauthorized', 'Not signed in');
    const summary = await loadSummary(signedIn.userId);
    if (!summary) return fail('not-found', 'Account not found');
    return ok(summary, noStore);
  });
}

/** `DELETE /api/v1/me` — billing first, then the account, its personal tenant and every session. */
export function makeDeleteMeHandler({
  resolveSession,
  personalTenantIds,
  cancelBilling = async () => {},
  deleteAccount,
}: Omit<MeDeps, 'loadSummary'>) {
  return route(async (request) => {
    const signedIn = await resolveSession(request);
    if (!signedIn) return fail('unauthorized', 'Not signed in');
    const tenantIds = await personalTenantIds(signedIn.userId);
    await cancelBilling(tenantIds);
    await deleteAccount(signedIn.userId, tenantIds);
    return ok(null, noStore);
  });
}
