import { z } from 'zod';

// The server's environment contract, parsed lazily and one group at a time.
//
// Lazy because `next build` imports every route module to collect page data,
// and the unit tests import them too: neither has (or should have) a secret.
// A group is parsed the first time something asks for it, and a missing or
// empty key fails right there, naming every key that is wrong — so a deploy
// missing `STRIPE_SECRET_KEY` still serves `/api/v1/health`, and the first
// billing call fails loudly instead of the whole server refusing to boot.
//
// `.env.example` lists every key below with no values; keep the two in step
// (`env.test.ts` asserts it).

/** A required string: present and non-blank (an empty `KEY=` line counts as missing). */
const required = z.string().trim().min(1);

/** An optional string: blank counts as absent. */
const optional = z
  .string()
  .optional()
  .transform((raw) => (raw?.trim() ? raw.trim() : undefined));

/** A comma-separated list; absent or blank is the empty list. */
const emailList = z
  .string()
  .optional()
  .transform((raw) =>
    (raw ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length > 0),
  );

export const ENV_GROUPS = {
  db: z.object({
    DATABASE_URL: required,
  }),
  auth: z.object({
    BETTER_AUTH_SECRET: required,
    BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }),
    // Optional in pairs: a provider whose id or secret is missing is simply not
    // offered (`src/auth/auth.ts`), so email + password works before either
    // OAuth app exists.
    GITHUB_CLIENT_ID: optional,
    GITHUB_CLIENT_SECRET: optional,
    GOOGLE_CLIENT_ID: optional,
    GOOGLE_CLIENT_SECRET: optional,
    MIDNITE_ADMIN_EMAILS: emailList,
  }),
  stripe: z.object({
    STRIPE_SECRET_KEY: required,
    STRIPE_WEBHOOK_SECRET: required,
    STRIPE_PRICE_PRO_MONTHLY: required,
    STRIPE_PRICE_TEAM_MONTHLY: required,
  }),
  admin: z.object({
    ADMIN_APP_SECRET: required,
  }),
  // Phase 157 Theme F: banner and ad-creative images in Vercel Blob. The token
  // stays here — the admin app posts the file to `/api/admin/config/upload` and
  // never holds it. The public base is the store's own origin, which
  // `next.config.ts` rewrites `/media/*` to, so every image URL stays on this
  // server's origin (one egress/CSP host).
  blob: z.object({
    BLOB_READ_WRITE_TOKEN: required,
    BLOB_PUBLIC_BASE_URL: z.url({ protocol: /^https$/ }),
  }),
} as const;

export type EnvGroup = keyof typeof ENV_GROUPS;
export type Env<G extends EnvGroup> = z.output<(typeof ENV_GROUPS)[G]>;

type EnvSource = Record<string, string | undefined>;

export class EnvError extends Error {
  constructor(
    readonly group: EnvGroup,
    readonly keys: readonly string[],
  ) {
    super(`Missing or invalid environment for "${group}": ${keys.join(', ')}. See packages/server/.env.example.`);
    this.name = 'EnvError';
  }
}

/** Parses one group from `source`. Pure: no cache, no `process.env`. Throws `EnvError`. */
export function parseEnvGroup<G extends EnvGroup>(group: G, source: EnvSource): Env<G> {
  const result = ENV_GROUPS[group].safeParse(source);
  if (!result.success) {
    const keys = [...new Set(result.error.issues.map((issue) => String(issue.path[0] ?? '?')))];
    // The message names keys only, never values: it ends up in Vercel's logs.
    throw new EnvError(group, keys);
  }
  return result.data as Env<G>;
}

const cache = new Map<EnvGroup, unknown>();

/** The parsed `group`, read from `process.env` on first use and cached after. */
export function getEnv<G extends EnvGroup>(group: G): Env<G> {
  if (!cache.has(group)) cache.set(group, parseEnvGroup(group, process.env));
  return cache.get(group) as Env<G>;
}

/** Test seam: forget every parsed group. */
export function resetEnvCache(): void {
  cache.clear();
}
