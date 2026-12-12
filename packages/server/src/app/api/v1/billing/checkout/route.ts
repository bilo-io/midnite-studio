import { accountOrigin, billingStore, billingStripe, priceForPlan } from '../../../../../billing/deps';
import { makeCheckoutHandler } from '../../../../../billing/handlers';
import { limiter } from '../../../../../lib/limiter';
import { withRateLimit } from '../../../../../lib/rate-limit';
import { authz } from '../../../../../tenants/deps';

export const dynamic = 'force-dynamic';

export const POST = withRateLimit(
  limiter,
  { scope: 'default', route: 'billing-checkout' },
  makeCheckoutHandler({
    authz,
    store: billingStore,
    stripe: billingStripe,
    priceForPlan,
    origin: accountOrigin,
  }),
);
