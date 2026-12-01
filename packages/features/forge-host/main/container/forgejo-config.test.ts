import { describe, expect, it } from 'vitest';

import {
  defaultForgeRoot,
  forgeAccountKey,
  forgeDirectories,
  forgejoContainerSpec,
  forgejoEnvironment,
} from './forgejo-config';

const secrets = { secretKey: 'sk', internalToken: 'it', jwtSecret: 'jwt' };

describe('Forgejo configuration', () => {
  it('lives under ~/Midnite/Git/forge with data, repos and db', () => {
    expect(defaultForgeRoot('/Users/me')).toBe('/Users/me/Midnite/Git/forge');
    expect(forgeDirectories('/r')).toEqual(['/r', '/r/data', '/r/repos', '/r/db']);
  });

  it('is configured for one person on one Mac', () => {
    const env = forgejoEnvironment({ port: 3939, secrets });
    expect(env).toMatchObject({
      FORGEJO__security__INSTALL_LOCK: 'true',
      FORGEJO__security__SECRET_KEY: 'sk',
      FORGEJO__security__INTERNAL_TOKEN: 'it',
      FORGEJO__oauth2__JWT_SECRET: 'jwt',
      FORGEJO__server__ROOT_URL: 'http://127.0.0.1:3939/',
      FORGEJO__server__DISABLE_SSH: 'true',
      FORGEJO__service__DISABLE_REGISTRATION: 'true',
      FORGEJO__database__DB_TYPE: 'sqlite3',
      FORGEJO__security__IMPORT_LOCAL_PATHS: 'false',
      FORGEJO__migrations__ALLOW_LOCALNETWORKS: 'false',
    });
    expect(env['FORGEJO__cron_0X2E_update_checker__ENABLED']).toBe('false');
  });

  it('publishes only on loopback and mounts the root as the image data directory', () => {
    const spec = forgejoContainerSpec({ image: 'x@sha256:y', root: '/r', port: 4000, secrets });
    expect(spec.ports).toEqual([{ host: '127.0.0.1', hostPort: 4000, containerPort: 3000 }]);
    expect(spec.mounts).toEqual([{ hostPath: '/r', containerPath: '/var/lib/gitea' }]);
  });

  it('turns the LFS server on under the storage root, with no quota unless a cap is set', () => {
    const base = forgejoEnvironment({ port: 3939, secrets });
    expect(Object.keys(base).some((k) => k.includes('LFS'))).toBe(false);
    const env = forgejoEnvironment({ port: 3939, secrets, lfs: { jwtSecret: 'lj' } });
    expect(env).toMatchObject({ FORGEJO__server__LFS_START_SERVER: 'true', FORGEJO__server__LFS_JWT_SECRET: 'lj', FORGEJO__lfs__PATH: '/var/lib/gitea/data/lfs' });
    expect(env['FORGEJO__server__LFS_MAX_FILE_SIZE']).toBeUndefined();
    expect(forgejoEnvironment({ port: 3939, secrets, lfs: { jwtSecret: 'lj', maxFileBytes: 0 } })['FORGEJO__server__LFS_MAX_FILE_SIZE']).toBeUndefined();
    expect(forgejoEnvironment({ port: 3939, secrets, lfs: { jwtSecret: 'lj', maxFileBytes: 2_000_000_000 } })['FORGEJO__server__LFS_MAX_FILE_SIZE']).toBe('2000000000');
    expect(forgejoContainerSpec({ image: 'x@sha256:y', root: '/r', port: 4000, secrets, lfs: { jwtSecret: 'lj' } }).env['FORGEJO__server__LFS_START_SERVER']).toBe('true');
  });

  it('keys the admin account like any other forge account', () => {
    expect(forgeAccountKey(3939)).toBe('forgejo:127.0.0.1~3939:midnite');
  });
});
