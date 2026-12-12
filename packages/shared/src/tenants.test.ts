import { describe, expect, it } from 'vitest';

import {
  CreateInviteRequestSchema,
  InviteCreatedSchema,
  TENANT_CHANNELS,
  TenantMembersSchema,
  TenantNameRequestSchema,
  TenantOpResultSchema,
  TenantSummarySchema,
  TenantsSetRoleRequestSchema,
} from './tenants';

const TENANT = '7f1c2a9e-4b3d-4e8f-9a1b-2c3d4e5f6a7b';

describe('tenants wire contract', () => {
  it('round-trips a tenant summary and a member list', () => {
    const summary = { id: TENANT, name: 'Acme', kind: 'team', role: 'admin', isDefault: true } as const;
    expect(TenantSummarySchema.parse(summary)).toEqual(summary);
    const members = {
      tenantId: TENANT,
      kind: 'team',
      seats: 5,
      members: [{ userId: 'u1', email: 'ada@example.com', name: null, role: 'viewer', joinedAt: '2026-12-12T10:00:00.000Z' }],
    } as const;
    expect(TenantMembersSchema.parse(members)).toEqual(members);
  });

  it('trims a tenant name and refuses an empty one', () => {
    expect(TenantNameRequestSchema.parse({ name: '  Acme  ' })).toEqual({ name: 'Acme' });
    expect(TenantNameRequestSchema.safeParse({ name: '   ' }).success).toBe(false);
  });

  it('refuses an unknown role and a malformed email', () => {
    expect(CreateInviteRequestSchema.safeParse({ email: 'a@b.co', role: 'owner' }).success).toBe(false);
    expect(CreateInviteRequestSchema.safeParse({ email: 'nope', role: 'viewer' }).success).toBe(false);
    expect(TenantsSetRoleRequestSchema.safeParse({ tenantId: 'x', userId: 'u', role: 'admin' }).success).toBe(false);
  });

  it('carries the invite link, never a bare token field', () => {
    const invite = InviteCreatedSchema.parse({
      inviteId: TENANT,
      tenantId: TENANT,
      email: 'b@example.com',
      role: 'editor',
      link: 'https://account.example.test/invite/abc',
      expiresAt: '2026-12-19T10:00:00.000Z',
    });
    expect(Object.keys(invite)).not.toContain('token');
  });

  it('wraps results GitOpResult-style', () => {
    const schema = TenantOpResultSchema(TenantSummarySchema);
    expect(schema.parse({ ok: false, kind: 'forbidden', message: 'no' }).ok).toBe(false);
    expect(schema.safeParse({ ok: false, kind: 'nope', message: 'no' }).success).toBe(false);
  });

  it('names every channel tenants:*', () => {
    expect(Object.values(TENANT_CHANNELS).every((c) => c.startsWith('tenants:'))).toBe(true);
  });
});
