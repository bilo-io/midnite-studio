import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { neon } from '@neondatabase/serverless';
import { sql } from 'drizzle-orm';
import { drizzle, type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { migrate } from 'drizzle-orm/neon-http/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Phase 156 Theme H — the one test that reaches a real database.
//
// It creates a throwaway Neon branch through the Neon API, applies every
// migration in `drizzle/` to it, checks the tables and the custom migrations'
// effects (seeded plans, the append-only audit log), and deletes the branch.
//
// It runs only when both `NEON_API_KEY` and `NEON_PROJECT_ID` are set, and
// skips itself otherwise, as db-engine's driver tests do with no
// `MSTUDIO_TEST_<PROVIDER>_*` vars. So every local run and every CI run
// without those secrets is unaffected. Every other server test uses fakes.
//
// Point it at a dedicated test project, never production: a new branch forks
// its parent, and a parent that is already migrated (or holds real users)
// would make the run vacuous and copy that data. `NEON_PARENT_BRANCH_ID`
// picks an empty parent branch when the project's default one is not empty;
// the first test fails when the parent already had tables.
// Branches named `server-test-*` older than an hour (a cancelled run never
// reaches `afterAll`) are swept before each run.

const API = 'https://console.neon.tech/api/v2';
const KEY = process.env['NEON_API_KEY']?.trim();
const PROJECT = process.env['NEON_PROJECT_ID']?.trim();
const PARENT = process.env['NEON_PARENT_BRANCH_ID']?.trim() || undefined;
const PREFIX = 'server-test-';
const STALE_MS = 60 * 60 * 1000;
const MIGRATIONS = fileURLToPath(new URL('../../drizzle', import.meta.url));

/** Every table the migrations create in `public` (drizzle's own journal lives in the `drizzle` schema). */
const TABLES = [
  'account',
  'admin_sign_in_attempts',
  'audit_log',
  'desktop_auth_codes',
  'desktop_auth_requests',
  'invites',
  'invoices',
  'memberships',
  'payment_methods',
  'plans',
  'rate_limits',
  'session',
  'stripe_events',
  'subscriptions',
  'tenants',
  'user',
  'verification',
];

async function neonApi(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 300);
    throw new Error(`Neon API ${init.method ?? 'GET'} ${path}: HTTP ${response.status} ${detail}`);
  }
  return response;
}

describe.skipIf(!KEY || !PROJECT)('migrations on a throwaway Neon branch', () => {
  let branchId: string | undefined;
  let db: NeonHttpDatabase;
  /** Tables in `public` before migrating: must be none, or the run proves nothing. */
  let tablesBefore = -1;

  beforeAll(async () => {
    const listed = (await (await neonApi(`/projects/${PROJECT}/branches`)).json()) as {
      branches?: { id: string; name: string; created_at: string }[];
    };
    for (const stale of listed.branches ?? []) {
      if (stale.name.startsWith(PREFIX) && Date.now() - Date.parse(stale.created_at) > STALE_MS) {
        await neonApi(`/projects/${PROJECT}/branches/${stale.id}`, { method: 'DELETE' }).catch(() => undefined);
      }
    }

    const created = (await (
      await neonApi(`/projects/${PROJECT}/branches`, {
        method: 'POST',
        body: JSON.stringify({
          branch: { name: `${PREFIX}${Date.now()}`, ...(PARENT ? { parent_id: PARENT } : {}) },
          endpoints: [{ type: 'read_write' }],
        }),
      })
    ).json()) as { branch: { id: string }; connection_uris?: { connection_uri: string }[] };
    branchId = created.branch.id;
    const uri = created.connection_uris?.[0]?.connection_uri;
    if (!uri) throw new Error('Neon API returned no connection URI for the new branch');
    db = drizzle({ client: neon(uri) });

    // A new branch's compute takes a moment to come up.
    for (let attempt = 0; ; attempt++) {
      try {
        await db.execute(sql`select 1`);
        break;
      } catch (error) {
        if (attempt >= 30) throw error;
        await new Promise((resolve) => setTimeout(resolve, 2_000)); // allow-timeout: waiting on a remote compute
      }
    }
    const before = await db.execute<{ count: string | number }>(
      sql`select count(*) as count from information_schema.tables where table_schema = 'public'`,
    );
    tablesBefore = Number(before.rows[0]?.count);
    await migrate(db, { migrationsFolder: MIGRATIONS });
  }, 180_000);

  afterAll(async () => {
    if (branchId) await neonApi(`/projects/${PROJECT}/branches/${branchId}`, { method: 'DELETE' });
  }, 60_000);

  it('started from an empty parent and applied every migration in the journal', async () => {
    expect(tablesBefore).toBe(0);
    const journal = JSON.parse(readFileSync(`${MIGRATIONS}/meta/_journal.json`, 'utf8')) as { entries: unknown[] };
    const result = await db.execute<{ count: string | number }>(sql`select count(*) as count from drizzle.__drizzle_migrations`);
    expect(Number(result.rows[0]?.count)).toBe(journal.entries.length);
  });

  it('creates every table', async () => {
    const result = await db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public' order by table_name`,
    );
    const names = result.rows.map((row) => row.table_name);
    for (const table of TABLES) expect(names).toContain(table);
  });

  it('seeds exactly the free, pro and team plans', async () => {
    const result = await db.execute<{ id: string }>(sql`select id from plans order by sort`);
    expect(result.rows.map((row) => row.id)).toEqual(['free', 'pro', 'team']);
  });

  it('keeps audit_log append-only', async () => {
    await db.execute(sql`insert into audit_log (action, target) values ('test.smoke', 'test:smoke')`);
    await expect(db.execute(sql`update audit_log set action = 'test.changed' where action = 'test.smoke'`)).rejects.toThrow();
    await expect(db.execute(sql`delete from audit_log where action = 'test.smoke'`)).rejects.toThrow();
  });
});
