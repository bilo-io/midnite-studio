import { drizzle } from 'drizzle-orm/neon-http';
import { describe, expect, it } from 'vitest';

import * as schema from '../db/schema';
import { deleteAccountQueries, soleAdminTeamsQuery } from './delete';

describe('deleteAccountQueries', () => {
  it('writes the audit row, deletes the personal tenant, then the user', () => {
    const db = drizzle.mock({ schema });
    const [audit, tenant, verification, user] = deleteAccountQueries(db, 'u1', 'ada@example.test', ['t1']).map((q) => q.toSQL());
    expect(audit!.sql).toMatch(/^insert into "audit_log"/);
    expect(audit!.params).toEqual(expect.arrayContaining(['u1', 'user.deleted', 'user:u1']));
    expect(tenant!.sql).toMatch(/^delete from "tenants" where \("tenants"."created_by" = \$1 and "tenants"."kind" = \$2\)/);
    expect(tenant!.params).toEqual(['u1', 'personal']);
    expect(verification!.sql).toBe('delete from "verification" where "verification"."identifier" = $1');
    expect(verification!.params).toEqual(['ada@example.test']);
    expect(user!.sql).toBe('delete from "user" where "user"."id" = $1');
  });
});

describe('soleAdminTeamsQuery', () => {
  it('finds teams the user admins with no other admin', () => {
    const { sql, params } = soleAdminTeamsQuery(drizzle.mock({ schema }), 'u1').toSQL();
    expect(sql).toContain('"tenants"."kind" = $');
    expect(sql).toMatch(/not exists \(select 1 from "memberships" where \("memberships"."tenant_id" = "tenants"."id" and "memberships"."role" = \$\d+ and "memberships"."user_id" <> \$\d+\)\)/);
    expect(params).toEqual(expect.arrayContaining(['u1', 'admin', 'team']));
  });
});
