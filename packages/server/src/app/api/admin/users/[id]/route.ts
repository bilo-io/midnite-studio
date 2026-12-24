import { adminHandlers } from '../../../../../admin/deps';

// Phase 156 Theme G — every export is built by adminRoute (src/lib/admin-client.ts) except sign-in, which checks the app credential alone; admin-routes.test.ts holds every file to that.
export const dynamic = 'force-dynamic';

export const GET = adminHandlers.getUser;
export const DELETE = adminHandlers.deleteUser;
