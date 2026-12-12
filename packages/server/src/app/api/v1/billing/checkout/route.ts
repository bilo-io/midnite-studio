import { resolveAppSession } from '../../../../../auth/deps';
import { accountOrigin, billingStore, billingStripe, isTenantAdmin, priceForPlan } from '../../../../../billing/deps';
import { makeCheckoutHandler } from '../../../../../billing/handlers';
import { limiter } from '../../../../../lib/limiter';
import { withRateLimit } from '../../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

export const POST = withRateLimit(
  limiter,
  { scope: 'default', route: 'billing-checkout' },
  makeCheckoutHandler({
    resolveSession: resolveAppSession,
    isTenantAdmin,
    store: billingStore,
    stripe: billingStripe,
    priceForPlan,
    origin: accountOrigin,
  }),
);
