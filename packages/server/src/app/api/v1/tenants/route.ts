import { limiter } from '../../../../lib/limiter';
import { withRateLimit } from '../../../../lib/rate-limit';
import { authz, tenantStore } from '../../../../tenants/deps';
import { makeCreateTenantHandler, makeListTenantsHandler } from './handler';

export const dynamic = 'force-dynamic';

export const GET = withRateLimit(limiter, { scope: 'default', route: 'tenants' }, makeListTenantsHandler({ authz, store: tenantStore }));

export const POST = withRateLimit(
  limiter,
  { scope: 'default', route: 'tenants-create' },
  makeCreateTenantHandler({ authz, store: tenantStore }),
);
