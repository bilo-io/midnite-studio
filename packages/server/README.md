# @midnite/server — Midnyte Accounts

The server behind Midnyte Accounts (Phase 156): a Next.js App Router project on
**Vercel**, against **Neon Postgres** through **Drizzle**. It holds the versioned
API (`/api/v1/*`), and later the hosted `/signup` + `/login` pages and the Stripe
webhook.

It is **off the Studio graph**, like `packages/website`: it imports
`@midnite/studio-shared` (zod-only) and nothing else from the workspace, and
nothing in the workspace imports it. `eslint.config.mjs` enforces both
directions; `scripts/layer-boundaries.test.mjs` proves it.

## Layout

| Path | What |
|---|---|
| `src/env.ts` | The env contract, parsed lazily per group: `getEnv('db' \| 'auth' \| 'stripe' \| 'admin')`. Throws naming the missing keys. |
| `src/db/schema.ts` | The Drizzle schema: `rate_limits` (Theme A) and the account tables (Theme B). `src/db/plans.ts` holds the plan catalogue and `seedPlanPrices`. |
| `src/db/client.ts` | `getDb()` — Drizzle over Neon's HTTP driver, built on first use — and `pingDb()`. |
| `drizzle/` | Generated SQL migrations. Commit them with the schema change that produced them. |
| `src/lib/respond.ts` | The `/api/v1` envelope: `ok(data)`, `fail(kind, message, status?)`, and `route(handler)`, which turns a throw into `500 { ok: false, kind: 'error' }` with no stack. |
| `src/lib/rate-limit.ts` | Per-IP, per-route token bucket (auth 10/min, else 120/min) over a memory or Postgres store. |
| `src/lib/stripe.ts`, `src/billing/` | Stripe (Theme E), pinned to `STRIPE_API_VERSION`: Checkout, Customer Portal, the signed idempotent webhook, `GET /api/v1/me/entitlements` and invoices. Handlers take a `BillingStore` and a `StripePort`, so tests need no key. |
| `src/app/api/v1/health/` | `GET /api/v1/health` → `{ ok: true, db: 'up', version }`, or `503` with `db: 'down'`. |

Route handlers are **factories with injected dependencies** (`makeHealthHandler({ ping, version })`);
`route.ts` wires the real database. Tests use fakes and never reach Neon.

## Local development

```sh
cp packages/server/.env.example packages/server/.env.local   # git-ignored; fill in what you need
moon run server:dev            # http://localhost:4100
moon run server:test server:typecheck server:lint
```

[`postman/`](postman/README.md) holds a Postman collection and environment for every route, ready for
Midnite Studio's API client.

`next build` and the tests need **no** secrets: a group of env vars is parsed only when a request
first needs it. `/api/v1/health` answers `db: 'down'` until `DATABASE_URL` is set.

### Migrations

```sh
moon run server:db-generate    # schema.ts → drizzle/000N_<name>.sql (offline)
DATABASE_URL=… moon run server:db-migrate   # apply to a Neon branch — never from CI
```

A change that drizzle-kit cannot express (an extension, a trigger, seed rows) is a custom migration:
`pnpm exec drizzle-kit generate --custom --name <name>` writes an empty SQL file to fill in. `0001`
creates `citext`, and `0003` inserts the plans `free`, `pro` and `team` (with no Stripe price ids,
since a migration cannot read the environment: `seedPlanPrices(getDb(), getEnv('stripe'))` fills
them) and the trigger that keeps `audit_log` append-only.

## Auth (Theme C)

Better Auth (`src/auth/auth.ts`) at `/api/auth/*`: email + password (10+ characters,
verification off for the alpha), GitHub and Google (each offered only once its client
id and secret are set), and the `bearer` plugin. Sessions last 30 days and slide after 7;
every session carries an `audience` (`app`, or `admin` for the admin app), and
`getSessionUser(request, audience)` (`src/auth/session.ts`) treats any other audience as
signed out.

- Hosted pages: `/login` and `/signup` (`src/app/(account)/`). With `?desktop=<id>`
  they finish the desktop flow instead of going to `/account`.
- Desktop sign-in (`src/auth/desktop.ts`): RFC 8252 loopback + PKCE S256.
  `GET /desktop/authorize` accepts only `http://127.0.0.1:<1024–65535>/callback`, keeps
  the request 10 minutes, and sends the browser to `/login?desktop=<id>`;
  `GET /desktop/complete` mints a 60-second, single-use code (stored as its sha-256)
  and redirects to the loopback; `POST /api/v1/auth/desktop/token` redeems it for an
  `app` session; `POST /api/v1/auth/desktop/revoke` ends it.
- Launcher → Studio handoff (Theme D): `POST /api/v1/auth/desktop/handoff { code_challenge }`
  (bearer) mints a 60-second, single-use code for Studio in the same `desktop_auth_codes` table
  (its challenge stored as `handoff:<S256>`, which no PKCE challenge can equal), and
  `POST /api/v1/auth/desktop/handoff/redeem { code, code_verifier, client: 'studio' }` spends it
  for a fresh `app` session. The verifier reaches Studio through a 0600 file in the user's temp
  directory, never the `midnite-studio://account?handoff=` link, so a link alone signs nobody in.
- `GET /api/v1/me` answers `AccountSummary`; `DELETE /api/v1/me` deletes the user, their
  personal tenant and every session, and writes an `audit_log` row.
- Every new user gets a personal tenant, an admin membership and a free subscription
  (`src/auth/provision.ts`), plus platform admin if their email is in `MIDNITE_ADMIN_EMAILS`.

OAuth callback URLs to register: `<BETTER_AUTH_URL>/api/auth/callback/github` and
`<BETTER_AUTH_URL>/api/auth/callback/google`.

### Stripe

Every Stripe key is in the `stripe` env group, read on the first billing call; nothing else needs it,
and account deletion only calls Stripe for a tenant that has a Stripe customer.

- Create the **Pro** and **Team** monthly prices (Team per seat) and set `STRIPE_PRICE_PRO_MONTHLY` /
  `STRIPE_PRICE_TEAM_MONTHLY`. The first checkout writes them into `plans` (`seedPlanPrices`).
- Add a webhook endpoint at `<origin>/api/stripe/webhook` for `checkout.session.completed`,
  `customer.subscription.created|updated|deleted`, `invoice.created|finalized|paid|payment_failed|voided`,
  `payment_method.attached|detached` and `customer.updated`; its signing secret is `STRIPE_WEBHOOK_SECRET`.
  Locally: `stripe listen --forward-to localhost:4100/api/stripe/webhook`.
- Enable the Customer Portal (plan changes, cancellation, payment methods) in the dashboard.

## Vercel — one-time setup

`vercel.json` in this folder carries the install, build and ignore commands. The rest is
dashboard state; nothing here deploys on its own.

1. **New Project** → import `bilo-io/midnite-studio`.
2. **Root Directory**: `packages/server`. Leave *Include files outside the root directory* on
   (the install runs from the monorepo root and builds `shared` from source).
3. **Framework**: Next.js (from `vercel.json`). **Node.js version**: 24.x (also `engines.node`).
4. **Environment variables** (Production + Preview):
   - `GITHUB_PACKAGES_TOKEN` — a `read:packages` token for the `@bilo-io` registry. pnpm 10
     ignores env-expanded auth in the repo's `.npmrc`, so `installCommand` writes it to the build
     machine's `~/.npmrc` first, exactly as CI does.
   - `ENABLE_EXPERIMENTAL_COREPACK=1` — so Vercel uses the root `packageManager` pnpm
     (10.34.10) rather than guessing one from the lockfile.
   - Every key in [`.env.example`](.env.example). `DATABASE_URL` comes from the Neon integration
     (next step) — do not set it by hand. Groups not yet used (auth, stripe, admin) can wait until
     their theme lands.
5. **Neon integration**: Vercel Marketplace → *Neon* → connect it to this project, with
   **Create a branch for each preview deployment** on. Production uses the main branch; each
   preview gets its own copy-on-write branch and its own `DATABASE_URL`, deleted with the preview.
6. Apply migrations to the production branch once (`moon run server:db-migrate` with its URL), and
   to a preview branch when a PR adds one.
7. Check: a preview deploy's `/api/v1/health` returns `{ "ok": true, "db": "up", "version": "…" }`.

`ignoreCommand` skips a build when nothing it depends on changed since the last deployed commit
(`VERCEL_GIT_PREVIOUS_SHA`): `packages/server`, `packages/shared`, the lockfile, the root
`package.json`, `tsconfig.base.json` and `.npmrc`.

The custom domain (proposed `account.<site domain>`) is an open decision on the phase issue;
settle it before Theme C registers the OAuth apps.

## Admin API (Theme G)

`/api/admin/*` serves the admin console (`packages/admin`) and nothing else. Every route
is built by `adminRoute` (`src/lib/admin-client.ts`), which runs `requireAdminClient`:
the `Authorization: Admin-App <ADMIN_APP_SECRET>` credential (constant-time compare)
plus `X-Midnite-Client: admin`, an `admin`-audience session token in
`X-Midnite-Admin-Session`, and the user still `is_platform_admin` — any failure is the
same `404`. `src/admin/admin-routes.test.ts` fails on a route that skips it. `src/proxy.ts`
answers 404 to any `/api/admin/*` request without the app credential before routing, so even a
405 for an unexported method never confirms a route exists.

| Route | |
|---|---|
| `POST /api/admin/auth/sign-in` | credential only; 5/min per IP; 10 failures lock an email for 15 min (`admin_sign_in_attempts`). Mints a 12-hour, non-sliding `admin` session. |
| `POST /api/admin/auth/sign-out` | ends the caller's admin session (audited) |
| `GET /api/admin/overview` | counts |
| `GET /api/admin/users?q&cursor`, `GET /api/admin/users/:id` | 50 a page |
| `POST /api/admin/users/:id/revoke-sessions`, `DELETE /api/admin/users/:id { confirmEmail }` | audited |
| `GET /api/admin/tenants/:id`, `POST /api/admin/tenants/:id/subscription-override` | override is `source: 'admin'`, audited with its reason; 409 over a live Stripe subscription unless `cancelStripe: true` |
| `GET /api/admin/subscriptions?plan&status`, `GET /api/admin/audit?action&actor&cursor` | |

Admin-audience tokens open nothing else: `getSessionUser(req)` (audience `app`) ignores
them — and never slides them: Better Auth's own refresh is off in `makeResolveSession`, which
slides only `app` sessions itself — and `/api/auth/*` refuses an admin bearer and 404s the
session-management endpoints (`list-sessions`, `revoke-*`) that would reach admin sessions
(`src/auth/audience-gate.ts`).
Grant or revoke platform admin with `pnpm --filter @midnite/server admin:grant <email>` /
`admin:revoke <email>` (needs `DATABASE_URL`; each writes `audit_log`) — no API does it.
