import { resolveAppSession } from '../../../../../auth/deps';
import { accountOrigin, billingStore, billingStripe, isTenantAdmin } from '../../../../../billing/deps';
import { makePortalHandler } from '../../../../../billing/handlers';
import { limiter } from '../../../../../lib/limiter';
import { withRateLimit } from '../../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

export const POST = withRateLimit(
  limiter,
  { scope: 'default', route: 'billing-portal' },
  makePortalHandler({ resolveSession: resolveAppSession, isTenantAdmin, store: billingStore, stripe: billingStripe, origin: accountOrigin }),
);
