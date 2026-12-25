# Releasing Midnite Studio

Both `/midnite-release-prep` and `/midnite-release-complete` reference this file for the secrets a
real release needs. It did not exist before Phase 53 Theme H — the skills' own `⚠️` banners said so
and were the last thing to read this before it existed.

## The two-repo model, in one paragraph

This repo (`bilo-io/midnite-studio`) is private. Source tags (`vX.Y.Z`) live here; everything a user
touches — the public GitHub Release, the installers, the update feed, the changelog mirror, and the
issue tracker — lives in **[`bilo-io/midnite-apps`](https://github.com/bilo-io/midnite-apps)** under
the **namespaced** tag `midnite-studio/vX.Y.Z`. See `CLAUDE.md` and
Phase 53 for why, and
[`packages/shared/src/release.ts`](../packages/shared/src/release.ts) for the URLs every surface
reads.

## The first release has not happened yet — and the flow could not have cut it

Verified 2026-09-06 (Phase 53 Theme F), and each line is a command, so re-check rather than trust:

| Link in the chain | State | How to check |
|---|---|---|
| Source tags here | **0** | `git tag \| wc -l` |
| Releases in `midnite-apps` | **0** | `gh release list --repo bilo-io/midnite-apps` |
| `midnite-studio/version.json` | `"version": null` | `curl -fsSL https://raw.githubusercontent.com/bilo-io/midnite-apps/main/midnite-studio/version.json` |
| `midnite-studio/feed/` | `README.md` only | `gh api repos/bilo-io/midnite-apps/contents/midnite-studio/feed --jq '.[].name'` |
| `RELEASES_REPO_TOKEN` | **not created** | Settings ▸ Secrets ▸ Actions, in this repo |

**The pre-release failure mode, confirmed.** `install.sh` resolves the version with
`sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p'` — a pattern that matches only a
*quoted* string. The live feed's `"version": null` is unquoted, so `$version` comes back empty and
the script exits on `Midnite Studio has no published release yet.` before downloading anything. That
is the "before" the first release changes, and it is a property of the two files rather than of the
machine you run it on — the feed and the shipped `install.sh` above are the whole proof.

**A rehearsal of the flow planned the wrong version.** Running
`/midnite-release-prep`'s step 2 + 3 against this repo's real state — 799 commits, **0** tags, every
package `0.1.0` — falls back to the root commit, meets a `feat`, categorises as `minor`, and plans
**v0.2.0**. Phase 53 settled on **v0.1.0**: the first release ships what is already in the tree.
`/midnite-release-complete` fared no better — it reads `previousVersions` from "the last `v*` tag's
tree", and there is no such tree. Both skills now carry an explicit `previous = null` branch and
call [`planRelease`](../packages/shared/src/version.ts), which returns
`{ firstRelease, level, next, tags }` in one call so the case cannot be dropped again.

### What is left, and it needs a human

Nothing below is automatable from a session — each step is irreversible, cross-repo, or needs a
machine with no checkout of this repo:

1. **Create `RELEASES_REPO_TOKEN`** (see the table below). Until it exists `release.yml` cannot
   publish, and its `publish-feed` job is the one that fails *quietly* — the Release still looks
   published.
2. **Run `/midnite-release-prep`, review the branch, then `/midnite-release-complete`.** Expect
   `firstRelease: true`, `level: none`, no version bumps, and the single source tag `v0.1.0`.
3. **Confirm all four links flipped** — the tag here, the `midnite-studio/v0.1.0` Release with both
   the dmg and the zip, `version.json` rewritten to `0.1.0` by the receiving repo's
   `release-feed.yml`, and `feed/latest-mac.yml` committed *after* the Release.
4. **Install it as a stranger would**, on a machine with no checkout:
   `curl -fsSL https://raw.githubusercontent.com/bilo-io/midnite-apps/main/midnite-studio/install.sh | sh`
   — then check no Gatekeeper prompt, that `midnite` works on the CLI (and the deprecated `midnite-studio` alias still forwards to it), and that it launches
   under `env -i` with a bare `PATH`.
5. **Edit the receiving repo's `midnite-studio/README.md`** to drop its *"No public release yet."*
   banner (and, per *Still open* below, to state that builds are ad-hoc signed).

## Secrets

All six live in **this repo's** Settings ▸ Secrets and variables ▸ Actions — `release.yml` is what
reads them.

| Secret | Used for | Where it comes from |
|---|---|---|
| `RELEASES_REPO_TOKEN` | Cross-repo publish: attaching the dmg/zip/blockmap/manifest to `bilo-io/midnite-apps`, and committing `feed/latest-mac.yml` + the changelog mirror there. The default `GITHUB_TOKEN` is scoped to this repo only. | A **fine-grained PAT** ([github.com/settings/personal-access-tokens](https://github.com/settings/personal-access-tokens)) scoped to the single repo `bilo-io/midnite-apps`, with **Contents: Read and write** and nothing else. |
| `CSC_LINK` | The macOS code-signing certificate electron-builder imports. | Export a **Developer ID Application** certificate from Keychain Access as a `.p12`, then base64-encode it: `base64 -i cert.p12 | pbcopy`. The value is the base64 string, not a file path. |
| `CSC_KEY_PASSWORD` | The `.p12`'s export password. | Set when exporting the certificate above. |
| `APPLE_ID` | Notarization (`notarize.cjs`) — the Apple ID that owns the Developer ID cert. | The Apple Developer Program account's own sign-in email. |
| `APPLE_APP_SPECIFIC_PASSWORD` | Notarization — `notarize.cjs` cannot use the Apple ID's normal password. | Generate one at [appleid.apple.com](https://appleid.apple.com) ▸ Sign-In and Security ▸ App-Specific Passwords. |
| `APPLE_TEAM_ID` | Notarization — disambiguates which team the cert belongs to. | [developer.apple.com/account](https://developer.apple.com/account) ▸ Membership details. |

**A certificate is a purchase, not a task** — an Apple Developer Program membership, currently not
held. `notarize` in
[`electron-builder.yml`](../packages/desktop/electron-builder.yml) stays `false` **deliberately**
(Phase 91 Theme H settled the old ambiguity): the live notarisation path is
`afterSign: scripts/notarize.cjs`, which runs `@electron/notarize` only when `APPLE_ID`,
`APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` are all set and logs `skipped` otherwise, so
builder's own flag would notarise a second time. With no certificate, an ad-hoc-signed
`hardenedRuntime` build gets nothing from Gatekeeper, and `install.sh`'s `spctl --assess` check says
so in a warning. The five
Apple/CSC secrets stay unset, until one exists. Every build ships ad-hoc signed
(Studio's `afterpack.cjs` re-signs after electron-builder strips the signature copying `resources/`;
the launcher's own `apps/launcher/scripts/afterpack.cjs` does the same and fails the build if it
cannot — up to v0.0.3 the launcher had no such hook and shipped Electron's unsealed linker
signature, which its own installer refused), and
`manualInstall` — the curl-installer / `brew upgrade` route rather than the in-app updater's
"Restart to install" — is the permanent update path until then, not a placeholder for one.

## What a tag build publishes beyond Studio (Phase 113 Themes F1, E1, F2)

`release.yml`'s one macOS job runs `desktop:dist` and then `launcher:dist` (same signing/notarizing env), uploading the launcher as the separate artifact `launcher-mac-arm64` (dmg, zip, blockmaps and its own `latest-mac.yml`). A `plan` job lists **every** extracted app (`scripts/release-bundles.mjs --all` — every placement-map app with an `apps/<id>/moon.yml`, but Studio and the launcher; `apps/mobile`, the Expo companion, is no launcher app and never a bundle) and a `bundles` matrix on Ubuntu builds each one and packs it as the zip the launcher installs: the built `dist/`, an `icon.icns` and a `package.json` stamped with the release version. An app with no `resources/icon.icns` fails its bundle job.

Why every app and not the affected set: `catalog.json` is lockstep — the launcher rejects the whole file when one app's version differs from `runtimeVersion` — so a bundle left at an older tag's version could never be listed. Affected-only remains the rule for what a PR builds.

After Studio's `release` and `publish-feed`, the `publish-suite` job:

| Writes in `bilo-io/midnite-apps` | What |
|---|---|
| Release `midnite-launcher/vX.Y.Z` | launcher dmg/zip/blockmaps, its SBOM, `latest-mac.yml`, every `midnite-<app>-X.Y.Z-bundle.zip`, and its own `SHA256SUMS` over the dmg, the zips and the SBOM |
| `catalog.json` (repo root) | `scripts/build-catalog.mjs` over the uploaded files: one version everywhere, real sizes and SHA-256; Studio's entry points at its own release's zip |
| `midnite-launcher/feed/latest-mac.yml` | the launcher's `generic` updater feed (`apps/launcher/electron-builder.yml`) |
| `midnite-<id>/CHANGELOG.md` | the launcher's and every app's changelog except Studio's, mirrored from `apps/<id>/CHANGELOG.md` by `publish-feed-changelog.mjs --all` — created on an app's first release, every missing released section back-filled, a re-run changes nothing |
| `midnite-launcher/version.json` | **not this job** — midnite-apps' `release-feed.yml` writes it, and only for apps registered in its `apps.json`. Register `midnite-launcher` there once before the first suite release. |

## What the installer verifies (Phase 91 Theme H)

`release.yml`'s `assemble` job writes a **`SHA256SUMS`** (`<sha256>  <basename>` for every dmg, zip and
SBOM) for the Studio release and another for the launcher release, and each is uploaded with its own
release; `shasum -a 256 -c SHA256SUMS --ignore-missing` checks whatever was downloaded beside it. `install.sh` and the launcher's in-app install check the zip's
SHA-256 **before extracting it**, then `codesign --verify --deep --strict` on the extracted bundle
**before** swapping it in — a broken seal refuses. `spctl --assess` runs too, but **a Gatekeeper
rejection only warns**: every build is ad hoc signed until notarisation lands, Gatekeeper rejects
all of them, and v0.0.3's original refuse-unless-`*_ALLOW_UNSIGNED=1` gate turned away every
install. The quarantine strip still runs only for a bundle Gatekeeper accepted. Where the digest
comes from: `catalog.json`'s per-app `sha256` (already built from the uploaded files), then a
`sha256` field in `<app>/version.json`, which midnite-apps' `release-feed.yml` writes from the
digest GitHub records for each uploaded zip (bilo-io/midnite-apps#7; `workflow_dispatch` with a tag
re-derives one release's feed). A feed with no digest installs with a printed warning, so older
versions stay installable.

Three checks keep this working:

- **Before publishing** — `release.yml`'s "Check the installers would accept both zips" step runs
  [`scripts/verify-signature.mjs`](../scripts/verify-signature.mjs): each zip extracted with `ditto`
  and checked with `codesign --verify --deep --strict`, exactly as `install.sh` does.
- **On every PR** — `scripts/install-scripts.test.mjs` runs both installers' Gatekeeper block (with
  `spctl` stubbed to reject) and their cleanup trap (under `set -e` a `[ -e … ] &&` as its last line
  made every successful install exit 1), and `installer-mirror.yml` refuses a PR that edits
  `packages/website/public/install-studio.sh` before upstream has the same bytes.
- **After every release** — midnite-apps' `install-smoke.yml` installs each app's live release on a
  macOS runner with its own `install.sh` and fails unless the checksum was verified and the install
  exited 0.

Electron fuses
(`EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`, `NODE_OPTIONS` and `--inspect` off)
are flipped in `afterpack.cjs`; `RunAsNode` stays on for the terminal broker.

## The unsigned path is the one that runs today

`.github/workflows/release.yml`'s "Configure macOS code-signing" step writes `CSC_LINK` etc. into
`$GITHUB_ENV` **only when `CSC_LINK` is non-empty**, and sets `CSC_IDENTITY_AUTO_DISCOVERY=false`
otherwise. GitHub expands an unset secret to `""`, and electron-builder reads an empty `CSC_LINK` as
"a certificate to import" — it would die before `CSC_IDENTITY_AUTO_DISCOVERY` is ever consulted
without that guard. `ci.yml`'s `package` job runs the identical unsigned path on every push to
`main`, with none of the five secrets set — that is today's live proof the guard works, not a
one-time check to schedule separately.

## Signing mode is recorded, not just gated

[`verify-dist.mjs`](../packages/desktop/scripts/verify-dist.mjs) inspects the packaged bundle's
`codesign` output and logs which mode it shipped in (`unsigned (ad-hoc)` vs. `signed (Developer
ID)`). A signed build is additionally required to pass `spctl --assess` — Gatekeeper's own check,
which a signed-but-unnotarized build fails — so a mistyped secret can no longer produce a silently
unnotarized release. An unsigned build is never held to that bar; requiring it unconditionally would
fail every build's own verification today.

## A known sharp edge

[`afterpack.cjs`](../packages/desktop/scripts/afterpack.cjs) only `console.warn`s if the ad-hoc
`codesign` step it runs after electron-builder strips the original signature fails — it does not
throw. A failure there surfaces two steps later, at `verify-dist`'s `codesign --verify --deep
--strict`, with a proximate cause (a `codesign` verification failure) that does not point back at
where the signature actually went missing. Read the `afterpack` log, not just `verify-dist`'s, when
that gate fails.

## Ephemeral test releases (installer verification)

When verifying `install.sh` on other machines before an official release, an **ephemeral test release**
can be published without bumping versions or modifying `CHANGELOG.md`:

1. **Tag matches the working tree:** Electron-builder templates artifact names from `package.json`'s
   current version (`0.0.1`), so the git tag must be `v0.0.1` (matching the current version). Every
   package was dropped from `0.1.0` to `0.0.1` for exactly this reason: an ephemeral tag must never
   collide with `v0.1.0`, the real first release Phase 53 settled on.
2. **Publish via `/midnite-release-complete ephemeral`:** Tags HEAD and pushes to trigger
   `.github/workflows/release.yml`, publishing assets to `bilo-io/midnite-apps`. No PR is opened or merged to `main`.
3. **Verify installer on target machines:**
   ```sh
   curl -fsSL https://raw.githubusercontent.com/bilo-io/midnite-apps/main/midnite-studio/install.sh | sh
   ```
4. **Teardown when testing is complete:**
   ```sh
   # Delete the Release and tag from midnite-apps
   gh release delete midnite-studio/v0.0.1 --repo bilo-io/midnite-apps --yes --cleanup-tag

   # Reset version.json in midnite-apps
   gh api repos/bilo-io/midnite-apps/contents/midnite-studio/version.json \
     -X PUT -f message="chore: reset version.json after ephemeral test release" \
     -f content="$(echo -n '{"app":"midnite-studio","channel":"stable","version":null,"releasedAt":null,"notesUrl":null}' | base64)" \
     -f sha="$(gh api repos/bilo-io/midnite-apps/contents/midnite-studio/version.json --jq .sha)"

   # Delete tag in midnite-studio (local & remote)
   git tag -d v0.0.1
   git push origin :refs/tags/v0.0.1

   # The suite: the launcher release + bundles, and what publish-suite committed
   gh release delete midnite-launcher/v0.0.1 --repo bilo-io/midnite-apps --yes --cleanup-tag
   for f in catalog.json midnite-launcher/feed/latest-mac.yml midnite-launcher/version.json; do
     sha=$(gh api "repos/bilo-io/midnite-apps/contents/$f" --jq .sha 2>/dev/null) || continue
     gh api "repos/bilo-io/midnite-apps/contents/$f" -X DELETE \
       -f message="chore: remove $f after ephemeral test release" -f sha="$sha"
   done
   ```
   Without `catalog.json` the launcher falls back to `midnite-studio/version.json`.
5. **Other clones go stale, and the next ephemeral tag will reject on fetch.** Step 4 only deletes
   `v0.0.1` in the clone that runs it. Any other clone or worktree that had already fetched the old
   `v0.0.1` keeps its local ref pointing at the torn-down commit. Because the tag name is always
   `v0.0.1` (§1), the *next* ephemeral release recreates `v0.0.1` on a different commit and pushes
   it — and every other clone's next `git fetch` then fails with
   `! [rejected] v0.0.1 -> v0.0.1 (would clobber existing tag)`, git refusing to silently move a
   local tag ref out from under you. This is not a real conflict: it means that clone's local
   `v0.0.1` is simply stale. Fix it there (local-only — nothing to push, nothing to rewrite,
   never `--force`):
   ```sh
   git tag -d v0.0.1
   git fetch --tags
   ```

## Still open

The receiving repo's `midnite-studio/README.md` does not yet say plainly that builds are ad-hoc
signed and that `manualInstall` is the permanent (not provisional) update route — that edit lives in
`bilo-io/midnite-apps`, a separate repo from this one, and is left for a human pass alongside the
first real release (Phase 53 Theme F).

## Proving a release before publishing it — the dry run

`release.yml` also runs on `workflow_dispatch`, and a dispatch is a dry run unless told otherwise:

```sh
gh workflow run release.yml --ref main -f dry_run=true               # version from apps/launcher/package.json
gh workflow run release.yml --ref release/v0.0.6 -f dry_run=true -f version=0.0.6
```

It builds Studio, the launcher (both signature-verified) and every app bundle (including the Browser
Chromium-floor step), then builds `catalog.json` with the URLs it *would* have and runs it through the
launcher's own `parseCatalog` (`scripts/validate-catalog.mjs`). It publishes nothing: the Studio and
launcher releases and every checkout/commit/push to `bilo-io/midnite-apps` are skipped. Read the run
summary (packed bundles, the Browser floor outcome) and download `release-assembly` (`catalog.json`,
`SHA256SUMS`, `launcher/SHA256SUMS`, `summary.md`) and `dry-run-feed-preview` / `dry-run-suite-preview` (the files that would
have been committed).

The `meta` job asserts every `apps/*` and `packages/desktop` version equals the release version
(`node scripts/version-check.mjs --expect X.Y.Z`), and the `assemble` job runs before any publishing
job: a missed bump or a failed bundle stops the release before midnite-apps is touched. A bundle may
be absent from the catalog in exactly one case — the Browser bundle when its Chromium floor skips it
by design. A real publish from a dispatch (`-f dry_run=false`) is only accepted from the matching tag
ref, e.g. `gh workflow run release.yml --ref v0.0.6 -f dry_run=false`.
