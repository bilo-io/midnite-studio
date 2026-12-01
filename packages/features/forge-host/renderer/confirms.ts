import { formatBytes, type FrameDialogs } from '@midnite/studio-frame';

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

function jobLines({ openJobs, queuedJobs }: ForgeHostJobCounts): string[] {
  return [`${openJobs} running · ${queuedJobs} queued`];
}

/**
 * Stop the local forge. With no job in flight it is still a confirm (the forge's web UI and API go away),
 * just without the alarming count. Without counts (the forge's status has none yet) it says what it cannot count.
 */
export function confirmStopForge(dialogs: FrameDialogs, counts: Partial<ForgeHostJobCounts>, onConfirm: () => void): void {
  const known = counts.openJobs !== undefined && counts.queuedJobs !== undefined;
  const total = (counts.openJobs ?? 0) + (counts.queuedJobs ?? 0);
  dialogs.confirm({
    title: 'Stop the local forge?',
    body: 'Its web UI, API and git remotes stop answering until it is started again. Nothing stored is deleted.',
    confirmLabel: 'Stop forge',
    danger: !known || total > 0,
    blastRadiusKind: 'jobs',
    blastRadius: total > 0 ? { count: total, sample: [] } : null,
    warnings: !known ? ['Any CI job running on it now is cancelled.'] : total > 0 ? jobLines({ openJobs: counts.openJobs ?? 0, queuedJobs: counts.queuedJobs ?? 0 }) : undefined,
    onConfirm,
  });
}

/**
 * Remove (unregister) a runner: its jobs are cancelled and it takes no more. The forge's runner listing
 * carries no job counts yet, so a caller without them passes none and the confirm says what it cannot count.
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
