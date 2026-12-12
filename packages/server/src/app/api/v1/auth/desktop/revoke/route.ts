import { deleteSessionByToken, resolveAppSession } from '../../../../../../auth/deps';
import { makeRevokeHandler } from '../../../../../../auth/desktop';

export const dynamic = 'force-dynamic';

export const POST = makeRevokeHandler({ resolveSession: resolveAppSession, deleteSession: deleteSessionByToken });
