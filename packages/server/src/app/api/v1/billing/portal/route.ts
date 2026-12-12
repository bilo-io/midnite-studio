import { accountOrigin, billingStore, billingStripe } from '../../../../../billing/deps';
import { makePortalHandler } from '../../../../../billing/handlers';
import { limiter } from '../../../../../lib/limiter';
import { withRateLimit } from '../../../../../lib/rate-limit';
import { authz } from '../../../../../tenants/deps';

export const dynamic = 'force-dynamic';

export const POST = withRateLimit(
  limiter,
  { scope: 'default', route: 'billing-portal' },
  makePortalHandler({ authz, store: billingStore, stripe: billingStripe, origin: accountOrigin }),
);
