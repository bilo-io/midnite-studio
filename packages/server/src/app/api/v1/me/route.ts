import { deleteAccount, personalTenantIds, soleAdminTeamIds } from '../../../../account/delete';
import { loadAccountSummary, resolveAppSession } from '../../../../auth/deps';
import { cancelBilling } from '../../../../billing/deps';
import { getDb } from '../../../../db/client';
import { limiter } from '../../../../lib/limiter';
import { withRateLimit } from '../../../../lib/rate-limit';
import { makeDeleteMeHandler, makeGetMeHandler } from './handler';

export const dynamic = 'force-dynamic';

export const GET = withRateLimit(
  limiter,
  { scope: 'default', route: 'me' },
  makeGetMeHandler({ resolveSession: resolveAppSession, loadSummary: loadAccountSummary }),
);

export const DELETE = withRateLimit(
  limiter,
  { scope: 'auth', route: 'me-delete' },
  makeDeleteMeHandler({
    resolveSession: resolveAppSession,
    personalTenantIds: (userId) => personalTenantIds(getDb(), userId),
    cancelBilling,
    soleAdminTeamIds: (userId) => soleAdminTeamIds(getDb(), userId),
    deleteAccount: (userId, email, tenantIds) => deleteAccount(getDb(), userId, email, tenantIds),
  }),
);
