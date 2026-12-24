import { drizzle } from 'drizzle-orm/neon-http';
import { describe, expect, it } from 'vitest';

import * as schema from '../db/schema';
import { setPlatformAdminQueries } from './grant';

describe('setPlatformAdminQueries', () => {
  const db = drizzle.mock({ schema });
  const target = { id: 'u1', email: 'root@example.test' };

  it('grant: sets the flag and writes admin.granted', () => {
    const [update, audit] = setPlatformAdminQueries(db, target, 'grant').map((q) => q.toSQL());
    expect(update!.sql).toMatch(/^update "user" set "is_platform_admin" = \$1/);
    expect(update!.params[0]).toBe(true);
    expect(audit!.sql).toMatch(/^insert into "audit_log"/);
    expect(audit!.params).toEqual(expect.arrayContaining(['admin.granted', 'user:u1']));
  });

  it('revoke: clears the flag, ends admin sessions only, and writes admin.revoked', () => {
    const [update, sessions, audit] = setPlatformAdminQueries(db, target, 'revoke').map((q) => q.toSQL());
    expect(update!.params[0]).toBe(false);
    expect(sessions!.sql).toBe('delete from "session" where ("session"."user_id" = $1 and "session"."audience" = $2)');
    expect(sessions!.params).toEqual(['u1', 'admin']);
    expect(audit!.params).toEqual(expect.arrayContaining(['admin.revoked', 'user:u1']));
  });
});
