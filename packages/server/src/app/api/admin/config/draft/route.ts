import { adminHandlers } from '../../../../../admin/deps';

// Phase 157 Theme F — every export is built by adminRoute (src/lib/admin-client.ts); admin-routes.test.ts holds every file to that.
export const dynamic = 'force-dynamic';

export const GET = adminHandlers.getConfigDraft;
export const PUT = adminHandlers.saveConfigDraft;
