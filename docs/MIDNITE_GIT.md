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
| 3. Local CI | `act` runs a repository's GitHub Actions workflows on your machine; a Forgejo Actions runner on the local forge runs them on push. Linux jobs only: a `macos-*` job stays queued. | A container runtime, plus `act` for the first |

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
| Runtime vault, `forge-host` namespace | Forgejo's `SECRET_KEY`, internal token and JWT secret. Generated once; a locked or unavailable vault stops the start rather than minting replacements. |
| Runtime vault, `forge-accounts` namespace | The local forge's API token, keyed like every other forge account. |

## Git LFS

`git clone --mirror` and `push --mirror` carry refs, never LFS objects, so Midnite Git handles them itself (Phase 119 Theme I).

- **The forge** starts with `LFS_START_SERVER=true` and its objects in `forge/data/lfs`, under the storage root. The LFS JWT secret is a fourth vault key beside `SECRET_KEY` (`forgejo.lfs-jwt-secret`), minted only when the vault says it is absent.
- **No quota by default.** `Settings ▸ Midnite Git ▸ Git LFS limits` takes an optional per-file cap (Forgejo's `LFS_MAX_FILE_SIZE`, applied when the forge next starts) and a per-repo cap (checked before a repo's LFS content is pushed to the forge). The Host dashboard shows a Git LFS tile with bytes per repo once a repo uses LFS or a cap is set.
- **Mirrors** run `git lfs fetch --all` after the ref fetch, only when the default branch has `filter=lfs` in a `.gitattributes`. The manifest records `lfsObjects` (OID to bytes) and verification checks them; a repo without LFS gets neither the call nor the manifest key.
- **Restore and import** run `git lfs push --all` to the new remote after the refs, and report any object the mirror never fetched by OID.
- **`git-lfs`** is an optional row in Setup (`brew install git-lfs`), needed only once a repo uses LFS; a mirror of an LFS repo without it is `degraded` and says so.

## Threat model, as built

- **Loopback only.** The forge publishes one port, bound to `127.0.0.1` (default 3939); the container runtime port refuses any other address. SSH is disabled.
- **Digest-pinned images.** The runtime port accepts only `registry/repo@sha256:…` references, so a re-pushed upstream tag cannot change what runs. The pin moves by PR.
- **No secrets on disk or in the renderer.** Keys live in the vault; the renderer is told a credential exists, never what it is.
- **Egress is registered.** `codeberg.org`, `code.forgejo.org`, `registry-1.docker.io`, `auth.docker.io` and `127.0.0.1` are in the egress registry under the `forge-host` owner, every call goes through `guardedFetch`, and `docs/PRIVACY.md` lists them.
- **Imports go in from the host side.** Forgejo's local-path migration stays off.
- **Not yet a sandbox (Theme E).** Runner jobs today reach the runtime's Docker socket, have full network egress and no resource caps; `act` bind-mounts the checkout read-write, so a step can modify the working tree. Ephemeral job containers, a default-deny egress allowlist and per-job tokens are Theme E, so treat the local CI as running code you already trust.

## Where it is wired

Catalog and release: the launcher lists Midnite Git as a suite app that runs in Studio; `apps/git/resources/icon.icns` puts it in the release bundle matrix; its deep links are `midnite://open?app=git[&view=git-host|git-mirrors|git-runners]`. See [`APPS.md`](APPS.md) for the layers and [`PRIVACY.md`](PRIVACY.md) for the egress list.
