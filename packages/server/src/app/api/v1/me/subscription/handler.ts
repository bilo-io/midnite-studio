import type { Authz } from '../../../../../lib/authz';
import { ok, route } from '../../../../../lib/respond';
import type { ReadSubscriptionSummary } from '../../../../../account/subscription';

const noStore = { headers: { 'cache-control': 'no-store' } } as const;

/**
 * `GET /api/v1/me/subscription` (Phase 156 Theme D) — the caller's default tenant's subscription as
 * `SubscriptionSummary` (or `null`): what Studio's Settings ▸ Account shows as status and renewal date.
 * Any member may read it (`tenant.read`); changing it is Stripe's, through Theme E's portal.
 */
export function makeSubscriptionHandler({ authz, readSubscription }: { authz: Authz; readSubscription: ReadSubscriptionSummary }) {
  return route(async (request) => {
    const user = await authz.requireUser(request);
    if (user instanceof Response) return user;
    if (!user.defaultTenantId) return ok(null, noStore);
    const gate = await authz.memberOf(user, user.defaultTenantId, 'tenant.read');
    if (gate instanceof Response) return gate;
    return ok(await readSubscription(user.defaultTenantId), noStore);
  });
}
