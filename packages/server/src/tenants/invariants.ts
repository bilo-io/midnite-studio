import type { Role } from '@midnite/studio-shared/account';
import type { TenantKind } from '@midnite/studio-shared/tenants';

// Phase 156 Theme F — the tenant invariants, in one place and pure, so every
// route (and the admin app) checks the same rules and the tests can prove them
// without a database:
//
//   1. a tenant always keeps at least one admin;
//   2. a `personal` tenant has exactly one member and cannot invite;
//   3. a `team` tenant's members (plus pending invites, at invite time) never
//      exceed its subscription's `seats`.
//
// Each check answers null (allowed) or the violation the route returns as
// `fail(kind, message)`.

export interface Violation {
  kind: 'conflict' | 'invalid' | 'not-found';
  message: string;
}

export interface MemberRole {
  userId: string;
  role: Role;
}

const isAdmin = (m: MemberRole) => m.role === 'admin';

function adminsAfter(members: readonly MemberRole[], change: (m: MemberRole) => MemberRole | null): number {
  return members.map(change).filter((m): m is MemberRole => m !== null && isAdmin(m)).length;
}

/** Changing `userId`'s role to `nextRole`. */
export function checkRoleChange(members: readonly MemberRole[], userId: string, nextRole: Role): Violation | null {
  if (!members.some((m) => m.userId === userId)) return { kind: 'not-found', message: 'Not a member of this tenant' };
  const admins = adminsAfter(members, (m) => (m.userId === userId ? { ...m, role: nextRole } : m));
  if (admins < 1) return { kind: 'conflict', message: 'A tenant needs at least one admin' };
  return null;
}

/** Removing `userId` from a tenant of `kind`. */
export function checkRemoval(kind: TenantKind, members: readonly MemberRole[], userId: string): Violation | null {
  if (!members.some((m) => m.userId === userId)) return { kind: 'not-found', message: 'Not a member of this tenant' };
  if (kind === 'personal') return { kind: 'conflict', message: 'A personal workspace keeps its one member' };
  if (adminsAfter(members, (m) => (m.userId === userId ? null : m)) < 1) {
    return { kind: 'conflict', message: 'A tenant needs at least one admin' };
  }
  return null;
}

/** Whether `seats` leaves room for `occupied + 1`. Null seats = no subscription row, treated as one seat. */
function seatLimit(occupied: number, seats: number | null): Violation | null {
  return occupied + 1 > (seats ?? 1) ? { kind: 'conflict', message: 'seat limit' } : null;
}

/** Inviting someone: `members` + still-pending invites must leave a seat. */
export function checkInvite(input: {
  kind: TenantKind;
  memberCount: number;
  pendingInvites: number;
  seats: number | null;
}): Violation | null {
  if (input.kind === 'personal') return { kind: 'conflict', message: 'A personal workspace cannot invite members' };
  return seatLimit(input.memberCount + input.pendingInvites, input.seats);
}

/** Accepting an invite: re-checked at accept time, since seats may have shrunk since. */
export function checkAccept(input: { kind: TenantKind; memberCount: number; seats: number | null }): Violation | null {
  if (input.kind === 'personal') return { kind: 'conflict', message: 'A personal workspace cannot take members' };
  return seatLimit(input.memberCount, input.seats);
}
