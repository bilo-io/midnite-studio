import { limiter } from '../../../../../lib/limiter';
import { withRateLimit } from '../../../../../lib/rate-limit';
import { authz, tenantStore } from '../../../../../tenants/deps';
import { makeAcceptInviteHandler } from './handler';

export const dynamic = 'force-dynamic';

export const POST = withRateLimit(limiter, { scope: 'auth', route: 'invite-accept' }, makeAcceptInviteHandler({ authz, store: tenantStore }));
