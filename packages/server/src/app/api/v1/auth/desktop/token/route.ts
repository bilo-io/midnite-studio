import { createAppSession, desktopStore, loadAccountSummary } from '../../../../../../auth/deps';
import { makeTokenHandler } from '../../../../../../auth/desktop';
import { limiter } from '../../../../../../lib/limiter';
import { withRateLimit } from '../../../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

export const POST = withRateLimit(
  limiter,
  { scope: 'auth', route: 'desktop-token' },
  makeTokenHandler({ store: desktopStore, createSession: createAppSession, loadSummary: loadAccountSummary }),
);
