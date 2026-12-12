import { drizzle } from 'drizzle-orm/neon-http';
import { describe, expect, it } from 'vitest';

import * as schema from '../db/schema';
import { deleteAccountQueries } from './delete';

describe('deleteAccountQueries', () => {
  it('writes the audit row, deletes the personal tenant, then the user', () => {
    const db = drizzle.mock({ schema });
    const [audit, tenant, user] = deleteAccountQueries(db, 'u1', ['t1']).map((q) => q.toSQL());
    expect(audit!.sql).toMatch(/^insert into "audit_log"/);
    expect(audit!.params).toEqual(expect.arrayContaining(['u1', 'user.deleted', 'user:u1']));
    expect(tenant!.sql).toMatch(/^delete from "tenants" where \("tenants"."created_by" = \$1 and "tenants"."kind" = \$2\)/);
    expect(tenant!.params).toEqual(['u1', 'personal']);
    expect(user!.sql).toBe('delete from "user" where "user"."id" = $1');
  });
});
