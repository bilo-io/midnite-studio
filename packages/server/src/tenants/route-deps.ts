import type { Authz } from '../lib/authz';
import type { TenantStore } from './store';

/** What every tenant route handler is built from; tests pass fakes, `deps.ts` the real ones. */
export interface TenantRouteDeps {
  authz: Authz;
  store: TenantStore;
  /** The server's public origin (invite links are `<origin>/invite/<token>`). */
  origin: () => string;
  now?: () => Date;
}

/** A dynamic route's context in the Next.js 16 App Router. */
export interface RouteContext<P> {
  params: Promise<P>;
}

export const noStore = { headers: { 'cache-control': 'no-store' } } as const;
