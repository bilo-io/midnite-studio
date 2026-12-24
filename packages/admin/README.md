# @midnite/admin — the Midnyte admin console

Phase 156 Theme G. A small Next.js App Router app for platform admins: users,
tenants, subscriptions and the audit log. It is its **own Vercel project** on
its own domain (proposed `admin.<site domain>`), separate from
`packages/server`, and shares no code with it, the website or any desktop app.

## How it reaches data — and only how

The admin app has **no database access**: no `DATABASE_URL`, no drizzle or Neon
dependency, and eslint refuses those imports here. Every read and write goes to
the server's `/api/admin/*` API, from the admin app's **server side** only
(server components and server actions), through one client,
[`src/lib/server-api.ts`](src/lib/server-api.ts). Every request carries:

| Header | Value |
|---|---|
| `X-Midnite-Client` | `admin` |
| `Authorization` | `Admin-App <ADMIN_APP_SECRET>` |
| `X-Midnite-Admin-Session` | the admin's session token (signed-in calls) |

The server answers `404` to anything missing one of them, to an `app`-audience
(desktop or hosted page) session, and to a user who is no longer a platform
admin. A desktop app or the website cannot make an admin call, even with a
platform admin signed in.

## Sign-in

`/login` posts email + password through a server action to
`POST /api/admin/auth/sign-in` (5/min per IP; an account locks for 15 minutes
after 10 failures). The server returns an `admin`-audience session token, valid
for **12 hours with no sliding refresh**. The action seals it with AES-256-GCM
(Web Crypto, key = SHA-256 of `ADMIN_SESSION_SECRET`) into the
`midnite_admin_session` cookie — `httpOnly`, `secure`, `sameSite=strict` — and
returns only an error message (or a redirect) to the form. The browser never
sees the token or the app secret. There is no OAuth sign-in on admin.

Platform admin is granted only by `pnpm --filter @midnite/server admin:grant <email>`
(and `admin:revoke`), or the server's `MIDNITE_ADMIN_EMAILS` allowlist at sign-up —
never through any API, including this one.

## Local development

```sh
cp packages/admin/.env.example packages/admin/.env.local   # git-ignored
# MIDNITE_SERVER_ORIGIN=http://localhost:4100, ADMIN_APP_SECRET = the server's, ADMIN_SESSION_SECRET = 32+ random chars
moon run server:dev        # the API, on 4100
moon run admin:dev         # http://localhost:4200
moon run admin:test admin:typecheck admin:lint
```

The session cookie is `secure`, which browsers accept on `http://localhost`.

## Vercel (dashboard steps; nothing deploys from a session)

1. New project from this repo, **Root Directory `packages/admin`** (`vercel.json` holds the
   install and build commands; Vercel builds every push itself, CI does not).
2. Environment: `MIDNITE_SERVER_ORIGIN`, `ADMIN_APP_SECRET` (the same value as the server
   project's), `ADMIN_SESSION_SECRET` (its own, 32+ characters). Nothing else — no database.
3. Settings ▸ Deployment Protection: **on** (Vercel Authentication) for every environment,
   so the console is behind Vercel's own login before ours.
4. Domains: `admin.<site domain>`.
