import { TenantNameRequestSchema, type TenantSummary } from '@midnite/studio-shared/tenants';

import { readBody } from '../../../../lib/body';
import { ok, route } from '../../../../lib/respond';
import { noStore, type TenantRouteDeps } from '../../../../tenants/route-deps';

/** `GET /api/v1/tenants` — every tenant the caller belongs to, with their role. */
export function makeListTenantsHandler({ authz, store }: Pick<TenantRouteDeps, 'authz' | 'store'>) {
  return route(async (request) => {
    const user = await authz.requireUser(request);
    if (user instanceof Response) return user;
    const tenants: TenantSummary[] = await store.listForUser(user.userId);
    return ok(tenants, noStore);
  });
}

/** `POST /api/v1/tenants { name }` — a new `team` tenant with the caller as admin on the `free` plan. */
export function makeCreateTenantHandler({ authz, store, now = () => new Date() }: Pick<TenantRouteDeps, 'authz' | 'store' | 'now'>) {
  return route(async (request) => {
    const user = await authz.requireUser(request);
    if (user instanceof Response) return user;
    const body = await readBody(request, TenantNameRequestSchema);
    if (body instanceof Response) return body;
    const tenant = await store.createTeamTenant({ name: body.name, userId: user.userId, now: now() });
    const summary: TenantSummary = { ...tenant, role: 'admin', isDefault: false };
    return ok(summary, { status: 201, ...noStore });
  });
}
