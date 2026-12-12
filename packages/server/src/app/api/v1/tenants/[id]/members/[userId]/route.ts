import { limiter } from '../../../../../../../lib/limiter';
import { withRateLimit } from '../../../../../../../lib/rate-limit';
import { authz, tenantStore } from '../../../../../../../tenants/deps';
import { makeRemoveMemberHandler, makeSetRoleHandler } from './handler';

export const dynamic = 'force-dynamic';

export const PATCH = withRateLimit(limiter, { scope: 'default', route: 'member-role' }, makeSetRoleHandler({ authz, store: tenantStore }));

export const DELETE = withRateLimit(limiter, { scope: 'default', route: 'member-remove' }, makeRemoveMemberHandler({ authz, store: tenantStore }));
