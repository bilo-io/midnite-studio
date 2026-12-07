import { formatBytes, type FrameDialogs } from '@midnite/studio-frame';
import {
  FORGE_HOST_REPLAY_LOSSES,
  type ForgeHostReplayReport,
  type ForgeHostRestoreResult,
  type ForgeHostRunner,
  type ForgeHostRunnersStatus,
  type StorageMoveResult,
} from '@midnite/studio-shared';

import { forgeHostBridge, unwrap } from './data/use-forge-host';

/**
 * Midnite Git's blast-radius confirms (Phase 119 Theme C) — the standard confirm every destructive op uses,
 * with the count of what is about to be lost. Deleting a mirror counts its refs (asked of main while the
 * dialog is open); stopping the forge and removing a runner count the CI jobs they would cut short. The
 * last two hand the actual op to the caller (Theme B's `forgeStop`, Theme D's `removeRunner`), so this
 * file owns the wording and the counts, not those lifecycles.
 */

/** Delete a mirror: opens the confirm at once, fills in its refs and size, then deletes on Confirm. */
export function confirmDeleteMirror(dialogs: FrameDialogs, key: string, onDeleted: () => void): void {
  dialogs.confirm({
    title: `Delete the mirror of ${key}?`,
    body: 'Its bare repository and forge metadata go to the Trash and it is no longer refreshed. The repository on its forge is not touched.',
    confirmLabel: 'Delete mirror',
    danger: true,
    blastRadiusKind: 'mirrorRefs',
    onConfirm: () => {
      void (async () => {
        try {
          unwrap(await forgeHostBridge()?.deleteMirror({ key }));
          onDeleted();
        } catch (e) {
          dialogs.notify({ title: 'Couldn’t delete the mirror', body: e instanceof Error ? e.message : String(e) });
        }
      })();
    },
  });
  void (async () => {
    try {
      const radius = unwrap(await forgeHostBridge()?.mirrorBlastRadius({ key }));
      if (!radius.exists) return dialogs.setBlastRadius(null, ['Nothing of this mirror is on disk; it is only de-selected.']);
      dialogs.setBlastRadius({ count: radius.refs, sample: [] }, [`${formatBytes(radius.bytes)} on disk.`]);
    } catch (e) {
      dialogs.setBlastRadius(null, [`Couldn’t count what would be lost: ${e instanceof Error ? e.message : String(e)}`]);
    }
  })();
}

/** Running and queued CI jobs a stop or a removal would cut short. */
export type ForgeHostJobCounts = { openJobs: number; queuedJobs: number };

/**
 * The counts the dashboard's runners row can give (Theme C): running = runners busy now, known only when the forge
 * said for every runner; queued = the forge's queue, when it can list it. A row with no runner registered runs
 * nothing; a stopped, unwired or unreadable row gives no counts, and the confirm says what it cannot count.
 */
export function jobCountsFor(row: ForgeHostRunnersStatus): Partial<ForgeHostJobCounts> {
  if (row.state === 'unregistered') return { openJobs: 0 };
  if (row.state !== 'online' && row.state !== 'offline') return {};
  const counts: Partial<ForgeHostJobCounts> = {};
  if (row.runners.every((r) => r.busy !== undefined)) counts.openJobs = row.runners.filter((r) => r.busy).length;
  if (typeof row.queued === 'number') counts.queuedJobs = row.queued;
  return counts;
}

/** One runner's own cut-short count: the job it is running. Jobs still queued wait for another runner. */
export function runnerJobCounts(runner: ForgeHostRunner): Partial<ForgeHostJobCounts> {
  return runner.busy === undefined ? {} : { openJobs: runner.busy ? 1 : 0, queuedJobs: 0 };
}

function jobLines({ openJobs, queuedJobs }: ForgeHostJobCounts): string[] {
  return [`${openJobs} running · ${queuedJobs} queued`];
}

/**
 * Stop the local forge. With no job in flight it is still a confirm (the forge's web UI and API go away),
 * just without the alarming count. A running count it lacks is said in words (any job is cancelled); a queue it
 * cannot read is named too. Queued jobs are not lost on a stop: they wait in the forge until it is back.
 */
export function confirmStopForge(dialogs: FrameDialogs, counts: Partial<ForgeHostJobCounts>, onConfirm: () => void): void {
  const running = counts.openJobs;
  const queued = counts.queuedJobs;
  const warnings: string[] = [];
  if (running === undefined) warnings.push('Any CI job running on it now is cancelled.');
  else if (running > 0 || (queued ?? 0) > 0) warnings.push(...jobLines({ openJobs: running, queuedJobs: queued ?? 0 }));
  if (queued === undefined && running !== undefined) warnings.push('Queued jobs could not be counted; they wait for the forge to start again.');
  else if (queued !== undefined && queued > 0) warnings.push('Queued jobs wait for the forge to start again.');
  dialogs.confirm({
    title: 'Stop the local forge?',
    body: 'Its web UI, API and git remotes stop answering until it is started again. Nothing stored is deleted.',
    confirmLabel: 'Stop forge',
    danger: running === undefined || running > 0,
    blastRadiusKind: 'jobs',
    blastRadius: running !== undefined && running > 0 ? { count: running, sample: [] } : null,
    warnings: warnings.length > 0 ? warnings : undefined,
    onConfirm,
  });
}

/**
 * Remove (unregister) a runner: its job is cancelled and it takes no more. The count is {@link runnerJobCounts}'s;
 * a forge that does not say whether the runner is busy gives none, and the confirm says what it cannot count.
 */
export function confirmRemoveRunner(dialogs: FrameDialogs, runner: { name: string } & Partial<ForgeHostJobCounts>, onConfirm: () => void): void {
  const known = runner.openJobs !== undefined && runner.queuedJobs !== undefined;
  const total = (runner.openJobs ?? 0) + (runner.queuedJobs ?? 0);
  dialogs.confirm({
    title: `Remove the runner ${runner.name}?`,
    body: 'It is unregistered from the local forge and takes no more jobs. Registering it again needs a new token.',
    confirmLabel: 'Remove runner',
    danger: true,
    blastRadiusKind: 'jobs',
    blastRadius: total > 0 ? { count: total, sample: [] } : null,
    warnings: !known ? ['A job it is running now is cancelled with it.'] : total > 0 ? jobLines({ openJobs: runner.openJobs ?? 0, queuedJobs: runner.queuedJobs ?? 0 }) : undefined,
    onConfirm,
  });
}

/** Remove a runner through the `removeRunner` op (Theme D), behind {@link confirmRemoveRunner}. */
export function removeRunnerWithConfirm(dialogs: FrameDialogs, runner: { id: number; name: string } & Partial<ForgeHostJobCounts>, onRemoved: () => void): void {
  confirmRemoveRunner(dialogs, runner, () => {
    void (async () => {
      try {
        unwrap(await forgeHostBridge()?.removeRunner({ id: runner.id }));
        onRemoved();
      } catch (e) {
        dialogs.notify({ title: 'Couldn’t remove the runner', body: e instanceof Error ? e.message : String(e) });
      }
    })();
  });
}

/** Where a restore goes: an empty repository the user created, or the local forge. */
export type RestoreTarget = { kind: 'url'; url: string; create?: boolean } | { kind: 'forgejo' };

/**
 * Restore a mirror to a new remote (Phase 119 Theme G), behind the blast-radius confirm: the refs about to be
 * pushed and the size, counted by main while the dialog is open. The remote must be empty (main checks); the
 * old host is never touched.
 */
export function confirmRestoreMirror(dialogs: FrameDialogs, key: string, target: RestoreTarget, onDone: (result: ForgeHostRestoreResult) => void): void {
  const where = target.kind === 'forgejo' ? 'the local forge' : target.url;
  dialogs.confirm({
    title: `Restore ${key} to ${where}?`,
    body:
      target.kind === 'forgejo'
        ? 'Its branches and tags are pushed into the local forge, which creates the repository if it is not there yet. Pull-request refs stay in the mirror: the forge reserves them.'
        : target.create
          ? 'A new, private repository is created at that URL through your signed-in account, then its branches and tags are pushed into it. Pull-request refs stay in the mirror: forges reserve them.'
          : 'Its branches and tags are pushed into that remote, which must be a new, empty repository (it is checked first). Pull-request refs stay in the mirror: forges reserve them.',
    confirmLabel: 'Restore',
    blastRadiusKind: 'restoreRefs',
    onConfirm: () => {
      void (async () => {
        try {
          onDone(unwrap(await forgeHostBridge()?.restoreMirror({ key, target })));
        } catch (e) {
          dialogs.notify({ title: 'Couldn’t restore the mirror', body: e instanceof Error ? e.message : String(e) });
        }
      })();
    },
  });
  void (async () => {
    try {
      const radius = unwrap(await forgeHostBridge()?.mirrorBlastRadius({ key }));
      if (!radius.exists) return dialogs.setBlastRadius(null, ['There is no mirror of this repository on disk to restore from.']);
      dialogs.setBlastRadius({ count: radius.refs, sample: [] }, [`${formatBytes(radius.bytes)} to copy.`]);
    } catch (e) {
      dialogs.setBlastRadius(null, [`Couldn’t count what would be pushed: ${e instanceof Error ? e.message : String(e)}`]);
    }
  })();
}

/** Re-create a mirror's issues and comments on a new remote (Theme G); the losses are in the confirm and again in the report. */
export function confirmReplayMetadata(dialogs: FrameDialogs, key: string, targetUrl: string, onDone: (report: ForgeHostReplayReport) => void): void {
  dialogs.confirm({
    title: `Re-create the issues of ${key} on ${targetUrl}?`,
    body: 'Best effort, and not the original. It only goes into a repository that has no issues yet. What it cannot carry:',
    confirmLabel: 'Re-create',
    warnings: [...FORGE_HOST_REPLAY_LOSSES],
    onConfirm: () => {
      void (async () => {
        try {
          onDone(unwrap(await forgeHostBridge()?.replayMetadata({ key, targetUrl })));
        } catch (e) {
          dialogs.notify({ title: 'Couldn’t re-create the metadata', body: e instanceof Error ? e.message : String(e) });
        }
      })();
    },
  });
}

/**
 * Turn on reachability from other machines (Phase 119 Theme K): says what becomes reachable and from where, and
 * that nothing else changes. Turning it off needs no confirm: it only narrows the forge back to this Mac.
 */
export function confirmExposeForge(dialogs: FrameDialogs, mode: 'tailscale' | 'lan', lanAddress: string | undefined, onConfirm: () => void): void {
  const where =
    mode === 'tailscale'
      ? 'Every device signed in to your Tailscale network can open the forge over HTTPS at this Mac’s Tailscale name.'
      : `Every device on the network of ${lanAddress ?? 'the chosen interface'} can open the forge over HTTPS at this Mac’s .local name, once it trusts the local certificate authority.`;
  dialogs.confirm({
    title: 'Make the local forge reachable from other machines?',
    body: `${where} Sign-in is still required and registration stays off, but anyone who can reach the forge can try to sign in. The forge stays on this Mac’s own address only until you confirm. It applies the next time the forge starts.`,
    confirmLabel: 'Make reachable',
    danger: true,
    onConfirm,
  });
}

/**
 * Move Midnite Git's data to another drive (Theme J.4): the confirm opens at once and fills in the plan — how many
 * files and bytes move, what stays where it is, the target's warnings — and refuses Confirm when main refuses
 * the plan. On Confirm the move runs: stop, copy with checksums, verify, switch. The old copy stays.
 */
export function confirmStorageMove(dialogs: FrameDialogs, root: string, onDone: (result: StorageMoveResult) => void): void {
  let refused: string | null = null;
  dialogs.confirm({
    title: `Move Midnyte Git's data to ${root}?`,
    body: 'Mirrors pause and the forge stops while every file is copied and checked. The root then switches to the new place; the old copy stays until you delete it.',
    confirmLabel: 'Move data',
    danger: true,
    blastRadiusKind: 'storageMove',
    onConfirm: () => {
      if (refused !== null) return dialogs.notify({ title: 'Couldn’t move the data', body: refused });
      void (async () => {
        try {
          onDone(unwrap(await forgeHostBridge()?.storageMove({ root })));
        } catch (e) {
          dialogs.notify({ title: 'Couldn’t move the data', body: e instanceof Error ? e.message : String(e) });
        }
      })();
    },
  });
  void (async () => {
    try {
      const plan = unwrap(await forgeHostBridge()?.storageMovePlan({ root }));
      const lines = [
        `${formatBytes(plan.bytes)} from ${plan.from}.`,
        ...plan.stays.map((s) => `${s.category} stays at ${s.path}.`),
        ...plan.target.warnings,
      ];
      if (plan.refused) {
        refused = plan.refused;
        lines.unshift(`This move cannot run: ${plan.refused}`);
      }
      dialogs.setBlastRadius({ count: plan.files, sample: [] }, lines);
    } catch (e) {
      refused = e instanceof Error ? e.message : String(e);
      dialogs.setBlastRadius(null, [`Couldn’t plan the move: ${refused}`]);
    }
  })();
}
