import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { bearer } from 'better-auth/plugins';

import { getDb, type Db } from '../db/client';
import { account, session, user, verification } from '../db/schema';
import { getEnv, type Env } from '../env';
import { provisionPersonalTenant, type NewUser } from './provision';

// Better Auth, configured once for the hosted pages and every Midnite app.
//
// - Email + password, at least 10 characters. Email verification is off for the
//   alpha: there is no transactional mail provider yet, and an unverified
//   address can still only reach its own personal tenant. Turning it on is
//   `requireEmailVerification: true` plus a `sendVerificationEmail` sender.
// - GitHub and Google, each offered only once its client id and secret are set.
// - The `bearer` plugin, so a desktop app sends `Authorization: Bearer <token>`
//   (the raw session token it got from `POST /api/v1/auth/desktop/token`)
//   where a browser sends the session cookie.
// - Sessions live 30 days and slide: one used after 7 days is extended.
// - Better Auth's own rate limiter is off: it keeps counters per serverless
//   instance. The route wraps every call in the Postgres limiter instead
//   (`app/api/auth/[...all]/route.ts`).

export const SESSION_EXPIRES_IN_S = 60 * 60 * 24 * 30;
export const SESSION_UPDATE_AGE_S = 60 * 60 * 24 * 7;
export const MIN_PASSWORD_LENGTH = 10;

export interface AuthDeps {
  db: Db;
  env: Env<'auth'>;
  /** The `user.create.after` hook's work; a test passes a spy. */
  provision?: (newUser: NewUser) => Promise<void>;
}

export function socialProviders(env: Env<'auth'>) {
  return {
    ...(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
      ? { github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET } }
      : {}),
    ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
      : {}),
  };
}

export function createAuth({ db, env, provision }: AuthDeps) {
  const provisionUser =
    provision ?? ((newUser: NewUser) => provisionPersonalTenant(db, newUser, { adminEmails: env.MIDNITE_ADMIN_EMAILS }));
  return betterAuth({
    appName: 'Midnyte',
    baseURL: env.BETTER_AUTH_URL,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [new URL(env.BETTER_AUTH_URL).origin],
    database: drizzleAdapter(db, { provider: 'pg', schema: { user, session, account, verification } }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      requireEmailVerification: false,
    },
    socialProviders: socialProviders(env),
    session: {
      expiresIn: SESSION_EXPIRES_IN_S,
      updateAge: SESSION_UPDATE_AGE_S,
      additionalFields: {
        // `app` for every session Better Auth or the desktop exchange makes; the
        // admin app (Theme G) issues `admin`, and each side refuses the other's.
        // No `defaultValue` on purpose: Better Auth applies a field default AFTER
        // `createSession`'s override, so `{ audience: 'admin' }` would be silently
        // rewritten to `app`. The column's own default (`'app'`) fills an omission.
        audience: { type: 'string', required: false, input: false },
      },
    },
    user: {
      additionalFields: {
        isPlatformAdmin: { type: 'boolean', required: false, defaultValue: false, input: false },
        defaultTenantId: { type: 'string', required: false, input: false },
      },
    },
    rateLimit: { enabled: false },
    plugins: [bearer()],
    databaseHooks: {
      user: {
        create: {
          after: async (created) => {
            await provisionUser({ id: created.id, email: created.email, name: created.name });
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

let instance: Auth | undefined;

/** The server's Better Auth, built on first use (reads the `auth` and `db` env groups then). */
export function getAuth(): Auth {
  instance ??= createAuth({ db: getDb(), env: getEnv('auth') });
  return instance;
}
