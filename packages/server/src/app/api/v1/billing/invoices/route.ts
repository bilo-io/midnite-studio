import { resolveAppSession } from '../../../../../auth/deps';
import { billingStore, isTenantAdmin } from '../../../../../billing/deps';
import { makeInvoicesHandler } from '../../../../../billing/handlers';
import { limiter } from '../../../../../lib/limiter';
import { withRateLimit } from '../../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

export const GET = withRateLimit(
  limiter,
  { scope: 'default', route: 'billing-invoices' },
  makeInvoicesHandler({ resolveSession: resolveAppSession, isTenantAdmin, store: billingStore }),
);
