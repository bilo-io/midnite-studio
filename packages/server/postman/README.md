# Postman collection for the Midnyte server

- `midnyte-server.postman_collection.json`: a Postman v2.1 collection with every route of this
  server, in folders: Health, Auth, Me, Tenants/members/invites, Billing, Config and Admin.
- `midnyte-server.local.postman_environment.json`: the **Midnyte server (local)** environment, with
  `baseUrl=http://localhost:4100`. Every secret in it is empty. Never commit a filled-in copy.

`src/postman-collection.test.ts` checks the collection against `src/app/**/route.ts`. A request whose
path or method matches no route fails it, and so does a route method that no request covers.
When you add a route, add a request for it here.

## Import into Midnite Studio's API client

The API client reads collections and environments from the repository open in Studio:
`.midnite/api/collections/*.postman_collection.json` and
`.midnite/api/environments/*.postman_environment.json`. The **Import collection…** button is not
wired up yet, so copy the two files in from the repository root:

```sh
mkdir -p .midnite/api/collections .midnite/api/environments
cp packages/server/postman/midnyte-server.postman_collection.json .midnite/api/collections/
cp packages/server/postman/midnyte-server.local.postman_environment.json .midnite/api/environments/
```

Leave those copies uncommitted: only `*.local.json` under `.midnite/api/` is git-ignored, so a
`git add -A` would pick them up. Studio rewrites the environment file whenever a script captures a
value. Secret values go to a git-ignored `*.local.json` file beside it.

1. Open the repository in Studio and go to **API Client**. **Midnyte Server API** appears in the tree.
2. Select **Midnyte server (local)** in the environment switcher. Open its editor (the pencil icon)
   and fill in:
   - `userPassword`: at least 10 characters, used by both sign-up and sign-in;
   - `userEmail` and `userName`, if you want something other than the defaults;
   - for the Admin folder: `adminAppSecret` (the server's `ADMIN_APP_SECRET`), plus `adminEmail` and
     `adminPassword` for a platform admin.
3. The first time a request with a test script runs, Studio asks whether to trust the collection's
   scripts. Say yes, or no tokens get captured.
4. Run **Auth ▸ Sign up (email)** once, then **Auth ▸ Sign in (email)** after that. Its script stores
   `{{sessionToken}}`, and the signed-in requests send it as `Authorization: Bearer {{sessionToken}}`.
   Then run **Tenants ▸ Create tenant**, which stores `{{tenantId}}` for the rest of that folder.

Other captured values: **Me ▸ Get me** stores `userId`/`defaultTenantId`, **Config ▸ Get remote config** stores `configEtag`, **Create invite** stores
`inviteToken`, **Desktop handoff** stores `handoffCode`, **Desktop token** and **Desktop handoff
redeem** store `desktopToken`, and **Admin sign-in** stores `adminSessionToken`. You type in the rest
yourself: `memberUserId` (from **List members**), `targetUserId` and `targetUserEmail` (for the
admin user actions), and `desktopCode` (see below).

Studio's API client does not apply a Postman `auth` block. That is why every credential in the
collection is a plain header. The same files work in Postman too: the Better Auth POSTs send
`Origin: {{baseUrl}}`, because Postman keeps the session cookie and Better Auth checks the origin of
any request that carries one.

### Desktop PKCE sign-in

This flow needs a browser. Open the URL of **Auth ▸ Desktop authorize** in a browser, with the
variables filled in. Sign in and confirm. The browser then goes to
`http://127.0.0.1:53682/callback?code=…`. Nothing listens on that address, so the page fails to
load, but the address bar shows the code. Copy it into `desktopCode` and run **Desktop token**
within 60 seconds. `pkceVerifier`/`pkceChallenge` are a fixed dev pair (challenge =
`BASE64URL(SHA256(verifier))`). The handoff requests need no browser: run **Desktop handoff**, then
**Desktop handoff redeem**.

## Run the API locally

```sh
cp packages/server/.env.example packages/server/.env.local    # git-ignored
# fill in .env.local (below), then:
export GITHUB_PACKAGES_TOKEN=$(gh auth token)                 # only for a fresh install
pnpm install --frozen-lockfile
DATABASE_URL='<neon url>' pnpm --filter @midnite/server db:migrate   # drizzle-kit migrate; reads the shell env, not .env.local
pnpm --filter @midnite/server dev                             # http://localhost:4100 (same as moon run server:dev)
```

`.env.local` needs these groups:

| Group | Keys | Needed for |
|---|---|---|
| `db` | `DATABASE_URL` | every route except the admin gate's 404 |
| `auth` | `BETTER_AUTH_SECRET` (any long random string), `BETTER_AUTH_URL=http://localhost:4100` | Auth, Me, Tenants, Billing |
| `admin` | `ADMIN_APP_SECRET` (32+ characters) | the Admin folder. Put the same value in `adminAppSecret` |
| `stripe` | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_TEAM_MONTHLY` (test mode) | Billing checkout, portal and the webhook only |

`MIDNITE_ADMIN_EMAILS` (optional) makes an email a platform admin when it signs up. For an
existing account, run `DATABASE_URL='<neon url>' pnpm --filter @midnite/server admin:grant <email>`. Set `BETTER_AUTH_URL`
to exactly `baseUrl`: Better Auth trusts only that origin, and invite links are built from it.

### The database has to be Neon

`src/db/client.ts` uses Neon's **HTTP** driver (`drizzle-orm/neon-http`). It sends every query as
an HTTPS request to `https://<host>/sql`, which a plain Postgres does not serve. So
`DATABASE_URL=postgres://…@localhost:5432/…` does not work, and the server needs a code change
before it can use a local Postgres. Use a Neon connection string instead. A dev branch of the Neon
project is the natural choice: Neon console ▸ Branches ▸ create a branch ▸ copy its pooled
connection string. Then apply the migrations to it with `db:migrate`, as shown above.

Without `DATABASE_URL` the server still starts. But `GET /api/v1/health` answers
`503 {"db":"down"}`, `/api/admin/*` answers `404` without the app credential, and every other route
answers `500`.

## Look at the same database in Studio's database explorer

The explorer cannot import a connection, so add one by hand: **Database ▸ New connection**.

- Provider **PostgreSQL**.
- Host: the Neon host from the connection string (`ep-….neon.tech`). Port `5432`.
- Database, username and password: also from the connection string. The password goes to Studio's
  vault, not into `db-connections.json`.

Neon only accepts TLS connections, and the explorer's Postgres driver sets no `ssl` option of its
own. So start Studio with `PGSSLMODE=require` in its environment, for example
`PGSSLMODE=require moon run desktop:start`. node-postgres reads that variable when a connection
does not set `ssl`. Without it, Neon refuses the connection.

The tables are listed in [`docs/SERVER.md`](../../../docs/SERVER.md) (the data model section) and
defined in `src/db/schema.ts`.
