import { pingDb } from '../../../../db/client';
import { serverVersion } from '../../../../lib/version';
import { makeHealthHandler } from './handler';

// Wires the real database into the handler; the handler's tests use fakes.
export const dynamic = 'force-dynamic';

export const GET = makeHealthHandler({ ping: () => pingDb(), version: () => serverVersion() });
