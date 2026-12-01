import { shell } from 'electron';

import { disableMirrorPush, enableMirrorPush, listRemotes, mirrorPushStatus } from '@midnite/studio-git-engine';
import { registerHandoffOpener } from '@midnite/studio-runtime';
import { CHANNELS, failure, ok, schemas, type GitOpResult, type Remote } from '@midnite/studio-shared';

import { resolveWorkdir } from '../repo-registry';
import { handle, handleBare, handleSend } from './handle';

/** Remote listing, and the guarded hand-off to the OS browser. */
export function registerRemoteHandlers(): void {
  /**
   * Answers `[]` for an unknown repo rather than failing.
   *
   * The reader is the sidebar and (from Theme A) the linkifier, and neither has
   * anything useful to render for an error — "no remotes" and "that repo went
   * away" produce the same, correct UI: no forge links.
   */
  handle<typeof schemas.RemotesListRequest, Remote[]>(
    CHANNELS.remotesList,
    schemas.RemotesListRequest,
    async (req) => {
      const cwd = await resolveWorkdir(req.repoId);
      if (!cwd) return [];
      return listRemotes(cwd);
    },
    () => [],
  );

  /** Mirror on push (Phase 119 F). An unknown repo reads as "off", the same quiet answer as `remotesList`. */
  handle(
    CHANNELS.remotesMirrorPushStatus,
    schemas.MirrorPushStatusRequest,
    async (req) => {
      const cwd = await resolveWorkdir(req.repoId);
      const remote = req.remote ?? 'origin';
      if (!cwd) return { remote, enabled: false, mirrorUrl: null, pushUrls: [], fetchUrl: null };
      return mirrorPushStatus(cwd, remote);
    },
    () => ({ remote: 'origin', enabled: false, mirrorUrl: null, pushUrls: [], fetchUrl: null }),
  );

  /** The switch. Goes through git-engine's write queue; the engine re-validates the URL. */
  handle<typeof schemas.MirrorPushSetRequest, GitOpResult>(
    CHANNELS.remotesMirrorPushSet,
    schemas.MirrorPushSetRequest,
    async (req) => {
      const cwd = await resolveWorkdir(req.repoId);
      if (!cwd) return failure('That repository is not open.');
      const remote = req.remote ?? 'origin';
      const result = req.enabled
        ? await enableMirrorPush(cwd, { remote, mirrorUrl: req.mirrorUrl ?? '' })
        : await disableMirrorPush(cwd, { remote });
      return result.ok ? ok() : result;
    },
    (issue) => failure(issue),
  );

  /**
   * Open a URL in the user's browser.
   *
   * Checked twice, on purpose. The schema's `refine` rejects the payload at the
   * boundary like every other handler, and then the URL is re-tested here
   * immediately before the call. That is not redundancy for its own sake: the
   * schema is a data-shape contract that a future edit could widen (adding
   * `.or(z.string())` to accept a fallback, say) without anyone connecting that
   * to `shell.openExternal`, whereas this check sits on the line that does the
   * dangerous thing and cannot be separated from it.
   *
   * `openExternal` hands a scheme to the OS's registered handler for it, so an
   * unfiltered `file://` opens Finder on an arbitrary path and `javascript:`
   * is the classic form. The renderer is our own code, but a linkified commit
   * message is attacker-authored text that arrived in a clone.
   */
  handle(
    CHANNELS.shellOpenExternal,
    schemas.OpenExternalRequest,
    async (req) => {
      // The normalised href, not `req.url` — see normalizeExternalUrl. Passing
      // the caller's raw string on would hand the OS something this check never
      // inspected, since the URL parser strips leading control characters.
      const url = schemas.normalizeExternalUrl(req.url);
      if (url === null) {
        return { ok: false, message: 'Refused: unsupported URL protocol.' };
      }
      try {
        await shell.openExternal(url);
        return { ok: true };
      } catch (error) {
        // The OS having no handler for a scheme is the user's configuration,
        // not a bug worth a dialog — the click simply does nothing.
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    },
    (issue) => ({ ok: false, message: issue }),
  );

  /*
    Cross-app hand-off (Phase 113, docs/APPS.md "The shared data plane"): a `midnite://open` link,
    and only that, for the launcher's router. Studio hosts every app, so its own renderer plans
    every hand-off local today; the channel is what `setExternalHandoffTransport` is wired to.
  */
  registerHandoffOpener({ handle, handleBare, send: handleSend }, { openExternal: (url) => shell.openExternal(url) });
}
