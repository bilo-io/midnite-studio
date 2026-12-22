# Midnyte Server & Admin Readiness Guide

Step-by-step guide to stand up **`packages/server`** (Midnyte Accounts API + hosted auth pages) and **`packages/admin`** (the internal admin console) both locally and on Vercel + Neon.

For architecture, env-var contracts, and security boundaries, see [`docs/SERVER.md`](SERVER.md).

---

## 1. Local Development

### 1.1 Environment files

Both apps use git-ignored `.env.local` files:

```sh
cp packages/server/.env.example packages/server/.env.local
cp packages/admin/.env.example packages/admin/.env.local
```

Generate three random 32+ byte secrets (e.g. `openssl rand -hex 32`):

1. **`packages/admin/.env.local`** — no `DATABASE_URL` (admin has zero DB access):
   ```env
   MIDNITE_SERVER_ORIGIN=http://localhost:4100
   ADMIN_APP_SECRET=<secret-A>          # must match packages/server
   ADMIN_SESSION_SECRET=<secret-B>      # encrypts the admin session cookie
   ```
2. **`packages/server/.env.local`**:
   ```env
   DATABASE_URL=<neon-dev-branch-url>   # see §2 below
   BETTER_AUTH_SECRET=<secret-C>
   BETTER_AUTH_URL=http://localhost:4100
   MIDNITE_ADMIN_EMAILS=<your-email@domain.com>
   ADMIN_APP_SECRET=<secret-A>          # exact match with packages/admin
   ```
   `GITHUB_*`, `GOOGLE_*`, `STRIPE_*`, and `BLOB_*` can stay blank during local remote-config testing (without `BLOB_*`, banner image uploads return `409` and everything else works).

### 1.2 Start both apps

```sh
moon run server:dev      # http://localhost:4100
moon run admin:dev       # http://localhost:4200
```

- **Dev-only test login:** In development (`NODE_ENV !== 'production'`), `http://localhost:4200/login` displays a **Test login (dev only)** button that creates a local admin session cookie so you can inspect the console UI without signing in through the server. It is disabled and hidden in production builds.
- **Pointing desktop Studio at the local server:**
  ```sh
  MIDNITE_SERVER_ORIGIN=http://127.0.0.1:4100 moon run desktop:start
  ```
  Use `127.0.0.1`, not `localhost`, because `127.0.0.1` is registered in `EGRESS_ENTRIES` while `localhost` is not.

---

## 2. Vercel + Neon Setup

Nothing deploys from CI or a local script: Vercel builds every push directly.

### 2.1 Server project (`packages/server`)

1. **Vercel Dashboard → Add New → Project** → import `bilo-io/midnite-studio`.
2. Set **Root Directory** to `packages/server`.
3. Enable **Include files outside the root directory** (install runs from monorepo root and builds `@midnite/studio-shared` from source).
4. Ensure Node version is **24.x**.
5. Set **Environment Variables** (Production + Preview):
   - `GITHUB_PACKAGES_TOKEN` — GitHub token with `read:packages` scope (needed to install `@bilo-io/ui` from GitHub Packages).
   - `ENABLE_EXPERIMENTAL_COREPACK=1`
   - `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`
   - `ADMIN_APP_SECRET` (min 32 chars)
   - `MIDNITE_ADMIN_EMAILS` (comma-separated emails granted platform admin at sign-up)
   - Optional: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_TEAM_MONTHLY`, `GITHUB_CLIENT_ID`/`SECRET`, `GOOGLE_CLIENT_ID`/`SECRET`, `BLOB_READ_WRITE_TOKEN`, `BLOB_PUBLIC_BASE_URL`.
   - Do **not** set `DATABASE_URL` manually — Neon manages it.

### 2.2 Connect Neon via Vercel

1. Inside the server Vercel project, open **Storage** (or **Marketplace → Neon**).
2. Connect Neon to the project with **Create a branch for each preview deployment** enabled.
   - Production uses Neon's `main` branch.
   - Every preview deployment gets its own copy-on-write branch and `DATABASE_URL`.
3. Click **Open in Neon** to jump to the linked Neon project.

### 2.3 Create a Neon dev branch for local use

1. In **Neon Console → Branches → Create branch**.
2. Name it `dev` (branched from `main`).
3. Click **Connect** on the `dev` branch and copy the **Connection string** (`postgresql://<user>:<password>@<endpoint>.neon.tech/<dbname>?sslmode=require`).
4. Paste it into `packages/server/.env.local` as `DATABASE_URL`.
   > Note: `packages/server` uses Neon's HTTP driver (`@neondatabase/serverless` via `drizzle-orm/neon-http`), so a plain local `postgres://localhost:5432/...` won't connect without a Neon HTTP proxy.

### 2.4 Apply migrations & verify health

```sh
# Apply migrations to your dev branch (or production once):
DATABASE_URL="<neon-connection-string>" moon run server:db-migrate

# Check health locally or on a deploy:
curl http://localhost:4100/api/v1/health
# Expected: { "ok": true, "db": "up", "version": "..." }
```

### 2.5 Admin project (`packages/admin`)

1. **Vercel Dashboard → Add New → Project** → import `bilo-io/midnite-studio` again as a **second** Vercel project.
2. Set **Root Directory** to `packages/admin`.
3. Enable **Include files outside the root directory**; Node version **24.x**.
4. Set **Environment Variables**:
   - `GITHUB_PACKAGES_TOKEN` — `read:packages` scope (for `@bilo-io/ui`).
   - `ENABLE_EXPERIMENTAL_COREPACK=1`
   - `MIDNITE_SERVER_ORIGIN` — your deployed server origin (e.g. `https://account.midnyte.studio`).
   - `ADMIN_APP_SECRET` — exact same value as `packages/server`.
   - `ADMIN_SESSION_SECRET` — separate 32+ char secret.
   - **No** `DATABASE_URL` and no `NEXT_PUBLIC_*` secrets.
5. Turn **Deployment Protection (Vercel Authentication) ON** for all environments.
6. Attach your domain (e.g. `admin.<your-domain>`).

---

## 3. Verification Checklist (Phase 157)

Once both apps are running against a Neon branch:

- [ ] `http://localhost:4100/api/v1/health` returns `{ "ok": true, "db": "up" }`.
- [ ] Admin `/login` renders with Midnite logo, wordmark, theme switcher, and email/password form.
- [ ] Flip `module:capture` to `enabled: false` in `/config`, publish → Studio hides Capture within 5 min (or on focus after cache expiry); flip back and it returns.
- [ ] Set `feature:councils.pro` `minTier: 'pro'` → free user creating a 4-member council sees the upgrade gate; pro user does not.
- [ ] Banner with `startsAt` tomorrow is hidden today; active banner shows with chosen preset; `✕` hides it permanently.
- [ ] Ad cadence set to 2 active min, cap 3/day, skip after 5 s → free user sees ≤3 interstitials/day; pro user sees none.
