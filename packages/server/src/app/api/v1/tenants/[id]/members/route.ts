import { limiter } from '../../../../../../lib/limiter';
import { withRateLimit } from '../../../../../../lib/rate-limit';
import { authz, tenantStore } from '../../../../../../tenants/deps';
import { makeListMembersHandler } from './handler';

export const dynamic = 'force-dynamic';

export const GET = withRateLimit(limiter, { scope: 'default', route: 'tenant-members' }, makeListMembersHandler({ authz, store: tenantStore }));
