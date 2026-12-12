import { describe, expect, it } from 'vitest';

import { checkAccept, checkInvite, checkRemoval, checkRoleChange, type MemberRole } from './invariants';

const team: MemberRole[] = [
  { userId: 'a', role: 'admin' },
  { userId: 'e', role: 'editor' },
  { userId: 'v', role: 'viewer' },
];

describe('tenant invariants', () => {
  it('refuses demoting the last admin', () => {
    expect(checkRoleChange(team, 'a', 'editor')).toEqual({ kind: 'conflict', message: 'A tenant needs at least one admin' });
  });

  it('allows demoting an admin when another admin remains', () => {
    expect(checkRoleChange([...team, { userId: 'b', role: 'admin' }], 'a', 'viewer')).toBeNull();
  });

  it('allows promoting and is not-found for a stranger', () => {
    expect(checkRoleChange(team, 'v', 'admin')).toBeNull();
    expect(checkRoleChange(team, 'x', 'admin')?.kind).toBe('not-found');
  });

  it('refuses removing the last admin, allows removing others', () => {
    expect(checkRemoval('team', team, 'a')?.kind).toBe('conflict');
    expect(checkRemoval('team', team, 'e')).toBeNull();
  });

  it('never removes the one member of a personal tenant', () => {
    expect(checkRemoval('personal', [{ userId: 'a', role: 'admin' }], 'a')?.message).toMatch(/personal/);
  });

  it('a personal tenant cannot invite', () => {
    expect(checkInvite({ kind: 'personal', memberCount: 1, pendingInvites: 0, seats: 1 })?.kind).toBe('conflict');
  });

  it('enforces the seat limit, counting pending invites', () => {
    expect(checkInvite({ kind: 'team', memberCount: 2, pendingInvites: 0, seats: 3 })).toBeNull();
    expect(checkInvite({ kind: 'team', memberCount: 2, pendingInvites: 1, seats: 3 })).toEqual({ kind: 'conflict', message: 'seat limit' });
    expect(checkInvite({ kind: 'team', memberCount: 1, pendingInvites: 0, seats: null })?.message).toBe('seat limit');
  });

  it('re-checks seats at accept time', () => {
    expect(checkAccept({ kind: 'team', memberCount: 2, seats: 3 })).toBeNull();
    expect(checkAccept({ kind: 'team', memberCount: 3, seats: 3 })?.message).toBe('seat limit');
    expect(checkAccept({ kind: 'personal', memberCount: 1, seats: 5 })?.kind).toBe('conflict');
  });
});
