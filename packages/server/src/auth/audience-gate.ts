import { fail, type RouteHandler } from '../lib/respond';
import { getAuth } from './auth';

// Better Auth's own `/api/auth/*` endpoints (get-session, sign-out, list-sessions…)
// read any session the `bearer` plugin hands them, whatever its audience. An
// `admin`-audience token (Theme G) is for `/api/admin/*` alone, so a request
// that presents one here is answered as signed out before Better Auth sees it.
// Only a bearer request is checked: the admin app never sends its token as a
// cookie, and hosted-page cookies are always `app`.

/** The audience of the session a bearer request presents, or null (no bearer, no session). */
export type BearerAudience = (request: Request) => Promise<string | null>;

export const bearerAudience: BearerAudience = async (request) => {
  if (!/^bearer\s/i.test(request.headers.get('authorization') ?? '')) return null;
  const found = await getAuth().api.getSession({ headers: request.headers, query: { disableRefresh: true } });
  if (!found) return null;
  return (found.session as { audience?: string }).audience ?? 'app';
};

export function withAppAudience<C>(audienceOf: BearerAudience, handler: RouteHandler<C>): RouteHandler<C> {
  return async (request, context) => {
    const audience = await audienceOf(request);
    if (audience !== null && audience !== 'app') return fail('unauthorized', 'Not signed in');
    return handler(request, context);
  };
}
