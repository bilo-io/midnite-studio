import type { Role } from './account';

/**
 * Phase 156 Theme F — who may do what in a tenant. Pure and dependency-free so
 * the server's `requireCan`, Studio's Team section and the admin app all read
 * the same table: a role check anywhere else is a bug (`authz.test.ts` greps the
 * server's routes for `role ===`).
 */

export const ACTIONS = [
  'tenant.read',
  'tenant.update',
  'members.read',
  'members.invite',
  'members.updateRole',
  'members.remove',
  'billing.read',
  'billing.manage',
  'resource.read',
  'resource.write',
  'resource.share',
] as const;
export type Action = (typeof ACTIONS)[number];

const VIEWER: readonly Action[] = ['tenant.read', 'members.read', 'resource.read'];
const EDITOR: readonly Action[] = [...VIEWER, 'resource.write'];

/** viewer reads; editor also writes resources; admin does everything. */
export const PERMISSIONS: Readonly<Record<Role, readonly Action[]>> = Object.freeze({
  viewer: Object.freeze([...VIEWER]),
  editor: Object.freeze([...EDITOR]),
  admin: Object.freeze([...ACTIONS]),
});

/** Whether `role` may perform `action`. */
export function can(role: Role, action: Action): boolean {
  return PERMISSIONS[role].includes(action);
}
