import { describe, expect, it } from 'vitest';

import type { ContainerExecResult } from './exec-port';
import { fakeExec, out, type ExecCall } from './fake-exec.test-helper';
import { fakeVault } from './fake-vault.test-helper';
import { FORGE_IMAGES, imageReference, type PinnedImage } from './forge-images';
import type { ForgejoImageRecord } from './forgejo-upgrade';
import { forgeAccountKey } from './forgejo-config';
import { createForgejoSupervisor, ForgejoStatusSchema, type ForgejoSupervisorOptions } from './forgejo-supervisor';

const TOKEN = 'a'.repeat(40);

/** The image record in memory, with every backup it was asked for. */
function fakeImages(record: ForgejoImageRecord | null = null) {
  const store = {
    record,
    /** Whether `db/forgejo.db` is already on the root. */
    database: false,
    backups: [] as string[],
    read: async () => store.record,
    hasDatabase: async () => store.database,
    write: async (_root: string, image: PinnedImage) => {
      store.record = { repository: image.repository, tag: image.tag, digest: image.digest, at: 'now' };
    },
    backup: async (_root: string, from: ForgejoImageRecord) => {
      store.backups.push(from.tag);
      return `/backups/${from.tag}`;
    },
  };
  return store;
}
const IMAGE = imageReference(FORGE_IMAGES.forgejo);

function dockerRules(over: Record<string, ContainerExecResult | ((c: ExecCall) => ContainerExecResult)> = {}) {
  let running = false;
  return {
    'docker version': out('29.8.2\n'),
    'docker info': out('29.8.2\n'),
    'docker pull': out(''),
    'docker inspect': () => (running ? out('running\n') : out('', 1, 'No such object')),
    'docker run': () => {
      running = true;
      return out('cid\n');
    },
    'docker stop': () => {
      running = false;
      return out('');
    },
    'docker logs': out('', 0, '2026/12/01 boot\n2026/12/01 [F] database is locked\n'),
    'docker exec midnite-forgejo forgejo admin user create': out('New user created\npassword: hunter2\n'),
    'docker exec midnite-forgejo forgejo admin user generate-access-token': out(`${TOKEN}\n`),
    ...over,
  };
}

function setup(
  rules: Record<string, ContainerExecResult | ((c: ExecCall) => ContainerExecResult)> = dockerRules(),
  over: Partial<ForgejoSupervisorOptions> = {},
) {
  const { exec, calls } = fakeExec(rules);
  const vault = fakeVault();
  const dirs: string[] = [];
  const lines: string[] = [];
  const states: string[] = [];
  let clock = 0;
  let healthAnswers = 0;
  const images = fakeImages();
  const supervisor = createForgejoSupervisor({
    exec,
    vault,
    images,
    root: '/home/me/Midnite/Git/forge',
    port: 3939,
    ensureDir: async (p) => {
      dirs.push(p);
    },
    fetch: async () => ({ status: ++healthAnswers >= 2 ? 200 : 503 }),
    sleep: async (ms) => {
      clock += ms;
    },
    now: () => clock,
    healthTimeoutMs: 10_000,
    healthIntervalMs: 1_000,
    log: (l) => lines.push(l),
    onStatus: (s) => states.push(s.state),
    ...over,
  });
  return { supervisor, calls, vault, dirs, lines, states, images };
}

const verbs = (calls: ExecCall[]) =>
  calls.filter((c) => c.command === 'docker' && !['version', 'info'].includes(c.args[0] ?? '')).map((c) => c.args.slice(0, 1).join(' '));

describe('Forgejo supervisor', () => {
  it('starts: keys, directories, pull by digest, run on loopback, health, admin token into the vault', async () => {
    const { supervisor, calls, vault, dirs, states } = setup();
    expect(await supervisor.start()).toEqual({ ok: true });

    expect(verbs(calls)).toEqual(['inspect', 'pull', 'inspect', 'run', 'exec', 'exec']);
    expect(calls.find((c) => c.args[0] === 'pull')?.args[1]).toBe(IMAGE);
    const run = calls.find((c) => c.args[0] === 'run')!;
    expect(run.args).toContain('127.0.0.1:3939:3000');
    expect(dirs).toEqual([
      '/home/me/Midnite/Git/forge',
      '/home/me/Midnite/Git/forge/data',
      '/home/me/Midnite/Git/forge/repos',
      '/home/me/Midnite/Git/forge/db',
    ]);
    expect(vault.entries.get(`forge-accounts:${forgeAccountKey(3939)}`)).toBe(TOKEN);
    expect(states).toEqual(['detecting', 'detecting', 'pulling', 'starting', 'bootstrapping', 'running']);
    const status = supervisor.status();
    expect(ForgejoStatusSchema.parse(status)).toMatchObject({ state: 'running', url: 'http://127.0.0.1:3939/', image: IMAGE });
    expect(status.runtime?.selected).toBe('docker');
  });

  it('never puts a secret or the token in an argument vector or a log line', async () => {
    const { supervisor, calls, vault, lines } = setup();
    await supervisor.start();
    const secrets = [...vault.entries.values()]; // 3 forge keys + the LFS JWT secret (Theme I) + the admin token
    expect(secrets.length).toBe(5);
    const argv = calls.map((c) => c.args.join(' ')).join('\n');
    for (const s of secrets) {
      expect(argv).not.toContain(s);
      expect(lines.join('\n')).not.toContain(s);
    }
    expect(lines.join('\n')).not.toContain('hunter2');
    expect(JSON.stringify(calls.find((c) => c.args[0] === 'run')?.options?.env)).toContain(
      vault.entries.get('forge-host:forgejo.secret-key'),
    );
  });

  it('starts the LFS server with its JWT secret from the vault', async () => {
    const { supervisor, calls, vault } = setup();
    await supervisor.start();
    const env = calls.find((c) => c.args[0] === 'run')?.options?.env as Record<string, string> | undefined;
    expect(env?.['FORGEJO__server__LFS_START_SERVER']).toBe('true');
    expect(env?.['FORGEJO__server__LFS_JWT_SECRET']).toBe(vault.entries.get('forge-host:forgejo.lfs-jwt-secret'));
    expect(env?.['FORGEJO__server__LFS_MAX_FILE_SIZE']).toBeUndefined();
  });

  it('skips the admin bootstrap once the account token is in the vault', async () => {
    const { supervisor, calls, vault } = setup();
    vault.entries.set(`forge-accounts:${forgeAccountKey(3939)}`, TOKEN);
    await supervisor.start();
    expect(calls.some((c) => c.args[0] === 'exec')).toBe(false);
  });

  it('carries on when the admin already exists but its token was lost', async () => {
    const { supervisor, vault } = setup(
      dockerRules({
        'docker exec midnite-forgejo forgejo admin user create': out('', 1, 'user already exists [name: midnite]'),
      }),
    );
    expect(await supervisor.start()).toEqual({ ok: true });
    expect(vault.entries.get(`forge-accounts:${forgeAccountKey(3939)}`)).toBe(TOKEN);
  });

  it('reports no runtime with the probes’ reasons, and pulls nothing', async () => {
    const { supervisor, calls } = setup({});
    const result = await supervisor.start();
    expect(result.ok).toBe(false);
    expect(supervisor.status().state).toBe('no-runtime');
    expect(supervisor.status().message).toContain('Docker is not installed');
    expect(calls.some((c) => c.args[0] === 'pull')).toBe(false);
  });

  it('stops at a locked vault before touching the runtime', async () => {
    const { exec, calls } = fakeExec(dockerRules());
    const supervisor = createForgejoSupervisor({
      exec,
      vault: fakeVault({ readFailure: 'locked' }),
      ensureDir: async () => undefined,
      fetch: async () => ({ status: 200 }),
    });
    expect((await supervisor.start()).ok).toBe(false);
    expect(supervisor.status().state).toBe('vault-unavailable');
    expect(calls.some((c) => ['pull', 'run'].includes(c.args[0] ?? ''))).toBe(false);
  });

  it('gives up on a forge that never turns healthy: stops it and shows the last log line', async () => {
    const { supervisor, calls } = setup(dockerRules(), { fetch: async () => ({ status: 503 }) });
    const result = await supervisor.start();
    expect(result.ok).toBe(false);
    expect(supervisor.status().state).toBe('failed');
    expect(supervisor.status().message).toContain('database is locked');
    expect(calls.some((c) => c.args[0] === 'stop')).toBe(true);
  });

  it('treats a fetch that throws as unhealthy, not as a crash', async () => {
    const { supervisor } = setup(dockerRules(), {
      fetch: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    expect((await supervisor.start()).ok).toBe(false);
    expect(supervisor.status().state).toBe('failed');
  });

  it('refuses a token the CLI did not print', async () => {
    const { supervisor, vault } = setup(
      dockerRules({ 'docker exec midnite-forgejo forgejo admin user generate-access-token': out('Error: nope\n') }),
    );
    expect((await supervisor.start()).ok).toBe(false);
    expect(vault.entries.has(`forge-accounts:${forgeAccountKey(3939)}`)).toBe(false);
  });

  it('stops, and serialises a stop issued mid-start behind it', async () => {
    const { supervisor, calls } = setup();
    const started = supervisor.start();
    const stopped = supervisor.stop();
    expect(await started).toEqual({ ok: true });
    expect(await stopped).toEqual({ ok: true });
    expect(supervisor.status()).toMatchObject({ state: 'stopped', url: null });
    expect(verbs(calls).slice(-2)).toEqual(['inspect', 'stop']);
  });

  it('a second start while running is a no-op', async () => {
    const { supervisor, calls } = setup();
    await supervisor.start();
    const before = calls.length;
    expect(await supervisor.start()).toEqual({ ok: true });
    expect(calls.length).toBe(before + 1);
  });

  it('checkHealth probes /api/healthz on loopback', async () => {
    const urls: string[] = [];
    const { supervisor } = setup(dockerRules(), {
      fetch: async (url) => {
        urls.push(url);
        return { status: 200 };
      },
    });
    expect(await supervisor.checkHealth()).toBe(true);
    expect(urls).toEqual(['http://127.0.0.1:3939/api/healthz']);
  });

  it('adopts a healthy forge another app started: no pull, no remove, not owned; release leaves it running', async () => {
    const rules = dockerRules({ 'docker inspect': out('running\n') });
    const { supervisor, calls, vault } = setup(rules, { fetch: async () => ({ status: 200 }) });
    vault.entries.set(`forge-accounts:${forgeAccountKey(3939)}`, TOKEN);
    expect(await supervisor.start()).toEqual({ ok: true });
    expect(verbs(calls)).toEqual(['inspect']);
    expect(supervisor.status()).toMatchObject({ state: 'running', owned: false, url: 'http://127.0.0.1:3939/' });
    await supervisor.release();
    expect(supervisor.status()).toMatchObject({ state: 'stopped', owned: false });
    expect(calls.some((c) => c.args[0] === 'stop')).toBe(false);
  });

  it('a forge it started is owned, and release does not forget it', async () => {
    const { supervisor } = setup();
    await supervisor.start();
    expect(supervisor.status()).toMatchObject({ owned: true, version: '16.0.7', port: 3939 });
    await supervisor.release();
    expect(supervisor.status().state).toBe('running');
  });

  it('quit waits for a start in flight, then stops the forge it started', async () => {
    const { supervisor, calls } = setup();
    const started = supervisor.start();
    const quit = supervisor.quit(true);
    await started;
    expect(await quit).toBe(true);
    expect(supervisor.status()).toMatchObject({ state: 'stopped', owned: false });
    expect(verbs(calls).at(-1)).toBe('stop');
  });

  it('quit in `always` leaves an owned forge running; quit releases an adopted one', async () => {
    const a = setup();
    await a.supervisor.start();
    expect(await a.supervisor.quit(false)).toBe(false);
    expect(a.supervisor.status().state).toBe('running');
    const b = setup(dockerRules({ 'docker inspect': out('running\n') }), { fetch: async () => ({ status: 200 }) });
    b.vault.entries.set(`forge-accounts:${forgeAccountKey(3939)}`, TOKEN);
    await b.supervisor.start();
    expect(await b.supervisor.quit(true)).toBe(false);
    expect(b.calls.some((c) => c.args[0] === 'stop')).toBe(false);
  });

  it('replace: false never removes a running container that is not answering', async () => {
    const { supervisor, calls } = setup(dockerRules({ 'docker inspect': out('running\n') }), { fetch: async () => ({ status: 503 }) });
    const result = await supervisor.start({ replace: false });
    expect(result.ok).toBe(false);
    expect(supervisor.status().message).toMatch(/left for that app/);
    expect(calls.some((c) => ['rm', 'run', 'pull'].includes(c.args[0] ?? ''))).toBe(false);
  });

  it('a failed image record does not take a healthy forge down', async () => {
    const { supervisor, images, lines } = setup();
    images.write = async () => {
      throw new Error('read-only');
    };
    expect(await supervisor.start()).toEqual({ ok: true });
    expect(supervisor.status().state).toBe('running');
    expect(lines.join('\n')).toContain('could not record the image: read-only');
  });

  describe('upgrades', () => {
    const old = (tag: string, digest = 'sha256:' + '0'.repeat(64)): ForgejoImageRecord => ({
      repository: 'codeberg.org/forgejo/forgejo',
      tag,
      digest,
      at: 'then',
    });

    it('records the image after a first start', async () => {
      const { supervisor, images } = setup();
      await supervisor.start();
      expect(images.record?.digest).toBe(FORGE_IMAGES.forgejo.digest);
      expect(images.backups).toEqual([]);
    });

    it('backs the database up before starting a newer pin, then records it', async () => {
      const { supervisor, images, states, calls } = setup();
      images.record = old('15.0.3-rootless');
      expect(await supervisor.start()).toEqual({ ok: true });
      expect(images.backups).toEqual(['15.0.3-rootless']);
      expect(states).toContain('backing-up');
      // The backup happens while nothing runs: before `run`.
      expect(states.indexOf('backing-up')).toBeLessThan(states.indexOf('bootstrapping'));
      expect(calls.some((c) => c.args[0] === 'run')).toBe(true);
      expect(images.record?.tag).toBe(FORGE_IMAGES.forgejo.tag);
    });

    it('backs up a Forgejo 15 database before the first start on the 16 pin, and says where', async () => {
      const { supervisor, images, calls } = setup();
      images.record = old('15.0.12-rootless', 'sha256:' + 'b'.repeat(64));
      const order: string[] = [];
      const backup = images.backup;
      images.backup = async (root, from) => {
        order.push(`backup ${calls.filter((c) => c.args[0] === 'run').length}`);
        return backup(root, from);
      };
      expect(await supervisor.start()).toEqual({ ok: true });
      // No container ran on the data before it was copied.
      expect(order).toEqual(['backup 0']);
      expect(images.backups).toEqual(['15.0.12-rootless']);
      expect(supervisor.status()).toMatchObject({ state: 'running', version: '16.0.7' });
      expect(supervisor.status().message).toBe(
        `Upgraded Forgejo 15.0.12-rootless → ${FORGE_IMAGES.forgejo.tag}; the previous database is kept at /backups/15.0.12-rootless.`,
      );
      expect(images.record?.tag).toBe(FORGE_IMAGES.forgejo.tag);
    });

    it('backs up a database that has no record, and not an empty root', async () => {
      const withData = setup();
      withData.images.database = true;
      expect(await withData.supervisor.start()).toEqual({ ok: true });
      expect(withData.images.backups).toEqual(['unrecorded']);

      const empty = setup();
      expect(await empty.supervisor.start()).toEqual({ ok: true });
      expect(empty.images.backups).toEqual([]);
      expect(empty.supervisor.status().message).toBeNull();
    });

    it('refuses a downgrade before pulling anything', async () => {
      const { supervisor, images, calls } = setup();
      images.record = old('17.0.1-rootless');
      const result = await supervisor.start();
      expect(result.ok).toBe(false);
      expect(supervisor.status().message).toMatch(/older than the 17\.0\.1-rootless/);
      expect(calls.some((c) => ['pull', 'run'].includes(c.args[0] ?? ''))).toBe(false);
      expect(images.backups).toEqual([]);
    });

    it('the same digest neither backs up nor rewrites the record', async () => {
      const { supervisor, images } = setup();
      images.record = old(FORGE_IMAGES.forgejo.tag, FORGE_IMAGES.forgejo.digest);
      await supervisor.start();
      expect(images.backups).toEqual([]);
      expect(images.record?.at).toBe('then');
    });

    it('a failed backup stops the start', async () => {
      const { supervisor, images, calls } = setup();
      images.record = old('15.0.3-rootless');
      images.backup = async () => {
        throw new Error('disk full');
      };
      expect((await supervisor.start()).ok).toBe(false);
      expect(supervisor.status().message).toContain('disk full');
      expect(calls.some((c) => c.args[0] === 'run')).toBe(false);
    });
  });
});

describe('Forgejo supervisor storage (Phase 119 Theme J)', () => {
  it('starts on the root the storage resolver gives, and mounts LFS on its own volume', async () => {
    const { supervisor, calls, dirs } = setup(dockerRules(), {
      resolveStorage: async () => ({ root: '/Volumes/Ext/Git/forge', lfs: '/Volumes/Big/lfs' }),
    });
    expect(await supervisor.start()).toEqual({ ok: true });
    expect(dirs).toEqual([
      '/Volumes/Ext/Git/forge',
      '/Volumes/Ext/Git/forge/data',
      '/Volumes/Ext/Git/forge/repos',
      '/Volumes/Ext/Git/forge/db',
      '/Volumes/Big/lfs',
    ]);
    const run = calls.find((c) => c.args[0] === 'run')!.args.join(' ');
    expect(run).toContain('/Volumes/Ext/Git/forge:/var/lib/gitea');
    expect(run).toContain('/Volumes/Big/lfs:/var/lib/gitea/data/lfs');
  });

  it('refuses to start on an offline volume: no directory, no container', async () => {
    const { supervisor, calls, dirs } = setup(dockerRules(), {
      resolveStorage: async () => {
        throw new Error('volume offline: /Volumes/Ext (forge)');
      },
    });
    const result = await supervisor.start();
    expect(result).toMatchObject({ ok: false, message: 'volume offline: /Volumes/Ext (forge)' });
    expect(dirs).toEqual([]);
    expect(calls.some((c) => c.args[0] === 'run' || c.args[0] === 'pull')).toBe(false);
    expect(supervisor.status()).toMatchObject({ state: 'failed', message: 'volume offline: /Volumes/Ext (forge)' });
  });
});

describe('Forgejo supervisor exposure (Phase 119 Theme K)', () => {
  const fakePlan = (over: Partial<import('../expose/expose-plan').ExposurePlan> = {}) => {
    const events: string[] = [];
    const plan: import('../expose/expose-plan').ExposurePlan = {
      mode: 'tailscale',
      exposure: { kind: 'tailscale', rootUrl: 'https://mac.ts.net:3939/', domain: 'mac.ts.net' },
      url: 'https://mac.ts.net:3939/',
      sshUrl: null,
      advice: [],
      activate: async () => {
        events.push('activate');
        return { ok: true };
      },
      deactivate: async () => {
        events.push('deactivate');
      },
      ...over,
    };
    return { plan, events };
  };

  it('with the setting off (no plan) is the loopback start, byte for byte', async () => {
    const plain = setup();
    await plain.supervisor.start();
    const off = setup(dockerRules(), { exposure: async () => ({ plan: null }) });
    await off.supervisor.start();
    const args = (c: ExecCall[]) => c.find((x) => x.args[0] === 'run')!.args;
    expect(args(off.calls)).toEqual(args(plain.calls));
    expect(off.supervisor.status()).toMatchObject({ url: 'http://127.0.0.1:3939/', message: null });
  });

  it('brings tailscale serve up after the forge is healthy, shows the tailnet URL, and takes it down on stop', async () => {
    const { plan, events } = fakePlan();
    const { supervisor, calls } = setup(dockerRules(), { exposure: async () => ({ plan }) });
    await supervisor.start();
    const run = calls.find((c) => c.args[0] === 'run')!;
    expect(run.args).toContain('127.0.0.1:3939:3000');
    expect(events).toEqual(['activate']);
    expect(supervisor.status().url).toBe('https://mac.ts.net:3939/');
    await supervisor.stop();
    expect(events).toEqual(['activate', 'deactivate']);
  });

  it('keeps the forge running here and says so when the exposure step fails', async () => {
    const { plan } = fakePlan({ activate: async () => ({ ok: false, kind: 'error', message: 'serve is not enabled' }) });
    const { supervisor } = setup(dockerRules(), { exposure: async () => ({ plan }) });
    expect(await supervisor.start()).toEqual({ ok: true });
    expect(supervisor.status()).toMatchObject({ state: 'running', url: 'http://127.0.0.1:3939/', message: 'serve is not enabled' });
  });

  it('starts loopback-only with a note when the requested exposure cannot come up', async () => {
    const { supervisor } = setup(dockerRules(), { exposure: async () => ({ plan: null, warning: 'Tailscale is not installed' }) });
    await supervisor.start();
    expect(supervisor.status()).toMatchObject({ state: 'running', url: 'http://127.0.0.1:3939/', message: 'Tailscale is not installed' });
  });

  it('publishes the LAN address (with the grant) and probes health through the plan', async () => {
    const probes: string[] = [];
    const { plan } = fakePlan({
      mode: 'lan',
      exposure: { kind: 'lan', rootUrl: 'https://mac.local:3939/', domain: 'mac.local', address: '192.168.1.20', tlsDir: '/home/me/Midnite/Git/forge/tls' },
      url: 'https://mac.local:3939/',
      health: {
        url: 'https://mac.local:3939/api/healthz',
        fetch: async (u) => {
          probes.push(u);
          return { status: 200 };
        },
      },
    });
    const { supervisor, calls } = setup(dockerRules(), { exposure: async () => ({ plan }) });
    await supervisor.start();
    const run = calls.find((c) => c.args[0] === 'run')!;
    expect(run.args).toContain('127.0.0.1:3939:3000');
    expect(run.args).toContain('192.168.1.20:3939:3000');
    expect(run.args).toContain('/home/me/Midnite/Git/forge/tls:/etc/midnite-tls');
    expect(probes.length).toBeGreaterThan(0);
    expect(supervisor.status().url).toBe('https://mac.local:3939/');
  });

  it('a resolver that throws degrades to loopback', async () => {
    const { supervisor } = setup(dockerRules(), {
      exposure: async () => {
        throw new Error('disk full');
      },
    });
    expect(await supervisor.start()).toEqual({ ok: true });
    expect(supervisor.status().message).toContain('disk full');
  });
});
