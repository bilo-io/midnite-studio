/**
 * The container images the local forge runs, each pinned by digest (Phase 119 Theme B). Changed only
 * by a PR; the runtime verifies pulled content against the digest, so a re-pushed tag upstream
 * cannot change what runs here.
 *
 * Forgejo 15.0 is the current LTS line (supported until 2027-07-15; 17.x is the newer stable), so
 * the pin moves for security patches and not for features. The `-rootless` variant runs as an
 * unprivileged user and has no built-in SSH server, which suits a localhost, HTTP-only forge.
 * The digest is the multi-arch OCI index (linux/amd64, linux/arm64, linux/arm/v6) as served by
 * codeberg.org on 2026-12-01.
 *
 */
export type PinnedImage = {
  /** `registry/repo`, no tag. */
  repository: string;
  /** The human tag the digest was read from — informational only, never pulled by. */
  tag: string;
  digest: `sha256:${string}`;
};

export const FORGE_IMAGES = {
  forgejo: {
    repository: 'codeberg.org/forgejo/forgejo',
    tag: '15.0.12-rootless',
    digest: 'sha256:b670d7724274e1d5c7801b76017b7267e6e5432aa4fe8bed49f781d09476b9dd',
  },
  /**
   * The Forgejo Actions runner (Theme D). 13.x registers against Forgejo 15; the digest is the multi-arch OCI
   * index as served by code.forgejo.org on 2026-12-01. The images a job itself runs in are chosen by the
   * runner's labels (`runner/runner-config.ts`), pinned by digest there (Theme E).
   */
  runner: {
    repository: 'code.forgejo.org/forgejo/runner',
    tag: '13.2.2',
    digest: 'sha256:a8543a45fe62bebef0534d5c223cf485d3294e6dd2e42a82dbcbfd40c54a6a22',
  },
  /**
   * The job executor (Theme E): a nested Docker daemon the runner dials over TCP on a private network, so job
   * containers run inside it and the runner container carries no host runtime socket. Digest is the multi-arch
   * index as served by Docker Hub on 2026-12-01.
   */
  executor: {
    repository: 'docker.io/library/docker',
    tag: '28-dind',
    digest: 'sha256:2a232a42256f70d78e3cc5d2b5d6b3276710a0de0596c145f627ecfae90282ac',
  },
  /**
   * The runner's egress proxy (Theme E): Squid, the only container on the runner's internal network with a second
   * leg on the default bridge, so every job request leaves through its allowlist. Digest as served by Docker Hub on
   * 2026-12-02.
   */
  egressProxy: {
    repository: 'docker.io/ubuntu/squid',
    tag: '7.2-26.04_stable',
    digest: 'sha256:51e524f1b8c72b5ce15c288ba0b1618771cee09dc1a317b0dd7d81dc4f441312',
  },
} as const satisfies Record<string, PinnedImage>;

/** `repository@digest` — the only form the container runtime port accepts. */
export function imageReference(image: PinnedImage): string {
  return `${image.repository}@${image.digest}`;
}
