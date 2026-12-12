import type { ApiFailKind } from '@midnite/studio-shared/account';
import type { InviteAccepted } from '@midnite/studio-shared/tenants';

import { checkAccept } from './invariants';
import { hashInviteToken } from './invite-token';
import type { TenantStore } from './store';

export type AcceptResult = { ok: true; value: InviteAccepted } | { ok: false; kind: ApiFailKind; message: string };

const normalEmail = (email: string) => email.trim().toLowerCase();

/**
 * Accepting an invite as the signed-in user: the token must name a live,
 * unused invite addressed to the caller's email (compared case-insensitively),
 * and the tenant must still have a seat. Shared by `POST /api/v1/invites/accept`
 * and the `/invite/<token>` page.
 */
export async function acceptInvite(
  store: TenantStore,
  caller: { userId: string; email: string },
  token: string,
  now: Date,
): Promise<AcceptResult> {
  const invite = await store.findInviteByHash(hashInviteToken(token));
  if (!invite) return { ok: false, kind: 'not-found', message: 'Invite not found' };
  if (invite.acceptedAt) return { ok: false, kind: 'conflict', message: 'Invite already used' };
  if (invite.expiresAt.getTime() <= now.getTime()) return { ok: false, kind: 'conflict', message: 'Invite has expired' };
  if (normalEmail(invite.email) !== normalEmail(caller.email)) {
    return { ok: false, kind: 'forbidden', message: 'This invite is for a different email address' };
  }
  if (await store.findMembership(invite.tenantId, caller.userId)) {
    return { ok: false, kind: 'conflict', message: 'Already a member of this tenant' };
  }
  const tenant = await store.getTenant(invite.tenantId);
  if (!tenant) return { ok: false, kind: 'not-found', message: 'Invite not found' };
  const [members, seats] = await Promise.all([store.listMembers(tenant.id), store.seats(tenant.id)]);
  const violation = checkAccept({ kind: tenant.kind, memberCount: members.length, seats });
  if (violation) return { ok: false, ...violation };
  // Re-checked inside the write: a concurrent accept or a filled seat answers the same conflicts.
  if (!(await store.acceptInvite({ invite, userId: caller.userId, now }))) {
    return { ok: false, kind: 'conflict', message: 'Invite already used, or the tenant has no seat left' };
  }
  return { ok: true, value: { tenantId: invite.tenantId, role: invite.role } };
}
