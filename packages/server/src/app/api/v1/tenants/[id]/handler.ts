import { TenantNameRequestSchema, type TenantSummary } from '@midnite/studio-shared/tenants';

import { readBody } from '../../../../../lib/body';
import { fail, ok, route } from '../../../../../lib/respond';
import { noStore, type RouteContext, type TenantRouteDeps } from '../../../../../tenants/route-deps';

/** `PATCH /api/v1/tenants/:id { name }` — `tenant.update`. */
export function makeUpdateTenantHandler({ authz, store }: Pick<TenantRouteDeps, 'authz' | 'store'>) {
  return route<RouteContext<{ id: string }>>(async (request, { params }) => {
    const { id } = await params;
    const gate = await authz.requireCan('tenant.update')(request, id);
    if (gate instanceof Response) return gate;
    const body = await readBody(request, TenantNameRequestSchema);
    if (body instanceof Response) return body;
    const tenant = await store.getTenant(id);
    if (!tenant) return fail('not-found', 'Tenant not found');
    await store.renameTenant({ tenantId: id, name: body.name, actorUserId: gate.user.userId });
    const summary: TenantSummary = {
      id,
      name: body.name,
      kind: tenant.kind,
      role: gate.membership.role,
      isDefault: gate.user.defaultTenantId === id,
    };
    return ok(summary, noStore);
  });
}
