// `pnpm --filter @midnite/server admin:grant <email>` / `admin:revoke <email>`.
// Reads DATABASE_URL (a Neon branch, or production with care) and changes one
// user's `is_platform_admin`, writing an `audit_log` row. See src/admin/grant.ts.

import { getDb } from '../src/db/client';
import { setPlatformAdmin, type GrantChange } from '../src/admin/grant';

const [change, email] = process.argv.slice(2) as [string | undefined, string | undefined];

if ((change !== 'grant' && change !== 'revoke') || !email) {
  console.error('usage: admin-grant.ts grant|revoke <email>');
  process.exit(2);
}

const outcome = await setPlatformAdmin(getDb(), email, change as GrantChange);
if (!outcome.ok) {
  console.error(`No user with email ${email}. They must sign up first.`);
  process.exit(1);
}
const verb = change === 'grant' ? 'is now a platform admin' : 'is no longer a platform admin';
console.log(outcome.changed ? `${email} ${verb}.` : `${email} already ${change === 'grant' ? 'was' : 'was not'} a platform admin; nothing changed.`);
