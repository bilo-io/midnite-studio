import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';

/**
 * A run's artefacts, quarantined (Phase 119 Theme E): each file gets `com.apple.quarantine` so Gatekeeper treats
 * it as downloaded, and the folder gets a `manifest.json` of SHA-256 sums — the same treatment Phase 117 D gives
 * a browser download. Never opens a file. Every side effect is injected, so it is tested against fakes.
 */

export type ArtifactQuarantineDeps = {
  platform: string;
  /** Runs a binary; resolves (never rejects). */
  exec: (file: string, args: string[]) => Promise<{ code: number }>;
  sha256File: (path: string) => Promise<string>;
  writeFile: (path: string, content: string) => Promise<void>;
  now: () => number;
};

export type ArtifactManifestEntry = { name: string; sha256: string; quarantined: boolean };
export type ArtifactManifest = { run: string; createdAt: string; files: ArtifactManifestEntry[] };

export const ARTIFACT_MANIFEST_FILE = 'manifest.json';

/** A run id becomes one path segment: digits, letters, `-` and `_` only. */
const RUN_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** A file name inside the run folder: no separators, never `.`/`..` or the manifest itself. */
const FILE_NAME = /^(?!\.{1,2}$)[^/\\\0]{1,255}$/;

/** `<artifactsRoot>/<run>/`, or null for a run id that is not one safe path segment. */
export function artifactRunDir(artifactsRoot: string, run: string): string | null {
  return RUN_ID.test(run) ? join(artifactsRoot, run) : null;
}

/** The quarantine value Gatekeeper reads: `flags;hex-seconds;agent;uuid`. 0083 = downloaded, user-initiated. */
export function artifactQuarantineValue(nowMs: number, uuid: string = randomUUID().toUpperCase()): string {
  return `0083;${Math.floor(nowMs / 1000).toString(16)};Midnite Git;${uuid}`;
}

export async function quarantineRunArtifacts(
  input: { dir: string; run: string; files: readonly string[] },
  deps: ArtifactQuarantineDeps,
): Promise<{ ok: true; manifest: ArtifactManifest } | { ok: false; message: string }> {
  const bad = input.files.find((f) => !FILE_NAME.test(f) || f === ARTIFACT_MANIFEST_FILE);
  if (bad !== undefined) return { ok: false, message: `invalid artefact name: ${bad}` };
  const files: ArtifactManifestEntry[] = [];
  for (const name of [...input.files].sort()) {
    const path = join(input.dir, name);
    let quarantined = false;
    if (deps.platform === 'darwin') {
      const r = await deps.exec('/usr/bin/xattr', ['-w', 'com.apple.quarantine', artifactQuarantineValue(deps.now()), path]);
      quarantined = r.code === 0;
    }
    files.push({ name, sha256: await deps.sha256File(path), quarantined });
  }
  const manifest: ArtifactManifest = { run: input.run, createdAt: new Date(deps.now()).toISOString(), files };
  await deps.writeFile(join(input.dir, ARTIFACT_MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
  return { ok: true, manifest };
}

/** SHA-256 of a buffer, for a caller that already holds the bytes. */
export const artifactSha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
