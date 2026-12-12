import { makeReadSubscriptionSummary } from '../../../../../account/subscription';
import { getDb } from '../../../../../db/client';
import { limiter } from '../../../../../lib/limiter';
import { withRateLimit } from '../../../../../lib/rate-limit';
import { authz } from '../../../../../tenants/deps';
import { makeSubscriptionHandler } from './handler';

export const dynamic = 'force-dynamic';

export const GET = withRateLimit(
  limiter,
  { scope: 'default', route: 'me-subscription' },
  makeSubscriptionHandler({ authz, readSubscription: makeReadSubscriptionSummary(getDb) }),
);
