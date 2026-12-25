# Midnite Git

Your repositories, their history and their CI on your own Mac, so they outlive any one provider. Midnite
Git is the `apps/git` app (it runs in Studio too, as the `git-host` rail view, Settings ▸ Midnite Git).
Everything it does is built from the headless `packages/features/forge-host` package, and each tier works
without the one above it. Phase 119, issue #1450.

## Three tiers

| Tier | What you get | Needs |
|---|---|---|
| 1. Mirror and backup | A bare `git clone --mirror` of each selected repository, refreshed on a schedule or on push, with the forge metadata (PRs, issues, comments, releases) exported beside it. Readable with any git client. | `git` only |
| 2. Local forge | A Forgejo forge in a container on `127.0.0.1`, with the mirrors imported into it and the admin account and API token created for you. | A container runtime: Apple `container`, Colima or Docker (the first one found, in that order) |
| 3. Local CI | `act` runs a repository's GitHub Actions workflows on your machine; a Forgejo Actions runner on the local forge runs them on push. Linux jobs in containers; `macos-latest`/`macos-14`/`macos-15` jobs from trusted repositories run on the [macOS host runner](#macos-host-runner), which is not a container. | A container runtime, plus `act` for the first |

Colima, Apple `container` and `act` are offered by the setup wizard under **Midnite Git (optional)**
(Toolchain page). They are flagged `optional` in the setup catalogue, install through the same visible
Homebrew terminal as the rest, and are not part of the Docker/OrbStack "either one is enough" rule
(`CONTAINER_RUNTIME_IDS` is unchanged).

## Licence position

| Component | Licence | How it is used |
|---|---|---|
| Forgejo (`codeberg.org/forgejo/forgejo`) | GPL-3.0-or-later | Run as an **unmodified container image**, pinned by digest, as a separate process the app talks to over HTTP. Nothing of it is linked into, bundled with or redistributed by Midnite. |
| Forgejo Actions runner (`code.forgejo.org/forgejo/runner`) | GPL-3.0-or-later (check the pinned image's licence file when the digest moves) | The same: an unmodified pinned image, never shipped in the app. |
| `act` | MIT | A user-installed Homebrew tool the app runs as a child process. |
| Job images (`catthehacker/ubuntu`) | MIT | Pulled on demand by tag, at the runner's labels' choice. |

Midnite pulls these images on the user's machine at the user's request; the app bundle contains none of them.

## Data layout

| Path | What |
|---|---|
| `~/Midnite/Git/mirrors/<host>/<owner>/<repo>.git` | The bare mirror. `<repo>.meta/` beside it holds the exported metadata. Every segment is validated before it becomes a path component. |
| `<runtime>/git/mirrors.json` | What to mirror, how often, where, and how the last run of each went. Studio and Midnite Git share it; only the app holding the `mirrors.lock` lease runs the scheduler. |
| `~/Midnite/Git/forge/{data,repos,db}` | The forge's data (0700), mounted into the container. No `app.ini` is written on the host. |
| `~/Midnite/Git/forge/runner` | The runner's registration state. |
| `~/Midnite/Git/forge/runner/{config.yaml,egress/squid.conf}` | With the runner sandbox on: the runner's job config and the egress proxy's allowlist, regenerated at every runner start (Theme E). |
| `~/Midnite/Git/forge/runner/{egress/passwd,egress/repo-runners.json,repos/<id>/}` | With per-repo hosts: the proxy's repo users (md5-crypt, secrets minted at each start), the repo runners the last start ran, and each repo runner's registration and job config (Theme E). |
| `~/Midnite/Git/artifacts/<run>/` | A run's downloaded artefacts (Theme E): each zip unextracted as `<id>-<name>.zip`, quarantined, with `manifest.json` (SHA-256 per file). Follows the storage root. |
| `~/Midnite/Git/forge/runner/executor-certs` | The job executor's TLS certificates; only `client/` is mounted, read-only, into the runner. |
| Runtime vault, `forge-host` namespace | Forgejo's `SECRET_KEY`, internal token and JWT secret. Generated once; a locked or unavailable vault stops the start rather than minting replacements. |
| Runtime vault, `forge-accounts` namespace | The local forge's API token, keyed like every other forge account. |

## Forge views in Midnite Git

The app's **Forge** rail group shows the forge feature's Pull requests and Checks and the tasks feature's Issues for one picked mirror (Theme C). A mirror's key (`host/owner/repo`) is the repository id, and main resolves it from `mirrors.json`: the mirror's origin, and, while the local forge is running, the mirror's copy on it (`<forge>/<owner>/<repo>.git`, where Import mirrors puts it) as a second remote named `midnite`. The forge feature then lists both forges, each item tagged with where it lives; a copy that has not been imported yet is one forge failing, which never blanks the upstream list. Forge accounts are what the vault grants the app, re-read each time the local forge comes up (its admin token reaches the vault only after the first start). The local forge's admin account is active for the session unless another Forgejo account is chosen, and the override is never saved. GitHub reads go through `gh` whatever is active. Forge writes stay off in the app, as review actions do.

## Git LFS

`git clone --mirror` and `push --mirror` carry refs, never LFS objects, so Midnite Git handles them itself (Phase 119 Theme I).

- **The forge** starts with `LFS_START_SERVER=true` and its objects in `forge/data/lfs`, under the storage root. The LFS JWT secret is a fourth vault key beside `SECRET_KEY` (`forgejo.lfs-jwt-secret`), minted only when the vault says it is absent.
- **No quota by default.** `Settings ▸ Midnite Git ▸ Git LFS limits` takes an optional per-file cap (Forgejo's `LFS_MAX_FILE_SIZE`, applied when the forge next starts) and a per-repo cap (checked before a repo's LFS content is pushed to the forge). The Host dashboard shows a Git LFS tile with bytes per repo once a repo uses LFS or a cap is set.
- **Mirrors** run `git lfs fetch --all` after the ref fetch, only when the default branch has `filter=lfs` in a `.gitattributes`. The manifest records `lfsObjects` (OID to bytes) and verification checks them; a repo without LFS gets neither the call nor the manifest key.
- **Restore and import** run `git lfs push --all` to the new remote after the refs, and report any object the mirror never fetched by OID.
- **`git-lfs`** is an optional row in Setup (`brew install git-lfs`), needed only once a repo uses LFS; a mirror of an LFS repo without it is `degraded` and says so.

## Threat model, as built

- **Loopback only, by default.** The forge publishes one port, bound to `127.0.0.1` (default 3939); the container runtime port refuses any other address. SSH is disabled. With `Settings ▸ Midnite Git ▸ Reachable from other machines` off (the default) that is the whole picture.
- **Reachable from other machines (Theme K) is an opt-in widening, and each widening is narrow.** Tailscale mode keeps the listener on `127.0.0.1` and fronts it with `tailscale serve` (HTTPS, and a raw TCP forward for SSH), so exposure is exactly the tailnet's ACLs. LAN mode publishes on one chosen interface address (never `0.0.0.0`; the runtime port needs a per-spec `exposure` grant naming that address) and serves HTTPS only, from a local CA kept 0600 in `~/Midnite/Git/forge/tls` that is never mounted anywhere; plain HTTP never leaves the Mac. Git over SSH is Forgejo's built-in server on a non-22 port (HTTP port + 1) and exists only while exposure is on. Registration stays off; the admin adds people from the dashboard, with a one-time password they must change. What it does not do: it does not protect against a hostile tailnet member your ACLs let in, a LAN host that already holds the CA key, or a weak password without two-factor, and Forgejo's own sign-in lockout is the only brute-force limit. This Mac's own clients in LAN mode trust the local CA explicitly (a pinned loopback client, `GIT_SSL_CAINFO` for the import push, the CA mounted into the runner); nothing skips certificate verification. A runner on another machine registers over the exposed URL with a token scoped to one repository.
- **Digest-pinned images.** The runtime port accepts only `registry/repo@sha256:…` references, so a re-pushed upstream tag cannot change what runs. The pin moves by PR.
- **No secrets on disk or in the renderer.** Keys live in the vault; the renderer is told a credential exists, never what it is.
- **Egress is registered.** `codeberg.org`, `code.forgejo.org`, `registry-1.docker.io`, `auth.docker.io` and `127.0.0.1` are in the egress registry under the `forge-host` owner, every call goes through `guardedFetch`, and `docs/PRIVACY.md` lists them.
- **Imports go in from the host side.** Forgejo's local-path migration stays off.
- **The runner sandbox is opt-in, and `act` is not sandboxed (Theme E).** By default the Forgejo runner works as it did in Theme D: it drives jobs through the host runtime's Docker socket, jobs have full network egress and no caps, and job images are pulled by tag. `Settings ▸ Midnite Git ▸ Sandbox the Actions runner (experimental)` turns on the sandbox below. `act` runs use the host runtime directly and bind-mount the checkout read-write. Until you turn the sandbox on, treat local CI as running code you already trust.

## Runner sandbox

**Opt-in and experimental.** The sandbox is off by default and turned on with `Settings ▸ Midnite Git ▸ Sandbox the Actions runner (experimental)`. With it off, the runner is exactly the Theme D runner: same container, same `docker run` arguments, no generated config, no extra containers or networks. A test pins that against a snapshot of the pre-sandbox spec. A change to the switch applies the next time the runner starts. A runner that does not match the setting is torn down and rebuilt: a sandbox with no runner in it, a runner whose sandbox is missing, or a sandbox built from earlier settings. The last case matters because containers can outlive the app (start mode `always`, a force-quit). Each start that finishes records a SHA-256 of what it rendered (`squid.conf`, each `config.yaml` and the container specs, never a proxy secret) in `egress/applied.sha256`, and the next start leaves a running sandbox alone only when the saved settings render to the same hash. So a lowered time cap or a removed host always takes effect at the next start, and so does an app update that changes the sandbox; a job running at that moment is cancelled. To apply a change now, stop and start the forge. With the sandbox on, Host ▸ Runners says whether the running runner has the saved settings, and lists each guarantee as `enforced`, `advisory`, `off` or `not enforceable` on this runtime. The sandbox becomes the default only once the live checks at the end of this section pass.

With the switch on, the Forgejo Actions runner (Theme D) runs jobs inside a sandbox (Theme E). Every spec and config file is built in `packages/features/forge-host/main/runner/runner-sandbox.ts`, and `runner-sandbox.test.ts` asserts the boundary against the emitted specs without starting a container.

On Docker or Colima the runner is three containers on one internal network (`midnite-runner-sandbox`, created with `--internal`, so it has no route off the runtime's VM):

| Container | Image (pinned by digest) | Role |
|---|---|---|
| `midnite-runner-egress` | `ubuntu/squid` | The egress proxy, and the only container with a second leg on the default bridge. Default deny: it passes the allowlist, the local forge on its own port, and TLS only on 443. |
| `midnite-runner-executor` | `docker:28-dind` | A dedicated Docker daemon that job containers live in. The runner reaches it over mutual TLS; its client certificate is mounted into the runner alone. |
| `midnite-forgejo-runner` | `forgejo/runner` | The runner, on the internal network only. It reaches the forge through the proxy. |
| `midnite-runner-egress-<id>` | `forgejo/runner` | One per repo with hosts of its own (per-repo egress): registered on that repo alone, so Forgejo hands it that repo's jobs and no other. Its jobs carry that repo's proxy credential. |

| Guarantee | What holds |
|---|---|
| No runtime socket | No socket is mounted into the runner or any job. Jobs get `docker_host: "-"`, so the executor's API is not handed to them either. |
| Ephemeral, minimal jobs | A fresh container per job from a digest-pinned `catthehacker/ubuntu` image. The labels are set in `config.yaml`, so a runner registered before Theme E gets the pinned images too. No volumes (`valid_volumes: []`), not privileged, `--cap-drop=ALL`, `--security-opt=no-new-privileges`. The checkout is cloned inside the job container, so no host folder is mounted. |
| Egress allowlist | Default deny, enforced at the network: a job's only way out is the proxy, which never reverse-resolves an IP-literal request (`dstdomain -n`). The default list is npm, Yarn, GitHub (clones, actions, release assets), the Go proxy, PyPI, Forgejo's action mirror and Docker Hub, which the executor pulls job images through. A request to any other host gets a 403, and the proxy's log (`docker logs midnite-runner-egress`) names the host. Extra hosts are added per repo under the sandbox switch (Settings ▸ Midnite Git ▸ Actions runner), stored as `runnerEgress` in the settings file, and only that repo's jobs reach them: each such repo gets its own runner, registered on that repo, whose jobs carry `http://egress-<id>:<secret>@midnite-runner-egress:3128` as their proxy. The proxy allows a repo user its own hosts and nothing of another repo's; a request with no credential (the shared runner) gets the default list. A job asks for its repo's runner with `runs-on: [ubuntu-latest, midnite-egress]` (the first label picks the image); without `midnite-egress` it may land on the shared runner and see the defaults only. A repo the forge will not register a runner for (it does not exist there yet) is logged and skipped, so its hosts stay closed. An entry is a host name, or `.domain` for a domain and its subdomains. Refused: IP addresses, `*`, ports and schemes. Also refused: private names (`.local`, `.internal`, `.localhost`, so not `host.docker.internal`), wildcard-IP DNS (`nip.io`, `sslip.io`), and the `.domain` form over a shared suffix (`.github.io`, `.co.uk`, `.amazonaws.com`). These checks run in the editor, in the settings schema on save, and again in the supervisor before it writes `squid.conf`, so no entry can add syntax to it. The limit is 500 hosts across 200 repos. A settings file with a bad entry drops the per-repo hosts on load and keeps everything else, so the sandbox never switches itself off. Whatever the list holds, the proxy refuses a destination that resolves to a private, loopback, CGNAT or link-local address. Only the forge rule comes before that refusal. |
| Tokens | The only forge credential a job sees is Forgejo's per-job token. The runner config carries no other (a repo with hosts of its own adds that repo's proxy credential, which opens those hosts and nothing else). No vault secret reaches a job: nothing in the app copies one to the runner or the forge, and there is no vault-to-job mapping to turn on. A secret a workflow needs is set by hand on that repo in Forgejo (Settings ▸ Actions ▸ Secrets). |
| Caps | 2 cores, 4 GB, 4,096 processes and 60 minutes per job, and one job at a time (`capacity: 1`), by default. Cores, memory, time, jobs at once and the workspace disk figure are set under the sandbox switch (Settings ▸ Midnite Git ▸ Actions runner), stored as `runnerCaps` in the settings file; an empty field keeps the default, and a value outside its bounds (1–16 cores, 512–65,536 MB, 1–360 minutes, 1–8 jobs) is refused in the editor, by the settings schema, and again at start, where it falls back to the default. Memory is a hard cap: `--memory-swap` equals `--memory` for each job and for the executor, so neither can use the same amount again in swap. The runner kills a job over its time cap and logs the reason. Each start logs the caps it used. The executor is capped too (the job's CPU, 512 MB above its memory, twice its process limit), and that is the hard ceiling for everything a job starts, `services:` included. |
| Job hardening (opt-in) | Off by default, under the sandbox switch (Settings ▸ Midnite Git ▸ Actions runner), stored as `runnerHardening` in the settings file. **Run jobs as user id** (1–65,534) adds `--user=<uid>:<uid>` and `--cap-add=CHOWN` to every job's options: forgejo-runner reads the container's `id -u` and, for a non-root user, `chown`s the workspace to it as uid 0, which needs `CHOWN` back after `--cap-drop=ALL`. Only uid 0 holds it, and the job's own processes cannot become uid 0 (`no-new-privileges`). **Workspace in memory** (512–65,536 MB) mounts an `exec` tmpfs of that size at the executor's `/var/lib/docker/volumes`, where every job's workspace volume (and its `/var/run/act` volume) lives: the size is then a hard cap on them, they vanish when the executor is recreated at each start, and the executor's memory cap grows by the same amount, because tmpfs pages are charged to it. Each start logs both as `off` or `advisory` (untested live). A value outside its bounds is refused in the editor, by the settings schema, and again at start, where it stays off. |
| Logs | Every runner log line goes through `redactRecord` before it is stored or shown, and so does every run in the runs listing (its name is a commit subject or the workflow's own text) before it reaches Studio. An `act` run's output, and the step names its findings quote, pass through it too. A Forgejo job's own log does not: the runner sends it straight to Forgejo, which stores and shows it (masking the secrets it knows), and the app never reads it. |
| Artefacts | The runner supervisor's `downloadArtifacts(owner, repo, run)` lists a run's artefacts on the forge, saves each zip unextracted in a fresh temp folder under `~/Midnite/Git/artifacts/`, where `quarantineRunArtifacts` puts `com.apple.quarantine` on each file and writes a SHA-256 `manifest.json`, the same treatment Phase 117 D gives a browser download. A workflow names its artefacts, so a name never becomes a path: each file is `<id>-<name>.zip` with anything outside `[A-Za-z0-9._-]` replaced. Only then is the folder renamed to `<run>/`, replacing an earlier download whole. On a Mac, if any file could not be flagged, nothing is kept. Files are created exclusively (never through an existing file or symlink). Caps: 256 MiB per artefact and 1 GiB per run, counted while the body streams in. One download per run at a time. A redirect is followed once, to the forge's own origin, without the token. |

What it does **not** give, stated plainly:

- **The executor is privileged.** A nested daemon needs `--privileged`. Job containers are not privileged, but a job that escapes its container into the executor holds root on the runtime's VM, which is also where the forge's container runs.
- **Egress on Docker Desktop is advisory** until it has been tested live. The mechanism is the same as on Colima, where it is reported as enforced. DNS lookups use Docker's embedded resolver, which stops forwarding for internal networks from Docker Engine 26. On an older engine a job can still leak data through DNS queries.
- **No disk cap.** Docker's per-container quota, `--storage-opt size=`, works only with overlay2 on xfs mounted with `pquota` (or on btrfs, zfs or devicemapper). Colima's and Docker Desktop's VMs keep `/var/lib/docker` on ext4, Docker Desktop's containerd image store refuses the option outright, and jobs run inside the executor, whose own data root sits on that same ext4 disk. So a job can fill the executor's volume. The intended cap is recorded and reported as not enforceable. A sized loop-device or xfs volume for the executor's data root is the way to a real cap, and needs live testing on both runtimes.
- **A workflow's own `container.options` can change a few per-job flags.** forgejo-runner 13.2.2 (`act/container/docker/run.go`, `mergeJobOptions`) merges only a fixed list from a workflow: health checks, volumes and binds (binds still filtered by `valid_volumes: []`), `--tmpfs`, `--memory` (refused above the runner's), `--hostname`, `--user` and `--group-add`. So a workflow cannot add capabilities, lift `no-new-privileges`, raise the process limit or the memory cap, or go privileged, but it can pick its own `--user`, root included. Read from the source, not tested live. The executor's caps and network still hold, because they sit outside the job.
- **By default, jobs run as root, on a writable root filesystem, with the workspace on the executor's disk.** The plan asked for a non-root user, a read-only root filesystem "where the image allows" and a `tmpfs` workspace sized by setting. Each was decided against forgejo-runner 13.2.2's source, because none can be tried without a live runtime:
  - **Non-root user: opt-in, off by default** (Job hardening, above). Default-on would break workflows that run today: the same runner options reach `services:` containers, so an image that starts as root and steps down (postgres, for one) fails; an image with no entry for the uid gives the job no home folder, so npm's and pip's caches fail; and steps that `apt-get install` need root. It is also advisory when on: a workflow's own `container.options: --user 0` wins over it.
  - **Read-only root filesystem: not achievable with forgejo-runner.** It copies each action's code into the job with Docker's archive API, extracting at `/` (`CopyTarStream` and `copyDir` in `act/container/docker/run.go`). Docker refuses an extraction outside a volume when the root filesystem is read-only ("container rootfs is marked read-only", moby `daemon/archive_unix.go`, `checkWritablePath`), so `--read-only` fails every job that `uses:` an action, `actions/checkout` included, whatever `tmpfs` mounts are added. A workflow cannot ask for it either: `--read-only` is not on the list of job options forgejo-runner merges. No setting is offered, and each start logs it as `not-enforceable`. The way to it is a runner change upstream (extract into the `/var/run/act` volume instead of `/`).
  - **`tmpfs` workspace: opt-in, off by default** (Job hardening, above). A `--tmpfs` in the job options cannot hold the workspace: forgejo-runner mounts a per-job named volume at `/workspace/<owner>/<repo>`, which shadows a `tmpfs` at `/workspace` and collides with one at its own path, and that path differs per repo while the options are one string per runner. So the `tmpfs` sits one level down, under the executor's volume store. Default-on would break workflows that run today: the RAM comes on top of the memory cap (a 20 GB workspace cannot be RAM on a 4 GB VM), and a checkout that fits on disk now would fail with "no space left" over the size.

  The isolation that holds by default is the executor boundary, no capabilities, no new privileges, and the caps. Alternatives considered and not taken: user-namespace remapping in the executor (`--userns-remap`; Docker does not allow it with `network: host`, which is how jobs reach the internal network), a rootless executor (`docker:dind-rootless` still runs `--privileged` and needs its storage driver and networking re-proven live), and an image built to run unprivileged (a job's `container:` can already name one).
- **`--cap-drop=ALL` can break steps.** A step that changes file ownership as root (some `tar` extractions, `apt-get` through `sudo`) fails without `CHOWN`/`SETUID`. That is the cost of the default. The workaround is to fix the step, not to widen the sandbox. The one capability the sandbox ever adds back is `CHOWN`, and only with a job user set, for forgejo-runner's own `chown` of the workspace.
- **Per-repo hosts rest on a credential, and each such repo runs its own runner.** The proxy sees every job as the executor's one address, so a repo is told apart by the proxy credential its own runner hands its jobs, not by address. A job could pass its credential on (to a step, a log, an artefact); it is minted afresh at every runner start and opens only that repo's hosts. Each repo runner takes `capacity` jobs of its own, so several repos can run at once; the executor's caps still bound all of them together. Alternatives considered: a proxy port per repo (no secret: any job can point at another repo's port), a network or executor per repo (the executor is a privileged daemon each; too heavy per repo), and Forgejo's per-job token checked by a proxy helper (the pinned Squid image has no runtime for one, and a job still has to send it).
- **Artefact download has not been checked against a live Forgejo.** The runs view (Theme C) lists a mirror's runs and downloads a run's artefacts through `downloadArtifacts`. The forge API it calls (`actions/runs/<run>/artifacts`, `actions/artifacts/<id>/zip`) is the Gitea-compatible one.
- **Apple `container`** cannot host the runner at all: it has no Docker API.
- **The live checks are owed by hand, and the sandbox stays opt-in until they pass.** On Colima and on Docker Desktop:
  1. The proxy, the executor and the runner start, and a job runs green.
  2. A job running `curl` against an unlisted host fails, and the proxy log names the host.
  3. A job's token cannot read a second repo.
  4. With the time limit set to 1 minute (saved, then the forge stopped and started, and Host ▸ Runners reading “with the saved settings”), a `sleep 120` step is killed, and the reason is in the log. A job that allocates past its memory cap is killed rather than swapping.
  5. A workflow's `container.options` cannot widen the per-job flags.
  6. `actions/cache` works through the cache server.
  7. A host added for a repo in the allowlist editor is reachable from a job after the runner restarts, and removing it blocks it again.
  8. `downloadArtifacts` fetches a real run's artefacts from Forgejo (the API paths and the redirect).
  9. With **Run jobs as user id** set to 1001, `id -u` in a step prints 1001, `actions/checkout` and `setup-node` succeed, and a job whose `container.options` sets `--user 0` runs as root (the advisory case).
  10. With **Workspace in memory** set, `df` in a step shows the workspace on `tmpfs` inside the executor, a job writing past the size fails with "no space left", and the workspace is gone after the runner restarts.
  11. A job given `--read-only` by hand (a workflow cannot ask for it) fails at its first `uses:` step with "container rootfs is marked read-only", confirming why it is not offered.

## macOS host runner

A `runs-on: macos-*` job cannot run in a Linux container, so Theme D left it queued. The host runner
(Phase 119 Theme L) runs it **directly on this Mac**. That is a different trust model from the
[runner sandbox](#runner-sandbox), and this section says plainly what holds and what does not. The
dashboard's **macOS host runner** tile shows the same list.

**What isolates a host job instead of a container:**

- **A separate account.** Jobs run as `midnite-ci`: hidden, not an administrator, in its own group (not
  `staff`, which can read your home folder), with no password, no login shell and never a GUI session,
  so it never has a login keychain. It is created with `dscl`, not `sysadminctl`, because `sysadminctl`
  puts every new account in `staff`. Its home (`/private/var/midnite-ci`) is root-owned and read-only to it.
- **A fresh home per job.** Each job gets a new `HOME`, `TMPDIR` and workdir under
  `/private/var/midnite-ci/jobs`, deleted after the job.
- **A root supervisor that cleans up.** A LaunchDaemon (`io.bilo.midnite-git.host-runner`) runs each job
  through `forgejo-runner one-job` as the account (`sudo -u`, scrubbed environment). After every job,
  and on timeout, it kills **every process the account owns**, not just the job's process tree:
  Playwright starts its browsers detached and Electron's helpers re-parent to launchd, so a tree walk
  misses exactly the leftovers that matter. It also boots out the account's launchd domain and crontab,
  deletes the account's files in `/tmp`, `/var/tmp` and `/Users/Shared`, and empties its `/var/folders` cache.
- **Trusted repositories only.** A job runs only for a repository listed under **Settings ▸ Midnite Git ▸
  macOS host runner**, and only when the person who triggered it has write access. A pull request from
  a fork never runs here, **even after a maintainer approves it** on the forge; a run the forge has not
  approved yet waits. Anything the forge does not say (who triggered it, whether it is a fork) refuses
  the job. Refused jobs are listed on the dashboard.
- **No long-lived runner credential on the Mac.** For each approved job the app registers an *ephemeral*
  runner on that one repository and hands the supervisor a ticket with its credential and the job's
  handle (`one-job --handle`), so the runner takes that job and no other. The forge deletes an ephemeral
  runner after its one job. The admin token stays with the app.
- **Caps.** One job at a time (more would need one account per slot, since the clean-up kills the whole
  account). A wall-clock limit (60 minutes by default, set under the same settings), a CPU-time limit per
  process (`ulimit -t`), a process-count limit (`ulimit -u`) and `taskpolicy -c utility`, so a job yields
  to you. macOS has no cgroups: there is **no per-job memory or core cap**.
- **A read-only toolchain.** Tools come from a root-owned `proto` home (and Homebrew), with node linked
  into a GitHub-style tool cache so `actions/setup-node` finds it. A job cannot install into it. A
  `setup-*` action asking for a version that is not installed is a compatibility finding, with the
  admin command that installs it. Before handing a job over, the dispatcher reads that job's workflow at
  the run's commit (from `.forgejo/workflows`, `.gitea/workflows` or `.github/workflows`, the first that
  has it, as Forgejo does) and lists what is missing under **Missing tools** on the tile. A finding
  reports; it does not hold the job back.

**What does not hold, unlike the sandbox:**

- **No network isolation.** A host job has this Mac's whole network, LAN included. There is no proxy
  and no allowlist.
- **No filesystem isolation beyond file permissions.** A host job reads whatever any account can:
  `/Applications`, `/opt/homebrew`, world-readable files. Your files are closed to it only while your
  home folder grants nothing to other accounts (`chmod o-rwx "$HOME"`) and no external volume has
  **Ignore ownership on this volume** on. The dashboard checks both.
- **No VM boundary.** A local privilege escalation in macOS reaches the whole Mac.

**Setting it up.** Press **Generate setup steps** on the tile. The app writes the supervisor script and
the LaunchDaemon to `~/Midnite/Git/host-runner/staging/` for you to read, and lists the steps:
`brew install forgejo-runner` (the project publishes no macOS binaries; 12.8 or newer is needed for
`one-job --handle`), the `dscl` commands for the account, the toolchain, then `sudo install` of the
staged files (root-owned, so later edits to the staging copy change nothing) and `launchctl bootstrap`.
**The app runs none of these.** Every `sudo` step is yours to run. An uninstall list removes all of it.

**Another Mac** (a Mac mini, through [reachability](#threat-model-as-built)): the supervisor and steps
are the same; the URL the runner dials rides on each ticket. Set **Run jobs on another Mac** under
Settings ▸ Midnite Git ▸ macOS host runner to `user@host` (key-based SSH, set up by you) and tickets go
to that Mac's dispatch folder over SSH, carrying the URL reachability gives other machines. Empty, the
default, is this Mac. With reachability off there is no URL the other Mac can dial, so nothing is
handed over and the tile says why. Missing-tool findings are not read for another Mac's toolchain.

**Host jobs need Forgejo 16 or later, and the pinned image is 17.0.2.** The trust gate reads the run a
waiting job belongs to, and Forgejo's job listing (`GET /repos/{owner}/{repo}/actions/runners/jobs`) only
says so from 16 on (`run_id`, forgejo#12480; checked in the v17.0.2 source). The pin moved off the 15.0.12
LTS for that one field, straight to 17: 16.0 reached end of life on 2026-10-29, and Forgejo's upgrade
guide supports any Forgejo from 10.0 upwards moving to any later release directly, with no stop at 16. A forge that answers without `run_id` (an older forge this app adopted
rather than started, `owned: false`) still has each macOS job refused as **this Forgejo cannot say which
run** and listed on the tile. Every other endpoint the host runner uses was checked against 15.0.12's
source (on 17 they are covered by the owed live run below): the ephemeral `POST /repos/{owner}/{repo}/actions/runners` (201,
`{id, uuid, token}`), `actions/runs/{id}` (`event`, `is_fork_pull_request`, `need_approval`,
`approved_by`, `trigger_user`, `workflow_id`, `commit_sha`), `collaborators/{user}/permission` and
`raw/{path}?ref=`.

**Moving from 15 to 17 is one-way, so the database is copied first.** Forgejo migrates its database
when a newer release starts on it, and an older release cannot run on the result. Before the first start
on a new pin, while no container is running, the forge copies `db/` to
`backups/db-<previous tag>-<time>` under the forge root (0700) and keeps it; the app log and the
supervisor's status message name the path.
That copy is the way back: stop the forge, put it in place of `db/`, and run a build that pins the
release it came from. A forge root with a database but no `image.json` record (one started before
records existed) is copied too, as `db-unrecorded-<time>`. A failed copy stops the start, and a pin
older than the release that last ran on the root is refused before anything is pulled. Repositories and
LFS objects are not copied: the database is what a migration changes, and copying every repository would
double the forge on disk.

- **The live checks are owed by hand:**
  1. This repo's `gate-native` and one `e2e` shard run green on the host runner from a push to the local forge.
  2. A fork pull request's macOS job is refused and listed on the dashboard (the decision path is unit-tested).
  3. The 15.0.12 → 17.0.2 upgrade on real data: the forge starts, `backups/db-15.0.12-rootless-<time>`
     holds the old database, existing repositories, mirrors, LFS objects and the runner registration still
     work, and the app log names the backup.
  4. A timed-out job leaves no `midnite-ci` process, no job folder and nothing in its `/var/folders` cache.
  5. LAN mode: `forgejo-runner` trusts the local CA when the forge serves HTTPS.

## The supply-chain floor

Read this before you enable a runner on a repo that holds secrets. The sandbox limits what a malicious dependency can reach. These habits limit how one gets in:

- **Lockfile-only installs.** `pnpm install --frozen-lockfile`, `npm ci`, `yarn install --immutable`. An install that can rewrite the lockfile can pull a version nobody reviewed.
- **A minimum release age.** Do not take a version published in the last few days (`minimumReleaseAge` in pnpm 10.16+, Renovate's `minimumReleaseAge`). Most hijacked releases are caught and pulled within that window.
- **Actions pinned by SHA.** `uses: actions/checkout@<40-hex sha>`, never a tag. A tag can be moved, and this repo's own [`ci.yml`](../.github/workflows/ci.yml) pins every action this way.
- **`postinstall` is the attack vector.** Install scripts run with the job's token and network. Use `--ignore-scripts` or pnpm's `onlyBuiltDependencies` allowlist, and review any new package that wants a build step.
- **Secrets only where needed.** Map a secret to the one repo and the one workflow that uses it. The egress allowlist is what stops a leaked secret from leaving, so keep it short on any repo that has secrets.

## Failover

What to do when the forge you depend on goes away, and how to know your backup is good before that day.
The dashboard's **If a forge goes away** panel (Midnite Git ▸ Host) walks the same steps and has buttons for
the ones the app can do. Everything here works from the **mirrors** (`~/Midnite/Git/mirrors/<host>/<owner>/<repo>.git`,
a bare `--mirror` clone, with `<repo>.meta/` beside it holding issues, comments, pull requests, reviews and
releases as files). A mirror is on this Mac and needs no token to be read.

### Before: the drill

The restore drill proves a mirror opens. For every mirror on disk it clones the bare repo into a temp folder,
runs `git fsck` on the clone and the mirror, checks that every ref the manifest recorded still resolves to an
object, and verifies each metadata file against the manifest's checksums. Any one problem fails that mirror,
and the dashboard's **Restore drill** tile names it and says what failed. A refs-only mirror (no account for
its host, so no metadata) is checked on its git objects alone.

- **When**: `Settings ▸ Midnite Git ▸ Restore drill`: weekly, **monthly (default)** or off. It runs inside whichever
  app holds the mirror lease (Studio or Midnite Git), and **Run drill now** on the dashboard runs it on demand.
- **What it never does**: write to a mirror, or leave the temp clone behind.
- **Where the last result lives**: `drill.json` beside `mirrors.json`.

### Scenario 1 — "GitHub is down"

The forge is unreachable or your account is locked, but the tokens still exist.

1. **Check the mirrors are fresh.** The Mirrors tile shows the last run; a mirror holds every branch and tag as of
   then. A failed drill on a mirror means: restore from another copy before trusting it.
2. **Start the local forge** (Forge tile ▸ Start). One Forgejo per Mac, in a container, on `127.0.0.1`.
3. **Restore the mirror into it** (Restore… ▸ confirm). The repository is created in the local forge and the
   mirror's branches and tags are pushed to it.
4. **Re-create the issues you need** (Re-create issues… ▸ confirm), best effort — see *What a re-creation loses*.
5. **Work against the local forge.** The repo gets a second remote there; pushes go to both once GitHub is back
   (Theme F's dual-forge lists and mirror-on-push).

### Scenario 2 — "every token is burnt"

Credentials leaked, or the account is gone, so nothing may talk to the old host as you.

1. **Your mirrors need no token.** They are local bare repositories.
2. **Make a new, empty repository** on the host you want (a new GitHub account, GitLab, your own server) with **no
   README or licence**, and sign in to that host so `git push` works. On GitHub or a Forgejo host, tick **Create it
   for me** in the next step instead and the restore makes a private one.
3. **Restore the mirror into it** (Restore… ▸ paste the new URL ▸ confirm).
4. **Re-create the issues you need**, best effort.
5. **Point your clones at it**: `git remote set-url origin <new URL>`. Add the new host's account in Studio so the
   mirror refreshes from it, and rotate every credential that was exposed.

### How a restore pushes

The target must be an **empty** repository: the app runs `git ls-remote` first and refuses anything that already
has refs, so a restore can never rewrite a live repo. (Restoring *into* a live repo is a per-ref, lease-guarded
operation this version does not offer.) On GitHub (`gh repo create`) and any Forgejo or Gitea host (its
`/api/v1`), **Create it for me** makes the empty, private repository through the signed-in account for that host
before the push; elsewhere (GitLab, Bitbucket, Azure, a path on disk) you make the empty one and paste its URL. The
local forge's import creates its repo too.

| Target | Push | Why |
|---|---|---|
| A local path or `file://` URL (a USB disk) | `git push --mirror`: every ref, exactly | nothing reserves a ref there |
| Any other remote, and the local forge | `refs/heads/*` and `refs/tags/*` | GitHub, GitLab and Forgejo reserve `refs/pull/*` for their own pull requests and refuse it from a client; one refused ref fails the whole push |

Pull-request refs therefore stay in the mirror. The blast-radius confirm shows how many refs and how many bytes
are about to be pushed; the old host is never touched.

### What a re-creation loses

Issues and their comments are written back through the target forge's adapter (the local forge's adapter has issue
create, comment and state writes), oldest first, as the signed-in account. It only goes into a repository with **no
issues**, so a second run cannot duplicate. It is not a restore of the original, and the report says so every time:

- **Authors**: everything is created by the account used for the restore; the original author is named in the text.
- **Timestamps**: created and updated times are the restore time; the original date is in the text.
- **Issue bodies**: carried over below the header. The export reads each changed issue's detail for its body, so an
  issue a mirror exported before that (and has not changed since) still has none; refresh the mirror first.
- **Labels, milestones, assignees**: named in the header, not applied.
- **Pull requests, reviews and inline threads**: not re-created; they stay readable in `<repo>.meta/`.
- **Reactions, releases and assets, projects, wikis, webhooks, secrets, CI history**: not re-created.
- **Numbers**: the new remote numbers issues itself, so `#12` may become `#3`; the report's number map says which.

A mirror whose metadata no longer matches its manifest is not replayed at all: the report says what changed.

## Where it is wired

Catalog and release: the launcher lists Midnite Git as a suite app that runs in Studio; `apps/git/resources/icon.icns` puts it in the release bundle matrix; its deep links are `midnite://open?app=git[&view=git-host|git-mirrors|git-runners]`. See [`APPS.md`](APPS.md) for the layers and [`PRIVACY.md`](PRIVACY.md) for the egress list.
