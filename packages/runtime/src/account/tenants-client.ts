import { ApiResultSchema, SubscriptionSummarySchema, type Role, type SubscriptionSummary } from '@midnite/studio-shared/account';
import {
  InviteCreatedSchema,
  TenantListSchema,
  TenantMembersSchema,
  TenantSummarySchema,
  type InviteCreated,
  type TenantMembers,
  type TenantOpFailure,
  type TenantOpResult,
  type TenantSummary,
} from '@midnite/studio-shared/tenants';
import { z } from 'zod';

/**
 * Phase 156 Theme F — a desktop app's client for the server's tenant routes:
 * list, create, members, invite, role changes, removal and the default tenant.
 *
 * The host injects the signed-in bearer (`accountService().authHeader()`) and the
 * fetch (Studio binds `guardedFetch('account', …)`), so this file imports no
 * `electron` and nothing with a side effect. Nothing throws to the caller: the
 * server's own failure kind comes back in the envelope, `unauthorized` when
 * signed out, `error` for a network failure or a malformed answer.
 */

export interface TenantsClientDeps {
  /** The server origin (`resolveServerOrigin(process.env.MIDNITE_SERVER_ORIGIN)`). */
  origin: string;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** `{ Authorization: 'Bearer …' }`, or null when signed out. */
  authHeader: () => Promise<{ Authorization: string } | null>;
}

export interface TenantsClient {
  list(): Promise<TenantOpResult<TenantSummary[]>>;
  create(input: { name: string }): Promise<TenantOpResult<TenantSummary>>;
  members(input: { tenantId: string }): Promise<TenantOpResult<TenantMembers>>;
  invite(input: { tenantId: string; email: string; role: Role }): Promise<TenantOpResult<InviteCreated>>;
  setRole(input: { tenantId: string; userId: string; role: Role }): Promise<TenantOpResult<null>>;
  removeMember(input: { tenantId: string; userId: string }): Promise<TenantOpResult<null>>;
  setDefault(input: { tenantId: string }): Promise<TenantOpResult<null>>;
  subscription(): Promise<TenantOpResult<SubscriptionSummary | null>>;
}

const enc = encodeURIComponent;

export function createTenantsClient(deps: TenantsClientDeps): TenantsClient {
  async function call<S extends z.ZodType>(method: string, path: string, schema: S, body?: unknown): Promise<TenantOpResult<z.output<S>>> {
    const auth = await deps.authHeader().catch(() => null);
    if (!auth) return { ok: false, kind: 'unauthorized', message: 'Not signed in' };
    let raw: unknown;
    try {
      const response = await deps.fetch(new URL(path, deps.origin).toString(), {
        method,
        headers: { ...auth, accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      raw = await response.json();
    } catch {
      return { ok: false, kind: 'error', message: 'Could not reach Midnyte Account' };
    }
    const parsed = ApiResultSchema(schema).safeParse(raw);
    if (!parsed.success) return { ok: false, kind: 'error', message: 'Unexpected answer from Midnyte Account' };
    const result = parsed.data as { ok: true; data: z.output<S> } | TenantOpFailure;
    return result.ok ? { ok: true, value: result.data } : result;
  }

  const Null = z.null();

  return {
    list: () => call('GET', '/api/v1/tenants', TenantListSchema),
    create: ({ name }) => call('POST', '/api/v1/tenants', TenantSummarySchema, { name }),
    members: ({ tenantId }) => call('GET', `/api/v1/tenants/${enc(tenantId)}/members`, TenantMembersSchema),
    invite: ({ tenantId, email, role }) => call('POST', `/api/v1/tenants/${enc(tenantId)}/invites`, InviteCreatedSchema, { email, role }),
    setRole: ({ tenantId, userId, role }) =>
      call('PATCH', `/api/v1/tenants/${enc(tenantId)}/members/${enc(userId)}`, Null, { role }),
    removeMember: ({ tenantId, userId }) => call('DELETE', `/api/v1/tenants/${enc(tenantId)}/members/${enc(userId)}`, Null),
    setDefault: ({ tenantId }) => call('POST', '/api/v1/me/default-tenant', Null, { tenantId }),
    subscription: () => call('GET', '/api/v1/me/subscription', SubscriptionSummarySchema.nullable()),
  };
}
