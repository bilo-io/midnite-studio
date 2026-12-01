import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { execGit, writeQueue } from '@midnite/studio-git-engine';
import type { ForgeHostDrillResult } from '@midnite/studio-shared';

import { isMirrorPresent, mirrorFsck } from './mirror-git';
import { mirrorKey, mirrorPaths, type MirrorRepo } from './mirror-layout';
import { readManifest, verifyManifest } from './mirror-manifest';

/**
 * The restore drill's check of one mirror (Phase 119 Theme G): prove the backup opens, the way a real
 * restore would meet it. The bare mirror is cloned into a temp dir (`--no-hardlinks`, so a damaged object
 * is copied and not shared), the clone and the source are `git fsck`ed, every ref the manifest recorded
 * must still resolve to an object, and the metadata files must match their manifest checksums. Any one
 * problem fails the mirror. Nothing here writes into the mirror, and the temp clone is removed on every path.
 */
export type DrillMirrorOptions = {
  root: string;
  repo: MirrorRepo;
  now?: () => Date;
  /** Where the temp clone goes; the OS temp dir when absent (tests pass their own). */
  tmp?: string;
};

const exists = (path: string): Promise<boolean> => stat(path).then(() => true, () => false);

const firstLines = (text: string, n = 3): string =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, n)
    .join('; ');

/** Never rejects: a drill that cannot run is a failed mirror with the reason, not an exception. */
export async function drillMirror({ root, repo, now = () => new Date(), tmp }: DrillMirrorOptions): Promise<ForgeHostDrillResult> {
  const key = mirrorKey(repo);
  const at = now().toISOString();
  const fail = (problems: string[], extra: Partial<ForgeHostDrillResult> = {}): ForgeHostDrillResult => ({ key, ok: false, at, problems, ...extra });
  let scratch: string | null = null;
  try {
    const paths = mirrorPaths(root, repo);
    if (!(await isMirrorPresent(paths.bare))) return fail(['No mirror on disk yet: run the mirror first.']);

    const problems: string[] = [];
    scratch = await mkdtemp(join(tmp ?? tmpdir(), 'midnite-drill-'));
    const clone = join(scratch, 'clone.git');
    // Through the mirror's write queue: a refresh of the same mirror is not mid-update while it is copied.
    const cloned = await writeQueue.run(paths.bare, () => execGit(scratch as string, ['clone', '--mirror', '--no-hardlinks', '--quiet', '--', paths.bare, clone]));
    if (cloned.exitCode !== 0) {
      problems.push(`clone failed: ${firstLines(`${cloned.stderr}\n${cloned.stdout}`) || 'git clone failed'}`);
    } else {
      const checked = await mirrorFsck(clone);
      if (!checked.ok) problems.push(`fsck of the clone: ${checked.message}`);
    }
    // The source too: a clone that took the damaged object with it fails above, but a damaged pack the clone
    // never read (an unreachable object) is still damage in the backup.
    const source = await mirrorFsck(paths.bare);
    if (!source.ok && !problems.some((p) => p.startsWith('fsck'))) problems.push(`fsck of the mirror: ${source.message}`);

    let refsOnly = false;
    if (!(await exists(paths.meta))) {
      refsOnly = true; // a refs-only (Tier 1) mirror has no manifest to verify
    } else {
      const manifest = await readManifest(paths.meta);
      if (manifest === null) problems.push('manifest missing or unreadable');
      else {
        const check = await verifyManifest(paths.meta, manifest);
        if (!check.ok) problems.push(...check.problems.map((p) => `manifest: ${p}`));
        // Every ref the manifest recorded must still resolve to an object in the (cloned) repository.
        if (cloned.exitCode === 0) {
          const shas = [...new Set(Object.values(manifest.headRefs))];
          if (shas.length > 0) {
            const seen = await execGit(clone, ['cat-file', '--batch-check'], { stdin: `${shas.join('\n')}\n` });
            const missing = seen.stdout.split('\n').filter((l) => l.trim().endsWith(' missing')).length;
            if (seen.exitCode !== 0) problems.push('could not read the recorded refs back');
            else if (missing > 0) problems.push(`${missing} object${missing === 1 ? '' : 's'} the manifest records ${missing === 1 ? 'is' : 'are'} missing`);
          }
        }
      }
    }
    return problems.length === 0 ? { key, ok: true, at, problems: [], ...(refsOnly ? { refsOnly: true } : {}) } : fail(problems.slice(0, 10), refsOnly ? { refsOnly: true } : {});
  } catch (error) {
    return fail([error instanceof Error ? error.message : String(error)]);
  } finally {
    if (scratch) await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
  }
}
