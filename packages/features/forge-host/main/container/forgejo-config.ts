import { homedir } from 'node:os';
import { join } from 'node:path';

import type { ContainerSpec } from './container-runtime';
import type { ForgejoSecrets } from './forgejo-secrets';

/**
 * Forgejo, configured for one person on one Mac (Phase 119 Theme B).
 *
 * The whole configuration is passed as `FORGEJO__<section>__<KEY>` environment variables, which the
 * image's entrypoint folds into an `app.ini` *inside the container*. No `app.ini` is written on the
 * host: that file would carry `SECRET_KEY` in plaintext, and the container is started with `--rm`,
 * so the generated file goes when the container does. What persists on the host is data only, under
 * `~/Midnite/Git/forge/{data,repos,db}`, mounted as the image's `/var/lib/gitea`.
 */

export const DEFAULT_FORGE_ROOT_SEGMENTS = ['Midnite', 'Git', 'forge'] as const;
export const DEFAULT_FORGE_PORT = 3939;
export const FORGE_CONTAINER_NAME = 'midnite-forgejo';
export const FORGE_ADMIN_LOGIN = 'midnite';

/** The rootless image's data directory and HTTP port. */
const CONTAINER_DATA = '/var/lib/gitea';
const CONTAINER_HTTP_PORT = 3000;

export function defaultForgeRoot(home: string = homedir()): string {
  return join(home, ...DEFAULT_FORGE_ROOT_SEGMENTS);
}

/** The host directories that must exist (0700) before the container starts. */
export function forgeDirectories(root: string): string[] {
  return [root, join(root, 'data'), join(root, 'repos'), join(root, 'db')];
}

export const forgeUrl = (port: number): string => `http://127.0.0.1:${port}/`;

/** The forge's account key in the vault's `forge-accounts` namespace: the port's colon is written `~`, as the forge feature's account ids do. */
export const forgeAccountKey = (port: number, login: string = FORGE_ADMIN_LOGIN): string =>
  `forgejo:127.0.0.1~${port}:${login}`;

/** A dotted section name is spelled `_0X2E_` in Forgejo's environment-to-ini. */
const key = (section: string, name: string): string => `FORGEJO__${section.replaceAll('.', '_0X2E_')}__${name}`;

/** Git LFS on the forge (Phase 119 Theme I): its JWT secret, and the optional per-file size cap in bytes (absent or 0: no cap). */
export type ForgejoLfsConfig = { jwtSecret: string; maxFileBytes?: number | null };

/**
 * `[server] LFS_START_SERVER` is the switch; the objects live in `[lfs] PATH`, under `APP_DATA_PATH` and so
 * under the storage root that is mounted into the container. There is no per-repo quota by default: Forgejo
 * applies none unless `LFS_MAX_FILE_SIZE` (bytes per file) is set, which only an explicit cap does.
 */
export function forgejoLfsEnvironment(lfs: ForgejoLfsConfig): Record<string, string> {
  return {
    [key('server', 'LFS_START_SERVER')]: 'true',
    [key('server', 'LFS_JWT_SECRET')]: lfs.jwtSecret,
    [key('lfs', 'PATH')]: `${CONTAINER_DATA}/data/lfs`,
    ...(lfs.maxFileBytes && lfs.maxFileBytes > 0 ? { [key('server', 'LFS_MAX_FILE_SIZE')]: String(Math.floor(lfs.maxFileBytes)) } : {}),
  };
}

export function forgejoEnvironment(options: { port: number; secrets: ForgejoSecrets; lfs?: ForgejoLfsConfig }): Record<string, string> {
  const { port, secrets } = options;
  return {
    [key('security', 'INSTALL_LOCK')]: 'true',
    [key('security', 'SECRET_KEY')]: secrets.secretKey,
    [key('security', 'INTERNAL_TOKEN')]: secrets.internalToken,
    // A local path or loopback URL as a migration source stays refused (import goes in from the host side).
    [key('security', 'IMPORT_LOCAL_PATHS')]: 'false',
    [key('oauth2', 'JWT_SECRET')]: secrets.jwtSecret,
    // Inside the container Forgejo listens on every interface of the container's own network; the
    // only way in from the host is the publish below, which is bound to 127.0.0.1.
    [key('server', 'HTTP_ADDR')]: '0.0.0.0',
    [key('server', 'HTTP_PORT')]: String(CONTAINER_HTTP_PORT),
    [key('server', 'DOMAIN')]: '127.0.0.1',
    [key('server', 'ROOT_URL')]: forgeUrl(port),
    [key('server', 'DISABLE_SSH')]: 'true',
    [key('server', 'START_SSH_SERVER')]: 'false',
    [key('server', 'OFFLINE_MODE')]: 'true',
    [key('server', 'APP_DATA_PATH')]: `${CONTAINER_DATA}/data`,
    [key('repository', 'ROOT')]: `${CONTAINER_DATA}/repos`,
    [key('database', 'DB_TYPE')]: 'sqlite3',
    [key('database', 'PATH')]: `${CONTAINER_DATA}/db/forgejo.db`,
    [key('service', 'DISABLE_REGISTRATION')]: 'true',
    [key('service', 'REQUIRE_SIGNIN_VIEW')]: 'true',
    [key('migrations', 'ALLOW_LOCALNETWORKS')]: 'false',
    [key('cron.update_checker', 'ENABLED')]: 'false',
    // Actions on, and a bare `uses: actions/checkout@v4` resolves against GitHub: a repo's .github/workflows
    // run here unchanged (Theme D). The runner that executes them is `runner/`.
    [key('actions', 'ENABLED')]: 'true',
    [key('actions', 'DEFAULT_ACTIONS_URL')]: 'github',
    [key('log', 'MODE')]: 'console',
    [key('log', 'LEVEL')]: 'Info',
    ...(options.lfs ? forgejoLfsEnvironment(options.lfs) : {}),
  };
}

export function forgejoContainerSpec(options: {
  image: string;
  root: string;
  port: number;
  secrets: ForgejoSecrets;
  /**
   * LFS objects on a volume of their own (Theme J): mounted over the image's `data/lfs`, so Forgejo's `[lfs] PATH`
   * is unchanged. Absent: the objects stay under `root`, as before.
   */
  lfsHostPath?: string;
  lfs?: ForgejoLfsConfig;
}): ContainerSpec {
  return {
    name: FORGE_CONTAINER_NAME,
    image: options.image,
    ports: [{ host: '127.0.0.1', hostPort: options.port, containerPort: CONTAINER_HTTP_PORT }],
    mounts: [
      { hostPath: options.root, containerPath: CONTAINER_DATA },
      ...(options.lfsHostPath ? [{ hostPath: options.lfsHostPath, containerPath: `${CONTAINER_DATA}/data/lfs` }] : []),
    ],
    env: forgejoEnvironment({ port: options.port, secrets: options.secrets, lfs: options.lfs }),
  };
}
