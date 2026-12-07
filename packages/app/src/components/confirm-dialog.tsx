import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { LuTriangleAlert } from 'react-icons/lu';

import { useContentOverlay } from '../store/content-bounds-store';
import { useDismiss } from './use-dismiss';
import { useFocusTrap } from './use-focus-trap';

import type { BlastRadiusKind, ConfirmRequest } from '@midnite/studio-frame';

// `BlastRadius` and `ConfirmRequest` live in the frame (Phase 113 Theme C) so
// a feature package can raise a confirm through its chrome port; re-exported
// here so no existing import path moves.
export type { BlastRadius } from '@midnite/studio-frame';

/**
 * `BlastRadius.sample` is `{sha, subject}[]` — git-only, since it exists to
 * name the actual commits at risk. A non-git destructive op (Phase 59's
 * Workspace Cleaner) reuses the `count` number but has nothing shaped like a
 * commit to put in `sample`, so it renders with `blastRadiusKind: 'files'`
 * instead: the copy below swaps "commit…reachable from any branch" for
 * "item…moved to the trash" without a second component to keep in sync.
 * `sample` stays empty for that kind — see `ConfirmDialog`'s own guard.
 */
const BLAST_RADIUS_COPY = {
  commits: {
    subject: (n: number) => `${n} commit${n === 1 ? '' : 's'}`,
    consequence: 'will no longer be reachable from any branch.',
    noEffect: 'No commits become unreachable — every one is still on another branch.',
  },
  files: {
    subject: (n: number) => `${n} item${n === 1 ? '' : 's'}`,
    consequence: 'will be moved to the trash.',
    noEffect: 'Nothing is left to clean.',
  },
  /** The one no-undo op in the app — deliberately reads "permanently deleted"
   *  where `files` reads "moved to the trash". */
  trash: {
    subject: (n: number) => `${n} item${n === 1 ? '' : 's'}`,
    consequence: 'will be permanently deleted — this cannot be undone.',
    noEffect: 'The Trash is already empty.',
  },
  /** Phase 73 Theme E — a system-wide cache clean. The one sentence Theme
   *  C's consent gate promised would always be visible at the moment of the
   *  decision, not only in Settings. */
  systemCache: {
    subject: (n: number) => `${n} cache${n === 1 ? '' : 's'}`,
    consequence: 'will be moved to the trash. These sit outside any repo Midnyte manages.',
    noEffect: 'Nothing is left to clean.',
  },
  /**
   * Phase 70 Theme A — the one confirm before the first secret this app
   * ever writes for a repo. `consequence` names what actually happens
   * (written to a gitignored file, not "lost" or "deleted") because this is
   * the one blast radius in the app that is not itself destructive — the
   * warning is about where the bytes are about to land, not about anything
   * being removed. `noEffect` never fires in practice (a `secrets` confirm is
   * only raised when the count is already known to be > 0) but is required by
   * `ConfirmDialog`'s own shape.
   */
  secrets: {
    subject: (n: number) => `${n} secret value${n === 1 ? '' : 's'}`,
    consequence: 'will be written to a local, gitignored overlay file, never committed.',
    noEffect: 'No secret values to write.',
  },
  /**
   * Phase 95 Theme E — deleting an issue on the forge. The count is the
   * issue's own linked pull requests (`ForgeProjectItemContent.linkedPrs`),
   * the one relationship this app already tracks for a card — not a
   * `blockedBy`/`subIssue` dependency count, which would need a project
   * graph walk `IssueDialog` has no reason to perform just to open.
   */
  issue: {
    subject: (n: number) => `${n} linked pull request${n === 1 ? '' : 's'}`,
    consequence: 'will lose its reference to this issue once it is deleted.',
    noEffect: 'No pull requests are linked to it.',
  },
  /**
   * Phase 95 Theme E — deleting a project board. The count is the board's
   * own item count (`useForgeProjectItems`) — GitHub's own project deletion
   * is irreversible, so this is the one number that actually describes the
   * blast radius: everything on the board, not the issues/PRs it points at.
   */
  project: {
    subject: (n: number) => `${n} item${n === 1 ? '' : 's'}`,
    consequence:
      'will come off the board when it is deleted — this cannot be undone. The issues and pull requests themselves are not deleted.',
    noEffect: 'The board has no items on it.',
  },
  /**
   * Phase 113 Theme J slice 3 — signing out of a web app from the Vault. The count is the cookies its
   * `persist:app-<id>` partition holds; the sites they belong to ride in the request's `warnings`.
   * Clearing is the whole partition's storage, so `noEffect` still names what goes.
   */
  cookies: {
    subject: (n: number) => `${n} cookie${n === 1 ? '' : 's'}`,
    consequence: 'will be cleared with the rest of the app’s site data — you will be signed out.',
    noEffect: 'No cookies are stored; any other site data the app kept is cleared.',
  },
  /**
   * Removing a credential from the vault — a secret, an LLM key, a forge token, a database login or a
   * money account's API key. `secrets` above is the opposite case (bytes about to be *written* to a
   * gitignored file), which these confirms had borrowed, so they told the user the wrong thing.
   */
  credentials: {
    subject: (n: number) => `${n} stored credential${n === 1 ? '' : 's'}`,
    consequence: 'will be deleted from the vault — this cannot be undone.',
    noEffect: 'Nothing is stored for it — only the record is forgotten.',
  },
  /** Revoking an app's grant or pairing: the app loses access; no stored entry is touched. */
  vaultAccess: {
    subject: (n: number) => `${n} app${n === 1 ? '' : 's'}`,
    consequence: 'will lose its access to the vault. Nothing stored is deleted.',
    noEffect: 'No app holds access to these entries.',
  },
  /** Ending a lost terminal broker as a whole tree (Phase 148 Theme B): its sessions go with it. */
  sessions: {
    subject: (n: number) => `${n} terminal session${n === 1 ? '' : 's'}`,
    consequence: 'will be ended, with every process running in it.',
    noEffect: 'The broker holds no sessions; only its own process ends.',
  },
  /** Deleting a mirror (Phase 119 Theme C): its bare repo and metadata go to the Trash. */
  mirrorRefs: {
    subject: (n: number) => `${n} mirrored ref${n === 1 ? '' : 's'}`,
    consequence: 'will be moved to the Trash with the mirror, and the repo stops being mirrored.',
    noEffect: 'The mirror holds no refs; only its folder goes to the Trash.',
  },
  /** Restoring a mirror to a new remote (Phase 119 Theme G): the refs about to be pushed. */
  restoreRefs: {
    subject: (n: number) => `${n} ref${n === 1 ? '' : 's'}`,
    consequence: 'will be pushed into the new remote, which must be empty. Nothing on the old host is touched.',
    noEffect: 'The mirror holds no refs; nothing is pushed.',
  },
  /** Stopping the local forge or removing a runner (Phase 119 Theme C): its running and queued jobs. */
  jobs: {
    subject: (n: number) => `${n} CI job${n === 1 ? '' : 's'}`,
    consequence: 'will be cancelled — running ones stop mid-step, queued ones never start.',
    noEffect: 'No job is running or queued.',
  },
  storageMove: {
    subject: (n: number) => `${n} file${n === 1 ? '' : 's'}`,
    consequence: 'will be copied to the new drive and checked; the old copy stays until you delete it.',
    noEffect: 'Nothing is stored yet; only the root changes.',
  },
} as const satisfies Record<BlastRadiusKind, { subject: (n: number) => string; consequence: string; noEffect: string }>;

export type { ConfirmRequest } from '@midnite/studio-frame';

export function ConfirmDialog({
  request,
  onCancel,
}: {
  request: ConfirmRequest;
  onCancel: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  // Not reset on `request` identity: `dialog-host.tsx`'s `setBlastRadius`
  // patches the open request into a new object when an async count lands,
  // and an effect keyed on `request` would silently un-tick the box mid-
  // flight. `DialogHost` instead keys `<ConfirmDialog>` on a counter that
  // only changes for a genuinely new request, so this state resets there.
  const [acked, setAcked] = useState(false);

  // The trap's first stop is Cancel, not Confirm: for a destructive action the
  // safe option is the one a stray Return should hit.
  useFocusTrap(containerRef, true);

  /*
    Escape cancels, through the shared dismissal stack (Phase 62). The
    registration is `blocking`, which is also what finally makes this dialog an
    occluder: raised over a live browser tab it used to paint UNDERNEATH the
    native `WebContentsView`, unreachable, because `use-browser-bounds.ts` only
    hides that view while `occluders > 0` and nothing here ever counted.
  */
  useDismiss(true, onCancel, { layer: 'dialog' });

  const container = request.container ?? null;
  const content = useContentOverlay('center', !container);
  const overlayStyle = container ? undefined : content.overlayStyle;
  const panelMaxHeight = container ? undefined : content.panelMaxHeight;
  const radius = request.blastRadius;
  const copy = BLAST_RADIUS_COPY[request.blastRadiusKind ?? 'commits'];

  const overlay = (
    <div
      className={`${container ? 'absolute' : 'fixed'} inset-0 z-dialog flex items-center justify-center bg-background/70 ${overlayStyle ? '' : 'p-6'}`}
      style={overlayStyle}
      role="dialog"
      aria-modal="true"
      aria-label={request.title}
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      {/*
        A destructive confirm has to LOOK destructive before it is read.
        Tinting only the confirm button (which is what this did) puts the one
        signal on the control furthest from where the eye starts, so the dialog
        reads as routine right up to the moment of clicking. The ring, the
        header tint and the glyph move that signal to the top.
      */}
      <div
        ref={containerRef}
        tabIndex={-1}
        style={panelMaxHeight === undefined ? undefined : { maxHeight: panelMaxHeight }}
        className={`w-full max-w-md overflow-y-auto rounded-lg border bg-popover shadow-xl ${
          request.danger ? 'border-destructive/60 ring-1 ring-destructive/25' : 'border-border'
        }`}
      >
        <div className={`p-4 ${request.danger ? 'bg-destructive/5' : ''}`}>
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            {request.danger ? (
              <LuTriangleAlert aria-hidden className="h-4 w-4 shrink-0 text-destructive" />
            ) : null}
            <span className={request.danger ? 'text-destructive' : ''}>{request.title}</span>
          </h2>
          {request.body ? (
            /*
              `whitespace-pre-line`, because a body that took the trouble to
              contain a line break meant it. The diagnostics prompt puts the
              literal command on one line and the directory it runs in on the
              next; collapsed into a paragraph they read as one run-on string,
              which is the opposite of what a consent dialog is for.
            */
            <p className="mt-1.5 whitespace-pre-line text-sm text-muted-foreground">
              {request.body}
            </p>
          ) : null}

          {request.warnings && request.warnings.length > 0 ? (
            <ul className="mt-3 space-y-1 rounded-md border border-destructive/40 bg-destructive/10 p-2.5">
              {request.warnings.map((warning) => (
                <li key={warning} className="text-xs font-medium text-destructive">
                  {warning}
                </li>
              ))}
            </ul>
          ) : null}

          {radius === undefined ? (
            <p className="mt-3 text-xs text-muted-foreground">Checking what this affects…</p>
          ) : radius && radius.count > 0 ? (
            <div className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 p-2.5">
              <p className="text-xs font-medium text-destructive">
                {copy.subject(radius.count)} {copy.consequence}
              </p>
              {/*
                `sample` is git-only and stays empty for a non-git blast
                radius (Phase 59's item count has nothing shaped like a
                commit to list) — skip the list entirely rather than render
                an "…and N more" that only repeats the headline count.
              */}
              {radius.sample.length > 0 ? (
                <ul className="mt-1.5 space-y-0.5">
                  {radius.sample.map((commit) => (
                    <li key={commit.sha} className="truncate text-xs text-muted-foreground">
                      <span className="font-mono">{commit.sha.slice(0, 7)}</span> {commit.subject}
                    </li>
                  ))}
                  {radius.count > radius.sample.length ? (
                    <li className="text-xs text-muted-foreground">
                      …and {radius.count - radius.sample.length} more
                    </li>
                  ) : null}
                </ul>
              ) : null}
            </div>
          ) : radius ? (
            <p className="mt-3 text-xs text-muted-foreground">{copy.noEffect}</p>
          ) : null}

          {request.requireAck ? (
            <label className="mt-3 flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                className="h-3.5 w-3.5 accent-[hsl(var(--primary))]"
                checked={acked}
                onChange={(event) => setAcked(event.target.checked)}
              />
              {request.requireAck}
            </label>
          ) : null}

          <div className="mt-4 flex justify-end gap-2">
            {request.hideCancel ? null : (
              <button
                type="button"
                onClick={onCancel}
                autoFocus
                className="rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                Cancel
              </button>
            )}
            {request.secondaryLabel ? (
              <button
                type="button"
                onClick={request.onSecondary}
                className="rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                {request.secondaryLabel}
              </button>
            ) : null}
            <button
              ref={confirmRef}
              type="button"
              // With Cancel gone this is the only control, so it takes the
              // focus Cancel would otherwise hold — the safe-option rule above
              // has nothing left to protect.
              autoFocus={request.hideCancel === true}
              onClick={request.onConfirm}
              disabled={Boolean(request.requireAck) && !acked}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 ${
                request.danger
                  ? 'bg-destructive text-destructive-foreground'
                  : 'bg-primary text-primary-foreground'
              }`}
            >
              {request.confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
  return container ? createPortal(overlay, container) : overlay;
}
