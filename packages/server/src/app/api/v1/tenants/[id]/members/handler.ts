import type { TenantMembers } from '@midnite/studio-shared/tenants';

import { fail, ok, route } from '../../../../../../lib/respond';
import { noStore, type RouteContext, type TenantRouteDeps } from '../../../../../../tenants/route-deps';

/** `GET /api/v1/tenants/:id/members` — `members.read`. */
export function makeListMembersHandler({ authz, store }: Pick<TenantRouteDeps, 'authz' | 'store'>) {
  return route<RouteContext<{ id: string }>>(async (request, { params }) => {
    const { id } = await params;
    const gate = await authz.requireCan('members.read')(request, id);
    if (gate instanceof Response) return gate;
    const tenant = await store.getTenant(id);
    if (!tenant) return fail('not-found', 'Tenant not found');
    const [members, seats] = await Promise.all([store.listMembers(id), store.seats(id)]);
    const body: TenantMembers = {
      tenantId: id,
      kind: tenant.kind,
      seats: tenant.kind === 'team' ? (seats ?? 1) : null,
      members: members.map((m) => ({ ...m, joinedAt: m.joinedAt.toISOString() })),
    };
    return ok(body, noStore);
  });
}
