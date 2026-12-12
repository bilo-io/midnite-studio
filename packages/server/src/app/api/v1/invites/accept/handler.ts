import { AcceptInviteRequestSchema } from '@midnite/studio-shared/tenants';

import { readBody } from '../../../../../lib/body';
import { fail, ok, route } from '../../../../../lib/respond';
import { acceptInvite } from '../../../../../tenants/accept';
import { noStore, type TenantRouteDeps } from '../../../../../tenants/route-deps';

/** `POST /api/v1/invites/accept { token }` — signed in, and the invite's email must be the caller's. */
export function makeAcceptInviteHandler({ authz, store, now = () => new Date() }: Pick<TenantRouteDeps, 'authz' | 'store' | 'now'>) {
  return route(async (request) => {
    const user = await authz.requireUser(request);
    if (user instanceof Response) return user;
    const body = await readBody(request, AcceptInviteRequestSchema);
    if (body instanceof Response) return body;
    const result = await acceptInvite(store, user, body.token, now());
    return result.ok ? ok(result.value, noStore) : fail(result.kind, result.message);
  });
}
