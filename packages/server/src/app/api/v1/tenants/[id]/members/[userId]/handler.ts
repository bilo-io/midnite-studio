import { SetRoleRequestSchema } from '@midnite/studio-shared/tenants';

import { readBody } from '../../../../../../../lib/body';
import { fail, ok, route } from '../../../../../../../lib/respond';
import { checkRemoval, checkRoleChange } from '../../../../../../../tenants/invariants';
import { noStore, type RouteContext, type TenantRouteDeps } from '../../../../../../../tenants/route-deps';

type Ctx = RouteContext<{ id: string; userId: string }>;

/** `PATCH /api/v1/tenants/:id/members/:userId { role }` — `members.updateRole`; never leaves a tenant without an admin. */
export function makeSetRoleHandler({ authz, store }: Pick<TenantRouteDeps, 'authz' | 'store'>) {
  return route<Ctx>(async (request, { params }) => {
    const { id, userId } = await params;
    const gate = await authz.requireCan('members.updateRole')(request, id);
    if (gate instanceof Response) return gate;
    const body = await readBody(request, SetRoleRequestSchema);
    if (body instanceof Response) return body;
    const members = await store.listMembers(id);
    const violation = checkRoleChange(members, userId, body.role);
    if (violation) return fail(violation.kind, violation.message);
    const previousRole = members.find((m) => m.userId === userId)?.role ?? body.role;
    if (previousRole !== body.role) {
      const changed = await store.setRole({ tenantId: id, userId, role: body.role, previousRole, actorUserId: gate.user.userId });
      if (!changed) return fail('conflict', 'A tenant needs at least one admin');
    }
    return ok(null, noStore);
  });
}

/**
 * `DELETE /api/v1/tenants/:id/members/:userId` — `members.remove`, or any member
 * removing themselves (leaving). Never removes the last admin, nor anyone from a
 * personal tenant.
 */
export function makeRemoveMemberHandler({ authz, store }: Pick<TenantRouteDeps, 'authz' | 'store'>) {
  return route<Ctx>(async (request, { params }) => {
    const { id, userId } = await params;
    const caller = await authz.requireUser(request);
    if (caller instanceof Response) return caller;
    // Leaving needs only membership; removing someone else needs `members.remove`.
    const gate = await authz.memberOf(caller, id, caller.userId === userId ? undefined : 'members.remove');
    if (gate instanceof Response) return gate;
    const tenant = await store.getTenant(id);
    if (!tenant) return fail('not-found', 'Tenant not found');
    const violation = checkRemoval(tenant.kind, await store.listMembers(id), userId);
    if (violation) return fail(violation.kind, violation.message);
    const removed = await store.removeMember({ tenantId: id, userId, actorUserId: gate.user.userId });
    if (!removed) return fail('conflict', 'A tenant needs at least one admin');
    return ok(null, noStore);
  });
}
