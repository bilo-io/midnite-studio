import { logError, type Logger } from '../../../../lib/log';
import { route } from '../../../../lib/respond';

export type HealthBody =
  | { ok: true; db: 'up'; version: string }
  | { ok: false; kind: 'error'; message: string; db: 'down'; version: string };

export interface HealthDeps {
  /** Resolves when the database answers `select 1`. */
  ping: () => Promise<unknown>;
  version: () => string;
  /** How long the ping may take before the database counts as down. */
  timeoutMs?: number;
  /** Where the reason for `db: 'down'` goes (default: the server log), so a missing
   * `DATABASE_URL` and a Neon outage are told apart in the logs, not the response. */
  log?: Logger;
}

export const HEALTH_DB_TIMEOUT_MS = 2_000;

/**
 * `GET /api/v1/health`. The one `/api/v1` route that answers flat rather than
 * as `{ ok, data }`: it is read by uptime probes and the Vercel preview check
 * (`{ ok: true, db: 'up', version }`). Its failure shape is still a valid
 * failure envelope (`ok: false, kind, message`) with `db` and `version`
 * alongside, so an app parsing it as an envelope reads it correctly.
 *
 * Never throws: a slow or failing database is `503 db: 'down'`.
 */
export function makeHealthHandler({ ping, version, timeoutMs = HEALTH_DB_TIMEOUT_MS, log = logError }: HealthDeps) {
  return route(async () => {
    const outcome = await withTimeout(ping, timeoutMs);
    const up = outcome === 'up';
    if (!up) log('health: database down', { reason: outcome });
    const headers = { 'cache-control': 'no-store' };
    if (up) return Response.json({ ok: true, db: 'up', version: version() } satisfies HealthBody, { headers });
    return Response.json(
      { ok: false, kind: 'error', message: 'Database unreachable', db: 'down', version: version() } satisfies HealthBody,
      { status: 503, headers },
    );
  });
}

/**
 * `'up'` when `run` resolves within `ms`; `'timeout'` when it is late; otherwise the
 * error's name and message (an `EnvError` names keys only, never values).
 */
async function withTimeout(run: () => Promise<unknown>, ms: number): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<string>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), ms);
  });
  try {
    return await Promise.race([
      Promise.resolve()
        .then(run)
        .then(
          () => 'up',
          (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : 'error'),
        ),
      late,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
