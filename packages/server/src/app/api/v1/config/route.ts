import { desc } from 'drizzle-orm';

import { getDb } from '../../../../db/client';
import { configVersions } from '../../../../db/schema';
import { limiter } from '../../../../lib/limiter';
import { withRateLimit } from '../../../../lib/rate-limit';
import { makeGetConfigHandler } from './handler';

export const dynamic = 'force-dynamic';

export const GET = withRateLimit(
  limiter,
  { scope: 'default', route: 'config' },
  makeGetConfigHandler({
    latestPublished: async () => {
      const rows = await getDb()
        .select({ version: configVersions.version, body: configVersions.body })
        .from(configVersions)
        .orderBy(desc(configVersions.version))
        .limit(1);
      return rows[0] ?? null;
    },
  }),
);
