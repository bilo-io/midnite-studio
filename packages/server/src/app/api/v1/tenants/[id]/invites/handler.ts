import { CreateInviteRequestSchema, type InviteCreated } from '@midnite/studio-shared/tenants';

import { readBody } from '../../../../../../lib/body';
import { fail, ok, route } from '../../../../../../lib/respond';
import { checkInvite } from '../../../../../../tenants/invariants';
import { createInviteToken, inviteExpiry, inviteLink } from '../../../../../../tenants/invite-token';
import { noStore, type RouteContext, type TenantRouteDeps } from '../../../../../../tenants/route-deps';

/**
 * `POST /api/v1/tenants/:id/invites { email, role }` — `members.invite`. Answers
 * the link to copy (email sending is deferred); only the token's sha-256 is stored.
 */
export function makeCreateInviteHandler({ authz, store, origin, now = () => new Date() }: TenantRouteDeps) {
  return route<RouteContext<{ id: string }>>(async (request, { params }) => {
    const { id } = await params;
    const gate = await authz.requireCan('members.invite')(request, id);
    if (gate instanceof Response) return gate;
    const body = await readBody(request, CreateInviteRequestSchema);
    if (body instanceof Response) return body;
    const tenant = await store.getTenant(id);
    if (!tenant) return fail('not-found', 'Tenant not found');
    const at = now();
    const email = body.email.trim().toLowerCase();
    // A pending invite to the same address is replaced, so it does not hold a second seat.
    const [members, pendingInvites, seats] = await Promise.all([
      store.listMembers(id),
      store.pendingInviteCount(id, at, email),
      store.seats(id),
    ]);
    if (members.some((m) => m.email.toLowerCase() === email)) return fail('conflict', 'Already a member of this tenant');
    const violation = checkInvite({ kind: tenant.kind, memberCount: members.length, pendingInvites, seats });
    if (violation) return fail(violation.kind, violation.message);
    const { token, tokenHash } = createInviteToken();
    const expiresAt = inviteExpiry(at);
    const { id: inviteId } = await store.createInvite({ tenantId: id, email, role: body.role, tokenHash, expiresAt, invitedBy: gate.user.userId });
    const created: InviteCreated = {
      inviteId,
      tenantId: id,
      email,
      role: body.role,
      link: inviteLink(origin(), token),
      expiresAt: expiresAt.toISOString(),
    };
    return ok(created, { status: 201, ...noStore });
  });
}
