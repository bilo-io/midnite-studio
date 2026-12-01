import { describe, expect, it } from 'vitest';

import { validateSpec } from './container-runtime';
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

describe('Git over SSH (Phase 119 Theme K.4)', () => {
  const lan = { kind: 'lan', rootUrl: 'https://m.local:3939/', domain: 'm.local', address: '192.168.1.20', tlsDir: '/t', ssh: { hostPort: 3940 } } as const;

  it('stays disabled with no exposure, and with exposure but no ssh', () => {
    expect(forgejoEnvironment({ port: 3939, secrets })['FORGEJO__server__DISABLE_SSH']).toBe('true');
    expect(forgejoEnvironment({ port: 3939, secrets, exposure: { ...lan, ssh: undefined } })['FORGEJO__server__DISABLE_SSH']).toBe('true');
    expect(forgejoContainerSpec({ image: 'x', root: '/r', port: 3939, secrets }).ports).toHaveLength(1);
  });

  it('with ssh, turns the built-in server on at a non-22 port and publishes it beside HTTPS', () => {
    const env = forgejoEnvironment({ port: 3939, secrets, exposure: lan });
    expect(env).toMatchObject({ FORGEJO__server__DISABLE_SSH: 'false', FORGEJO__server__START_SSH_SERVER: 'true', FORGEJO__server__SSH_PORT: '3940', FORGEJO__server__SSH_DOMAIN: 'm.local' });
    const spec = forgejoContainerSpec({ image: 'registry.x/y@sha256:' + 'a'.repeat(64), root: '/r', port: 3939, secrets, exposure: lan });
    expect(spec.ports.map((p) => `${p.host}:${p.hostPort}:${p.containerPort}`)).toEqual(['127.0.0.1:3939:3000', '127.0.0.1:3940:2222', '192.168.1.20:3939:3000', '192.168.1.20:3940:2222']);
    expect(validateSpec(spec)).toBeNull();
  });

  it('tailscale publishes the SSH port on loopback only', () => {
    const ts = { kind: 'tailscale', rootUrl: 'https://m.ts.net:3939/', domain: 'm.ts.net', ssh: { hostPort: 3940 } } as const;
    const spec = forgejoContainerSpec({ image: 'registry.x/y@sha256:' + 'a'.repeat(64), root: '/r', port: 3939, secrets, exposure: ts });
    expect(spec.ports.every((p) => p.host === '127.0.0.1')).toBe(true);
  });
});

describe('exposure (Phase 119 Theme K)', () => {
  const lan = { kind: 'lan' as const, rootUrl: 'https://mac.local:3939/', domain: 'mac.local', address: '192.168.1.20', tlsDir: '/r/tls' };
  const tailnet = { kind: 'tailscale' as const, rootUrl: 'https://mac.ts.net/', domain: 'mac.ts.net' };

  it('with no exposure is exactly the loopback configuration', () => {
    const plain = forgejoContainerSpec({ image: 'x@sha256:y', root: '/r', port: 4000, secrets });
    const off = forgejoContainerSpec({ image: 'x@sha256:y', root: '/r', port: 4000, secrets, exposure: undefined });
    expect(off).toEqual(plain);
    expect('exposure' in plain).toBe(false);
    expect(plain.env['FORGEJO__server__PROTOCOL']).toBeUndefined();
    expect(plain.env['FORGEJO__server__DOMAIN']).toBe('127.0.0.1');
    expect(plain.env['FORGEJO__server__DISABLE_SSH']).toBe('true');
  });

  it('tailscale changes the public URL only: still loopback-published, no TLS in the container', () => {
    const spec = forgejoContainerSpec({ image: 'x@sha256:y', root: '/r', port: 4000, secrets, exposure: tailnet });
    expect(spec.ports).toEqual([{ host: '127.0.0.1', hostPort: 4000, containerPort: 3000 }]);
    expect(spec.exposure).toBeUndefined();
    expect(spec.env['FORGEJO__server__ROOT_URL']).toBe('https://mac.ts.net/');
    expect(spec.env['FORGEJO__server__DOMAIN']).toBe('mac.ts.net');
    expect(spec.env['FORGEJO__server__PROTOCOL']).toBeUndefined();
  });

  it('lan publishes on the one chosen address with HTTPS from the mounted certificate, and carries the grant', () => {
    const image = `codeberg.org/forgejo/forgejo@sha256:${'a'.repeat(64)}`;
    const spec = forgejoContainerSpec({ image, root: '/r', port: 4000, secrets, exposure: lan });
    expect(spec.ports).toEqual([
      { host: '127.0.0.1', hostPort: 4000, containerPort: 3000 },
      { host: '192.168.1.20', hostPort: 4000, containerPort: 3000, exposed: true },
    ]);
    expect(spec.mounts).toContainEqual({ hostPath: '/r/tls', containerPath: '/etc/midnite-tls' });
    expect(spec.exposure).toEqual({ bindHosts: ['192.168.1.20'] });
    expect(spec.env).toMatchObject({
      FORGEJO__server__PROTOCOL: 'https',
      FORGEJO__server__CERT_FILE: '/etc/midnite-tls/server.pem',
      FORGEJO__server__KEY_FILE: '/etc/midnite-tls/server.key',
      FORGEJO__server__ROOT_URL: 'https://mac.local:3939/',
    });
    expect(validateSpec(spec)).toBeNull();
  });

  it('registration stays off and sign-in required in every mode', () => {
    for (const exposure of [undefined, tailnet, lan]) {
      const env = forgejoEnvironment({ port: 1, secrets, exposure });
      expect(env['FORGEJO__service__DISABLE_REGISTRATION']).toBe('true');
      expect(env['FORGEJO__service__REQUIRE_SIGNIN_VIEW']).toBe('true');
    }
  });
});
