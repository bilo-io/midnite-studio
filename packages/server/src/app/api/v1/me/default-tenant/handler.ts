import { SetDefaultTenantRequestSchema } from '@midnite/studio-shared/tenants';

import { readBody } from '../../../../../lib/body';
import { ok, route } from '../../../../../lib/respond';
import { noStore, type TenantRouteDeps } from '../../../../../tenants/route-deps';

/** `POST /api/v1/me/default-tenant { tenantId }` — any tenant the caller belongs to. */
export function makeSetDefaultTenantHandler({ authz, store }: Pick<TenantRouteDeps, 'authz' | 'store'>) {
  return route(async (request) => {
    const user = await authz.requireUser(request);
    if (user instanceof Response) return user;
    const body = await readBody(request, SetDefaultTenantRequestSchema);
    if (body instanceof Response) return body;
    const gate = await authz.memberOf(user, body.tenantId);
    if (gate instanceof Response) return gate;
    await store.setDefaultTenant(gate.user.userId, body.tenantId);
    return ok(null, noStore);
  });
}
