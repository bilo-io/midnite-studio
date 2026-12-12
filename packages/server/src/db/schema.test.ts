import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PLAN_IDS } from '@midnite/studio-shared/account';
import { getTableColumns, getTableName } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { PLAN_SEED, planPriceIds } from './plans';
import { auditLog, invites, memberships, paymentMethods, tenants } from './schema';

const SRC = fileURLToPath(new URL('..', import.meta.url));
const DRIZZLE = fileURLToPath(new URL('../../drizzle', import.meta.url));

const columnNames = (table: Parameters<typeof getTableColumns>[0]) =>
  Object.values(getTableColumns(table))
    .map((c) => c.name)
    .sort();

describe('payment_methods', () => {
  it('holds only the allowlisted card fields — the PAN, CVC and address stay at Stripe', () => {
    expect(columnNames(paymentMethods)).toEqual(
      [
        'id',
        'tenant_id',
        'stripe_payment_method_id',
        'type',
        'brand',
        'last4',
        'exp_month',
        'exp_year',
        'is_default',
        'created_at',
        'updated_at',
      ].sort(),
    );
  });
});

describe('plans seed', () => {
  it('is exactly free, pro and team', () => {
    expect(PLAN_SEED.map((p) => p.id)).toEqual(['free', 'pro', 'team']);
    expect(PLAN_SEED.map((p) => p.id)).toEqual([...PLAN_IDS]);
  });

  it('matches the rows migration 0003 inserts', () => {
    const sql = readFileSync(join(DRIZZLE, '0003_seed_plans_audit_append_only.sql'), 'utf8');
    const rows = [...sql.matchAll(/\('(\w+)', '([^']+)', NULL, (true|false), (\d+)\)/g)].map((m) => ({
      id: m[1],
      name: m[2],
      seatBased: m[3] === 'true',
      sort: Number(m[4]),
    }));
    expect(rows).toEqual(PLAN_SEED.map((p) => ({ ...p })));
  });

  it('takes pro and team prices from the environment and none for free', () => {
    expect(planPriceIds({ STRIPE_PRICE_PRO_MONTHLY: 'price_pro', STRIPE_PRICE_TEAM_MONTHLY: 'price_team' })).toEqual({
      free: null,
      pro: 'price_pro',
      team: 'price_team',
    });
  });
});

describe('user id columns', () => {
  // Better Auth ids are text; Theme C adds the FKs to `user.id`.
  it('are text', () => {
    const cols = [
      getTableColumns(tenants).createdBy,
      getTableColumns(memberships).userId,
      getTableColumns(invites).invitedBy,
      getTableColumns(auditLog).actorUserId,
    ];
    for (const col of cols) expect(col.getSQLType()).toBe('text');
  });

  it('invite emails are case-insensitive, and the extension is created before the table', () => {
    expect(getTableColumns(invites).email.getSQLType()).toBe('citext');
    expect(readFileSync(join(DRIZZLE, '0001_citext.sql'), 'utf8')).toMatch(/CREATE EXTENSION IF NOT EXISTS citext/);
  });
});

/** Every non-test source file under `src/`. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** A Drizzle or raw-SQL update/delete of audit_log. */
const MUTATES_AUDIT_LOG = /\.(?:update|delete)\(\s*(?:\w+\.)?auditLog\b|\b(?:update|delete\s+from)\s+"?audit_log\b/i;

describe('audit_log', () => {
  it('is named audit_log', () => {
    expect(getTableName(auditLog)).toBe('audit_log');
  });

  it('the guard catches both forms', () => {
    expect(MUTATES_AUDIT_LOG.test('db.update(auditLog).set({})')).toBe(true);
    expect(MUTATES_AUDIT_LOG.test('db.delete( auditLog )')).toBe(true);
    expect(MUTATES_AUDIT_LOG.test('db.update(schema.auditLog)')).toBe(true);
    expect(MUTATES_AUDIT_LOG.test('sql`DELETE FROM "audit_log"`')).toBe(true);
    expect(MUTATES_AUDIT_LOG.test('sql`update audit_log set`')).toBe(true);
    expect(MUTATES_AUDIT_LOG.test('db.insert(auditLog).values({})')).toBe(false);
  });

  it('is append-only: nothing in src/ updates or deletes a row', () => {
    const offenders = sourceFiles(SRC).filter((file) => MUTATES_AUDIT_LOG.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
