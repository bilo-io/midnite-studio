/**
 * Phase 156 Theme C — where the Midnyte Accounts server (`packages/server`) lives.
 *
 * The production origin is the constant; a main process may override it with the
 * `MIDNITE_SERVER_ORIGIN` environment variable (a Vercel preview, or
 * `http://127.0.0.1:4100` for `moon run server:dev`). Only main reads the
 * variable — a renderer never chooses where a session token is sent.
 *
 * The host is registered in `EGRESS_ENTRIES` (`egress.ts`) under the `account`
 * owner. An override to any other host is refused by Studio's `guardedFetch`
 * unless that host is registered too, which is deliberate: the override is a
 * development seam, not a user setting.
 *
 * zod-free and dependency-free, so the launcher can take this one file by path.
 */
export const MIDNITE_SERVER_ORIGIN = 'https://account.midnyte.studio';

/** The `EGRESS_ENTRIES` host for {@link MIDNITE_SERVER_ORIGIN}. */
export const MIDNITE_SERVER_HOST = new URL(MIDNITE_SERVER_ORIGIN).hostname;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/**
 * The origin to talk to: `override` (main's `process.env.MIDNITE_SERVER_ORIGIN`)
 * when it is an `https:` origin, or an `http:` one on a loopback host; otherwise
 * the production constant. A path, query or trailing slash on the override is dropped.
 */
export function resolveServerOrigin(override: string | undefined | null): string {
  if (!override?.trim()) return MIDNITE_SERVER_ORIGIN;
  try {
    const url = new URL(override.trim());
    if (url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname))) return url.origin;
  } catch {
    // fall through to the constant
  }
  return MIDNITE_SERVER_ORIGIN;
}

/**
 * The launcher's stricter form: it has no `guardedFetch` to refuse an unregistered
 * host, so an override is honoured only when it is the production host or a
 * loopback one — a stray `MIDNITE_SERVER_ORIGIN` cannot send its token elsewhere.
 */
export function resolveLauncherServerOrigin(override: string | undefined | null): string {
  const origin = resolveServerOrigin(override);
  const host = new URL(origin).hostname;
  return host === MIDNITE_SERVER_HOST || LOOPBACK_HOSTS.has(host) ? origin : MIDNITE_SERVER_ORIGIN;
}
