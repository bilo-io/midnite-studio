import { limiter } from '../../../../../../lib/limiter';
import { withRateLimit } from '../../../../../../lib/rate-limit';
import { authz, serverOrigin, tenantStore } from '../../../../../../tenants/deps';
import { makeCreateInviteHandler } from './handler';

export const dynamic = 'force-dynamic';

export const POST = withRateLimit(
  limiter,
  { scope: 'auth', route: 'tenant-invite' },
  makeCreateInviteHandler({ authz, store: tenantStore, origin: serverOrigin }),
);
