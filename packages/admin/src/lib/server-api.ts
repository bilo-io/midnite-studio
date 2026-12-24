import { ApiResultSchema, type ApiFailKind, type PlanId, type SubscriptionStatus } from '@midnite/studio-shared/account';
import {
  ADMIN_APP_SCHEME,
  ADMIN_CLIENT_ID,
  ADMIN_GATE_REFUSAL,
  ADMIN_HEADERS,
  AdminAuditPageSchema,
  AdminOverviewSchema,
  AdminRevokeSessionsResultSchema,
  AdminSignInResponseSchema,
  AdminSubscriptionListSchema,
  AdminSubscriptionSchema,
  AdminTenantDetailSchema,
  AdminUserDetailSchema,
  AdminUserPageSchema,
  type SubscriptionOverrideRequest,
} from '@midnite/studio-shared/admin';
import {
  AdminConfigDraftSchema,
  AdminConfigVersionListSchema,
  AdminPublishResultSchema,
  AdminUploadResultSchema,
  CONFIG_UPLOAD_FIELD,
  type RemoteConfigDraft,
} from '@midnite/studio-shared/admin-config';
import { z } from 'zod';

// The admin app's ONE client for packages/server (Phase 156 Theme G). Only the
// app's server side uses it — server components, server actions — so the app
// secret and the session token never reach a browser. Every request carries
// `X-Midnite-Client: admin` and `Authorization: Admin-App <ADMIN_APP_SECRET>`;
// a signed-in call adds the admin session token in `X-Midnite-Admin-Session`.
// It never throws: a network failure or an unreadable answer is an
// `{ ok: false, kind: 'error' }` like any other.

export type ApiResult<T> = { ok: true; data: T } | { ok: false; kind: ApiFailKind; message: string };

export interface ServerApiConfig {
  origin: string;
  appSecret: string;
  fetch?: typeof fetch;
}

/** The headers every call sends. Exported so the test can hold the two-header rule. */
export function adminRequestHeaders(appSecret: string, sessionToken?: string): Headers {
  const headers = new Headers({
    [ADMIN_HEADERS.client]: ADMIN_CLIENT_ID,
    authorization: `${ADMIN_APP_SCHEME} ${appSecret}`,
    accept: 'application/json',
  });
  if (sessionToken) headers.set(ADMIN_HEADERS.session, sessionToken);
  return headers;
}

/** True when the server's gate refused the call — the session is gone or the user is no longer an admin. */
export const isGateRefusal = (result: ApiResult<unknown>) =>
  !result.ok && result.kind === 'not-found' && result.message === ADMIN_GATE_REFUSAL;

const query = (params: Record<string, string | undefined>) => {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) search.set(k, v);
  const s = search.toString();
  return s ? `?${s}` : '';
};

const seg = (id: string) => encodeURIComponent(id);

export function createServerApi(config: ServerApiConfig) {
  const doFetch = config.fetch ?? fetch;

  async function call<S extends z.ZodType>(
    path: string,
    schema: S,
    options: { method?: string; body?: unknown; form?: FormData; session?: string } = {},
  ): Promise<ApiResult<z.output<S>>> {
    const headers = adminRequestHeaders(config.appSecret, options.session);
    if (options.body !== undefined) headers.set('content-type', 'application/json');
    // A FormData body sets its own multipart content-type, boundary included.
    const body = options.form ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
    let response: Response;
    try {
      response = await doFetch(`${config.origin}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body,
        cache: 'no-store',
        redirect: 'error',
      });
    } catch {
      return { ok: false, kind: 'error', message: 'The account server did not answer' };
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      return { ok: false, kind: 'error', message: `The account server answered ${response.status}` };
    }
    const parsed = ApiResultSchema(schema).safeParse(json);
    if (!parsed.success) return { ok: false, kind: 'error', message: 'The account server sent an unexpected answer' };
    return parsed.data as ApiResult<z.output<S>>;
  }

  return {
    /** `POST /api/admin/auth/sign-in` — the answer holds the token: keep it server-side. */
    signIn: (email: string, password: string) =>
      call('/api/admin/auth/sign-in', AdminSignInResponseSchema, { method: 'POST', body: { email, password } }),

    /** Calls made as the signed-in admin. */
    as(session: string) {
      return {
        /** Ends this admin session on the server. */
        signOut: () => call('/api/admin/auth/sign-out', z.null(), { method: 'POST', session }),
        overview: () => call('/api/admin/overview', AdminOverviewSchema, { session }),
        listUsers: (q?: string, cursor?: string) => call(`/api/admin/users${query({ q, cursor })}`, AdminUserPageSchema, { session }),
        getUser: (id: string) => call(`/api/admin/users/${seg(id)}`, AdminUserDetailSchema, { session }),
        revokeSessions: (id: string) =>
          call(`/api/admin/users/${seg(id)}/revoke-sessions`, AdminRevokeSessionsResultSchema, { method: 'POST', session }),
        deleteUser: (id: string, confirmEmail: string) =>
          call(`/api/admin/users/${seg(id)}`, z.null(), { method: 'DELETE', body: { confirmEmail }, session }),
        getTenant: (id: string) => call(`/api/admin/tenants/${seg(id)}`, AdminTenantDetailSchema, { session }),
        overrideSubscription: (id: string, input: SubscriptionOverrideRequest) =>
          call(`/api/admin/tenants/${seg(id)}/subscription-override`, AdminSubscriptionSchema, { method: 'POST', body: input, session }),
        listSubscriptions: (filter: { plan?: PlanId; status?: SubscriptionStatus }) =>
          call(`/api/admin/subscriptions${query(filter)}`, AdminSubscriptionListSchema, { session }),
        listAudit: (filter: { action?: string; actor?: string; cursor?: string }) =>
          call(`/api/admin/audit${query(filter)}`, AdminAuditPageSchema, { session }),

        // Remote config (Phase 157 Theme F).
        getConfigDraft: () => call('/api/admin/config/draft', AdminConfigDraftSchema, { session }),
        saveConfigDraft: (draft: RemoteConfigDraft) =>
          call('/api/admin/config/draft', z.null(), { method: 'PUT', body: { draft }, session }),
        publishConfig: () => call('/api/admin/config/publish', AdminPublishResultSchema, { method: 'POST', session }),
        listConfigVersions: () => call('/api/admin/config/versions', AdminConfigVersionListSchema, { session }),
        rollbackConfig: (version: number) =>
          call('/api/admin/config/rollback', z.null(), { method: 'POST', body: { version }, session }),
        /** Forwards an image to the server, which stores it in Blob: the Blob token never reaches this app. */
        uploadConfigImage: (file: Blob, filename: string) => {
          const form = new FormData();
          form.set(CONFIG_UPLOAD_FIELD, file, filename);
          return call('/api/admin/config/upload', AdminUploadResultSchema, { method: 'POST', form, session });
        },
      };
    },
  };
}

export type ServerApi = ReturnType<typeof createServerApi>;
export type AdminApi = ReturnType<ServerApi['as']>;
