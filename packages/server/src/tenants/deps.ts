import { resolveAppSession } from '../auth/deps';
import { getDb } from '../db/client';
import { getEnv } from '../env';
import { makeAuthz } from '../lib/authz';
import { createPostgresTenantStore } from './store';

// The real tenant dependencies. Lazy like `auth/deps.ts`: nothing reads the env
// or opens the database at import, so `next build` needs neither.
//
// Any tenant-scoped route outside this folder gates through `authz` too, e.g.
// billing: `const gate = await authz.requireCan('billing.manage')(request, tenantId)`.

export const tenantStore = createPostgresTenantStore(getDb);

export const authz = makeAuthz({ resolveSession: resolveAppSession, findMembership: (t, u) => tenantStore.findMembership(t, u) });

/** The public origin invite links point at (`BETTER_AUTH_URL`, the server's own URL). */
export const serverOrigin = (): string => getEnv('auth').BETTER_AUTH_URL;
