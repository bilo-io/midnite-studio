import type { Role } from '@midnite/studio-shared/account';
import { can, type Action } from '@midnite/studio-shared/rbac';
import { z } from 'zod';

import type { ResolveSession, SessionUser } from '../auth/session';
import { fail } from './respond';

// Phase 156 Theme F — the one gate every tenant-scoped route goes through.
// `requireMember` answers who is calling and their membership of the tenant;
// `requireCan(action)` adds the `rbac.ts` check on top. A route never compares a
// role itself (`authz.test.ts` greps `src/app/api` for `role ===`): a failure
// comes back as the `Response` to return, so a handler reads
//
//   const gate = await authz.requireCan('members.invite')(request, tenantId);
//   if (gate instanceof Response) return gate;
//
// Signed out is 401; signed in but not a member, or a member whose role lacks
// the action, is 403 — a non-member is told no more than a viewer is.

export interface Membership {
  tenantId: string;
  userId: string;
  role: Role;
}

export interface Authorized {
  user: SessionUser;
  membership: Membership;
}

export interface AuthzDeps {
  resolveSession: ResolveSession;
  /** The caller's membership of `tenantId`, or null. */
  findMembership: (tenantId: string, userId: string) => Promise<Membership | null>;
}

export type Gate<T> = Promise<T | Response>;

export interface Authz {
  /** The signed-in user, or a 401 `Response`. */
  requireUser(request: Request): Gate<SessionUser>;
  /** The user and their membership of `tenantId`, or a 401/403 `Response` (400 for a malformed id). */
  requireMember(request: Request, tenantId: string): Gate<Authorized>;
  /** `requireMember`, then `can(role, action)` — or a 403 `Response`. */
  requireCan(action: Action): (request: Request, tenantId: string) => Gate<Authorized>;
  /** `requireMember` for a user already resolved (no second session lookup); `action` adds the `can` check. */
  memberOf(user: SessionUser, tenantId: string, action?: Action): Gate<Authorized>;
}

const TenantIdSchema = z.uuid();

export function makeAuthz({ resolveSession, findMembership }: AuthzDeps): Authz {
  async function requireUser(request: Request): Gate<SessionUser> {
    const user = await resolveSession(request);
    return user ?? fail('unauthorized', 'Not signed in');
  }

  async function memberOf(user: SessionUser, tenantId: string, action?: Action): Gate<Authorized> {
    // A malformed id would make Postgres throw on the uuid cast; it is the caller's mistake.
    if (!TenantIdSchema.safeParse(tenantId).success) return fail('invalid', 'Malformed tenant id');
    const membership = await findMembership(tenantId, user.userId);
    if (!membership) return fail('forbidden', 'Not a member of this tenant');
    if (action && !can(membership.role, action)) return fail('forbidden', `Your role cannot ${action}`);
    return { user, membership };
  }

  async function requireMember(request: Request, tenantId: string): Gate<Authorized> {
    const user = await requireUser(request);
    return user instanceof Response ? user : memberOf(user, tenantId);
  }

  function requireCan(action: Action) {
    return async (request: Request, tenantId: string): Gate<Authorized> => {
      const user = await requireUser(request);
      return user instanceof Response ? user : memberOf(user, tenantId, action);
    };
  }

  return { requireUser, requireMember, requireCan, memberOf };
}
