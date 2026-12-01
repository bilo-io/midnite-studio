import type { GitOpResult } from '@midnite/studio-shared';
import { failure, ok } from '@midnite/studio-shared';

import { execGit } from '../exec/git-exec';
import { writeQueue } from '../exec/write-queue';
import { conflictedPaths } from './status';
import { mirrorPushStatus } from './mirror-push';
import { listRemotes } from './remotes';
import { gitErrorLine } from './worktree-ops';

/**
 * Fetch, pull and push.
 *
 * These are the only commands here that touch the network, and they do it
 * through the user's own credential setup: the CLI inherits their credential
 * helper, SSH agent and `~/.gitconfig` because we never override `HOME`. That
 * is a large part of why the engine shells out at all — no token storage, no
 * SSH key handling, no keychain integration to write.
 *
 * `GIT_TERMINAL_PROMPT=0` (set for every invocation in git-exec) is what makes
 * that safe: with no terminal attached, a credential prompt would otherwise
 * block forever and the UI would spin with no way to answer. Instead auth
 * failures come back immediately as errors.
 *
 * **Force-push is `--force-with-lease` only, never bare `--force`** (Phase 22
 * Theme F). There is still no way to build a bare `--force` from `PushOptions`
 * — `forceWithLease` is the only escape hatch this module offers, and it
 * always carries an explicit `ref:expect` pair rather than a boolean, so a
 * caller cannot lease against whatever the local remote-tracking ref happens
 * to say right now (which a background fetch can silently refresh). The
 * app-side gating — the Settings opt-in, the blast-radius confirm, offering
 * it only after a plain push was rejected as non-fast-forward — lives above
 * this module; this layer only refuses to build the dangerous, argument-less
 * form.
 */

export type FetchOptions = { remote?: string; all?: boolean; prune?: boolean };

export function buildFetchArgs(options: FetchOptions = {}): string[] {
  const args = ['fetch'];
  if (options.prune ?? true) args.push('--prune');
  // Tags are not fetched by default for a named remote's non-branch refs;
  // the graph badges them, so fetch them.
  args.push('--tags');
  // `--all` is a field, not a sentinel value of `remote` (Phase 91 Theme C).
  if (options.all) args.push('--all');
  args.push('--end-of-options');
  if (!options.all) args.push(options.remote ?? 'origin');
  return args;
}

/**
 * The remote field is a NAME, never a URL: `<repository>` would accept `ext::sh -c …`.
 * Resolving it against the repo's configured remotes makes a URL impossible rather than
 * merely awkward — the app never asks the user to type one. Returns an error envelope
 * when the name is unknown, else null.
 */
async function unknownRemote(worktreePath: string, remote: string | undefined): Promise<GitOpResult | null> {
  if (remote === undefined) return null;
  const known = await listRemotes(worktreePath);
  if (known.some((r) => r.name === remote)) return null;
  return failure(`"${remote}" is not a remote of this repository.`);
}

export async function fetch(worktreePath: string, options: FetchOptions = {}): Promise<GitOpResult> {
  if (!options.all) {
    const bad = await unknownRemote(worktreePath, options.remote ?? 'origin');
    if (bad) return bad;
  }
  const args = buildFetchArgs(options);

  const res = await run(worktreePath, args);
  return res.exitCode === 0 ? ok() : failure(describeNetworkFailure(res.stderr), res.stderr);
}

export type PullOptions = { remote?: string; branch?: string; rebase?: boolean };

/**
 * Pull.
 *
 * `--no-rebase`/`--rebase` is always passed explicitly rather than left to
 * `pull.rebase`: which one runs changes the shape of the resulting history, and
 * a button whose behaviour depends on invisible config is a button nobody can
 * trust. The UI decides and says so.
 *
 * A conflicted pull is a normal outcome, not an error — it comes back as the
 * conflict arm so the UI can show the banner and offer abort/continue.
 */
export function buildPullArgs(options: PullOptions = {}): string[] {
  const args = ['pull', options.rebase ? '--rebase' : '--no-rebase', '--end-of-options'];
  if (options.remote) args.push(options.remote);
  if (options.branch) args.push(options.branch);
  return args;
}

export async function pull(worktreePath: string, options: PullOptions = {}): Promise<GitOpResult> {
  const bad = await unknownRemote(worktreePath, options.remote);
  if (bad) return bad;
  const args = buildPullArgs(options);

  const res = await run(worktreePath, args);
  if (res.exitCode === 0) return ok();

  const files = await conflictedPaths(worktreePath);
  if (files.length > 0) {
    return {
      ok: false,
      kind: 'conflict',
      op: options.rebase ? 'rebase' : 'merge',
      files,
    };
  }

  return failure(describeNetworkFailure(res.stderr), res.stderr);
}

export type PushOptions = {
  remote?: string;
  branch?: string;
  /** `-u` for a branch that has no upstream yet. */
  setUpstream?: boolean;
  tags?: boolean;
  /**
   * `--force-with-lease=<ref>:<expect>` — the only force-push this module
   * builds, and only in this explicit `ref:expect` form. See the module
   * header for why a bare boolean is never offered.
   */
  forceWithLease?: { ref: string; expect: string };
};

export function buildPushArgs(options: PushOptions = {}): string[] {
  const args = ['push'];
  if (options.setUpstream) args.push('--set-upstream');
  if (options.tags) args.push('--tags');
  if (options.forceWithLease) {
    args.push(`--force-with-lease=${options.forceWithLease.ref}:${options.forceWithLease.expect}`);
  }
  args.push('--end-of-options');
  if (options.remote) args.push(options.remote);
  if (options.branch) args.push(options.branch);
  return args;
}

export async function push(worktreePath: string, options: PushOptions = {}): Promise<GitOpResult> {
  const bad = await unknownRemote(worktreePath, options.remote);
  if (bad) return bad;

  const mirror = await mirrorPushStatus(worktreePath, options.remote ?? 'origin');
  if (mirror.enabled && mirror.mirrorUrl !== null && mirror.pushUrls.includes(mirror.mirrorUrl)) {
    return pushToEachTarget(worktreePath, options, mirror.remote, mirror.pushUrls, mirror.mirrorUrl);
  }

  const res = await run(worktreePath, buildPushArgs(options));
  return res.exitCode === 0 ? ok() : pushFailure(res.stderr, options);
}

function pushFailure(stderr: string, options: PushOptions): GitOpResult {
  return failure(describePushFailure(stderr, !!options.forceWithLease), stderr, pushFailureCode(stderr, !!options.forceWithLease));
}

/**
 * "Mirror on push" (`mirror-push.ts`): the remote carries a second push URL, and git's own fan-out
 * stops at the first target that fails — a dead local forge would keep GitHub from ever being pushed.
 * (Resetting the list with an empty `-c remote.<name>.pushurl=` is not an option: the git dugite
 * bundles reads the empty value as a URL.) So each target is pushed on its own, through a throwaway
 * remote *defined by `-c` for that one invocation* and never written to config, so the command line
 * still carries a remote name and never a URL. The primary's throwaway copies the real remote's
 * fetch and push refspecs, so its push updates `refs/remotes/<remote>/*` exactly as a push to the
 * real name would; the mirror's has no fetch refspec, so it never touches them.
 *
 * Primaries go first and alone carry `--force-with-lease` (its `expect` sha is the primary's, and a
 * lease is never copied onto a second host); `--set-upstream` is applied afterwards by hand. The
 * mirror always gets a plain push, so a diverged mirror reports non-fast-forward rather than being
 * forced. The outcome says which target failed.
 */
const TARGET_REMOTE = 'midnite-push-target';

async function pushToEachTarget(
  worktreePath: string,
  options: PushOptions,
  remote: string,
  pushUrls: readonly string[],
  mirrorUrl: string,
): Promise<GitOpResult> {
  const fetchSpecs = await configValues(worktreePath, `remote.${remote}.fetch`);
  const pushSpecs = await configValues(worktreePath, `remote.${remote}.push`);
  const primaries = pushUrls.filter((url) => url !== mirrorUrl);
  const targets = [...primaries.map((url) => ({ url, mirror: false })), { url: mirrorUrl, mirror: true }];
  const outcomes: { mirror: boolean; failed: GitOpResult | null }[] = [];
  for (const target of targets) {
    const targetOptions: PushOptions = {
      ...options,
      remote: TARGET_REMOTE,
      setUpstream: false,
      ...(target.mirror ? { forceWithLease: undefined } : {}),
    };
    const overrides = [`remote.${TARGET_REMOTE}.url=${target.url}`];
    if (!target.mirror) {
      for (const spec of fetchSpecs) overrides.push(`remote.${TARGET_REMOTE}.fetch=${spec}`);
      for (const spec of pushSpecs) overrides.push(`remote.${TARGET_REMOTE}.push=${spec}`);
    }
    const args = [...overrides.flatMap((entry) => ['-c', entry]), ...buildPushArgs(targetOptions)];
    const res = await run(worktreePath, args);
    outcomes.push({ mirror: target.mirror, failed: res.exitCode === 0 ? null : pushFailure(res.stderr, targetOptions) });
  }
  const primaryFailure = outcomes.find((o) => !o.mirror && o.failed !== null)?.failed ?? null;
  const mirrorFailure = outcomes.find((o) => o.mirror)?.failed ?? null;
  if (primaryFailure === null && options.setUpstream && options.branch !== undefined) {
    await run(worktreePath, ['branch', `--set-upstream-to=${remote}/${options.branch}`]);
  }
  if (primaryFailure === null && mirrorFailure === null) return ok();
  const text = (r: GitOpResult | null) => (r !== null && !r.ok ? r.message : '');
  if (primaryFailure !== null && mirrorFailure === null) {
    return { ...primaryFailure, message: `Push to ${remote} failed: ${text(primaryFailure)} The local forge mirror was updated.` } as GitOpResult;
  }
  if (primaryFailure === null) {
    return failure(
      `Pushed to ${remote}, but the push to the local forge failed: ${text(mirrorFailure)}`,
      mirrorFailure !== null && !mirrorFailure.ok ? mirrorFailure.stderr : undefined,
    );
  }
  return { ...primaryFailure, message: `Push to ${remote} failed: ${text(primaryFailure)} The push to the local forge failed too: ${text(mirrorFailure)}` } as GitOpResult;
}

async function configValues(worktreePath: string, key: string): Promise<string[]> {
  const res = await execGit(worktreePath, ['config', '--get-all', '--', key]);
  return res.exitCode === 0 ? res.stdout.split('\n').filter((line) => line.length > 0) : [];
}

const run = (worktreePath: string, args: string[]) =>
  writeQueue.run(worktreePath, () =>
    execGit(worktreePath, args, {
      write: true,
      // Network ops are slow and their progress goes to stderr; the default
      // buffer is ample, but a large fetch's progress output is not.
      maxBuffer: 32 * 1024 * 1024,
    }),
  );

/**
 * Map git's transport errors onto something that says what to do.
 *
 * The auth cases matter most: with `GIT_TERMINAL_PROMPT=0` git's own message is
 * "could not read Username for 'https://…': terminal prompts disabled", which
 * describes our configuration rather than the user's problem.
 */
function describeNetworkFailure(stderr: string): string {
  if (/terminal prompts disabled|could not read Username|Authentication failed/i.test(stderr)) {
    return 'Authentication failed. Check your credential helper or SSH key for this remote.';
  }
  if (/Permission denied \(publickey\)/i.test(stderr)) {
    return 'The remote refused your SSH key (permission denied).';
  }
  if (/Could not resolve host|Network is unreachable|Connection refused|Failed to connect/i.test(stderr)) {
    return 'Could not reach the remote. Check your network connection.';
  }
  if (/does not appear to be a git repository|Repository not found/i.test(stderr)) {
    return 'The remote does not exist, or you do not have access to it.';
  }
  if (/no such remote|No configured push destination|does not have a remote/i.test(stderr)) {
    return 'This branch has no remote configured.';
  }
  if (/You have divergent branches/i.test(stderr)) {
    return 'Your branch and its upstream have diverged.';
  }
  return gitErrorLine(stderr) || 'The remote operation failed.';
}

/**
 * A rejected `--force-with-lease` is its own outcome, not a generic
 * non-fast-forward — the fix is emphatically not "push again," it is "fetch
 * and look, because the lease you had is stale." Only checked when the push
 * itself carried a lease: the same `(stale info)` marker cannot appear in a
 * plain push's stderr, since a plain push never sends `--force-with-lease`
 * for git to reject against.
 */
function describePushFailure(stderr: string, wasForceWithLease: boolean): string {
  if (wasForceWithLease && /\(stale info\)/i.test(stderr)) {
    return 'Someone else pushed to this branch since you last fetched. Fetch and look before forcing.';
  }
  if (/non-fast-forward|fetch first|Updates were rejected/i.test(stderr)) {
    // The single most common push failure. Naming the fix matters — pull
    // first, not force: force-with-lease exists (Phase 22 Theme F) but is
    // reached through its own gated entry point, never suggested here.
    return 'The remote has commits you do not. Pull first, then push again.';
  }
  if (/has no upstream branch/i.test(stderr)) {
    return 'This branch has no upstream yet. Push with "set upstream" to create one.';
  }
  if (/protected branch|pre-receive hook declined|refusing to/i.test(stderr)) {
    return gitErrorLine(stderr) || 'The remote rejected the push.';
  }
  return describeNetworkFailure(stderr);
}

function pushFailureCode(
  stderr: string,
  wasForceWithLease: boolean,
): 'non-fast-forward' | 'stale-lease' | undefined {
  if (wasForceWithLease && /\(stale info\)/i.test(stderr)) return 'stale-lease';
  if (/non-fast-forward|fetch first|Updates were rejected/i.test(stderr)) return 'non-fast-forward';
  return undefined;
}
