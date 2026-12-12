import { logError, type Logger } from './log';

// One response envelope for every `/api/v1` route, mirroring the desktop's
// `GitOpResult`: a failure is a normal, typed outcome the client renders, not
// an exception. Theme B may lift the wire schema into `@midnite/studio-shared`
// so the apps parse it with zod; these helpers stay the server's only writers.

export const API_FAIL_KINDS = [
  'unauthorized',
  'forbidden',
  'not-found',
  'invalid',
  'conflict',
  'rate-limited',
  'error',
] as const;

export type ApiFailKind = (typeof API_FAIL_KINDS)[number];

export type ApiOk<T> = { ok: true; data: T };
export type ApiFail = { ok: false; kind: ApiFailKind; message: string };
export type ApiResult<T> = ApiOk<T> | ApiFail;

/** The status each kind answers with unless the caller says otherwise. */
export const DEFAULT_STATUS: Record<ApiFailKind, number> = {
  unauthorized: 401,
  forbidden: 403,
  'not-found': 404,
  invalid: 400,
  conflict: 409,
  'rate-limited': 429,
  error: 500,
};

/** `200 { ok: true, data }`. */
export function ok<T>(data: T, init?: ResponseInit): Response {
  return Response.json({ ok: true, data } satisfies ApiOk<T>, { status: 200, ...init });
}

/** `{ ok: false, kind, message }` with `status` (default per kind). */
export function fail(kind: ApiFailKind, message: string, status: number = DEFAULT_STATUS[kind], init?: ResponseInit): Response {
  return Response.json({ ok: false, kind, message } satisfies ApiFail, { ...init, status });
}

/** A Next.js route handler: the request plus the route's context (`{ params }`). */
export type RouteHandler<C = unknown> = (request: Request, context: C) => Response | Promise<Response>;

/**
 * Wraps a route handler so nothing it throws crosses the wire: the error is
 * logged (message and stack, server-side only) and the client gets
 * `500 { ok: false, kind: 'error', message: 'Internal error' }` — never a stack,
 * never the thrown message, which may carry a query or a secret.
 */
export function route<C = unknown>(
  handler: RouteHandler<C>,
  options: { log?: Logger } = {},
): (request: Request, context: C) => Promise<Response> {
  const log = options.log ?? logError;
  return async (request, context) => {
    try {
      return await handler(request, context);
    } catch (error) {
      log('route handler threw', {
        method: request.method,
        path: safePath(request.url),
        ...describeError(error),
      });
      return fail('error', 'Internal error');
    }
  };
}

/**
 * The error's type and stack frames, without its message: a driver error's message
 * can quote the offending row (a constraint violation names the key's value).
 */
function describeError(error: unknown): { error: string; frames?: string } {
  if (!(error instanceof Error)) return { error: typeof error };
  const frames = error.stack
    ?.split('\n')
    .filter((line) => line.trimStart().startsWith('at '))
    .join('\n');
  return { error: error.name, ...(frames ? { frames } : {}) };
}

/** The path alone — a query string can carry a token. */
function safePath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '?';
  }
}
