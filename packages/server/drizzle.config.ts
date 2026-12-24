import { defineConfig } from 'drizzle-kit';

// `drizzle-kit generate` diffs the schema against `drizzle/` and needs no
// database; `drizzle-kit migrate` applies the SQL there and reads DATABASE_URL
// (a Neon branch). Neither runs in CI.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL ?? '' },
  strict: true,
  verbose: true,
});
