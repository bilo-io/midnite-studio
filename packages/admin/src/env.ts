import { z } from 'zod';

// The admin app's environment, parsed on first use (so `next build` and the
// tests need no secrets). Server-side only: no key is browser-exposed, and
// only server components, server actions and route handlers import this file.
// `.env.example` lists the same keys (`env.test.ts` asserts it).

export const AdminEnvSchema = z.object({
  MIDNITE_SERVER_ORIGIN: z.url({ protocol: /^https?$/ }).transform((u) => u.replace(/\/+$/, '')),
  ADMIN_APP_SECRET: z.string().trim().min(32),
  ADMIN_SESSION_SECRET: z.string().trim().min(32),
});

export type AdminEnv = z.output<typeof AdminEnvSchema>;

export function parseAdminEnv(source: Record<string, string | undefined>): AdminEnv {
  const result = AdminEnvSchema.safeParse(source);
  if (!result.success) {
    const keys = [...new Set(result.error.issues.map((i) => String(i.path[0] ?? '?')))];
    // Keys only, never values.
    throw new Error(`Missing or invalid admin environment: ${keys.join(', ')}. See packages/admin/.env.example.`);
  }
  return result.data;
}

let cached: AdminEnv | undefined;

export function getAdminEnv(): AdminEnv {
  cached ??= parseAdminEnv(process.env);
  return cached;
}
