import { desktopStore } from '../../../auth/deps';
import { makeAuthorizeHandler } from '../../../auth/desktop';
import { limiter } from '../../../lib/limiter';
import { withRateLimit } from '../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

export const GET = withRateLimit(limiter, { scope: 'auth', route: 'desktop-authorize' }, makeAuthorizeHandler({ store: desktopStore }));
