import { desktopStore, resolveAppSession } from '../../../../../../auth/deps';
import { makeHandoffHandler } from '../../../../../../auth/handoff';
import { limiter } from '../../../../../../lib/limiter';
import { withRateLimit } from '../../../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

export const POST = withRateLimit(
  limiter,
  { scope: 'auth', route: 'desktop-handoff' },
  makeHandoffHandler({ store: desktopStore, resolveSession: resolveAppSession }),
);
