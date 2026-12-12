import { desktopStore, resolveAppSession } from '../../../auth/deps';
import { makeCompleteHandler, makeCompletePageHandler } from '../../../auth/desktop';
import { limiter } from '../../../lib/limiter';
import { withRateLimit } from '../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

const deps = { store: desktopStore, resolveSession: resolveAppSession };

export const GET = withRateLimit(limiter, { scope: 'default', route: 'desktop-complete' }, makeCompletePageHandler(deps));
export const POST = withRateLimit(limiter, { scope: 'auth', route: 'desktop-complete' }, makeCompleteHandler(deps));
