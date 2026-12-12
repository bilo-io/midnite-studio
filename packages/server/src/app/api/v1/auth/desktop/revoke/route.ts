import { deleteSessionByToken, resolveAppSession } from '../../../../../../auth/deps';
import { makeRevokeHandler } from '../../../../../../auth/desktop';
import { limiter } from '../../../../../../lib/limiter';
import { withRateLimit } from '../../../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

export const POST = withRateLimit(
  limiter,
  { scope: 'auth', route: 'desktop-revoke' },
  makeRevokeHandler({ resolveSession: resolveAppSession, deleteSession: deleteSessionByToken }),
);
