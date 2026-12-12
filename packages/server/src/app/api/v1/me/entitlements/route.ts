import { resolveAppSession } from '../../../../../auth/deps';
import { billingStore } from '../../../../../billing/deps';
import { makeEntitlementsHandler } from '../../../../../billing/handlers';
import { limiter } from '../../../../../lib/limiter';
import { withRateLimit } from '../../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

export const GET = withRateLimit(
  limiter,
  { scope: 'default', route: 'me-entitlements' },
  makeEntitlementsHandler({ resolveSession: resolveAppSession, store: billingStore }),
);
