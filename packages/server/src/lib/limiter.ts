import { getDb } from '../db/client';
import { createPostgresRateLimitStore, createRateLimiter, type RateLimiter } from './rate-limit';

/** The server's one limiter over `rate_limits`. The database is reached per request, never at import. */
export const limiter: RateLimiter = createRateLimiter({
  store: createPostgresRateLimitStore({ execute: (query) => getDb().execute(query) }),
});
