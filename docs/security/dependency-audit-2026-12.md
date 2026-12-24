# Dependency audit, 2026-12-03

Security phase 1 ([#1613](https://github.com/bilo-io/midnite-studio/issues/1613)): a fresh
`pnpm audit` of the whole workspace, remediation of what had a compatible fix, and a re-justified
suppression list for the rest. The gate that enforces it is `node scripts/audit.mjs`
(`moon run root:audit`, CI job `gate-audit`). It fails on any high or critical advisory without an
unexpired entry in [`scripts/audit-suppressions.json`](../../scripts/audit-suppressions.json).

This file follows the [index rule](README.md): it lists only advisories that are **fixed** or
**accepted with a reason**. Every advisory below is already public (a GHSA id), and none is an
unremediated flaw in this repo's own code.

## Method

- `pnpm audit --json --audit-level=high` over `pnpm-lock.yaml` (2,013 resolved packages), the same
  call `scripts/audit.mjs` makes.
- Every high or critical advisory was traced to the dependency that pulls it in (`pnpm why -r`),
  then either fixed or accepted:
  - **Fixed** when a patched release sits inside the dependent's own declared range. The fix is a
    `pnpm.overrides` floor in the root `package.json`, and `pnpm install` regenerates the lockfile.
  - **Accepted** when the only fix is a semver-major of a runtime dependency or of the packaging
    toolchain, and the vulnerable code is not reachable with untrusted input in the shipped app.
    Accepted entries expire on **2027-03-31**, so the gate forces another look.
- A suppression whose advisory no longer appears is deleted. `audit.mjs` now prints a warning for
  one, so the list shrinks when fixes land instead of hiding them.

## Totals

| | Critical | High | Moderate | Low |
|---|---|---|---|---|
| Before (raw findings) | 18 | 63 | 66 | 7 |
| After (raw findings) | 16 | 51 | 63 | 7 |
| Suppressions | 49 → 39 | | | |

Of the 49 suppressions that expired on 2026-12-31: 21 were stale, 7 are now fixed, and 21 are
re-justified. 18 new tar advisories were added under the same justification.

## Fixed

All are transitive. Each floor stays inside the range the dependent already declares.

| Advisory | Package | Severity | CVSS | Was | Now | Reached through |
|---|---|---|---|---|---|---|
| GHSA-jqcg-44mw-7w3h | proxy-addr | critical | 9.1 | 2.0.7 | 2.0.8 | `@modelcontextprotocol/sdk` → express |
| GHSA-ghv9-86vm-4v8m | cross-spawn | critical | — | 7.0.6 | 7.1.2 | eslint (dev) |
| GHSA-27r3-jxmh-p828 | body-parser | high | 7.5 | 2.3.0 | 2.4.0 | `@modelcontextprotocol/sdk` → express |
| GHSA-xcx6-jx8p-x3h5 | @azure/msal-node | high | 7.5 | 5.6.0 | 7.2.4 | tedious → `@azure/identity` 4.13 → 4.14 |
| GHSA-37g9-w4hg-h9qr | ws | high | 7.5 | 8.21.3 | 8.23.1 | jsdom (test) |
| GHSA-2883-xcg3-v3hh | js-yaml | high | 7.5 | 4.3.1 | 4.3.2 | eslint (dev) |
| GHSA-qhr7-859c-m2p7, GHSA-6j4f-fj2g-mc7p | brace-expansion | high | 7.5 | 1.1.18, 2.1.4, 5.0.9 | 1.1.22, 2.1.8, 5.1.2 | eslint, typescript-eslint, electron-builder (dev) |
| GHSA-68fv-2mgg-jv7q | source-map-js | high | 7.5 | 1.2.1 | 1.3.0 | postcss (build) |
| GHSA-ph3c-p786-j4rp | tar | high | — | 7.5.22 | 7.5.24 | onnxruntime-node (install script) |

`@azure/msal-node` moves a major, but only because `@azure/identity` 4.14 (a minor inside
tedious's `^4.2.1`) declares it; nothing in this repo imports msal directly.

## Stale suppressions removed

These advisories no longer appear in the audit, mostly because the dependency moved on since the
suppression list was seeded in Phase 91 Theme I:

- **electron** (12): GHSA-532v-xpq5-8h95, GHSA-8337-3p73-46f4, GHSA-jjp3-mq3x-295m,
  GHSA-9wfr-w7mm-pc7f, GHSA-v3j7-r9gq-3gjw, GHSA-h7rp-cf8h-j98x, GHSA-9f4c-93c8-jc8g,
  GHSA-hq2x-r82h-9wj4, GHSA-gr2m-v5gq-v685, GHSA-j84w-jfhq-vhvj, GHSA-9qh4-3jw8-366w,
  GHSA-jr5w-w6x2-84p9. All are fixed by the move to Electron `^45.2.1` (#1100).
- **extract-zip** (2): GHSA-jmr9-qjv8-65gv, GHSA-7pqw-9j4j-h8q3.
- **tinypool** (2): GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr.
- **maplibre-gl** GHSA-jrc7-96c5-q579, **http-cache-semantics** GHSA-ch52-4w7c-c8xp,
  **braces** GHSA-vfj7-8cjw-p6xm, **@modelcontextprotocol/sdk** GHSA-6qxp-vccf-f47h,
  **zod** GHSA-mrhx-c7xc-m3w5.

## Accepted (won't fix in this pass)

| Package | Advisories | Why it is accepted | What fixes it |
|---|---|---|---|
| tar 6.2.1, 7.5.24 | 27 (path traversal, symlink escape and parser DoS in extraction) | tar runs only at install and build time. dugite's postinstall unpacks its pinned git build after a sha256 check. node-gyp, `@electron/rebuild` and electron-builder unpack Electron headers and our own app during `dist`. onnxruntime-node's install script fetches CUDA binaries on Linux only. No code in the shipped app calls tar, and no step hands it an untrusted archive. | tar 8, a major under every one of those dependents. Revisit with electron-builder 26. |
| next 16.3.2 | 7 (Image Optimization, `next/og`, Server Actions, `use cache`) | next is never run or bundled. It is in the lockfile only as an auto-installed peer of next-intl under `@bilo-io/shell`, and no workspace package imports it. A `pnpm.overrides` entry cannot move an auto-installed peer: tried, it only rewrote the peer range. | `@bilo-io/shell` resolving next ≥ 16.4.1. |
| sharp 0.34.5, 0.35.3 | 3 (libvips, libheif, librsvg decoders) | The flaws are reachable only by passing sharp an untrusted image. sharp 0.34 comes from `@huggingface/transformers` 3, which pins `^0.34`. The app uses transformers only for audio models (TTS, music generation). sharp 0.35.3 is a peer of next, which never runs. | transformers 4, a major of a runtime dependency. |
| app-builder-lib, builder-util-runtime (electron-builder 25) | 2 | Build time only: electron-builder packages our own app during `dist`. The shipped `electron-updater` already resolves the patched builder-util-runtime 9.7.0. The AppImage advisory applies only to Linux, which Studio does not ship. | electron-builder 26, a major of the packaging toolchain. It needs a verified `dist` run of every app. |

## Residual risk and deferred patches

- **electron-builder 25 → 26** clears the builder advisories and most of the tar 6 tree in one move.
  It is a packaging-toolchain major, so it gets its own change with a `desktop:dist` and launcher
  `dist` verification. **Done in #1922:** electron-builder 26.18 for the launcher and desktop,
  `@electron/rebuild` 4, and a scoped `dugite>tar` override to tar 8. Together they clear every tar,
  app-builder-lib and builder-util-runtime advisory, and their suppressions are gone.
- **`@huggingface/transformers` 3 → 4** clears sharp 0.34 and the tar 7 tree that comes through
  onnxruntime-node 1.21. It is a runtime major that touches the TTS and music-generation workers.
- **next** clears when `@bilo-io/shell` (repo `bilo-io/midnite-ui`) moves its next-intl peer onto a
  patched next.
- Every accepted entry expires on **2027-03-31**. Whoever renews one must re-check its reason
  against a fresh audit, not just move the date.
