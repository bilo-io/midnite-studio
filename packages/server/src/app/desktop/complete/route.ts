import { desktopStore, resolveAppSession } from '../../../auth/deps';
import { makeCompleteHandler } from '../../../auth/desktop';

export const dynamic = 'force-dynamic';

export const GET = makeCompleteHandler({ store: desktopStore, resolveSession: resolveAppSession });
