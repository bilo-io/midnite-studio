import { neon } from '@neondatabase/serverless';
import { sql } from 'drizzle-orm';
import { drizzle, type NeonHttpDatabase } from 'drizzle-orm/neon-http';

import { getEnv } from '../env';
import * as schema from './schema';

export type Db = NeonHttpDatabase<typeof schema>;

let instance: Db | undefined;

/**
 * The Drizzle client over Neon's HTTP driver, built on first use.
 *
 * A getter rather than an exported `db` constant: building it reads
 * `DATABASE_URL`, and a module-level read would make `next build` (which
 * imports every route module) and the unit tests demand a database secret.
 * Route modules call it inside the request; handlers take it as an injected
 * dependency, so tests pass a fake and never reach Neon.
 */
export function getDb(): Db {
  instance ??= drizzle({ client: neon(getEnv('db').DATABASE_URL), schema });
  return instance;
}

/** `select 1` — resolves when the database answers, rejects otherwise. */
export async function pingDb(db: Db = getDb()): Promise<void> {
  await db.execute(sql`select 1`);
}
