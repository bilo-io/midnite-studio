import type { GitOpResult } from '@midnite/studio-shared';
import { failure, isLocalForgeHost, ok } from '@midnite/studio-shared';

import { execGit } from '../exec/git-exec';
import { writeQueue } from '../exec/write-queue';
import { listRemotes } from './remotes';

/**
 * "Mirror on push" (Phase 119 Theme F): a per-repo option that makes one remote push to a second
 * URL — the local Forgejo — as well as to where it already pushes.
 *
 * **It is plain git config, so the repo stays readable without Studio.** The option is
 * `remote.<name>.pushurl` entries, plus two marker keys that record what Studio did so disabling
 * can undo exactly that and nothing else:
 *
 * - `remote.<name>.midnitemirror` = the mirror URL (its presence IS "enabled");
 * - `remote.<name>.midniteseeded` = `true` when enabling had to copy the fetch URL in as a pushurl.
 *
 * **Order matters.** Once any `pushurl` exists git pushes *only* to pushurls and stops falling back
 * to `url`. So enabling on a remote with no pushurl first copies the fetch URL as a pushurl
 * (`set-url --add --push <remote> <original>`) and only then adds the mirror. Disabling removes the
 * mirror, and removes the seeded copy if that is all that is left, restoring the no-pushurl state.
 * A pushurl the user set themselves is never touched.
 *
 * Neither marker key matches `remotes.ts`'s `^remote\..+\.(url|pushurl)$` reader (the key must end
 * in `.url`), so listing remotes is unaffected. Every write runs through the per-repo write queue.
 * A plain push of such a remote fans out to every pushurl in one go and stops at the first failure;
 * Studio's own push (`sync.ts`) pushes each target on its own instead and reports them separately.
 */

const SEEDED = 'midniteseeded';
const MIRROR = 'midnitemirror';

/** A remote name is a git ref-ish token; the same refusal the wire schema applies. */
const REMOTE_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

export type MirrorPushState = {
  remote: string;
  enabled: boolean;
  /** The mirror's URL when enabled. */
  mirrorUrl: string | null;
  /** Every configured push URL, in config order (empty when the remote pushes to its fetch URL). */
  pushUrls: string[];
  fetchUrl: string | null;
};

/**
 * Whether `url` may be the mirror. The mirror is the local forge: `http` only on loopback (the
 * container answers on `127.0.0.1:<port>`, never beyond), `https` or `ssh` for a configured host.
 * No embedded credentials, bar the `git@` user of an ssh URL (the vault or the user's credential helper owns those), no whitespace or
 * control characters, no leading `-`, and none of git's transport helpers (`ext::`, `fd::`).
 */
export function validateMirrorUrl(url: string): string | null {
  if (url.length === 0 || url.length > 2048) return 'The mirror URL is empty or too long.';
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f]/.test(url)) return 'The mirror URL contains whitespace or control characters.';
  if (url.startsWith('-')) return 'The mirror URL must not begin with "-".';
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'The mirror URL is not a URL.';
  }
  if (parsed.password !== '' || (parsed.username !== '' && parsed.protocol !== 'ssh:')) {
    return 'The mirror URL must not carry credentials; the credential helper supplies them.';
  }
  if (parsed.protocol === 'http:') {
    if (!isLocalForgeHost(parsed.hostname)) return 'A plain-http mirror must be on loopback.';
  } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'ssh:') {
    return 'The mirror URL must be http (loopback), https or ssh.';
  }
  if (parsed.pathname.split('/').filter(Boolean).length < 2) {
    return 'The mirror URL must name an owner and a repository.';
  }
  return null;
}

async function configValues(repoPath: string, key: string): Promise<string[]> {
  const res = await execGit(repoPath, ['config', '--get-all', '--', key]);
  if (res.exitCode !== 0) return [];
  return res.stdout.split('\n').filter((line) => line.length > 0);
}

/** The option's state for `remote` (default `origin`). Read-only. */
export async function mirrorPushStatus(repoPath: string, remote = 'origin'): Promise<MirrorPushState> {
  const remotes = await listRemotes(repoPath);
  const fetchUrl = remotes.find((r) => r.name === remote)?.fetchUrl ?? null;
  const pushUrls = await configValues(repoPath, `remote.${remote}.pushurl`);
  const [mirrorUrl] = await configValues(repoPath, `remote.${remote}.${MIRROR}`);
  return { remote, enabled: mirrorUrl !== undefined, mirrorUrl: mirrorUrl ?? null, pushUrls, fetchUrl };
}

const git = (repoPath: string, args: string[]) => execGit(repoPath, args, { write: true });

/** Turns the option on: seed, then add the mirror, then record the markers. Idempotent. */
export function enableMirrorPush(
  repoPath: string,
  options: { remote?: string; mirrorUrl: string },
): Promise<GitOpResult<MirrorPushState>> {
  const remote = options.remote ?? 'origin';
  return writeQueue.run(repoPath, async () => {
    if (!REMOTE_NAME.test(remote)) return failure(`"${remote}" is not a valid remote name.`);
    const bad = validateMirrorUrl(options.mirrorUrl);
    if (bad) return failure(bad);
    const before = await mirrorPushStatus(repoPath, remote);
    if (before.fetchUrl === null) return failure(`"${remote}" is not a remote of this repository.`);
    if (before.mirrorUrl !== null && before.mirrorUrl !== options.mirrorUrl) {
      return failure('Mirror on push is already enabled with a different URL. Disable it first.');
    }
    if (before.pushUrls.includes(options.mirrorUrl) && before.mirrorUrl === null) {
      return failure('That URL is already a push URL of this remote.');
    }
    const steps: string[][] = [];
    if (before.pushUrls.length === 0) {
      steps.push(['remote', 'set-url', '--add', '--push', '--', remote, before.fetchUrl]);
      steps.push(['config', '--', `remote.${remote}.${SEEDED}`, 'true']);
    }
    if (!before.pushUrls.includes(options.mirrorUrl)) {
      steps.push(['remote', 'set-url', '--add', '--push', '--', remote, options.mirrorUrl]);
    }
    steps.push(['config', '--', `remote.${remote}.${MIRROR}`, options.mirrorUrl]);
    for (const args of steps) {
      const res = await git(repoPath, args);
      if (res.exitCode !== 0) return failure('Could not update the remote configuration.', res.stderr);
    }
    return ok(await mirrorPushStatus(repoPath, remote));
  });
}

/** Turns the option off, restoring the no-pushurl state when Studio is what created it. Idempotent. */
export function disableMirrorPush(
  repoPath: string,
  options: { remote?: string } = {},
): Promise<GitOpResult<MirrorPushState>> {
  const remote = options.remote ?? 'origin';
  return writeQueue.run(repoPath, async () => {
    if (!REMOTE_NAME.test(remote)) return failure(`"${remote}" is not a valid remote name.`);
    const before = await mirrorPushStatus(repoPath, remote);
    if (!before.enabled || before.mirrorUrl === null) return ok(before);
    const seeded = (await configValues(repoPath, `remote.${remote}.${SEEDED}`))[0] === 'true';
    const remaining = before.pushUrls.filter((u) => u !== before.mirrorUrl);
    const steps: string[][] = [];
    if (before.pushUrls.includes(before.mirrorUrl)) {
      steps.push(['remote', 'set-url', '--delete', '--push', '--', remote, `^${escapeRegex(before.mirrorUrl)}$`]);
    }
    if (seeded && remaining.length === 1 && remaining[0] === before.fetchUrl) {
      steps.push(['config', '--unset-all', '--', `remote.${remote}.pushurl`]);
    }
    steps.push(['config', '--unset-all', '--', `remote.${remote}.${MIRROR}`]);
    steps.push(['config', '--unset-all', '--', `remote.${remote}.${SEEDED}`]);
    for (const args of steps) {
      const res = await git(repoPath, args);
      // `--unset-all` of a key that is not there exits 5: already the state we want.
      if (res.exitCode !== 0 && !(args.includes('--unset-all') && res.exitCode === 5)) {
        return failure('Could not update the remote configuration.', res.stderr);
      }
    }
    return ok(await mirrorPushStatus(repoPath, remote));
  });
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
