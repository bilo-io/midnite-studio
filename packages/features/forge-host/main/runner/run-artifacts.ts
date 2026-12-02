import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { guardedFetch } from '@midnite/studio-runtime';
import { failure, ok, type GitOpResult } from '@midnite/studio-shared';

import type { ContainerExec } from '../container/exec-port';
import { artifactRunDir, quarantineRunArtifacts, type ArtifactManifest, type ArtifactQuarantineDeps } from './artifact-quarantine';

/**
 * Downloading a run's artefacts from the local forge (Phase 119 Theme E). Every artefact lands as its zip, never
 * extracted, in `<artifacts>/<run>/`, then the whole folder is quarantined (`com.apple.quarantine` on each file and a
 * SHA-256 `manifest.json`). A workflow names its artefacts, so a name is never trusted as a path: each file is
 * `<id>-<name with anything but [A-Za-z0-9._-] replaced>.zip`. Every failure comes back as a `GitOpResult`; nothing
 * here throws to its caller.
 *
 * The forge API used is the Gitea-compatible one (`actions/runs/<run>/artifacts`, `actions/artifacts/<id>/zip`). A
 * forge that does not serve it answers 404, which comes back as a plain failure. Not yet checked against a live
 * Forgejo: that check is owed with the runner's other live checks.
 */

export type ArtifactHttpResponse = { status: number; location?: string | null; json(): Promise<unknown>; bytes?(): Promise<Uint8Array> };
export type ArtifactHttp = (
  url: string,
  init: { method: string; headers: Record<string, string>; signal: AbortSignal },
) => Promise<ArtifactHttpResponse>;

export type RunArtifactsDeps = {
  baseUrl: string;
  token: string;
  http?: ArtifactHttp;
  mkdir?: (path: string) => Promise<void>;
  writeBytes?: (path: string, bytes: Uint8Array) => Promise<void>;
  quarantine: ArtifactQuarantineDeps;
  /** Largest single artefact accepted. Default 1 GiB. */
  maxBytes?: number;
};

export type RunArtifactsResult = { dir: string; manifest: ArtifactManifest; skippedExpired: number };

const SEGMENT = /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;
const MAX_ARTIFACTS = 100;
const DEFAULT_MAX_BYTES = 1024 ** 3;
const TIMEOUT_MS = 10 * 60_000;

/** The file an artefact is saved as: one safe path segment, unique by the forge's id. */
export function artifactFileName(id: number, name: string): string {
  const safe = name
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/^[.-]+/, '')
    .slice(0, 180);
  return `${id}-${safe === '' ? 'artifact' : safe}.zip`;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** guardedFetch without following redirects, so the token never goes to a host the forge redirects to. */
const defaultHttp: ArtifactHttp = async (url, init) => {
  const r = await guardedFetch('forge-host', url, { ...init, redirect: 'manual' });
  return { status: r.status, location: r.headers.get('location'), json: () => r.json() as Promise<unknown>, bytes: async () => new Uint8Array(await r.arrayBuffer()) };
};

export async function downloadRunArtifacts(
  input: { owner: string; repo: string; runId: number; artifactsRoot: string },
  deps: RunArtifactsDeps,
): Promise<GitOpResult<RunArtifactsResult>> {
  const { owner, repo, runId } = input;
  if (!SEGMENT.test(owner) || !SEGMENT.test(repo)) return failure('Invalid repository.');
  if (!Number.isSafeInteger(runId) || runId <= 0) return failure('Invalid run.');
  const dir = artifactRunDir(input.artifactsRoot, String(runId));
  if (dir === null) return failure('Invalid run.');
  const http = deps.http ?? defaultHttp;
  const maxBytes = deps.maxBytes ?? DEFAULT_MAX_BYTES;
  const base = new URL(deps.baseUrl.endsWith('/') ? deps.baseUrl : `${deps.baseUrl}/`);
  const auth = { Authorization: `token ${deps.token}` };

  try {
    const list = await http(new URL(`api/v1/repos/${owner}/${repo}/actions/runs/${runId}/artifacts`, base).href, {
      method: 'GET',
      headers: { ...auth, Accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    });
    if (list.status === 404) return failure(`The forge has no artefacts for run ${runId} of ${owner}/${repo}, or does not serve them over its API.`);
    if (list.status !== 200) return failure(`Listing the run's artefacts failed (HTTP ${list.status}).`);
    const body = await list.json().catch(() => null);
    const items = isRecord(body) && Array.isArray(body['artifacts']) ? (body['artifacts'] as unknown[]) : [];
    if (items.length > MAX_ARTIFACTS) return failure(`The run has ${items.length} artefacts; at most ${MAX_ARTIFACTS} are downloaded.`);

    const wanted: { id: number; name: string; file: string }[] = [];
    let skippedExpired = 0;
    for (const item of items) {
      if (!isRecord(item) || typeof item['id'] !== 'number' || !Number.isSafeInteger(item['id']) || item['id'] <= 0) continue;
      if (item['expired'] === true) {
        skippedExpired += 1;
        continue;
      }
      const name = typeof item['name'] === 'string' ? item['name'] : '';
      const size = typeof item['size_in_bytes'] === 'number' ? item['size_in_bytes'] : 0;
      if (size > maxBytes) return failure(`The artefact "${name}" is larger than the ${Math.round(maxBytes / 1024 ** 2)} MB cap.`);
      wanted.push({ id: item['id'], name, file: artifactFileName(item['id'], name) });
    }

    await (deps.mkdir ?? ((p) => mkdir(p, { recursive: true, mode: 0o700 }).then(() => undefined)))(dir);
    const writeBytes = deps.writeBytes ?? ((p, b) => writeFile(p, b, { mode: 0o600 }));
    for (const a of wanted) {
      const bytes = await fetchZip(http, base, new URL(`api/v1/repos/${owner}/${repo}/actions/artifacts/${a.id}/zip`, base), auth);
      if (!bytes.ok) return failure(`Downloading "${a.name}" failed: ${bytes.message}`);
      if (bytes.value.byteLength > maxBytes) return failure(`The artefact "${a.name}" is larger than the ${Math.round(maxBytes / 1024 ** 2)} MB cap.`);
      await writeBytes(join(dir, a.file), bytes.value);
    }

    const q = await quarantineRunArtifacts({ dir, run: String(runId), files: wanted.map((a) => a.file) }, deps.quarantine);
    if (!q.ok) return failure(q.message);
    return ok({ dir, manifest: q.manifest, skippedExpired });
  } catch (error) {
    return failure(`Downloading the run's artefacts failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** One zip. A redirect is followed once, only to the forge's own origin, and without the token. */
async function fetchZip(http: ArtifactHttp, base: URL, url: URL, auth: Record<string, string>): Promise<{ ok: true; value: Uint8Array } | { ok: false; message: string }> {
  let r = await http(url.href, { method: 'GET', headers: auth, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (r.status >= 300 && r.status < 400) {
    if (!r.location) return { ok: false, message: `redirect without a location (HTTP ${r.status})` };
    const next = new URL(r.location, url);
    if (next.origin !== base.origin) return { ok: false, message: `the forge redirected to another host (${next.host})` };
    r = await http(next.href, { method: 'GET', headers: {}, signal: AbortSignal.timeout(TIMEOUT_MS) });
  }
  if (r.status !== 200) return { ok: false, message: `HTTP ${r.status}` };
  if (!r.bytes) return { ok: false, message: 'this client cannot read a binary body' };
  return { ok: true, value: await r.bytes() };
}

/** The quarantine's real side effects: `xattr` through the container exec port, a streamed SHA-256, a 0600 manifest. */
export function artifactQuarantineDeps(exec: ContainerExec, platform: string = process.platform): ArtifactQuarantineDeps {
  return {
    platform,
    exec: async (file, args) => {
      const r = await exec(file, args);
      return { code: r.ok ? (r.exitCode ?? 1) : 1 };
    },
    sha256File: (path) =>
      new Promise((resolve, reject) => {
        const hash = createHash('sha256');
        createReadStream(path)
          .on('data', (c) => hash.update(c))
          .on('end', () => resolve(hash.digest('hex')))
          .on('error', reject);
      }),
    writeFile: (path, content) => writeFile(path, content, { mode: 0o600 }),
    now: () => Date.now(),
  };
}
