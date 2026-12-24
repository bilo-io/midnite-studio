import { billingStore } from '../../../../../billing/deps';
import { makeInvoicesHandler } from '../../../../../billing/handlers';
import { limiter } from '../../../../../lib/limiter';
import { withRateLimit } from '../../../../../lib/rate-limit';
import { authz } from '../../../../../tenants/deps';

export const dynamic = 'force-dynamic';

export const GET = withRateLimit(
  limiter,
  { scope: 'default', route: 'billing-invoices' },
  makeInvoicesHandler({ authz, store: billingStore }),
);
