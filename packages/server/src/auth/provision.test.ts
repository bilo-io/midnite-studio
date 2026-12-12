import { drizzle } from 'drizzle-orm/neon-http';
import { describe, expect, it, vi } from 'vitest';

import * as schema from '../db/schema';
import { parseEnvGroup } from '../env';
import { createAuth, MIN_PASSWORD_LENGTH, SESSION_EXPIRES_IN_S, SESSION_UPDATE_AGE_S } from './auth';
import { isPlatformAdminEmail, personalTenantName, provisionQueries } from './provision';

const db = drizzle.mock({ schema });
const TENANT = '00000000-0000-4000-8000-0000000000aa';
const NOW = new Date('2026-12-12T10:00:00Z');
const authEnv = (extra: Record<string, string> = {}) =>
  parseEnvGroup('auth', { BETTER_AUTH_SECRET: 's'.repeat(32), BETTER_AUTH_URL: 'https://account.example.test', ...extra });

const sqlOf = (queries: ReturnType<typeof provisionQueries>) => queries.map((q) => q.toSQL());

describe('the user-create hook', () => {
  it('makes a personal tenant, an admin membership, a free subscription and points default_tenant_id at it', () => {
    const [tenant, membership, subscription, pointer] = sqlOf(
      provisionQueries(db, { id: 'u1', email: 'ada@example.test', name: 'Ada' }, { adminEmails: [], tenantId: TENANT, now: NOW }),
    );
    expect(tenant!.sql).toMatch(/^insert into "tenants"/);
    expect(tenant!.params).toEqual(expect.arrayContaining([TENANT, "Ada's workspace", 'personal', 'u1']));
    expect(membership!.sql).toMatch(/^insert into "memberships"/);
    expect(membership!.params).toEqual(expect.arrayContaining([TENANT, 'u1', 'admin']));
    expect(subscription!.sql).toMatch(/^insert into "subscriptions"/);
    expect(subscription!.params).toEqual(expect.arrayContaining([TENANT, 'free', 'active', 'admin']));
    expect(pointer!.sql).toMatch(/^update "user" set "default_tenant_id" = \$1/);
    expect(pointer!.sql).not.toContain('is_platform_admin');
  });

  it('sets is_platform_admin when the email is in MIDNITE_ADMIN_EMAILS', () => {
    const pointer = sqlOf(
      provisionQueries(db, { id: 'u1', email: 'Root@Example.test' }, { adminEmails: ['root@example.test'], tenantId: TENANT }),
    )[3]!;
    expect(pointer.sql).toMatch(/"is_platform_admin" = \$\d/);
    expect(pointer.params).toEqual(expect.arrayContaining([TENANT, true]));
    const audit = sqlOf(
      provisionQueries(db, { id: 'u1', email: 'Root@Example.test' }, { adminEmails: ['root@example.test'], tenantId: TENANT }),
    )[4]!;
    expect(audit.sql).toMatch(/^insert into "audit_log"/);
    expect(audit.params).toEqual(expect.arrayContaining(['admin.granted', 'user:u1']));
    expect(provisionQueries(db, { id: 'u2', email: 'ada@example.test' }, { adminEmails: ['root@example.test'] })).toHaveLength(4);
  });

  it('names the tenant after the user, else their email', () => {
    expect(personalTenantName({ id: 'u', email: 'x@y.z', name: '  ' })).toBe("x's workspace");
    expect(isPlatformAdminEmail(' A@B.C ', ['a@b.c'])).toBe(true);
    expect(isPlatformAdminEmail('a@b.c', [])).toBe(false);
  });

  it('is what Better Auth runs after creating a user', async () => {
    const provision = vi.fn(async () => {});
    const auth = createAuth({
      db,
      provision,
      env: authEnv(),
    });
    await auth.options.databaseHooks.user.create.after(
      { id: 'u1', email: 'ada@example.test', name: 'Ada', emailVerified: false, createdAt: NOW, updatedAt: NOW } as never,
    );
    expect(provision).toHaveBeenCalledWith({ id: 'u1', email: 'ada@example.test', name: 'Ada' });
  });
});

describe('Better Auth options', () => {
  const env = authEnv();

  it('email + password at 10+ characters without verification, bearer, 30-day sessions refreshed at 7', () => {
    const { options } = createAuth({ db, env });
    expect(options.emailAndPassword).toMatchObject({ enabled: true, minPasswordLength: MIN_PASSWORD_LENGTH, requireEmailVerification: false });
    expect(MIN_PASSWORD_LENGTH).toBe(10);
    expect(options.session).toMatchObject({ expiresIn: SESSION_EXPIRES_IN_S, updateAge: SESSION_UPDATE_AGE_S });
    expect(SESSION_EXPIRES_IN_S).toBe(30 * 86_400);
    expect(SESSION_UPDATE_AGE_S).toBe(7 * 86_400);
    expect(options.plugins.map((p) => p.id)).toEqual(['bearer']);
    expect(options.session.additionalFields.audience).toMatchObject({ input: false });
    // A field default would override `createSession(…, { audience: 'admin' })`.
    expect(options.session.additionalFields.audience).not.toHaveProperty('defaultValue');
    expect(options.user.additionalFields.isPlatformAdmin).toMatchObject({ input: false });
  });

  it('offers a social provider only when both its id and secret are set', () => {
    expect(createAuth({ db, env }).options.socialProviders).toEqual({});
    const both = createAuth({
      db,
      env: authEnv({ GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 'secret', GOOGLE_CLIENT_ID: 'only-id' }),
    }).options.socialProviders;
    expect(Object.keys(both)).toEqual(['github']);
  });
});
