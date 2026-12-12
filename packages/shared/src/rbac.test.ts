import { describe, expect, it } from 'vitest';

import { ROLES, type Role } from './account';
import { ACTIONS, PERMISSIONS, can, type Action } from './rbac';

// The whole table, spelled out: a change to who may do what has to change this test.
const TABLE: Record<Action, Record<Role, boolean>> = {
  'tenant.read': { viewer: true, editor: true, admin: true },
  'tenant.update': { viewer: false, editor: false, admin: true },
  'members.read': { viewer: true, editor: true, admin: true },
  'members.invite': { viewer: false, editor: false, admin: true },
  'members.updateRole': { viewer: false, editor: false, admin: true },
  'members.remove': { viewer: false, editor: false, admin: true },
  'billing.read': { viewer: false, editor: false, admin: true },
  'billing.manage': { viewer: false, editor: false, admin: true },
  'resource.read': { viewer: true, editor: true, admin: true },
  'resource.write': { viewer: false, editor: true, admin: true },
  'resource.share': { viewer: false, editor: false, admin: true },
};

describe('rbac', () => {
  it('covers every action', () => {
    expect(Object.keys(TABLE).sort()).toEqual([...ACTIONS].sort());
  });

  for (const action of ACTIONS) {
    for (const role of ROLES) {
      it(`${role} ${TABLE[action][role] ? 'may' : 'may not'} ${action}`, () => {
        expect(can(role, action)).toBe(TABLE[action][role]);
      });
    }
  }

  it('is frozen', () => {
    expect(Object.isFrozen(PERMISSIONS)).toBe(true);
    expect(Object.isFrozen(PERMISSIONS.viewer)).toBe(true);
  });
});
