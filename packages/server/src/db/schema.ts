import { doublePrecision, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

// The server's Drizzle schema. Theme A creates only `rate_limits`; Theme B
// appends the account tables (users, tenants, memberships, plans, …) to this
// same file. After any change: `moon run server:db-generate` writes the next
// SQL migration into `packages/server/drizzle/`, and both are committed together.

/**
 * One token bucket per key (`<scope>:<route>:<ip>`, see `lib/rate-limit.ts`).
 * `tokens` is what was left at `refilled_at`; the refill since then is computed
 * on read, so a bucket never needs a background job.
 */
export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  // float8, matching the arithmetic in the upsert and the memory store's JS numbers.
  tokens: doublePrecision('tokens').notNull(),
  refilledAt: timestamp('refilled_at', { withTimezone: true, mode: 'date' }).notNull(),
});
