import { createAppSession, desktopStore, loadAccountSummary } from '../../../../../../../auth/deps';
import { makeHandoffRedeemHandler } from '../../../../../../../auth/handoff';
import { limiter } from '../../../../../../../lib/limiter';
import { withRateLimit } from '../../../../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

export const POST = withRateLimit(
  limiter,
  { scope: 'auth', route: 'desktop-handoff-redeem' },
  makeHandoffRedeemHandler({ store: desktopStore, createSession: createAppSession, loadSummary: loadAccountSummary }),
);
