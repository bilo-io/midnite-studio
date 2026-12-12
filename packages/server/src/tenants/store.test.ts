import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import type { Db } from '../db/client';
import { createPostgresTenantStore } from './store';

// The guarded writes are raw CTEs, so pin their SQL: the guard is in the write,
// and the audit row comes only from what the write returned.

const TENANT = '00000000-0000-4000-8000-0000000000aa';

function capture(rows: unknown[] = [{ ok: 1 }]) {
  const queries: { sql: string; params: unknown[] }[] = [];
  const dialect = new PgDialect();
  const db = {
    execute: async (query: SQL) => {
      queries.push(dialect.sqlToQuery(query));
      return { rows };
    },
  } as unknown as Db;
  return { store: createPostgresTenantStore(() => db), queries };
}

const squash = (s: string) => s.replace(/\s+/g, ' ');

describe('postgres tenant store guarded writes', () => {
  it('accepts only an unused invite with a seat left, and audits from the inserted membership', async () => {
    const { store, queries } = capture();
    const invite = { id: TENANT, tenantId: TENANT, email: 'a@b.co', role: 'editor' as const, expiresAt: new Date(), acceptedAt: null };
    expect(await store.acceptInvite({ invite, userId: 'u1', now: new Date(0) })).toBe(true);
    const sql = squash(queries[0]!.sql);
    expect(sql).toContain('"invites"."accepted_at" is null');
    expect(sql).toMatch(/select count\(\*\) from "memberships" .* < coalesce\(\(select "subscriptions"."seats"/);
    expect(sql).toMatch(/insert into "audit_log" .* from joined/);
    expect(queries[0]!.params).toContain('u1');
  });

  it('reports nothing written when the guard held', async () => {
    const { store } = capture([]);
    expect(await store.setRole({ tenantId: TENANT, userId: 'u1', role: 'viewer', previousRole: 'admin', actorUserId: 'u2' })).toBe(false);
    expect(await store.removeMember({ tenantId: TENANT, userId: 'u1', actorUserId: 'u2' })).toBe(false);
  });

  it('never demotes or removes the last admin in SQL', async () => {
    const { store, queries } = capture();
    await store.setRole({ tenantId: TENANT, userId: 'u1', role: 'viewer', previousRole: 'admin', actorUserId: 'u2' });
    await store.removeMember({ tenantId: TENANT, userId: 'u1', actorUserId: 'u2' });
    for (const q of queries) {
      expect(squash(q.sql)).toMatch(/m\.role = 'admin'\) > 1/);
      expect(squash(q.sql)).toMatch(/insert into "audit_log" .* from (changed|removed)/);
    }
    expect(squash(queries[1]!.sql)).toMatch(/update "user" set default_tenant_id = \(select p.tenant_id/);
  });
});
