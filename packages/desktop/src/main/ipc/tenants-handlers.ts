import { guardedFetchFor } from '@midnite/studio-runtime';
import { createTenantsClient } from '@midnite/studio-runtime/account/tenants-client';
import {
  TENANT_CHANNELS,
  TenantsCreateRequestSchema,
  TenantsInviteRequestSchema,
  TenantsListRequestSchema,
  TenantsMembersRequestSchema,
  TenantsRemoveMemberRequestSchema,
  TenantsSetDefaultRequestSchema,
  TenantsSetRoleRequestSchema,
  TenantsSubscriptionRequestSchema,
  resolveServerOrigin,
  type TenantOpFailure,
} from '@midnite/studio-shared';

import { accountService } from './account-handlers';
import { handle } from './handle';

/**
 * Midnyte Account tenants (Phase 156 Theme F): `tenants:list|create|members|
 * invite|setRole|removeMember|setDefault` over the runtime's tenants client,
 * authenticated with the account service's bearer. Every answer is a
 * `TenantOpResult` envelope; signed out is `{ ok: false, kind: 'unauthorized' }`.
 * Who may call what is decided by the server (`rbac.ts`), never here.
 */

const invalid = (message: string): TenantOpFailure => ({ ok: false, kind: 'invalid', message });

export function registerTenantsHandlers(): void {
  const client = createTenantsClient({
    origin: resolveServerOrigin(process.env.MIDNITE_SERVER_ORIGIN),
    fetch: guardedFetchFor('account'),
    authHeader: async () => (await accountService()?.authHeader()) ?? null,
  });

  handle(TENANT_CHANNELS.list, TenantsListRequestSchema, () => client.list(), invalid);
  handle(TENANT_CHANNELS.create, TenantsCreateRequestSchema, (p) => client.create(p), invalid);
  handle(TENANT_CHANNELS.members, TenantsMembersRequestSchema, (p) => client.members(p), invalid);
  handle(TENANT_CHANNELS.invite, TenantsInviteRequestSchema, (p) => client.invite(p), invalid);
  handle(TENANT_CHANNELS.setRole, TenantsSetRoleRequestSchema, (p) => client.setRole(p), invalid);
  handle(TENANT_CHANNELS.removeMember, TenantsRemoveMemberRequestSchema, (p) => client.removeMember(p), invalid);
  handle(TENANT_CHANNELS.setDefault, TenantsSetDefaultRequestSchema, (p) => client.setDefault(p), invalid);
  handle(TENANT_CHANNELS.subscription, TenantsSubscriptionRequestSchema, () => client.subscription(), invalid);
}
