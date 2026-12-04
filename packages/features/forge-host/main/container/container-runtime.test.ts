import { describe, expect, it } from 'vitest';

import {
  containerRuntimeFor,
  createAppleContainerRuntime,
  createDockerCliRuntime,
  isDigestReference,
  parseAppleInspectStatus,
  validateSpec,
  type ContainerSpec,
} from './container-runtime';
import { fakeExec, out } from './fake-exec.test-helper';
import { FORGE_IMAGES, imageReference } from './forge-images';

const IMAGE = imageReference(FORGE_IMAGES.forgejo);

const spec = (over: Partial<ContainerSpec> = {}): ContainerSpec => ({
  name: 'midnite-forgejo',
  image: IMAGE,
  ports: [{ host: '127.0.0.1', hostPort: 3939, containerPort: 3000 }],
  mounts: [{ hostPath: '/Users/me/Midnite/Git/forge', containerPath: '/var/lib/gitea' }],
  env: { FORGEJO__security__SECRET_KEY: 'very-secret', FORGEJO__server__HTTP_PORT: '3000' },
  ...over,
});

describe('digest references', () => {
  it('accepts only registry/repo@sha256', () => {
    expect(isDigestReference(IMAGE)).toBe(true);
    expect(isDigestReference('codeberg.org/forgejo/forgejo:15')).toBe(false);
    expect(isDigestReference('codeberg.org/forgejo/forgejo:15@sha256:abc')).toBe(false);
    expect(isDigestReference(`${IMAGE} --privileged`)).toBe(false);
  });

  it('the pinned Forgejo image is a digest reference', () => {
    expect(FORGE_IMAGES.forgejo.digest).toMatch(/^sha256:[a-f0-9]{64}$/);
  });
});

describe('validateSpec', () => {
  it('passes a well-formed spec', () => expect(validateSpec(spec())).toBeNull());
  it('refuses a tag, a non-loopback bind, a bad env name and a mount with a colon', () => {
    expect(validateSpec(spec({ image: 'codeberg.org/forgejo/forgejo:15' }))).toContain('digest');
    expect(
      validateSpec(spec({ ports: [{ host: '0.0.0.0' as '127.0.0.1', hostPort: 3939, containerPort: 3000 }] })),
    ).toContain('127.0.0.1');
    expect(validateSpec(spec({ env: { 'A=B': 'x' } }))).toContain('environment');
    expect(validateSpec(spec({ mounts: [{ hostPath: '/a:/etc', containerPath: '/x' }] }))).toContain(':');
    expect(validateSpec(spec({ name: '--privileged' }))).toContain('name');
  });
});

describe('Docker CLI runtime', () => {
  it('runs detached, removed on stop, bound to loopback, with secrets only in the environment', async () => {
    const { exec, calls } = fakeExec({ 'docker run': out('cid\n') });
    const result = await createDockerCliRuntime(exec).run(spec());
    expect(result).toEqual({ ok: true });
    const call = calls[0]!;
    expect(call.args).toEqual([
      'run',
      '--detach',
      '--rm',
      '--name',
      'midnite-forgejo',
      '--publish',
      '127.0.0.1:3939:3000',
      '--volume',
      '/Users/me/Midnite/Git/forge:/var/lib/gitea',
      '--env',
      'FORGEJO__security__SECRET_KEY',
      '--env',
      'FORGEJO__server__HTTP_PORT',
      IMAGE,
    ]);
    expect(call.args.join(' ')).not.toContain('very-secret');
    expect(call.options?.env?.FORGEJO__security__SECRET_KEY).toBe('very-secret');
  });

  it('refuses to pull or run anything not pinned by digest, without spawning', async () => {
    const { exec, calls } = fakeExec({});
    const rt = createDockerCliRuntime(exec);
    expect((await rt.pull('codeberg.org/forgejo/forgejo:latest')).ok).toBe(false);
    expect((await rt.run(spec({ image: 'forgejo:latest' }))).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('pulls by digest with a long deadline', async () => {
    const { exec, calls } = fakeExec({ 'docker pull': out('') });
    expect(await createDockerCliRuntime(exec).pull(IMAGE)).toEqual({ ok: true });
    expect(calls[0]?.args).toEqual(['pull', IMAGE]);
    expect(calls[0]?.options?.timeoutMs).toBeGreaterThanOrEqual(10 * 60_000);
  });

  it('maps a failed command to an error envelope with stderr', async () => {
    const { exec } = fakeExec({ 'docker pull': out('', 1, 'manifest unknown') });
    const result = await createDockerCliRuntime(exec).pull(IMAGE);
    expect(result).toMatchObject({ ok: false, kind: 'error' });
    expect(result.ok === false && result.kind === 'error' && result.message).toContain('manifest unknown');
  });

  it('reads state and removes only a container that exists', async () => {
    const running = fakeExec({ 'docker inspect': out('running\n'), 'docker rm': out('') });
    expect(await createDockerCliRuntime(running.exec).state('x')).toBe('running');
    await createDockerCliRuntime(running.exec).remove('x');
    expect(running.calls.some((c) => c.args[0] === 'rm')).toBe(true);

    const absent = fakeExec({ 'docker inspect': out('', 1, 'No such object') });
    expect(await createDockerCliRuntime(absent.exec).remove('x')).toEqual({ ok: true });
    expect(absent.calls.some((c) => c.args[0] === 'rm')).toBe(false);
  });
});

describe('Apple container runtime', () => {
  it('uses its own verbs', async () => {
    const { exec, calls } = fakeExec({
      'container image pull': out(''),
      'container run': out(''),
      'container inspect': out('[{"status":"running"}]'),
      'container delete': out(''),
      'container logs': out('line\n'),
    });
    const rt = createAppleContainerRuntime(exec);
    await rt.pull(IMAGE);
    await rt.run(spec());
    await rt.remove('midnite-forgejo');
    expect(await rt.logs('midnite-forgejo', 10)).toBe('line\n');
    expect(calls.map((c) => [c.command, ...c.args.slice(0, 2)].join(' '))).toEqual([
      `container image pull`,
      'container run --detach',
      'container inspect midnite-forgejo',
      'container delete --force',
      'container logs -n',
    ]);
  });

  it('parses inspect output', () => {
    expect(parseAppleInspectStatus('[{"status":"running"}]')).toBe('running');
    expect(parseAppleInspectStatus('[{"status":"stopped"}]')).toBe('stopped');
    expect(parseAppleInspectStatus('[]')).toBe('absent');
    expect(parseAppleInspectStatus('not json')).toBe('absent');
  });

  it('containerRuntimeFor picks the CLI by kind', () => {
    const { exec } = fakeExec({});
    expect(containerRuntimeFor('apple-container', exec).kind).toBe('apple-container');
    expect(containerRuntimeFor('colima', exec).kind).toBe('colima');
    expect(containerRuntimeFor('docker', exec).kind).toBe('docker');
  });
});

describe('exposure guard (Phase 119 Theme K)', () => {
  const base = {
    name: 'midnite-forgejo',
    image: `codeberg.org/forgejo/forgejo@sha256:${'a'.repeat(64)}`,
    mounts: [],
    env: {},
  };
  it('still refuses any non-loopback binding by default', () => {
    expect(validateSpec({ ...base, ports: [{ host: '192.168.1.20', hostPort: 1, containerPort: 2, exposed: true }] })).toBe('ports must bind to 127.0.0.1');
    expect(validateSpec({ ...base, ports: [{ host: '0.0.0.0' as never, hostPort: 1, containerPort: 2 }] })).toBe('ports must bind to 127.0.0.1');
  });
  it('accepts an exposed binding only with a matching grant', () => {
    const port = { host: '192.168.1.20', hostPort: 3939, containerPort: 3000, exposed: true as const };
    expect(validateSpec({ ...base, ports: [port], exposure: { bindHosts: ['192.168.1.20'] } })).toBeNull();
    expect(validateSpec({ ...base, ports: [port], exposure: { bindHosts: ['10.0.0.1'] } })).toBe('ports must bind to 127.0.0.1');
  });
  it('never exposes a wildcard, loopback-alias or link-local address even when granted', () => {
    for (const host of ['0.0.0.0', '127.0.0.2', '169.254.1.1', '::', 'localhost', '192.168.01.1']) {
      const r = validateSpec({ ...base, ports: [{ host, hostPort: 1, containerPort: 2, exposed: true }], exposure: { bindHosts: [host] } });
      expect(r, host).not.toBeNull();
    }
  });
});

describe('sandbox fields (Phase 119 Theme E)', () => {
  const base: ContainerSpec = { name: 'x', image: imageReference(FORGE_IMAGES.executor), ports: [], mounts: [], env: {} };
  it('emits no new flag when no sandbox field is set', async () => {
    const { exec, calls } = fakeExec({ 'docker run': out('cid\n') });
    await createDockerCliRuntime(exec).run(base);
    expect(calls[0]!.args).toEqual(['run', '--detach', '--rm', '--name', 'x', base.image]);
  });
  it('emits each hardening flag, and :ro for a read-only mount', async () => {
    const { exec, calls } = fakeExec({ 'docker run': out('cid\n') });
    await createDockerCliRuntime(exec).run({
      ...base,
      mounts: [{ hostPath: '/h', containerPath: '/c', readOnly: true }],
      network: 'net',
      cpus: 2,
      memory: '4096m',
      noSwap: true,
      pidsLimit: 64,
      capDrop: ['ALL'],
      noNewPrivileges: true,
      readOnlyRootfs: true,
      tmpfs: [{ path: '/tmp', sizeMb: 64 }, { path: '/w', sizeMb: 512, exec: true }],
      privileged: true,
    });
    expect(calls[0]!.args.join(' ')).toBe(
      `run --detach --rm --name x --volume /h:/c:ro --network net --cpus 2 --memory 4096m --memory-swap 4096m --pids-limit 64 --cap-drop ALL --security-opt no-new-privileges --read-only --tmpfs /tmp:rw,size=64m --tmpfs /w:rw,exec,size=512m --privileged ${base.image}`,
    );
  });
  it('refuses malformed sandbox fields', () => {
    expect(validateSpec({ ...base, memory: '4 g' })).toMatch(/memory/);
    expect(validateSpec({ ...base, network: 'a b' })).toMatch(/network/);
    expect(validateSpec({ ...base, capDrop: ['all;rm'] })).toMatch(/capability/);
    expect(validateSpec({ ...base, cpus: 0 })).toMatch(/cpus/);
  });
  it('creates an internal network only when absent, and connects a container', async () => {
    const missing = fakeExec({ 'docker network inspect': out('', 1), 'docker network create': out('id'), 'docker network connect': out('') });
    const rt = createDockerCliRuntime(missing.exec);
    expect((await rt.ensureNetwork!('net', { internal: true })).ok).toBe(true);
    expect((await rt.connectNetwork!('net', 'proxy')).ok).toBe(true);
    expect(missing.calls.map((c) => c.args.join(' '))).toEqual(['network inspect net', 'network create --internal net', 'network connect net proxy']);
    const present = fakeExec({ 'docker network inspect': out('[]') });
    expect((await createDockerCliRuntime(present.exec).ensureNetwork!('net', { internal: true })).ok).toBe(true);
    expect(present.calls).toHaveLength(1);
  });
});

describe('removeNetwork (Phase 119 Theme E)', () => {
  it('removes a network that exists and treats an absent one as done', async () => {
    const present = fakeExec({ 'docker network inspect': out('[]'), 'docker network rm': out('net') });
    expect((await createDockerCliRuntime(present.exec).removeNetwork!('net')).ok).toBe(true);
    expect(present.calls.map((c) => c.args.join(' '))).toEqual(['network inspect net', 'network rm net']);
    const absent = fakeExec({ 'docker network inspect': out('', 1) });
    expect((await createDockerCliRuntime(absent.exec).removeNetwork!('net')).ok).toBe(true);
    expect(absent.calls).toHaveLength(1);
  });
});
