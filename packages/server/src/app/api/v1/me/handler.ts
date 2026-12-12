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
  /** Teams where the user is the only admin; a non-empty answer refuses the delete. */
  soleAdminTeamIds: (userId: string) => Promise<string[]>;
  deleteAccount: (userId: string, email: string, tenantIds: readonly string[]) => Promise<void>;
  now?: () => Date;
}

/**
 * How recent a session must be to delete the account. Deleting is irreversible,
 * and a 30-day bearer token read off a disk should not be enough for it: an app
 * asks the user to sign in again first.
 */
export const DELETE_ME_MAX_SESSION_AGE_MS = 15 * 60 * 1000;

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

/**
 * `DELETE /api/v1/me` — billing first, then the account, its personal tenant and
 * every session. Refused (`forbidden`) on a session older than
 * {@link DELETE_ME_MAX_SESSION_AGE_MS}, and (`conflict`) while the user is the
 * only admin of a team.
 */
export function makeDeleteMeHandler({
  resolveSession,
  personalTenantIds,
  cancelBilling = async () => {},
  soleAdminTeamIds,
  deleteAccount,
  now = () => new Date(),
}: Omit<MeDeps, 'loadSummary'>) {
  return route(async (request) => {
    const signedIn = await resolveSession(request);
    if (!signedIn) return fail('unauthorized', 'Not signed in');
    if (now().getTime() - signedIn.sessionCreatedAt.getTime() > DELETE_ME_MAX_SESSION_AGE_MS) {
      return fail('forbidden', 'Sign in again to delete your account');
    }
    if ((await soleAdminTeamIds(signedIn.userId)).length > 0) {
      return fail('conflict', 'You are the only admin of a team. Make another member an admin, or delete the team, first.');
    }
    const tenantIds = await personalTenantIds(signedIn.userId);
    await cancelBilling(tenantIds);
    await deleteAccount(signedIn.userId, signedIn.email, tenantIds);
    return ok(null, noStore);
  });
}
