import { describe, expect, it } from 'vitest';

import type { ArtifactManifest } from './artifact-quarantine';
import { artifactFileName, downloadRunArtifacts, type ArtifactHttp, type ArtifactHttpResponse } from './run-artifacts';

/** Run artefact download (Phase 119 Theme E) against a scripted forge: no network, no disk. */

const res = (status: number, body: unknown = null, extra: Partial<ArtifactHttpResponse> = {}): ArtifactHttpResponse => ({
  status,
  json: async () => body,
  bytes: async () => new TextEncoder().encode(typeof body === 'string' ? body : ''),
  ...extra,
});

function harness(routes: Record<string, ArtifactHttpResponse>) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const files = new Map<string, string>();
  const xattr: string[] = [];
  const http: ArtifactHttp = async (url, init) => {
    calls.push({ url, headers: init.headers });
    return routes[url] ?? res(404);
  };
  const deps = {
    baseUrl: 'http://127.0.0.1:3939/',
    token: 'admintoken',
    http,
    fs: {
      mkdir: async () => undefined,
      mkdtemp: async (prefix: string) => `${prefix}tmp`,
      writeBytes: async (p: string, b: Uint8Array) => {
        if (files.has(p)) throw new Error('EEXIST');
        files.set(p, new TextDecoder().decode(b));
      },
      rename: async (from: string, to: string) => {
        for (const [k, v] of [...files]) {
          if (!k.startsWith(`${from}/`)) continue;
          files.delete(k);
          files.set(`${to}${k.slice(from.length)}`, v);
        }
      },
      rmrf: async (p: string) => {
        for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k);
      },
    },
    quarantine: {
      platform: 'darwin',
      exec: async (_f: string, args: string[]) => (xattr.push(args[args.length - 1] as string), { code: 0 }),
      sha256File: async (p: string) => `sha:${files.get(p) ?? ''}`,
      writeFile: async (p: string, c: string) => void files.set(p, c),
      now: () => 0,
    },
  };
  return { calls, files, xattr, deps };
}

const API = 'http://127.0.0.1:3939/api/v1/repos/me/app/actions';
const input = { owner: 'me', repo: 'app', runId: 7, artifactsRoot: '/Users/me/Midnite/Git/artifacts' };

describe('downloadRunArtifacts', () => {
  it('saves each zip under <artifacts>/<run>/, quarantines it and writes the manifest', async () => {
    const h = harness({
      [`${API}/runs/7/artifacts`]: res(200, {
        artifacts: [
          { id: 3, name: 'dist', size_in_bytes: 4, expired: false },
          { id: 4, name: 'old', size_in_bytes: 4, expired: true },
          { id: 5, name: '../../.ssh/authorized_keys', size_in_bytes: 4 },
        ],
      }),
      [`${API}/artifacts/3/zip`]: res(302, null, { location: '/api/actions/signed/3?sig=x' }),
      'http://127.0.0.1:3939/api/actions/signed/3?sig=x': res(200, 'ZIP3'),
      [`${API}/artifacts/5/zip`]: res(200, 'ZIP5'),
    });
    const r = await downloadRunArtifacts(input, h.deps);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const dir = '/Users/me/Midnite/Git/artifacts/7';
    expect(r.value.dir).toBe(dir);
    expect(r.value.skippedExpired).toBe(1);
    expect([...h.files.keys()].sort()).toEqual([`${dir}/3-dist.zip`, `${dir}/5-_.._.ssh_authorized_keys.zip`, `${dir}/manifest.json`]);
    const tmp = '/Users/me/Midnite/Git/artifacts/.7-tmp';
    expect(h.xattr).toEqual([`${tmp}/3-dist.zip`, `${tmp}/5-_.._.ssh_authorized_keys.zip`]);
    const manifest = JSON.parse(h.files.get(`${dir}/manifest.json`) ?? '{}') as ArtifactManifest;
    expect(manifest.run).toBe('7');
    expect(manifest.files).toEqual([
      { name: '3-dist.zip', sha256: 'sha:ZIP3', quarantined: true },
      { name: '5-_.._.ssh_authorized_keys.zip', sha256: 'sha:ZIP5', quarantined: true },
    ]);
    // The token goes to the API, never to the redirect target.
    const signed = h.calls.find((c) => c.url.includes('/signed/'));
    expect(signed?.headers['Authorization']).toBeUndefined();
    expect(h.calls[0]?.headers['Authorization']).toBe('token admintoken');
  });

  it('refuses a redirect to another host', async () => {
    const h = harness({
      [`${API}/runs/7/artifacts`]: res(200, { artifacts: [{ id: 3, name: 'dist', size_in_bytes: 4 }] }),
      [`${API}/artifacts/3/zip`]: res(302, null, { location: 'https://evil.example/x' }),
    });
    const r = await downloadRunArtifacts(input, h.deps);
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/another host \(evil\.example\)/) });
    expect(h.calls.some((c) => c.url.startsWith('https://evil.example'))).toBe(false);
  });

  it('returns failures as envelopes: bad input, 404, oversize, a fetch that throws', async () => {
    const h = harness({});
    expect((await downloadRunArtifacts({ ...input, owner: '..' }, h.deps)).ok).toBe(false);
    expect((await downloadRunArtifacts({ ...input, repo: 'a/b' }, h.deps)).ok).toBe(false);
    expect((await downloadRunArtifacts({ ...input, runId: -1 }, h.deps)).ok).toBe(false);
    expect((await downloadRunArtifacts({ ...input, runId: 1.5 }, h.deps)).ok).toBe(false);
    expect(await downloadRunArtifacts(input, h.deps)).toMatchObject({ ok: false, message: expect.stringMatching(/no artefacts for run 7/) });

    const big = harness({ [`${API}/runs/7/artifacts`]: res(200, { artifacts: [{ id: 3, name: 'dist', size_in_bytes: 2 ** 40 }] }) });
    expect(await downloadRunArtifacts(input, big.deps)).toMatchObject({ ok: false, message: expect.stringMatching(/larger than/) });
    expect(big.files.size).toBe(0);

    const lying = harness({
      [`${API}/runs/7/artifacts`]: res(200, { artifacts: [{ id: 3, name: 'dist', size_in_bytes: 1 }] }),
      [`${API}/artifacts/3/zip`]: res(200, 'more than ten bytes'),
    });
    expect(await downloadRunArtifacts(input, { ...lying.deps, maxBytes: 10 })).toMatchObject({ ok: false, message: expect.stringMatching(/larger than/) });

    const throwing = harness({});
    const r = await downloadRunArtifacts(input, {
      ...throwing.deps,
      http: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/ECONNREFUSED/) });
  });

  it('keeps nothing when a file could not be quarantined on a Mac, and replaces an earlier download whole', async () => {
    const routes = {
      [`${API}/runs/7/artifacts`]: res(200, { artifacts: [{ id: 3, name: 'dist' }] }),
      [`${API}/artifacts/3/zip`]: res(200, 'ZIP3'),
    };
    const h = harness(routes);
    h.files.set('/Users/me/Midnite/Git/artifacts/7/1-stale.zip', 'OLD');
    const refused = await downloadRunArtifacts(input, { ...h.deps, quarantine: { ...h.deps.quarantine, exec: async () => ({ code: 1 }) } });
    expect(refused).toMatchObject({ ok: false, message: expect.stringMatching(/Could not quarantine 3-dist\.zip/) });
    expect([...h.files.keys()]).toEqual(['/Users/me/Midnite/Git/artifacts/7/1-stale.zip']);
    expect((await downloadRunArtifacts(input, h.deps)).ok).toBe(true);
    expect([...h.files.keys()].sort()).toEqual(['/Users/me/Midnite/Git/artifacts/7/3-dist.zip', '/Users/me/Midnite/Git/artifacts/7/manifest.json']);
  });

  it('holds a run to its total cap and refuses a second download of the same run at once', async () => {
    const h = harness({
      [`${API}/runs/7/artifacts`]: res(200, { artifacts: [{ id: 3, name: 'a' }, { id: 4, name: 'b' }] }),
      [`${API}/artifacts/3/zip`]: res(200, '123456'),
      [`${API}/artifacts/4/zip`]: res(200, '123456'),
    });
    expect(await downloadRunArtifacts(input, { ...h.deps, maxRunBytes: 10 })).toMatchObject({ ok: false, message: expect.stringMatching(/"b" failed: larger than/) });
    expect(h.files.size).toBe(0);
    const [a, b] = await Promise.all([downloadRunArtifacts(input, h.deps), downloadRunArtifacts(input, h.deps)]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect(a.ok ? b : a).toMatchObject({ message: expect.stringMatching(/already downloading/) });
  });

  it('passes the cap to the transport', async () => {
    const caps: (number | undefined)[] = [];
    const h = harness({});
    await downloadRunArtifacts(input, {
      ...h.deps,
      maxBytes: 1000,
      http: async (url, init) => {
        caps.push(init.maxBytes);
        return url.endsWith('/artifacts') ? res(200, { artifacts: [{ id: 3, name: 'a' }] }) : res(200, 'Z');
      },
    });
    expect(caps).toEqual([4 * 1024 ** 2, 1000]);
  });

  it('names files as one safe segment', () => {
    expect(artifactFileName(1, 'build output')).toBe('1-build_output.zip');
    expect(artifactFileName(2, '..')).toBe('2-artifact.zip');
    expect(artifactFileName(3, '')).toBe('3-artifact.zip');
    expect(artifactFileName(4, 'a/b\\c\0d')).toBe('4-a_b_c_d.zip');
    expect(artifactFileName(5, 'x'.repeat(500))).toHaveLength('5-'.length + 180 + '.zip'.length);
  });
});
