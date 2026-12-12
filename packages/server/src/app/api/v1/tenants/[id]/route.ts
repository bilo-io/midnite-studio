import { limiter } from '../../../../../lib/limiter';
import { withRateLimit } from '../../../../../lib/rate-limit';
import { authz, tenantStore } from '../../../../../tenants/deps';
import { makeUpdateTenantHandler } from './handler';

export const dynamic = 'force-dynamic';

export const PATCH = withRateLimit(limiter, { scope: 'default', route: 'tenant-update' }, makeUpdateTenantHandler({ authz, store: tenantStore }));
