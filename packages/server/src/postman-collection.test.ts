import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PostmanCollectionSchema,
  PostmanEnvironmentSchema,
  toDraft,
  type PostmanItem,
} from '@midnite/studio-shared/domain/api-client';
import { describe, expect, it } from 'vitest';

// `postman/` holds the Postman v2.1 collection and environment for this server,
// for Midnite Studio's API client. This parses both with Studio's own schemas and
// `toDraft` (what the API client sends), and holds the collection to the route
// files under `src/app`: a request whose path or method matches no route fails,
// and so does a route method no request covers, unless it is listed in
// NOT_IN_COLLECTION with the reason.

const APP = fileURLToPath(new URL('./app', import.meta.url));
const POSTMAN = fileURLToPath(new URL('../postman', import.meta.url));
const COLLECTION = path.join(POSTMAN, 'midnyte-server.postman_collection.json');
const ENVIRONMENT = path.join(POSTMAN, 'midnyte-server.local.postman_environment.json');

/** Route methods deliberately left out of the collection. */
const NOT_IN_COLLECTION: Record<string, string> = {
  'GET /desktop/complete': 'the browser consent page of desktop sign-in; needs a browser cookie session',
  'POST /desktop/complete': 'a same-origin form post from that consent page',
};

/** Non-GET route methods that read no body; every other non-GET request must carry an example JSON one. */
const BODY_FREE: ReadonlySet<string> = new Set([
  'POST /api/v1/auth/desktop/revoke',
  'POST /api/v1/billing/portal',
  'POST /api/admin/auth/sign-out',
  'POST /api/admin/config/publish',
  'POST /api/admin/users/[id]/revoke-sessions',
  'DELETE /api/v1/me',
  'DELETE /api/v1/tenants/[id]/members/[userId]',
]);

/** Route methods whose body is multipart form data (a file), not JSON. */
const MULTIPART: ReadonlySet<string> = new Set(['POST /api/admin/config/upload']);

/** Better Auth's own endpoints the collection calls under the `/api/auth/[...all]` catch-all, which would otherwise accept any path. */
const BETTER_AUTH_PATHS: ReadonlySet<string> = new Set(['sign-up/email', 'sign-in/email', 'get-session', 'sign-out']);

const EXPORT = /export\s+(?:const|function|async\s+function)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g;

interface Route {
  /** e.g. `/api/v1/tenants/[id]/members`. */
  pattern: string;
  segments: string[];
  methods: string[];
}

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name === 'route.ts' ? [full] : [];
  });
}

function loadRoutes(): Route[] {
  return routeFiles(APP).map((file) => {
    const segments = path
      .relative(APP, path.dirname(file))
      .split(path.sep)
      .filter((segment) => segment.length > 0 && !/^\(.*\)$/.test(segment)); // route groups add no URL segment
    const methods = [...readFileSync(file, 'utf8').matchAll(EXPORT)].map((m) => m[1]!);
    return { pattern: `/${segments.join('/')}`, segments, methods };
  });
}

/** Whether a URL path (with `{{var}}` placeholders) can be served by `route`. */
function matches(route: Route, urlSegments: readonly string[]): boolean {
  const catchAll = route.segments.at(-1)?.startsWith('[...');
  const fixed = catchAll ? route.segments.slice(0, -1) : route.segments;
  if (catchAll ? urlSegments.length <= fixed.length : urlSegments.length !== fixed.length) return false;
  return fixed.every((segment, i) => {
    const given = urlSegments[i]!;
    if (/^\[.+\]$/.test(segment)) return given.length > 0;
    return given === segment; // a `{{var}}` never stands in for a fixed segment
  });
}

interface Leaf {
  path: string[];
  item: PostmanItem;
}

function leaves(items: readonly PostmanItem[], trail: string[] = []): Leaf[] {
  return items.flatMap((item) => {
    const at = [...trail, item.name];
    if (item.request) return [{ path: at, item }];
    return leaves(item.item ?? [], at);
  });
}

/** `{{baseUrl}}/api/v1/x?y=1` → `['api', 'v1', 'x']`. */
function urlSegments(url: string): string[] {
  expect(url.startsWith('{{baseUrl}}/'), `${url} starts with {{baseUrl}}/`).toBe(true);
  return url.slice('{{baseUrl}}'.length).split('?')[0]!.split('/').filter(Boolean);
}

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

const collection = PostmanCollectionSchema.parse(readJson(COLLECTION));
const environment = PostmanEnvironmentSchema.parse(readJson(ENVIRONMENT));
// A static route wins over a dynamic sibling (`/x/new` before `/x/[id]`), as in Next.
const dynamicCount = (r: Route) => r.segments.filter((seg) => seg.startsWith('[')).length;
const routes = loadRoutes().sort((a, b) => dynamicCount(a) - dynamicCount(b));
const requests = leaves(collection.item);

describe('postman collection', () => {
  it('finds the routes and the requests', () => {
    expect(routes.length).toBeGreaterThanOrEqual(30);
    expect(requests.length).toBeGreaterThanOrEqual(30);
  });

  it('groups every request in a folder', () => {
    expect(collection.item.map((folder) => folder.name)).toEqual([
      'Health',
      'Auth',
      'Me',
      'Tenants, members and invites',
      'Billing',
      'Config',
      'Admin',
    ]);
    for (const folder of collection.item) expect(folder.request, folder.name).toBeUndefined();
  });

  it.each(requests.map((r) => [r.path.join(' ▸ '), r] as const))('%s hits a real route', (_name, { item }) => {
    const draft = toDraft(item);
    const segments = urlSegments(draft.url);
    const route = routes.find((r) => matches(r, segments));
    expect(route, `no route file serves ${draft.url}`).toBeDefined();
    expect(route!.methods, `${route!.pattern} exports no ${draft.method}`).toContain(draft.method);

    if (route!.pattern === '/api/auth/[...all]') {
      expect(BETTER_AUTH_PATHS, `${draft.url} is a Better Auth endpoint`).toContain(segments.slice(2).join('/'));
    }

    // The url object a real Postman reads agrees with the raw one Studio sends.
    const url = item.request!.url as { raw: string; path?: string[]; query?: { key: string; value: string }[] };
    expect(url.path).toEqual(segments);
    const rawQuery = draft.url.split('?')[1];
    expect((url.query ?? []).map((q) => `${q.key}=${q.value}`).join('&') || undefined).toBe(rawQuery);

    expect(String(item.request!['description'] ?? '').length, 'has a description').toBeGreaterThan(40);

    const key = `${draft.method} ${route!.pattern}`;
    if (draft.method === 'GET' || BODY_FREE.has(key)) {
      expect(draft.bodyMode, `${key} sends no body`).toBe('none');
    } else if (MULTIPART.has(key)) {
      expect(draft.bodyMode, `${key} sends form data`).toBe('form-data');
    } else {
      expect(draft.bodyMode, `${key} carries an example JSON body`).toBe('json');
      expect(() => JSON.parse(draft.bodies.json ?? '')).not.toThrow();
    }
  });

  it('lists no exception for a route method that no longer exists', () => {
    const exported = new Set(routes.flatMap((r) => r.methods.map((m) => `${m} ${r.pattern}`)));
    expect([...Object.keys(NOT_IN_COLLECTION), ...BODY_FREE, ...MULTIPART].filter((key) => !exported.has(key))).toEqual([]);
  });

  it('covers every route method, bar the documented exceptions', () => {
    const covered = new Set(
      requests.flatMap(({ item }) => {
        const draft = toDraft(item);
        const route = routes.find((r) => matches(r, urlSegments(draft.url)));
        return route ? [`${draft.method} ${route.pattern}`] : [];
      }),
    );
    const missing = routes
      .flatMap((r) => r.methods.map((m) => `${m} ${r.pattern}`))
      .filter((key) => !covered.has(key) && !(key in NOT_IN_COLLECTION));
    expect(missing).toEqual([]);
  });

  it('sends the session bearer on signed-in requests and the admin credential on admin ones', () => {
    for (const { path: trail, item } of requests) {
      const draft = toDraft(item);
      const auth = draft.headers.find((h) => h.key === 'Authorization')?.value;
      if (trail[0] === 'Admin') {
        expect(auth, trail.join(' ▸ ')).toBe('Admin-App {{adminAppSecret}}');
        expect(draft.headers.find((h) => h.key === 'X-Midnite-Client')?.value).toBe('admin');
      }
      const signedInRequest =
        ['Me', 'Tenants, members and invites'].includes(trail[0]!) ||
        (trail[0] === 'Billing' && !draft.url.includes('/api/stripe/')) ||
        draft.url.endsWith('/api/v1/auth/desktop/handoff');
      if (signedInRequest) {
        expect(auth, trail.join(' ▸ ')).toBe('Bearer {{sessionToken}}');
      }
    }
  });

  it('captures the session token on sign-in and the tenant id on tenant creation', () => {
    const script = (name: string) => {
      const found = requests.find((r) => r.item.name === name);
      expect(found, name).toBeDefined();
      return toDraft(found!.item).testScript;
    };
    expect(script('Sign in (email)')).toContain("pm.environment.set('sessionToken'");
    expect(script('Create tenant')).toContain("pm.environment.set('tenantId'");
  });
});

describe('postman environment', () => {
  const byKey = new Map(environment.values.map((row) => [row.key, row]));

  it('points at the local dev server', () => {
    expect(byKey.get('baseUrl')?.value).toBe('http://localhost:4100');
  });

  it('commits no secret values', () => {
    expect(byKey.get('adminAppSecret')?.type).toBe('secret');
    for (const key of ['userPassword', 'sessionToken', 'adminPassword', 'adminSessionToken', 'desktopToken']) {
      expect(byKey.get(key)?.type, key).toBe('secret');
    }
    for (const row of environment.values.filter((r) => r.type === 'secret')) expect(row.value, row.key).toBe('');
  });

  it('defines every variable the collection uses', () => {
    const used = new Set([...readFileSync(COLLECTION, 'utf8').matchAll(/\{\{([A-Za-z0-9_]+)\}\}/g)].map((m) => m[1]!));
    // pm.environment.set targets must exist too, so a captured token lands in a secret row.
    for (const m of readFileSync(COLLECTION, 'utf8').matchAll(/pm\.environment\.set\('([A-Za-z0-9_]+)'/g)) used.add(m[1]!);
    expect([...used].filter((key) => !byKey.has(key))).toEqual([]);
  });
});
