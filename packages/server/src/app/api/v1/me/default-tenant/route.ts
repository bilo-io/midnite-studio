import { limiter } from '../../../../../lib/limiter';
import { withRateLimit } from '../../../../../lib/rate-limit';
import { authz, tenantStore } from '../../../../../tenants/deps';
import { makeSetDefaultTenantHandler } from './handler';

export const dynamic = 'force-dynamic';

export const POST = withRateLimit(limiter, { scope: 'default', route: 'default-tenant' }, makeSetDefaultTenantHandler({ authz, store: tenantStore }));
