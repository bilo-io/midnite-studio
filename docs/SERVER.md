# Midnyte Accounts — the server and the admin console

Phase 156 gave Midnite a server: optional **Midnyte Accounts**, plans (`free` / `pro` / `team`), Stripe
billing, tenants with roles, and an admin console. This page documents the system as built. Each package's
README holds its own layout and route details:
[`packages/server/README.md`](../packages/server/README.md) and
[`packages/admin/README.md`](../packages/admin/README.md).

Sign-in is **optional for the whole alpha** (`AUTH_REQUIRED = false` in `@midnite/studio-shared/account`).
A signed-out app works exactly as before and resolves to the free tier as `anonymous`, without making a
request.

## 1. Architecture

```
 Studio / Launcher (Electron main)        browser                       admin console (packages/admin)
   account-service (runtime)  ──PKCE──▶  /desktop/authorize, /login      server components + actions only
   bearer: app-audience session           /signup, consent page            │  Authorization: Admin-App <secret>
        │                                                                   │  X-Midnite-Client: admin
        ▼                                                                   │  X-Midnite-Admin-Session: <admin token>
 ┌──────────────────────── packages/server (Next.js on Vercel) ────────────▼──────────┐
 │ /api/v1/*   /api/auth/* (Better Auth)   /desktop/*   /api/stripe/webhook   /api/admin/* │
 └──────────────────────────────────────┬──────────────────────────────────────────────┘
                                        │ Drizzle over Neon HTTP
                                  Neon Postgres  ◀── Stripe (webhook mirrors subscriptions, invoices, cards)
```

- **`packages/server`** — one Next.js 16 App Router project on Vercel against Neon Postgres through Drizzle
  (`drizzle-orm/neon-http`). It holds everything operational: the versioned API (`/api/v1/*`), Better Auth
  at `/api/auth/*`, the hosted `/login`, `/signup` and `/invite/<token>` pages, the desktop sign-in routes
  (`/desktop/authorize`, `/desktop/complete`), the Stripe webhook and the admin API (`/api/admin/*`).
  Route handlers are factories with injected dependencies (`makeHealthHandler({ ping, version })`);
  `route.ts` files wire the real database, so the tests use fakes and never reach Neon — except the one
  opt-in migration smoke test (§10).
- **`packages/admin`** — a **separate** Next.js app on its own Vercel project and domain, with **no
  database access**: no `DATABASE_URL`, no drizzle or Neon dependency (eslint refuses both). It reaches
  data only through the server's `/api/admin/*`, from its server side, through one client
  (`src/lib/server-api.ts`).
- **Both are off the Studio graph**, like `packages/website`: each imports `@midnite/studio-shared`
  (zod-only) and nothing else from the workspace, neither imports the other, and nothing in the workspace
  imports either. `eslint.config.mjs` enforces it and `scripts/layer-boundaries.test.mjs` proves it case by
  case.
- **Desktop side.** The runtime's self-contained `account/account-service.ts` runs the sign-in flow for
  both Studio and the launcher (the launcher bundles that one file by path). Studio keeps the session in
  the runtime vault's `midnite-account` namespace (key `session`); the launcher keeps its own
  `safeStorage` file (`apps/launcher/src/main/account-store.ts`). Renderers reach it through the
  `account:*`, `tenants:*`, `entitlements:*` and `billing:*` IPC channels; a renderer never sees a token
  and never chooses where one is sent.
- **Where the server lives.** `MIDNITE_SERVER_ORIGIN` in `@midnite/studio-shared/server-origin` is
  `https://account.midnyte.studio` (provisional until the domain decision on the phase issue is settled).
  A main process may override it with the `MIDNITE_SERVER_ORIGIN` env var — an `https:` origin, or `http:`
  on a loopback host (`resolveServerOrigin`); the launcher accepts only the production host or loopback
  (`resolveLauncherServerOrigin`). The host is in `EGRESS_ENTRIES` under the `account` owner, so Studio's
  `guardedFetch` refuses any other host.

## 2. Environment keys

The server parses its environment **lazily, one group at a time** (`getEnv(group)` in
`packages/server/src/env.ts`): `next build` and the tests need no secrets, and a missing key fails on first
use, naming the keys (never values). `packages/server/.env.example` lists every key and `env.test.ts` keeps
the two in step.

| Group | Key | Required | Notes |
|---|---|---|---|
| `db` | `DATABASE_URL` | yes | Set per environment by the Neon ↔ Vercel integration; never by hand |
| `auth` | `BETTER_AUTH_SECRET` | yes | Better Auth's signing secret |
| `auth` | `BETTER_AUTH_URL` | yes | The server's public origin (`http(s)://`); invite links are built on it |
| `auth` | `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | optional pair | GitHub sign-in is offered only when both are set |
| `auth` | `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | optional pair | Likewise for Google |
| `auth` | `MIDNITE_ADMIN_EMAILS` | optional | Comma-separated; these emails become platform admins **at sign-up** |
| `stripe` | `STRIPE_SECRET_KEY` | yes | Read on the first billing call only |
| `stripe` | `STRIPE_WEBHOOK_SECRET` | yes | The webhook endpoint's signing secret |
| `stripe` | `STRIPE_PRICE_PRO_MONTHLY` | yes | Stripe price id for Pro |
| `stripe` | `STRIPE_PRICE_TEAM_MONTHLY` | yes | Stripe price id for Team (per seat) |
| `admin` | `ADMIN_APP_SECRET` | yes | Shared with `packages/admin`'s server side only; never with any Midnite app. At least 32 characters (the admin app enforces it) |
| `blob` | `BLOB_READ_WRITE_TOKEN` | for uploads | Vercel Blob token (the Blob store integration sets it). Read on the first image upload only; never leaves the server |
| `blob` | `BLOB_PUBLIC_BASE_URL` | for uploads | The Blob store's public `https://` origin. `next.config.ts` rewrites `/media/config/*` to it **at build time** (§9) |

The admin app parses its own three keys (`getAdminEnv()` in `packages/admin/src/env.ts`, listed in
`packages/admin/.env.example`). None is browser-exposed.

| Key | Notes |
|---|---|
| `MIDNITE_SERVER_ORIGIN` | The server's origin (`http://localhost:4100` in dev) |
| `ADMIN_APP_SECRET` | The same value as the server's; at least 32 characters |
| `ADMIN_SESSION_SECRET` | Its own; at least 32 characters. Seals the admin session cookie (AES-256-GCM) |

Desktop apps read one optional variable in their main process: `MIDNITE_SERVER_ORIGIN` (§1). For a local
server use `http://127.0.0.1:4100`, not `localhost`: Studio's `guardedFetch` refuses a host that is not in
`EGRESS_ENTRIES`, and `127.0.0.1` is registered while `localhost` is not.

## 3. Neon and Vercel setup

Nothing deploys from a session or from CI: Vercel builds every push itself, and CI runs only typecheck,
lint and test (in `gate-node`). The one-time dashboard steps:

1. **Server project.** Vercel ▸ New Project ▸ import this repo, **Root Directory `packages/server`**, with
   *Include files outside the root directory* on (the install runs from the monorepo root and builds
   `shared` from source). `packages/server/vercel.json` carries the install, build and ignore commands;
   Node 24.x.
2. **Server environment** (Production + Preview): `GITHUB_PACKAGES_TOKEN` (a `read:packages` token for the
   `@bilo-io` registry, written to the build machine's `~/.npmrc` by `installCommand`),
   `ENABLE_EXPERIMENTAL_COREPACK=1`, and every key in §2 except `DATABASE_URL`.
3. **Neon.** Vercel Marketplace ▸ Neon ▸ connect it to the server project with **Create a branch for each
   preview deployment** on. Production uses the main branch; each preview deploy gets its own
   copy-on-write branch and `DATABASE_URL`, deleted with the preview.
4. **Migrations.** Apply `packages/server/drizzle/` to production once
   (`DATABASE_URL=… moon run server:db-migrate`), and to a preview branch when a PR adds a migration. CI
   never migrates a real database.
5. **Check.** A preview deploy's `/api/v1/health` returns `{ "ok": true, "db": "up", "version": "…" }`
   (`503` with `db: "down"` when the database does not answer).
6. **Admin project.** A second Vercel project, **Root Directory `packages/admin`**, environment
   `MIDNITE_SERVER_ORIGIN`, `ADMIN_APP_SECRET`, `ADMIN_SESSION_SECRET` and nothing else.
   **Deployment Protection on** (Vercel Authentication) for every environment, so the console sits behind
   Vercel's own login before ours. Domain: `admin.<site domain>`.
7. **OAuth apps** (optional): register `<BETTER_AUTH_URL>/api/auth/callback/github` and
   `<BETTER_AUTH_URL>/api/auth/callback/google`.

Local development:

```sh
cp packages/server/.env.example packages/server/.env.local   # git-ignored
cp packages/admin/.env.example packages/admin/.env.local     # git-ignored
moon run server:dev      # http://localhost:4100
moon run admin:dev       # http://localhost:4200
MIDNITE_SERVER_ORIGIN=http://127.0.0.1:4100 moon run desktop:start   # Studio against the local server
```

`moon run server:db-generate` writes the next migration from `src/db/schema.ts` (offline). A change
drizzle-kit cannot express (an extension, a trigger, seed rows) is a custom migration:
`pnpm exec drizzle-kit generate --custom --name <name>`.

## 4. Stripe

Stripe is the source of truth for money; our tables mirror it. No card number, CVC or full PAN ever
touches our database: `payment_methods` holds provider ids, type, brand, last4 and expiry only.

1. Create the **Pro** and **Team** monthly prices (Team per seat) and set `STRIPE_PRICE_PRO_MONTHLY` /
   `STRIPE_PRICE_TEAM_MONTHLY`. Migration `0003` seeds the plan rows with no price ids (a migration cannot
   read the environment); `seedPlanPrices` fills them on the first checkout.
2. Add a webhook endpoint at `<origin>/api/stripe/webhook` for `checkout.session.completed`,
   `customer.subscription.created|updated|deleted`, `invoice.created|finalized|paid|payment_failed|voided`,
   `payment_method.attached|detached` and `customer.updated`. Its signing secret is
   `STRIPE_WEBHOOK_SECRET`.
3. Enable the **Customer Portal** (plan changes, cancellation, payment methods).
4. Locally, forward test-mode events to the dev server:

   ```sh
   stripe listen --forward-to localhost:4100/api/stripe/webhook
   ```

   and put the `whsec_…` it prints in `.env.local` as `STRIPE_WEBHOOK_SECRET`.

The webhook verifies the signature, records each event id in `stripe_events` so a redelivery is a no-op,
and re-reads the subscription from Stripe rather than trusting the event body's order. Billing routes are
`POST /api/v1/billing/checkout { planId: 'pro' | 'team', seats? }` → `{ url }`,
`POST /api/v1/billing/portal` → `{ url }` and `GET /api/v1/billing/invoices`. Each acts on the caller's **default tenant** and needs the
`billing.manage` permission there; Team needs `seats` of at least 2, and a checkout over an existing Stripe
subscription is a 409 (plan changes go through the portal). Desktop apps open the returned Stripe URL in the system
browser (Stripe hosts only). Deleting an account cancels its Stripe subscriptions first.

## 5. The admin console and its two-key model

`/api/admin/*` serves `packages/admin` and nothing else. A call passes only when it carries **both keys**:

1. **The app credential** — `Authorization: Admin-App <ADMIN_APP_SECRET>` (compared in constant time,
   hashed) plus `X-Midnite-Client: admin`. Only the admin app's server side holds the secret, so no Midnite
   app, the website or a browser can produce it.
2. **An `admin`-audience session** of a user who is still `user.is_platform_admin`, in
   `X-Midnite-Admin-Session`. Admin sessions come only from `POST /api/admin/auth/sign-in` (itself behind
   the app credential; 5/min per IP; 10 failures lock an email for 15 minutes via
   `admin_sign_in_attempts`), last **12 hours** and never slide.

Every route except `POST /api/admin/auth/sign-in` (the app credential alone) is built by `adminRoute`
(`src/lib/admin-client.ts`), which runs `requireAdminClient`; any
failure is the same **404**, and `src/proxy.ts` 404s any `/api/admin/*` request without the app credential
before routing. The audiences do not cross: `app`-audience sessions (desktop and hosted pages) never reach
an admin route, so a platform admin signed in to Studio still gets 404 there; and `/api/auth/*` refuses an
admin bearer (`src/auth/audience-gate.ts`). The admin app seals the admin token into an `httpOnly`,
`secure`, `sameSite=strict` cookie (`midnite_admin_session`); the browser never sees the token or the app
secret.

### Granting platform admin

`is_platform_admin` is never set through any API, including the admin API. Two ways only:

```sh
DATABASE_URL=… pnpm --filter @midnite/server admin:grant <email>    # the user must have signed up
DATABASE_URL=… pnpm --filter @midnite/server admin:revoke <email>
```

Each writes an `audit_log` row.

A manual plan override from the console (`POST /api/admin/tenants/:id/subscription-override`, with a
required reason) is refused with 409 over a live Stripe subscription unless `cancelStripe: true`, which
cancels it at Stripe first (`cancelStripeSubscription` in `src/admin/deps.ts`); deleting a user from the
console cancels their billing the same way (`cancelBilling`). Or list the email in `MIDNITE_ADMIN_EMAILS` before the user signs up:
provisioning grants it at sign-up and audits it as `admin.granted`. Removing an email from the list later
revokes nothing — use `admin:revoke`.

## 6. Desktop sign-in

RFC 8252 loopback + RFC 7636 PKCE S256, through the system browser, the same for Studio and the launcher
(`packages/runtime/src/account/account-service.ts`, server side in `packages/server/src/auth/desktop.ts`):

1. The app starts a one-shot HTTP server on `127.0.0.1:<random port>`, makes a 64-byte verifier with its
   S256 challenge and a 32-byte `state`, and opens
   `/desktop/authorize?redirect_uri=http://127.0.0.1:<port>/callback&state&code_challenge&code_challenge_method=S256&client=studio|launcher[&screen=signup]`.
   The server accepts only a loopback `…/callback` redirect on ports 1024–65535, keeps the request for 10
   minutes and sends the browser to `/login?desktop=<id>` (or `/signup`).
2. After sign-in, `GET /desktop/complete?request=<id>` shows a **consent page** naming the app and the
   account's email. Confirming posts the form (same-origin only), which mints a **60-second, single-use**
   code (stored as its sha-256) and 303-redirects to the loopback.
3. The app checks `state` and redeems `POST /api/v1/auth/desktop/token { code, code_verifier, client }`
   (the client must match) for an `app`-audience session: 30 days, sliding after 7. Sign-out calls
   `POST /api/v1/auth/desktop/revoke`.

**Launcher → Studio handoff.** A launcher already signed in can sign Studio in without a second browser
trip: it calls `POST /api/v1/auth/desktop/handoff { code_challenge }` (bearer) for a 60-second single-use
code, writes the verifier to a `0600` file in the user's temp directory and opens
`midnite-studio://account?handoff=<code>`. Studio redeems
`POST /api/v1/auth/desktop/handoff/redeem { code, code_verifier, client: 'studio' }` for its own session.
The link alone signs nobody in.

`GET /api/v1/me` answers the `AccountSummary`; `DELETE /api/v1/me` deletes the account (it needs a session
under 15 minutes old, and refuses while the user is the sole admin of a team).
`GET /api/v1/me/subscription` answers the default tenant's `SubscriptionSummary` (or `null`) to any member
(`tenant.read`).

### Account screens

- **Launcher** — an account menu in its top bar: sign in, create account, the plan, manage billing and sign
  out (`launcher:account:plan` / `launcher:account:manage`, beside the `account:*` channels). Signing in
  from the launcher hands the session on to Studio (above).
- **Studio** — **Settings ▸ Account** (`packages/app/src/features/settings/settings-pages/account/`): the
  account, the plan with its status and renewal date, Upgrade / Manage billing (`billing:*`), a Team section
  (`tenants:*`: create a team from a personal tenant; on a team, members with invite and role controls
  that follow `can(role, …)`), and sign-out. A
  `midnite-studio://account?handoff=<code>` link lands on this page.
- **Website** — header links to `/login` and `/signup` on the account server, and the pricing page's
  buttons go to `/signup?plan=pro|team` (`packages/website/src/account-origin.ts`).

## 7. Data model

All tables live in `packages/server/src/db/schema.ts`.

| Table | Theme | Holds |
|---|---|---|
| `rate_limits` | A | Token buckets per IP and route (scopes `auth` 10/min, `adminSignIn` 5/min, `default` 120/min) |
| `tenants` | B | Personal and team tenants; the owner of a subscription. One personal tenant per user |
| `memberships` | B | User ↔ tenant with a role: `viewer`, `editor`, `admin` |
| `invites` | B | Hashed 7-day invite tokens for a team |
| `plans` | B | `free`, `pro`, `team` (seeded); a new tier is a row, not code |
| `subscriptions` | B | One per tenant: plan, status, period, seats, `source` (`stripe` or `admin`) |
| `payment_methods` | B | Stripe ids, type, card brand, last4 and expiry only |
| `invoices` | B | Mirrored Stripe invoices (`PAID` / `UNPAID` / `VOID`) |
| `audit_log` | B | Append-only record of every change; triggers refuse UPDATE, DELETE and TRUNCATE |
| `user`, `session`, `account`, `verification` | C | Better Auth's tables, plus `user.is_platform_admin`, `user.default_tenant_id` and `session.audience` (`app` / `admin`) |
| `desktop_auth_requests`, `desktop_auth_codes` | C | Pending desktop sign-ins and their single-use codes (hashed); handoff codes reuse the latter |
| `admin_sign_in_attempts` | G | Failed admin sign-ins, for the lockout |
| `stripe_events` | E | Processed webhook event ids (idempotency) |

Migrations, in `packages/server/drizzle/`:

| Migration | |
|---|---|
| `0000_rate_limits` | `rate_limits` |
| `0001_citext` | The `citext` extension (case-insensitive invite emails) |
| `0002_accounts` | Tenants, memberships, invites, plans, subscriptions, payment methods, invoices, audit log |
| `0003_seed_plans_audit_append_only` | Seeds the three plans; the append-only triggers on `audit_log` |
| `0004_auth` | Better Auth tables, the desktop auth tables, and the user foreign keys on Theme B's tables |
| `0005_admin` | `admin_sign_in_attempts` |
| `0006_billing` | `stripe_events` and `subscriptions.stripe_synced_at` |

The wire contract for all of it is zod in `@midnite/studio-shared/account`, `/tenants`, `/rbac` and
`/admin`. Roles are checked by one pure `can(role, action)` (`@midnite/studio-shared/rbac`) behind the
server's `requireMember` / `requireCan` (`src/lib/authz.ts`).

## 8. Entitlements and offline grace

`GET /api/v1/me/entitlements` is the one answer every app asks: `{ planId, status, anonymous, features,
validUntil, fetchedAt }`. The bearer is optional — without one the answer is the anonymous free tier.
`features` come from `PLAN_FEATURES` (`free` none, `pro` `['pro']`, `team` `['pro', 'team']`), and only an
`active`, `trialing` or `past_due` subscription unlocks them (`past_due` keeps them while Stripe retries the
card). `validUntil` is seven days after the fetch.

On the desktop (`packages/runtime/src/account/entitlements.ts`):

- Fetched at boot, on sign-in and every account change, and on app focus at most every 15 minutes.
- The last good answer is kept in `<data dir>/entitlements.json` with the user id it belongs to (no token),
  and used offline **for that user only, until its `validUntil`** — so a paid plan keeps working for up
  to seven days without the network. After that the app is `ANONYMOUS_ENTITLEMENTS` until a fetch
  succeeds. A copy stamped in the future (a clock set back) is not trusted.
- **Signed out, no request is made**: the anonymous answer is local, and the previous account's file is
  deleted.
- The renderer reads it through `window.midniteStudio.entitlements` and the frame's `useEntitlements()`.

What leaves the Mac is in [`docs/PRIVACY.md`](PRIVACY.md) (generated from the egress registry): the
account holds email, name and plan; the apps send the sign-in code and then the session token, and never
repository data, file paths or prompts.

## 9. Remote config

One **remote config document** (Phase 157) carries feature flags, marketing banners and the house-ad
cadence. It narrows or widens what each app's built-in defaults already say; it never ships code.

**The schema** is `RemoteConfigSchema` in `packages/shared/src/remote-config.ts` (zod, shared by the
server, the admin app, the runtime and every app):

| Section | Shape |
|---|---|
| `flags` | `Record<key, { enabled, minTier }>`. Keys are `app:<AppId>`, `module:<ModuleId>`, `feature:<FeatureFlagId>` or `auth.required`; `minTier` is the cheapest plan (`free`/`pro`/`team`) that unlocks the surface |
| `banners` | `BannerSchema[]`: id, one of four presets (`announcement`, `feature-spotlight`, `promo`, `notice`), title ≤ 60, body ≤ 140, optional CTA (`https://` or `midnite-studio://`), optional image **on the server origin**, `startsAt`/`endsAt` (ISO, UTC), audience (apps, tiers, signed-out), priority, dismissible |
| `ads` | `AdCadenceSchema`: enabled, every N active minutes (5–240), at most M a day (0–20), skippable after S seconds (0–30), first-session grace, signed-out audience, weighted creatives |

Plus `schemaVersion: 1`, `version` and `publishedAt`, which Publish stamps. The editor's wire contract
(draft, versions, upload) is `packages/shared/src/admin-config.ts`, a subpath outside the barrel like
`admin.ts`.

**Storage.** `config_drafts` holds one row (`id = 'current'`), the shared draft. `config_versions` holds
every published version, immutable, numbered 1, 2, 3… Apps never see the draft: `GET /api/v1/config`
reads only the latest `config_versions` row.

**Serving and cache timings.** `GET /api/v1/config` is public and answers the latest published version
(or the built-in `DEFAULT_REMOTE_CONFIG` when nothing is published) with
`Cache-Control: public, s-maxage=300, stale-while-revalidate=3600` and a strong ETag (`"v<version>"`,
`If-None-Match` → `304`). Apps fetch it through the runtime's remote-config service: on start, on window
focus at most every 15 minutes, and every hour. So a publish reaches a running app within about 5 minutes
of its next fetch (the edge's `s-maxage`), and within about an hour at worst for an app left unfocused.

**The offline-default rule.** Every app must behave correctly with no network. The built-in defaults
(`defaultRemoteConfig()`) are the floor; the last good remote config, validated with zod, is cached on
disk (`remote-config.json` in the app's data directory) and sits above them. A failed fetch, a timeout or
a body that fails the schema changes nothing: the app keeps what it had.

**Publishing** (admin app, **Config**):

1. Edit the **Flags**, **Banners** or **Ads** tab. Every edit is validated live with the shared schemas,
   with the error under its field; banner start and end are picked in UTC, with your local time beside them,
   and the banner preview renders the chosen preset.
2. **Save draft** — `PUT /api/admin/config/draft`, validated again on the server; writes a
   `config.draft_saved` audit row with what changed. Nothing is served yet.
3. **Publish** — `POST /api/admin/config/publish` inserts `config_versions` (latest + 1) and its
   `config.publish` audit row (the diff summary in `meta`) in one statement, then calls
   `revalidatePath('/api/v1/config')`. Publishing a draft identical to what is live is refused.

**Rolling back** (the **Versions** tab, which shows each version's publisher and time): **Roll back to vN**
calls `POST /api/admin/config/rollback { version }`, which copies that version into the draft and writes
`config.rollback`. Review it, then **Publish** as usual — the rollback becomes a new version; history is
never rewritten.

**Images** for banners and ad creatives: the admin app posts the file to `POST /api/admin/config/upload`
(multipart `file`). The server checks it is at most 512 KB and is PNG, JPEG or WebP **by its bytes**, stores
it in Vercel Blob as `config/<uuid>.<ext>` and answers `https://account.midnyte.studio/media/config/<uuid>.<ext>`,
a URL on the server origin (the `/media/config/*` rewrite to `BLOB_PUBLIC_BASE_URL`), so apps' egress and
CSP lists keep one host. Without the `blob` keys the upload answers a conflict and the rest of the editor
still works. Each upload writes `config.upload`. The URL is always on the production origin (the schema
accepts no other), so an image uploaded from a preview deploy is served by production's rewrite: give
previews the production Blob store, or test images against production.

Every `/api/admin/config/*` route is an `adminRoute` (app credential plus an admin-audience session,
§5); a desktop or hosted-page session gets a 404. No renderer window may load a script from a third-party
origin: `scripts/no-third-party-scripts.mjs` checks every renderer's source HTML in the node gate and the
built Studio renderer in CI's `perf-report` job (script tags only, not scripts injected at runtime).

## 10. Tests

- `moon run server:test server:typecheck server:lint` and `moon run admin:test admin:typecheck admin:lint`
  run locally; CI's `gate-node` covers both projects through `root:typecheck-node root:lint-all
  root:test-node`, with fakes and no secrets.
- `packages/server/src/db/neon-branch.test.ts` creates a throwaway Neon branch, applies every migration,
  checks the tables, the seeded plans and the append-only audit log, and deletes the branch. It runs only
  when `NEON_API_KEY` and `NEON_PROJECT_ID` are both set (CI passes them from repository secrets of the same
  names) and skips itself otherwise. Give it a **dedicated, empty Neon project**, never production: a branch
  forks its parent, so a migrated parent would prove nothing (the test fails if the parent had tables) and a
  production one would copy real users. `NEON_PARENT_BRANCH_ID` optionally names the empty parent branch.
  Leftover `server-test-*` branches older than an hour are deleted at the start of each run.
- `scripts/layer-boundaries.test.mjs` carries the off-graph cases for both packages.
