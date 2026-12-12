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
export function makeHealthHandler({ ping, version, timeoutMs = HEALTH_DB_TIMEOUT_MS }: HealthDeps) {
  return route(async () => {
    const up = await withTimeout(ping, timeoutMs);
    const headers = { 'cache-control': 'no-store' };
    if (up) return Response.json({ ok: true, db: 'up', version: version() } satisfies HealthBody, { headers });
    return Response.json(
      { ok: false, kind: 'error', message: 'Database unreachable', db: 'down', version: version() } satisfies HealthBody,
      { status: 503, headers },
    );
  });
}

/** True when `run` resolves within `ms`; false when it rejects, throws or is late. */
async function withTimeout(run: () => Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  try {
    return await Promise.race([
      Promise.resolve()
        .then(run)
        .then(
          () => true,
          () => false,
        ),
      late,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
