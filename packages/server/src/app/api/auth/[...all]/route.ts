import { bearerAudience, withAppAudience, withoutSessionManagement } from '../../../../auth/audience-gate';
import { getAuth } from '../../../../auth/auth';
import { limiter } from '../../../../lib/limiter';
import { withRateLimit } from '../../../../lib/rate-limit';
import { route } from '../../../../lib/respond';

// Better Auth's own endpoints (sign-up, sign-in, OAuth callbacks, sign-out,
// get-session). Writes take the `auth` bucket (10/min per IP); reads the default.
// An `admin`-audience bearer token is refused here, and the session-management
// endpoints (which would reach admin sessions) are 404 (`auth/audience-gate.ts`).
export const dynamic = 'force-dynamic';

const handle = withoutSessionManagement(withAppAudience(bearerAudience, (request: Request) => getAuth().handler(request)));

export const POST = route(withRateLimit(limiter, { scope: 'auth', route: 'auth' }, handle));
export const GET = route(withRateLimit(limiter, { scope: 'default', route: 'auth' }, handle));
